import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {resolve} from 'node:path';
import {tmpdir,arch,platform,cpus} from 'node:os';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {runInNewContext} from 'node:vm';
import {loadProject,buildProject} from './project.mjs';
import {generateJsonValidator} from './json-validator.mjs';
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

export function benchmarkSoilJson(compiler){
  const project=loadProject(resolve(root,'examples/soil-json/mira.project.json'));
  const {decoder}=buildProject(compiler,project);
  const schema=decoder.schema,generated=generateJsonValidator(schema);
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
  const temp=mkdtempSync(resolve(tmpdir(),'soil-json-'));
  try{
    const generatedPath=resolve(temp,'validator.php');
    writeFileSync(generatedPath,generated.php);
    const input=resolve(temp,'workload.json');
    writeFileSync(input,JSON.stringify({schema,workloads,warmups,samples}));
    const run=spawnSync('php',[resolve(root,'scripts/benchmark-soil-json.php'),resolve(root,'runtime/php/TypedData.php'),generatedPath,input],{encoding:'utf8',timeout:30000});
    assert.equal(run.status,0,run.stderr||String(run.error??''));
    const result=JSON.parse(run.stdout);
    report.environment.php=result.version;report.targets.php=result.scenarios;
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
