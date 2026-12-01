import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runInNewContext} from 'node:vm';
import {preparePreview,previewContext} from '../scripts/prepare-pr-preview.mjs';
const sha='a'.repeat(40);
function storage(){
  const m=new Map();
  return {get length(){return m.size},key:i=>[...m.keys()][i]??null,getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)};
}
test('preview keys do not collide with stable or other PR keys',()=>{
  const native=storage();native.setItem('source','stable');native.setItem('mira-preview-pr-42:source','other');
  const window={localStorage:native,sessionStorage:storage()};
  const document={readyState:'loading',addEventListener(){}};
  runInNewContext(previewContext(233,sha),{window,document,console});
  const s=window.localStorage;s.setItem('source','preview');s.foo='bar';
  assert.equal(s.getItem('source'),'preview');assert.equal(s.foo,'bar');assert.equal(s.length,2);
  assert.equal(native.getItem('source'),'stable');assert.equal(native.getItem('mira-preview-pr-42:source'),'other');
  s.clear();assert.equal(s.length,0);assert.equal(native.getItem('source'),'stable');assert.equal(native.length,2);
});
test('packaging injects relative context and isolates cache prefixes without executing artifact code',async()=>{
  const root=await mkdtemp(join(tmpdir(),'mira-preview-'));
  try{
    await mkdir(join(root,'archive','v1'),{recursive:true});
    await writeFile(join(root,'index.html'),'<!doctype html><html><head><title>Test</title></head><body></body></html>');
    await writeFile(join(root,'archive','v1','index.html'),'<html><head></head><body></body></html>');
    await writeFile(join(root,'sw.js'),"const CACHE='mira-studio-abc'; const PREFIX='mira-studio-';");
    await preparePreview(root,233,sha);
    assert.match(await readFile(join(root,'index.html'),'utf8'),/src="\.\/preview-context\.js\?v=/);
    assert.match(await readFile(join(root,'archive','v1','index.html'),'utf8'),/src="\.\.\/\.\.\/preview-context\.js\?v=/);
    assert.doesNotMatch(await readFile(join(root,'sw.js'),'utf8'),/mira-studio-/);
    assert.match(await readFile(join(root,'sw.js'),'utf8'),/mira-preview-pr-233-/);
    assert.deepEqual(JSON.parse(await readFile(join(root,'preview.json'),'utf8')),{pr:233,sha});
  }finally{await rm(root,{recursive:true,force:true});}
});
test('invalid PR metadata rejected',()=>assert.throws(()=>previewContext('../main',sha)));
