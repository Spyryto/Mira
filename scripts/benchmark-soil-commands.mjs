import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {tmpdir,platform,arch,cpus} from 'node:os';
import {spawnSync} from 'node:child_process';
import {runInNewContext} from 'node:vm';
import {generateRpcContract} from './rpc-contract.mjs';
import {generateRpcClientModules} from './rpc-client-modules.mjs';
import {buildQuoteClient} from './quote-client.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const read=p=>readFileSync(resolve(root,p),'utf8');
const ctx={};runInNewContext(read('dist/studio/compiler.js'),ctx);
const compiler=ctx.MiraStudioCompiler;
const contract=generateRpcContract(compiler,read('examples/fullstack/services.mira'),read('examples/fullstack/ledger-server.mira'));
const effects=read('lib/common/Data/Effects.mira');
const data=generateRpcClientModules(compiler,contract,effects);
// Experimental implementation, same public interface, no production substitution.
const implementation='\nimplementation\n';
assert.equal(effects.split(implementation).length,2);
const capturedEffects=effects.split(implementation)[0]+implementation+read('test/fixtures/command-capture-implementation.mira');
const captured=generateRpcClientModules(compiler,contract,capturedEffects);
assert.deepEqual(captured.commandTags,data.commandTags);
const variants=['direct','mapped','packed','packedTwice','packedFused','packedCaptured'],warmups=2,samples=7,iterations=100000,dispatchIterations=1500;
const binding='__miraModule_v_417070202F20726573756C74';
const header='module App; interface result; import Data / Effects {map reply command: using: ;}; import Services / Quote Types {rpc quote command: with: on success: on failure: ;}; import Services / Rpc Commands {pack quote command: ;}; implementation\n';
const direct='make: hours = rpc quote command: 1, with: {hours: hours}, on success: {reply | reply ~ total + 1}, on failure: {error | 1};';
const mapped='make: hours = () >> {| command = rpc quote command: 1, with: {hours: hours}, on success: {reply | reply ~ total}, on failure: {error | 0}; map reply command: command, using: {n | n + 1}};';
const packed=mapped+'\npack: hours = pack quote command: (make: hours);';
const original='command = rpc quote command: 1, with: {hours: hours}, on success: {reply | reply ~ total}, on failure: {error | 0};';
const twice='make: hours = () >> {| '+original+' intermediate = map reply command: command, using: {n | n + 2}; map reply command: intermediate, using: {n | n - 1}};';
const fused='make: hours = () >> {| '+original+' map reply command: command, using: {n | (n + 2) - 1}};';
const packResult='\npack: hours = pack quote command: (make: hours);\nresult = {build: (pack: _)};';
const sources={
  direct:header+direct+'\nresult = {build: (make: _)};',
  mapped:header+mapped+'\nresult = {build: (make: _)};',
  packed:header+packed+'\nresult = {build: (pack: _)};',
  packedTwice:header+twice+packResult,
  packedFused:header+fused+packResult,
  packedCaptured:header+fused+packResult
};
const temp=mkdtempSync(resolve(tmpdir(),'soil-command-'));
const summary=values=>({medianNs:Math.round([...values].sort((a,b)=>a-b)[Math.floor(values.length/2)]),samplesNs:values});
const order=i=>i%2?[...variants].reverse():variants;
const report={schemaVersion:1,scope:'Checked command construction and callback invocation, plus separate JS scheduler roundtrip; no network, disk, DOM or timing thresholds',environment:{node:process.version,platform:platform(),arch:arch(),cpu:cpus()[0]?.model??null,revision:process.env.GITHUB_SHA??null,runId:process.env.GITHUB_RUN_ID??null},warmups,samples,iterations,dispatchIterations,generatedBytes:{},targets:{js:{},php:{}}};
const unwrap=(kind,value)=>kind.startsWith('packed')?value.value:value;
const reply={hours:2,total:60};
const expected=iterations*62;
try{
  const programs={},paths={};
  for(const kind of variants){
    report.generatedBytes[kind]={};
    for(const target of ['js','php']){
      const compiled=compiler.compile(sources[kind],target,null,false,kind==='packedCaptured'?captured.modules:data.modules,true,true);
      assert.equal(compiled.ok,true,compiled.message);
      report.generatedBytes[kind][target]=Buffer.byteLength(compiled.output);
      if(target==='js')programs[kind]=new Function(compiled.output+'\nreturn '+binding+';')();
      else{
        paths[kind]=resolve(temp,kind+'.php');
        writeFileSync(paths[kind],compiled.output+'\nreturn $'+binding+';\n');
      }
    }
    const command=unwrap(kind,programs[kind].build(2));
    assert.deepEqual(command.effect,{service:'quote',id:1,reply:'quote reply',payload:{hours:2}});
    assert.equal(command.succeeded(reply),61);assert.equal(command.failed('offline'),1);
  }
  // Validate the experimental implementation against the real quote consumer
  // on both targets, not just the arithmetic microbenchmark.
  const quoteSource=read('examples/fullstack/quote-client.mira');
  const quoteBuilds={current:buildQuoteClient(compiler,quoteSource,effects,contract),
    captured:buildQuoteClient(compiler,quoteSource,capturedEffects,contract)};
  const quoteResults={};
  report.quoteConsumer={generatedBytes:{}};
  for(const [kind,built] of Object.entries(quoteBuilds)){
    report.quoteConsumer.generatedBytes[kind]={js:Buffer.byteLength(built.js),php:Buffer.byteLength(built.php)};
    const quote=new Function(built.js+'\nreturn '+binding+';')();
    const gui=quote.guiCommand().value;
    const values=[gui.effect,gui.succeeded({hours:2,total:60}),gui.succeeded({hours:1,total:30.5}),
      gui.failed('offline'),gui.failed(''),gui.failed('Caffè 🎸')];
    const php=spawnSync('php',['-r',built.php.replace(/^<\?php/,'')+'\n$p=$'+binding+';$g=$p["guiCommand"]()["value"];echo json_encode([$g["effect"],$g["succeeded"](["hours"=>2,"total"=>60]),$g["succeeded"](["hours"=>1,"total"=>30.5]),$g["failed"]("offline"),$g["failed"](""),$g["failed"]("Caffè 🎸")],JSON_THROW_ON_ERROR);'],{encoding:'utf8'});
    assert.equal(php.status,0,php.stderr);
    assert.deepEqual(JSON.parse(php.stdout),values);
    quoteResults[kind]=values;
  }
  assert.deepEqual(quoteResults.captured,quoteResults.current);
  assert.deepEqual(quoteBuilds.captured.requirements,quoteBuilds.current.requirements);
  report.quoteConsumer.semanticParity=true;
  report.quoteConsumer.scope='Actual quote client: generated bytes and output parity only; timing uses synthetic packedFused/packedCaptured';
  for(const mode of ['constructionAndCallbacks','callbacksOnly']){
    const timings=Object.fromEntries(variants.map(k=>[k,[]]));
    for(let i=0;i<warmups+samples;i++)for(const kind of order(i)){
      const build=programs[kind].build,ring=new Array(64),prebuilt=unwrap(kind,build(2));
      let checksum=0;const start=process.hrtime.bigint();
      if(mode==='callbacksOnly'){
        for(let n=0;n<iterations;n++)checksum+=prebuilt.succeeded(reply)+prebuilt.failed('offline');
      }else{
        for(let n=0;n<iterations;n++){
          const hours=n%2+1,raw=build(hours);ring[n%64]=raw;
          const command=unwrap(kind,raw);
          checksum+=command.succeeded({hours,total:60})+command.failed('offline');
        }
      }
      const ns=Number(process.hrtime.bigint()-start)/iterations;
      assert.equal(checksum,expected);
      if(mode!=='callbacksOnly')assert.equal(unwrap(kind,ring[(iterations-1)%64]).effect.payload.hours,2);
      if(i>=warmups)timings[kind].push(ns);
    }
    report.targets.js[mode]=Object.fromEntries(variants.map(k=>[k,summary(timings[k])]));
    const phpTimes=Object.fromEntries(variants.map(k=>[k,[]]));
    for(let i=0;i<samples;i++)for(const kind of order(i)){
      // Separate PHP processes prevent generated function name collisions.
      const run=spawnSync('php',[resolve(root,'scripts/benchmark-soil-commands.php'),paths[kind],kind,mode,String(iterations)],{encoding:'utf8',timeout:15000});
      assert.equal(run.status,0,run.stderr||String(run.error??''));
      const result=JSON.parse(run.stdout);report.environment.php=result.version;
      phpTimes[kind].push(result.ns);
    }
    report.targets.php[mode]=Object.fromEntries(variants.map(k=>[k,summary(phpTimes[k])]));
  }
  const runtime={AbortController};
  runInNewContext(read('studio/effects.js'),runtime);
  const dispatchTimes=Object.fromEntries(variants.map(k=>[k,[]]));
  for(let i=0;i<warmups+samples;i++)for(const kind of order(i)){
    let model=0,resolveCompletion,rejectCompletion;
    const app=runtime.MiraEffects.createCommandApp({
      renderState(view,initial){
        model=initial;return {isActive:()=>true,getState:()=>model,dispatch(fn){model=fn(model);return true;}};
      }
    },{
      initial:0,view:()=>null,
      update:(state,msg)=>{
        if(msg==='start')return {model:state,effects:[programs[kind].build(2)]};
        resolveCompletion(msg);return {model:state+msg,effects:[]};
      }
    },{quote:()=>reply},error=>rejectCompletion(error),data.commandTags);
    try{
      const start=process.hrtime.bigint();
      for(let n=0;n<dispatchIterations;n++){
        const completed=new Promise((resolve,reject)=>{resolveCompletion=resolve;rejectCompletion=reject;});
        if(!app.dispatch('start'))throw Error('Dispatch rejected');
        await completed;
      }
      const ns=Number(process.hrtime.bigint()-start)/dispatchIterations;
      assert.equal(app.getState(),dispatchIterations*61);
      if(i>=warmups)dispatchTimes[kind].push(ns);
    }finally{app.stop();}
  }
  report.targets.js.schedulerRoundtrip=Object.fromEntries(variants.map(k=>[k,summary(dispatchTimes[k])]));
  writeFileSync(resolve(root,'dist/soil-commands-benchmark.json'),JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify(report,null,2));
}finally{rmSync(temp,{recursive:true,force:true});}
