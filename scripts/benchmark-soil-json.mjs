import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {resolve} from 'node:path';
import {tmpdir,arch,platform,cpus} from 'node:os';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {runInNewContext} from 'node:vm';
import {loadProject,buildProject} from './project.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const read=p=>readFileSync(resolve(root,p),'utf8');
const warmups=2,samples=7;
const median=a=>[...a].sort((a,b)=>a-b)[Math.floor(a.length/2)];
const lesson={name:'Ada 🎸',hours:2.5,paid:false,tags:['chitarra','jazz']};
const workloads=[
  {id:'small',label:'Lezione valida',iterations:20000,value:lesson,expected:true},
  {id:'invalid',label:'Lezione non valida (hours Text)',iterations:20000,value:{...lesson,hours:'2.5'},expected:false},
  {id:'large',label:'Lezione con 256 tag',iterations:1500,value:{...lesson,tags:Array.from({length:256},(_,i)=>'tag-'+i)},expected:true}
];
const kinds=['interpreted','specialized'];
const order=i=>i%2?kinds.slice().reverse():kinds;

export function buildSoilJsonValidator(compiler){
  const project=loadProject(resolve(root,'examples/soil-json/mira.project.json'));
  const {decoder,validator:generated}=buildProject(compiler,project);
  assert.ok(generated,'Expected explicit specialization in the example project');
  return {decoder,generated};
}
export function benchmarkSoilJson(compiler){
  const {decoder,generated}=buildSoilJsonValidator(compiler);
  const schema=decoder.schema;
  const native={};new Function('globalThis','TextEncoder',read('runtime/js/typed-data.js'))(native,TextEncoder);
  // Only the benchmark executes generated source this way, in the same realm
  // as the baseline. Deployable generated sources are ordinary modules.
  const validate=new Function(generated.js.replace(/^export default /,'return '))();
  const functions={interpreted:value=>native.MiraTypedData.matchesType(value,schema),specialized:validate};
  const report={schemaVersion:1,status:'measured',scope:'Validation only; same compiler-derived schema and in-memory values, no parsing, serialization, wire conversion or I/O in timed region; no timing gates',environment:{node:process.version,platform:platform(),arch:arch(),cpu:cpus()[0]?.model??null,revision:process.env.GITHUB_SHA??null,runId:process.env.GITHUB_RUN_ID??null},warmups,samples,schema,generated:{jsBytes:Buffer.byteLength(generated.js),phpBytes:Buffer.byteLength(generated.php),nodes:generated.nodes},workloads:workloads.map(({value,...s})=>s),targets:{js:{},php:{}}};
  for(const s of workloads){
    const timings=Object.fromEntries(kinds.map(k=>[k,[]]));
    for(const k of kinds)assert.equal(functions[k](s.value),s.expected);
    for(let i=0;i<warmups+samples;i++)for(const k of order(i)){
      const fn=functions[k],start=process.hrtime.bigint();let checksum=0;
      for(let n=0;n<s.iterations;n++)checksum+=Number(fn(s.value));
      const ns=Number(process.hrtime.bigint()-start)/s.iterations;
      assert.equal(checksum,s.expected?s.iterations:0);
      if(i>=warmups)timings[k].push(ns);
    }
    report.targets.js[s.id]=Object.fromEntries(kinds.map(k=>[k,{medianNs:Math.round(median(timings[k])),samplesNs:timings[k]}]));
  }
  // Timed native host codec calls, including both fallible envelopes.
  // This is a separate benchmark from validation-only; Mira dispatch is not timed.
  new Function('globalThis',read('lib/json/json-host.js'))(native);
  const bundle=new Function(generated.jsBundle.replace('export default {schema:','return {schema:'))();
  const hosts={interpreted:native.MiraJsonDecoder.host(decoder),specialized:native.MiraJsonDecoder.host(decoder,bundle)};
  const codecWorkloads=[
    {id:'roundtripSmall',label:'Roundtrip lezione',iterations:5000,mode:'roundtrip',value:lesson,expected:lesson},
    {id:'roundtripLarge',label:'Roundtrip 256 tag',iterations:400,mode:'roundtrip',value:workloads[2].value,expected:workloads[2].value},
    {id:'invalidDecode',label:'Decodifica non valida',iterations:5000,mode:'decode',value:JSON.stringify(workloads[1].value),expected:null},
    {id:'invalidEncode',label:'Codifica non valida',iterations:5000,mode:'encode',value:workloads[1].value,expected:null}
  ];
  const codecCall=(h,s)=>{
    const decode=h[decoder.fallibleCapability],encode=h[decoder.fallibleEncoderCapability];
    if(s.mode==='decode')return decode(s.value);
    const encoded=encode(s.value);
    if(s.mode==='encode'||encoded.error!=='')return encoded;
    return decode(encoded.values[0]);
  };
  report.codecComparison={scope:'Fallible host codec calls, parsing and serialization included, no Mira dispatch or I/O; same binding, optional generated validator only',workloads:codecWorkloads.map(({value,expected,...s})=>({...s,success:expected!==null})),targets:{js:{},php:{}},bundleBytes:{js:Buffer.byteLength(generated.jsBundle),php:Buffer.byteLength(generated.phpBundle)}};
  for(const s of codecWorkloads){
    const times=Object.fromEntries(kinds.map(k=>[k,[]]));
    const expected=s.expected===null?{values:[],error:'invalid_json_data'}:{values:[s.expected],error:''};
    for(const k of kinds)assert.deepEqual(codecCall(hosts[k],s),expected);
    for(let i=0;i<warmups+samples;i++)for(const k of order(i)){
      const h=hosts[k],start=process.hrtime.bigint();let checksum=0;
      for(let n=0;n<s.iterations;n++)checksum+=Number(codecCall(h,s).error==='');
      const ns=Number(process.hrtime.bigint()-start)/s.iterations;
      assert.equal(checksum,s.expected===null?0:s.iterations);
      if(i>=warmups)times[k].push(ns);
    }
    report.codecComparison.targets.js[s.id]=Object.fromEntries(kinds.map(k=>[k,{medianNs:Math.round(median(times[k])),samplesNs:times[k]}]));
  }
  const temp=mkdtempSync(resolve(tmpdir(),'soil-json-'));
  try{
    const generatedPath=resolve(temp,'validator.php');
    writeFileSync(generatedPath,generated.php);
    const input=resolve(temp,'workload.json');
    const bundlePath=resolve(temp,'validator-bundle.php');writeFileSync(bundlePath,generated.phpBundle);
    writeFileSync(input,JSON.stringify({schema,workloads,warmups,samples,codecWorkloads,decoder,bundlePath,hostPath:resolve(root,'lib/json/json-host.php')}));
    const run=spawnSync('php',[resolve(root,'scripts/benchmark-soil-json.php'),resolve(root,'runtime/php/TypedData.php'),generatedPath,input],{encoding:'utf8',timeout:60000});
    assert.equal(run.status,0,run.stderr||String(run.error??''));
    const result=JSON.parse(run.stdout);
    report.environment.php=result.version;report.targets.php=result.scenarios;report.codecComparison.targets.php=result.codecScenarios;
  }finally{rmSync(temp,{recursive:true,force:true});}
  return {report,generated};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  const ctx={};runInNewContext(read('dist/studio/compiler.js'),ctx);
  const {report,generated}=benchmarkSoilJson(ctx.MiraStudioCompiler);
  writeFileSync(resolve(root,'dist/soil-json-validation.json'),JSON.stringify(report,null,2)+'\n');
  writeFileSync(resolve(root,'dist/soil-json-validator.mjs'),generated.js);
  writeFileSync(resolve(root,'dist/soil-json-validator.php'),generated.php);
  console.log(JSON.stringify(report,null,2));
}
