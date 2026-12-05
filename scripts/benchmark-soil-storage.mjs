// Measure the real checked Storage Safe implementation; no timing thresholds.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,mkdtempSync,mkdirSync,rmSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {tmpdir,platform,arch,cpus} from 'node:os';
import {runInNewContext} from 'node:vm';
import {spawnSync} from 'node:child_process';
import {loadProject,buildProject} from './project.mjs';
import {storageCompilerBaselines} from './storage-compiler-baselines.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const read=path=>readFileSync(resolve(root,path),'utf8');
const warmups=2,repetitions=7;
const key='lesson';
const invalid='a'.repeat(63)+'!';
const small='Caffè 🎸';
const large='é'.repeat(32768);
const scenarios=[
  {id:'invalid',label:'Chiave non valida (nessun I/O)',js:4000,php:4000,payloadBytes:0,unit:'request'},
  {id:'small',label:'Ciclo con testo Unicode breve',js:2000,php:120,payloadBytes:Buffer.byteLength(small),unit:'cycle'},
  {id:'large',label:'Ciclo con 64 KiB UTF-8',js:100,php:40,payloadBytes:Buffer.byteLength(large),unit:'cycle'}
];
const median=values=>[...values].sort((a,b)=>a-b)[Math.floor(values.length/2)];
const summarize=samples=>({samples,medianNs:Math.round(median(samples))});
const source='module App; interface result; import Services / Storage Safe {try read text: ; try save text: for: ; try remove text: ;}; implementation result = {read: {key | try read text: key}, save: {value,key | try save text: value, for: key}, remove: {key | try remove text: key}};';
const name='__miraModule_v_417070202F20726573756C74';

function compiled(compiler,baselines){
  const project=loadProject(resolve(root,'examples/soil-storage/mira.project.json'));
  const soil=buildProject(compiler,{...project,source});
  const programs={legacy:{},soil:{js:soil.js,php:soil.php}};
  for(const [target,provider] of [['js','Providers / Storage Safe Browser'],['php','Providers / Storage Safe Files']]){
    const bindings=JSON.parse(soil[target+'Bindings']);
    bindings['Services / Storage Safe']={provider};
    const out=compiler.compile(source,target,soil.host,false,soil.modules,true,true,JSON.stringify(bindings));
    assert.equal(out.ok,true,out.message);
    programs.legacy[target]=out.output;
  }
  for(const [kind,baseline] of Object.entries(baselines.compilers)){
    const data=buildProject(baseline,{...project,source});
    programs[kind]={js:data.js,php:data.php};
  }
  return programs;
}
function jsRunner(code,kind){
  const ctx={};
  for(const path of ['lib/text/text-host.js','lib/storage/storage-host.js','lib/storage/soil-storage-host.js'])
    new Function('globalThis','TextEncoder',read(path))(ctx,TextEncoder);
  const map=new Map();let calls=0;
  const storage={
    getItem:k=>{calls++;return map.get(k)??null;},
    setItem:(k,v)=>{calls++;map.set(k,v);},
    removeItem:k=>{calls++;map.delete(k);}
  };
  const host={...ctx.MiraTextHost,...(kind==='legacy'?ctx.MiraStorageHost:ctx.MiraSoilStorageHost).browser(storage,'bench')};
  const p=new Function('__miraHost',code+'\nreturn '+name+';')(host);
  return scenario=>{
    const count=scenario.js,value=scenario.id==='large'?large:small;
    const before=calls,begin=process.hrtime.bigint();
    for(let i=0;i<count;i++){
      if(scenario.id==='invalid'){
        const r=p.read(invalid);
        if(r.tag!=='Err'||r.value.tag!=='InvalidKey')throw Error('Incorrect rejection');
      }else{
        const s=p.save(value,key),r=p.read(key),d=p.remove(key);
        if(s.tag!=='Ok'||s.value!==true||r.tag!=='Ok'||r.value.tag!=='Some'||r.value.value!==value||d.tag!=='Ok'||d.value!==true)
          throw Error('Storage roundtrip failed');
      }
    }
    const ns=Number(process.hrtime.bigint()-begin)/count;
    assert.equal(calls-before,scenario.id==='invalid'?0:count*3);
    assert.equal(map.size,0);
    return ns;
  };
}

