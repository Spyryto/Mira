import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {fileURLToPath} from 'node:url';
import {loadProject,buildProject} from '../scripts/project.mjs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('trusted Text extern project and published comparison',()=>{
  const ctx={};runInNewContext(read('dist/studio/compiler.js'),ctx);
  const p=loadProject(fileURLToPath(new URL('../examples/soil-text-extern/mira.project.json',import.meta.url)));
  assert.equal(p.allowExterns,true);
  const d=buildProject(ctx.MiraStudioCompiler,p);
  assert.equal(JSON.parse(d.host).allowExterns,true);
  assert.throws(()=>buildProject(ctx.MiraStudioCompiler,{...p,allowExterns:false}),/permission/);
  assert.ok(!d.js.includes('__miraHost')&&!d.php.includes('__miraHost'));
  const report=JSON.parse(read('dist/studio/docs/externs/text-comparison.json'));
  assert.equal(report.schemaVersion,2);
  if(process.env.MIRA_MEASURE_DOCS==='true'){
  assert.equal(report.status,'measured');
  assert.equal(report.samples,7);
  assert.equal(report.iterations,10000);
  for(const target of ['js','php'])for(const kind of ['legacy','extern','native']){
    const row=report.targets[target][kind];assert.ok(row.bytes>0&&row.medianNs>0);
    assert.equal(row.samplesNs.length,7);
    assert.ok(row.totalBytes>=row.bytes&&row.callsPerSecond>0&&row.relativeToNative>0);
    assert.equal(row.callsPerSecond,Math.round(1e9/row.medianNs));
  }
  for(const target of ['js','php']){
    const rows=report.targets[target];
    assert.equal(rows.native.relativeToNative,1);
    assert.equal(rows.native.bytes,Buffer.byteLength(read('scripts/soil-text-native.'+target)));
    assert.equal(rows.legacy.totalBytes,rows.legacy.bytes+report.legacyAdapterBytes[target]);
    assert.equal(rows.extern.speedup,rows.legacy.medianNs/rows.extern.medianNs);
  }
  assert.equal(report.targets.js.extern.bytes,Buffer.byteLength(d.js));
  assert.equal(report.targets.php.extern.bytes,Buffer.byteLength(d.php));
  if(process.env.MIRA_REQUIRE_STORAGE_BASELINES==='true')assert.equal(report.compositionComparison.status,'measured');
  if(report.compositionComparison.status==='measured')for(const target of ['js','php']){
    const rows=report.targets[target],before=rows.externBeforeComposition;
    assert.equal(before.samplesNs.length,7);
    assert.deepEqual(rows.extern.compositionWrappers,[]);
    assert.equal(before.compositionWrappers.length,3);
  }
  if(process.env.MIRA_REQUIRE_STORAGE_BASELINES==='true')assert.equal(report.nativeInlineComparison.status,'measured');
  if(report.nativeInlineComparison.status==='measured')for(const target of ['js','php']){
    const rows=report.targets[target],before=rows.externBeforeNative;
    assert.equal(before.samplesNs.length,7);
    assert.equal(before.rawBytesWrapper,true);
    assert.equal(rows.extern.rawBytesWrapper,target==='js');
  }
  if(process.env.MIRA_REQUIRE_STORAGE_BASELINES==='true')assert.equal(report.builtinComparison.status,'measured');
  if(report.builtinComparison.status==='measured')for(const target of ['js','php']){
    const rows=report.targets[target],before=rows.externBeforeBuiltins;
    assert.equal(before.samplesNs.length,7);
    assert.equal(before.builtinWrappers.length,4);
    assert.equal(rows.extern.builtinWrappers.length,target==='js'?4:0);
  }
  const measures=read('dist/studio/docs/externs/extern-text-measures.mira');
  for(const target of ['js','php'])for(const kind of ['legacy','extern','native']){
    const row=report.targets[target][kind];
    assert.ok(measures.includes('text '+target+' '+kind+' bytes = '+row.bytes+';'));
    assert.ok(measures.includes('text '+target+' '+kind+' ns = '+row.medianNs+';'));
    assert.ok(measures.includes('text '+target+' '+kind+' total bytes = '+row.totalBytes+';'));
    assert.ok(measures.includes('text '+target+' '+kind+' relative = '+Math.round(row.relativeToNative*100)+';'));
  }
  assert.ok(report.legacyAdapterBytes.js>0&&report.legacyAdapterBytes.php>0);
  }else{
    assert.equal(report.status,'not-measured');
    assert.equal(report.targets,undefined);
    assert.match(read('dist/studio/docs/externs/extern-text-measures.mira'),/text measurements available = false;/);
    assert.doesNotMatch(read('dist/studio/docs/externs/extern-text-measures.mira'),/text js legacy ns = /);
  }
  const html=read('dist/studio/docs/externs/index.html');
  assert.match(html,/Misure della build/);assert.match(html,/Costo relativo al riferimento nativo/);
  if(process.env.MIRA_MEASURE_DOCS!=='true')assert.match(html,/Non misurato in questa build/);
  assert.match(html,/28,6%/);
  assert.ok(read('dist/studio/sw.js').includes('./docs/externs/text-comparison.json'));
  assert.ok(read('dist/studio/sw.js').includes('./docs/externs/extern-text-measures.mira'));
});
