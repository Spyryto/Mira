import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runInNewContext} from 'node:vm';
import {preparePreview,previewContext,previewRevisionKey,previewCacheSource} from '../scripts/prepare-pr-preview.mjs';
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

test('revision keys include the head and CI run and reject path injection',()=>{
  assert.equal(previewRevisionKey(sha,123),sha+'-123');
  assert.notEqual(previewRevisionKey(sha,123),previewRevisionKey(sha,124));
  for(const run of ['../main','0','1/2','1e3',''])assert.throws(()=>previewRevisionKey(sha,run));
  assert.throws(()=>previewRevisionKey('../main',123));
});
test('revision workers have a different cache namespace and validate metadata',()=>{
  const worker="const CACHE='mira-studio-abc';\n"+
    "if(CACHE.startsWith('mira-preview-pr-')){if(!CACHE.startsWith('mira-preview-pr-'+metadata.pr+'-'))throw Error('invalid');}\n"+
    "const shouldDelete=key=>key.startsWith('mira-studio-');";
  const revision=previewCacheSource(worker,233,sha,123);
  const stable=previewCacheSource(worker,233,sha);
  // Each evaluation models an independent service worker global scope.
  const check=(code,key)=>runInNewContext(code+'\nshouldDelete('+JSON.stringify(key)+')',{metadata:{pr:233,sha}});
  const revisionPrefix='mira-preview-revision-pr-233-'+sha+'-123-';
  assert.equal(check(stable,revisionPrefix+'abc'),false);
  assert.equal(check(revision,'mira-preview-pr-233-abc'),false);
  assert.equal(check(revision,revisionPrefix+'old'),true);
  assert.equal(check(revision,'mira-preview-revision-pr-233-'+sha+'-124-abc'),false);
  assert.throws(()=>runInNewContext(revision,{metadata:{pr:233,sha:'b'.repeat(40)}}));
});
test('versioned package includes exact banner and distinct service worker cache',async()=>{
  const root=await mkdtemp(join(tmpdir(),'mira-revision-'));
  try{
    await writeFile(join(root,'index.html'),'<html><head></head><body></body></html>');
    await writeFile(join(root,'sw.js'),"const CACHE='mira-studio-abc';");
    await preparePreview(root,233,sha,123);
    assert.match(await readFile(join(root,'sw.js'),'utf8'),new RegExp('mira-preview-revision-pr-233-'+sha+'-123-abc'));
    assert.match(await readFile(join(root,'index.html'),'utf8'),new RegExp('preview-context.js\\?v='+sha));
    assert.deepEqual(JSON.parse(await readFile(join(root,'preview.json'),'utf8')),{pr:233,sha});
  }finally{await rm(root,{recursive:true,force:true});}
});
