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
  assert.equal(report.samples,7);
  for(const target of ['js','php'])for(const kind of ['legacy','extern']){
    const row=report.targets[target][kind];assert.ok(row.bytes>0&&row.medianNs>0);
    assert.equal(row.samplesNs.length,7);
  }
  assert.equal(report.targets.js.extern.bytes,Buffer.byteLength(d.js));
  assert.equal(report.targets.php.extern.bytes,Buffer.byteLength(d.php));
  const measures=read('dist/studio/docs/externs/extern-text-measures.mira');
  for(const target of ['js','php'])for(const kind of ['legacy','extern']){
    const row=report.targets[target][kind];
    assert.ok(measures.includes('text '+target+' '+kind+' bytes = '+row.bytes+';'));
    assert.ok(measures.includes('text '+target+' '+kind+' ns = '+row.medianNs+';'));
  }
  assert.ok(report.legacyAdapterBytes.js>0&&report.legacyAdapterBytes.php>0);
  assert.match(read('dist/studio/docs/externs/index.html'),/Misure della build/);
  assert.ok(read('dist/studio/sw.js').includes('./docs/externs/text-comparison.json'));
  assert.ok(read('dist/studio/sw.js').includes('./docs/externs/extern-text-measures.mira'));
});
