import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {resolve} from 'node:path';
import {tmpdir,arch,platform} from 'node:os';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {runInNewContext} from 'node:vm';
import {spawnSync} from 'node:child_process';
import {loadProject,buildProject} from './project.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const read=p=>readFileSync(resolve(root,p),'utf8');
const name='__miraModule_v_417070202F20726573756C74';
const inputs=['Caffè 🎸','abc','','é🎸','Caffè 🎸🎸'];
const warmups=2,samples=7,iterations=1000;
const median=a=>[...a].sort((a,b)=>a-b)[Math.floor(a.length/2)];
export function compareSoilText(compiler){
  const project=loadProject(resolve(root,'examples/soil-text-extern/mira.project.json'));
  const external=buildProject(compiler,project);
  const binding={'Services / Text':{provider:'Providers / Text Native'}};
  const legacy=buildProject(compiler,{...project,allowExterns:false,hosts:[JSON.parse(read('lib/text/host.json'))],targets:{js:[binding],php:[binding]}});
  const programs={legacy,extern:external};
  const expected=inputs.map(value=>({points:Array.from(value).length,bytes:Buffer.byteLength(value),contains:value.includes('🎸'),starts:value.startsWith('Caffè'),ends:value.endsWith('🎸'),chars:Array.from(value),joined:value+'-ok',fits:true}));
  const result={schemaVersion:1,scope:'Checked Text contract; same Mira app, tree shaking; code bytes exclude adapters; runtime per mixed Text call (8 operations), no timing gates',environment:{node:process.version,platform:platform(),arch:arch(),revision:process.env.GITHUB_SHA??null,runId:process.env.GITHUB_RUN_ID??null},warmups,samples,iterations,legacyAdapterBytes:{js:Buffer.byteLength(read('lib/text/text-host.js')),php:Buffer.byteLength(read('lib/text/text-host.php'))},targets:{}};
  // Load the historical adapter and both generated programs in the same JS realm.
  // Avoid both cross-realm array prototypes in assertions and an asymmetric VM boundary in timings.
  const jsCtx={};new Function('globalThis','TextEncoder',read('lib/text/text-host.js'))(jsCtx,TextEncoder);
  const fns={};
  for(const [kind,d] of Object.entries(programs)){
    if(kind==='extern')assert.ok(!d.js.includes('__miraHost')&&!d.php.includes('__miraHost'));
    const fn=kind==='legacy'
      ? new Function('__miraHost',d.js+'\nreturn '+name+';')(jsCtx.MiraTextHost)
      : new Function(d.js+'\nreturn '+name+';')();
    assert.deepEqual(inputs.map(v=>fn.run(v)),expected);
    assert.equal(fn.valid('\uD800'),false);
    assert.throws(()=>fn.bytes('\uD800'),/valid Unicode Text/);
    assert.throws(()=>fn.join(Array(1),''),/valid Unicode Text/);
    assert.throws(()=>fn.join(['\uD800'],''),/valid Unicode Text/);
    fns[kind]=fn.run;
  }
  const times={legacy:[],extern:[]};
  const checksum=iterations/inputs.length*expected.reduce((n,v)=>n+v.bytes,0);
  for(let i=0;i<warmups+samples;i++)for(const kind of i%2?['extern','legacy']:['legacy','extern']){
    const fn=fns[kind],start=process.hrtime.bigint();let sum=0;
    for(let n=0;n<iterations;n++)sum+=fn(inputs[n%inputs.length]).bytes;
    const ns=Number(process.hrtime.bigint()-start)/iterations;
    assert.equal(sum,checksum);if(i>=warmups)times[kind].push(ns);
  }
  const measured=(target,kind,values)=>({bytes:Buffer.byteLength(programs[kind][target]),medianNs:Math.round(median(values)),samplesNs:values});
  result.targets.js={legacy:measured('js','legacy',times.legacy),extern:measured('js','extern',times.extern)};
  const temp=mkdtempSync(resolve(tmpdir(),'soil-text-'));
  try{
    const runner=resolve(temp,'runner.php');
    writeFileSync(runner,read('scripts/benchmark-soil-text.php'));
    const paths={};
    for(const [kind,d] of Object.entries(programs)){paths[kind]=resolve(temp,kind+'.php');writeFileSync(paths[kind],d.php);}
    const phpTimes={legacy:[],extern:[]};
    for(let i=0;i<samples;i++)for(const kind of i%2?['extern','legacy']:['legacy','extern']){
      const p=spawnSync('php',[runner,paths[kind],resolve(root,'lib/text/text-host.php'),kind,JSON.stringify(inputs),String(iterations),String(warmups)],{encoding:'utf8',timeout:30000});
      assert.equal(p.status,0,p.stderr||String(p.error??''));
      const r=JSON.parse(p.stdout);assert.deepEqual(r.values,expected);assert.equal(r.checksum,checksum);assert.ok(r.ns>0);
      result.environment.php=r.version;phpTimes[kind].push(r.ns);
    }
    result.targets.php={legacy:measured('php','legacy',phpTimes.legacy),extern:measured('php','extern',phpTimes.extern)};
  }finally{rmSync(temp,{recursive:true,force:true});}
  return result;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  const ctx={};runInNewContext(read('dist/studio/compiler.js'),ctx);
  const report=compareSoilText(ctx.MiraStudioCompiler);
  writeFileSync(resolve(root,'dist/soil-text-comparison.json'),JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify(report,null,2));
}
