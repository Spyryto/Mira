import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {resolve} from 'node:path';
import {tmpdir,arch,platform,cpus} from 'node:os';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {runInNewContext} from 'node:vm';
import {spawnSync} from 'node:child_process';
import {loadProject,buildProject} from './project.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const read=p=>readFileSync(resolve(root,p),'utf8');
const name='__miraModule_v_417070202F20726573756C74';
const inputs=['Caffè 🎸','abc','','é🎸','Caffè 🎸🎸'];
const warmups=2,samples=7,iterations=10000;

const median=a=>[...a].sort((a,b)=>a-b)[Math.floor(a.length/2)];
export function compareSoilText(compiler,beforeCompiler=null,beforeRef=null,nativeCompiler=null,nativeRef=null,builtinCompiler=null,builtinRef=null){
  const project=loadProject(resolve(root,'examples/soil-text-extern/mira.project.json'));
  const external=buildProject(compiler,project);
  const binding={'Services / Text':{provider:'Providers / Text Native'}};
  const legacy=buildProject(compiler,{...project,allowExterns:false,hosts:[JSON.parse(read('lib/text/host.json'))],targets:{js:[binding],php:[binding]}});
  const programs={legacy,extern:external,native:{js:read('scripts/soil-text-native.js'),php:read('scripts/soil-text-native.php')}};
  if(beforeCompiler)programs.externBeforeComposition=buildProject(beforeCompiler,project);
  if(nativeCompiler)programs.externBeforeNative=buildProject(nativeCompiler,project);
  if(builtinCompiler)programs.externBeforeBuiltins=buildProject(builtinCompiler,project);
  const kinds=Object.keys(programs);
  const order=i=>kinds.map((_,j)=>kinds[(i+j)%kinds.length]);
  const expected=inputs.map(value=>({points:Array.from(value).length,bytes:Buffer.byteLength(value),contains:value.includes('🎸'),starts:value.startsWith('Caffè'),ends:value.endsWith('🎸'),chars:Array.from(value),joined:value+'-ok',fits:true}));
  const result={schemaVersion:2,scope:'Checked Text contract; same Mira app for host and extern, handwritten equivalent native reference; bytes exclude external adapters; mixed Text call (8 operations), no timing gates',environment:{node:process.version,platform:platform(),arch:arch(),cpu:cpus()[0]?.model??null,revision:process.env.GITHUB_SHA??null,runId:process.env.GITHUB_RUN_ID??null},warmups,samples,iterations,compositionComparison:{status:beforeCompiler?'measured':'unavailable',ref:beforeRef},nativeInlineComparison:{status:nativeCompiler?'measured':'unavailable',ref:nativeRef},builtinComparison:{status:builtinCompiler?'measured':'unavailable',ref:builtinRef},legacyAdapterBytes:{js:Buffer.byteLength(read('lib/text/text-host.js')),php:Buffer.byteLength(read('lib/text/text-host.php'))},targets:{}};
  // Load the historical adapter and both generated programs in the same JS realm.
  // Avoid both cross-realm array prototypes in assertions and an asymmetric VM boundary in timings.
  const jsCtx={};new Function('globalThis','TextEncoder',read('lib/text/text-host.js'))(jsCtx,TextEncoder);
  const fns={};
  for(const [kind,d] of Object.entries(programs)){
    if(kind.startsWith('extern'))assert.ok(!d.js.includes('__miraHost')&&!d.php.includes('__miraHost'));
    const fn=kind==='legacy'
      ? new Function('__miraHost',d.js+'\nreturn '+name+';')(jsCtx.MiraTextHost)
      : kind.startsWith('extern') ? new Function(d.js+'\nreturn '+name+';')() : new Function(d.js)();
    assert.deepEqual(inputs.map(v=>fn.run(v)),expected);
    assert.equal(fn.valid('\uD800'),false);
    assert.throws(()=>fn.bytes('\uD800'),/valid Unicode Text/);
    assert.throws(()=>fn.join(Array(1),''),/valid Unicode Text/);
    assert.throws(()=>fn.join(['\uD800'],''),/valid Unicode Text/);
    for(const bad of [null,42,'\uDC00']){assert.equal(fn.valid(bad),false);assert.throws(()=>fn.bytes(bad),/valid Unicode Text/);}
    assert.throws(()=>fn.join([],42),/valid Unicode Text/);
    assert.throws(()=>fn.run('\uD800'),/valid Unicode Text/);
    assert.equal(fn.run('é'.repeat(33)).fits,false);
    assert.equal(fn.run('é'.repeat(32)).fits,true);
    fns[kind]=fn.run;
  }
  const times=Object.fromEntries(kinds.map(kind=>[kind,[]]));
  const checksum=iterations/inputs.length*expected.reduce((n,v)=>n+v.bytes,0);
  for(let i=0;i<warmups+samples;i++)for(const kind of order(i)){
    const fn=fns[kind],start=process.hrtime.bigint();let sum=0;
    for(let n=0;n<iterations;n++)sum+=fn(inputs[n%inputs.length]).bytes;
    const ns=Number(process.hrtime.bigint()-start)/iterations;
    assert.equal(sum,checksum);if(i>=warmups)times[kind].push(ns);
  }
  const measured=(target,kind,values)=>({bytes:Buffer.byteLength(programs[kind][target]),medianNs:Math.round(median(values)),samplesNs:values});
  result.targets.js=Object.fromEntries(kinds.map(kind=>[kind,measured('js',kind,times[kind])]));
  const temp=mkdtempSync(resolve(tmpdir(),'soil-text-'));
  try{
    const runner=resolve(temp,'runner.php');
    writeFileSync(runner,read('scripts/benchmark-soil-text.php'));
    const paths={};
    for(const [kind,d] of Object.entries(programs)){paths[kind]=resolve(temp,kind+'.php');writeFileSync(paths[kind],d.php);}
    const phpTimes=Object.fromEntries(kinds.map(kind=>[kind,[]]));
    for(let i=0;i<samples;i++)for(const kind of order(i)){
      const p=spawnSync('php',[runner,paths[kind],resolve(root,'lib/text/text-host.php'),kind,JSON.stringify(inputs),String(iterations),String(warmups)],{encoding:'utf8',timeout:30000});
      assert.equal(p.status,0,p.stderr||String(p.error??''));
      const r=JSON.parse(p.stdout);assert.deepEqual(r.values,expected);assert.equal(r.checksum,checksum);assert.ok(r.ns>0);
      result.environment.php=r.version;phpTimes[kind].push(r.ns);
    }
    result.targets.php=Object.fromEntries(kinds.map(kind=>[kind,measured('php',kind,phpTimes[kind])]));
  }finally{rmSync(temp,{recursive:true,force:true});}
  for(const [target,rows] of Object.entries(result.targets)){
    rows.legacy.totalBytes=rows.legacy.bytes+result.legacyAdapterBytes[target];
    for(const kind of kinds)if(kind!=='legacy')rows[kind].totalBytes=rows[kind].bytes;
    for(const kind of kinds){rows[kind].relativeToNative=rows[kind].medianNs/rows.native.medianNs;rows[kind].callsPerSecond=Math.round(1e9/rows[kind].medianNs);}
    rows.extern.timeSavedPercent=100*(1-rows.extern.medianNs/rows.legacy.medianNs);
    rows.extern.speedup=rows.legacy.medianNs/rows.extern.medianNs;
    if(builtinCompiler){
      const marker=selector=>'__miraModule_s_'+Buffer.from('Providers / Text Extern / '+selector).toString('hex').toUpperCase();
      const names=['raw contains','raw starts','raw ends','raw characters'];
      rows.extern.builtinWrappers=names.filter(s=>programs.extern[target].includes(marker(s)));
      rows.externBeforeBuiltins.builtinWrappers=names.filter(s=>programs.externBeforeBuiltins[target].includes(marker(s)));
      assert.equal(rows.externBeforeBuiltins.builtinWrappers.length,4);
      assert.equal(rows.extern.builtinWrappers.length,target==='js'?4:0);
      if(target==='php')for(const builtin of ['str_contains','str_starts_with','str_ends_with'])
        assert.ok(programs.extern.php.includes('\\'+builtin+'(needle: '));
      else assert.equal(programs.extern.js,programs.externBeforeBuiltins.js);
    }
    if(nativeCompiler){
      const marker='__miraModule_s_'+Buffer.from('Providers / Text Extern / raw bytes').toString('hex').toUpperCase();
      rows.extern.rawBytesWrapper=programs.extern[target].includes(marker);
      rows.externBeforeNative.rawBytesWrapper=programs.externBeforeNative[target].includes(marker);
      assert.equal(rows.externBeforeNative.rawBytesWrapper,true);
      assert.equal(rows.extern.rawBytesWrapper,target==='js');
      if(target==='php')assert.ok(programs.extern.php.includes('\\strlen('));
      else assert.equal(programs.extern.js,programs.externBeforeNative.js);
    }
    if(beforeCompiler){
      const marker=selector=>'__miraModule_s_'+Buffer.from('Providers / Text Extern / '+selector).toString('hex').toUpperCase();
      rows.extern.compositionWrappers=['code points','characters of','utf8 bytes'].filter(s=>programs.extern[target].includes(marker(s)));
      rows.externBeforeComposition.compositionWrappers=['code points','characters of','utf8 bytes'].filter(s=>programs.externBeforeComposition[target].includes(marker(s)));
      assert.deepEqual(rows.extern.compositionWrappers,[],'Text composition wrappers must be eliminated');
      assert.equal(rows.externBeforeComposition.compositionWrappers.length,3,'Historical baseline must retain all three wrappers');
    }
  }
  return result;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  const ctx={};runInNewContext(read('dist/studio/compiler.js'),ctx);
  const report=compareSoilText(ctx.MiraStudioCompiler);
  writeFileSync(resolve(root,'dist/soil-text-comparison.json'),JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify(report,null,2));
}