function phpSamples(programs,dir,kinds){
  const version=spawnSync('php',['-r','echo PHP_VERSION;'],{encoding:'utf8'});
  if(version.error?.code==='ENOENT')return {status:'unavailable',reason:'PHP executable not found'};
  assert.equal(version.status,0,version.stderr||String(version.error??''));
  const runner=resolve(dir,'runner.php');
  writeFileSync(runner,read('scripts/benchmark-soil-storage.php'));
  const result={status:'measured',runtime:version.stdout,scenarios:{}};
  for(const scenario of scenarios)result.scenarios[scenario.id]={};
  // Separate PHP processes avoid colliding generated module symbols.
  // Rotate process order for each repetition.
  const paths={};
  for(const kind of kinds){
    const program=resolve(dir,kind+'.php');writeFileSync(program,programs[kind].php);
    const files=resolve(dir,kind);mkdirSync(files);
    paths[kind]={program,files};
  }
  const collected=Object.fromEntries(scenarios.map(s=>[s.id,Object.fromEntries(kinds.map(k=>[k,[]]))]));
  for(let i=0;i<repetitions;i++){
    for(const kind of rotate(kinds,i)){
      const {program,files}=paths[kind];
      const run=spawnSync('php',[runner,resolve(root,'lib/storage/storage-host.php'),resolve(root,'lib/text/text-host.php'),program,files,kind==='legacy'?'legacy':'soil',JSON.stringify(scenarios),String(warmups)],{encoding:'utf8',timeout:30000});
      assert.equal(run.status,0,run.stderr||String(run.error??''));
      const samples=JSON.parse(run.stdout);
      for(const scenario of scenarios){
        const ns=samples[scenario.id];
        assert.ok(Number.isFinite(ns)&&ns>=0);
        collected[scenario.id][kind].push(ns);
      }
    }
  }
  for(const scenario of scenarios)for(const kind of kinds)
    result.scenarios[scenario.id][kind]=summarize(collected[scenario.id][kind]);
  return result;
}

const rotate=(kinds,i)=>kinds.map((_,j)=>kinds[(i+j)%kinds.length]);
export function benchmarkSoilStorage(compiler){
  const baselines=storageCompilerBaselines();
  const programs=compiled(compiler,baselines);
  const kinds=Object.keys(programs);
  const runners=Object.fromEntries(kinds.map(k=>[k,jsRunner(programs[k].js,k)]));
  const js={status:'measured',runtime:process.version,scenarios:{}};
  for(const scenario of scenarios){
    const samples=Object.fromEntries(kinds.map(k=>[k,[]]));
    for(let i=0;i<warmups+repetitions;i++){
      for(const kind of rotate(kinds,i)){
        const ns=runners[kind](scenario);
        if(i>=warmups)samples[kind].push(ns);
      }
    }
    js.scenarios[scenario.id]=Object.fromEntries(kinds.map(k=>[k,summarize(samples[k])]));
  }
  const dir=mkdtempSync(resolve(tmpdir(),'mira-soil-bench-'));
  let php;
  try{php=phpSamples(programs,dir,kinds);}finally{rmSync(dir,{recursive:true,force:true});}
  const revision=spawnSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'});
  const emitted=Object.fromEntries(['js','php'].map(target=>[target,Object.fromEntries(kinds.map(kind=>{
    const code=programs[kind][target];
    return [kind,{sha256:createHash('sha256').update(code).digest('hex'),bytes:Buffer.byteLength(code),handlerReferences:(code.match(/__miraMatchHandler/g)||[]).length,fieldGuardSites:(code.match(/Missing record field:/g)||[]).length}];
  }))]));
  return {schemaVersion:2,status:'measured',compilerComparison:{status:baselines.status,reason:baselines.reason??null,refs:baselines.refs,variants:kinds,emitted},revision:revision.status===0?revision.stdout.trim():null,runId:process.env.GITHUB_RUN_ID||null,
    environment:{platform:platform(),arch:arch(),cpu:cpus()[0]?.model||null},
    workload:{warmups,repetitions,scenarios,key,invalidKey:invalid},targets:{js,php},
    limitations:[
      'Node uses an in-memory Map implementing Storage methods, not browser localStorage.',
      'PHP measures real temporary-directory filesystem operations with OS caches; no fsync.',
      'Invalid-key workload performs no storage operations; includes boundary/Result costs, not a pure isolated policy function.',
      'Each valid cycle includes save, read, remove and success checks. Times are per cycle, not per single I/O.',
      'Compilation, program setup and process startup excluded; PHP warms up inside each sample process.',
      'All variants share current library sources, host adapters, checked settings and Haxe. Only Compiler, TypeChecker, SourceEmitter, JsEmitter and PhpEmitter are substituted from pinned revisions; these are not full historical builds.',
      'Handler references count generated identifiers, not runtime allocations. Field guard sites count emitted missing-field diagnostics, not executed guards.',
      'No timing gates, no claim of general performance or mobile-device results.'
    ]};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  const ctx={};runInNewContext(read('dist/studio/compiler.js'),ctx);
  const report=benchmarkSoilStorage(ctx.MiraStudioCompiler);
  const path=resolve(root,'dist/soil-storage-benchmark.json');
  writeFileSync(path,JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify(report,null,2));
}
