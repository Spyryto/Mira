import test from 'node:test';
import {runInNewContext} from 'node:vm';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {pinIdeEdition,ideAssets} from '../scripts/ide-edition.mjs';

test('IDE edition uses immutable paths and embeds the full asset set in the worker',()=>{
 const site=mkdtempSync(resolve(tmpdir(),'mira-ide-edition-'));
 const file=name=>resolve(site,name);
 function reset(compiler='compiler A'){
  for(const name of ideAssets)writeFileSync(file(name),name==='compiler.js'?compiler:name);
  writeFileSync(file('ide.html'),'<head><link rel="stylesheet" href="./ide.css"><script src="./ui-host.js"></script><script type="module" src="./ide-bundle.js"></script></head><a href="./guide.html">Guide</a>');
  writeFileSync(file('sw.js'),"const CACHE = 'mira-studio-test';\nconst IDE_BUILD = /* MIRA_IDE_BUILD */ null;\nconst IDE_ASSETS = /* MIRA_IDE_ASSETS */ [];");
 }
 try{
  reset();
  const a=pinIdeEdition(site),html=readFileSync(file('ide.html'),'utf8'),sw=readFileSync(file('sw.js'),'utf8');
  assert.match(a.id,/^[a-f0-9]{64}$/);
  assert.match(html,new RegExp('content="'+a.id+'"'));
  assert.ok(sw.includes('mira-studio-test-ide-'+a.id));
  for(const name of ['ide.css','ui-host.js','ide-bundle.js'])assert.ok(html.includes('./'+a.directory+'/'+name));
  assert.ok(html.includes('href="./guide.html"'));
  for(const name of ideAssets){
   assert.ok(sw.includes('./'+a.directory+'/'+name));
   assert.ok(existsSync(file(a.directory+'/'+name)));
   assert.deepEqual(readFileSync(file(a.directory+'/'+name)),readFileSync(file(name)));
  }
  reset();assert.equal(pinIdeEdition(site).id,a.id);
  reset('compiler B');const b=pinIdeEdition(site);
  assert.notEqual(a.id,b.id);
  assert.equal(readFileSync(file(a.directory+'/compiler.js'),'utf8'),'compiler A');
  assert.equal(readFileSync(file(b.directory+'/compiler.js'),'utf8'),'compiler B');
  reset();rmSync(file('compiler.js'));assert.throws(()=>pinIdeEdition(site),/ENOENT/);
 }finally{rmSync(site,{recursive:true,force:true});}
});

// Execute the actual service worker in a small deterministic CacheStorage fixture.
test('service worker installs atomically, retains the prior pinned edition and fails closed',async()=>{
 const raw=readFileSync('studio/sw.js','utf8').replace(/const DOC_SHARED = .*?;/, 'const DOC_SHARED = [];')
  .replace(/const ASSETS = \[[\s\S]*?\];/,"const ASSETS = ['./ide.html'];")
  .replace(/const THEME_ASSETS = \[[\s\S]*?\]\.map\(path => path \+ '\?v=__CACHE_VERSION__'\);/,'const THEME_ASSETS = [];');
 const scope='https://test.invalid/Mira/';
 const state=new Map(),net=new Map();
 const key=r=>new URL(typeof r==='string'?r:r.url,scope).href;
 const network=r=>Promise.resolve(net.has(key(r))?new Response(net.get(key(r))):new Response('missing',{status:404}));
 const caches={
  keys:async()=>[...state.keys()],
  delete:async k=>state.delete(k),
  open:async k=>{if(!state.has(k))state.set(k,new Map());const cache=state.get(k);
  return {match:async r=>cache.get(key(r))?.clone(),
  addAll:async requests=>{const responses=await Promise.all(requests.map(network));if(responses.some(r=>!r.ok))throw Error('missing');for(let i=0;i<requests.length;i++)cache.set(key(requests[i]),responses[i]);},
  put:async (r,response)=>cache.set(key(r),response)};
  }
 };
 function load(id){
  const handlers={};
  const code=raw.replaceAll('__CACHE_VERSION__',id).replace('/* MIRA_IDE_BUILD */ null',JSON.stringify(id)).replace('/* MIRA_IDE_ASSETS */ []',JSON.stringify(['./ide-build/'+id+'/compiler.js','./ide-build/'+id+'/ui-preview.html']));
  const self={registration:{scope},clients:{claim:async()=>{}},addEventListener:(name,fn)=>handlers[name]=fn};
  runInNewContext(code,{self,caches,URL,Request:class {constructor(path){this.url=key(path)}},Response,fetch:network,Promise});
  return {event:async name=>{let done;handlers[name]({waitUntil:p=>done=p});await done;},get:async(path,mode='navigate')=>{let done;handlers.fetch({request:{method:'GET',mode,url:key(path)},respondWith:p=>done=p});return await done;}};
 }
 function publish(id,broken=false){
  net.clear();net.set(key('./ide.html'),'<meta name="mira-ide-build" content="'+id+'">');net.set(key('./ide-build/'+id+'/ui-preview.html'),'preview '+id);if(!broken)net.set(key('./ide-build/'+id+'/compiler.js'),'compiler '+id)
 }
 publish('a');let a=load('a');await a.event('install');await a.event('activate');
 assert.equal(await (await a.get('ide-build/a/compiler.js','cors')).text(),'compiler a');
 publish('b',true);let b=load('b');await assert.rejects(b.event('install'));assert.equal(await (await a.get('ide.html')).text(),'<meta name="mira-ide-build" content="a">');
 publish('b');await b.event('install');await b.event('activate');
 assert.equal(await (await b.get('ide-build/a/compiler.js','cors')).text(),'compiler a');
 assert.equal(await (await b.get('ide-build/b/compiler.js','cors')).text(),'compiler b');
 assert.equal(await (await b.get('ide-build/a/ui-preview.html')).text(),'preview a');
 assert.equal((await b.get('ide-build/c/compiler.js','cors')).status,404);
 assert.equal(await (await b.get('ide.html')).text(),'<meta name="mira-ide-build" content="b">');
 publish('c');const c=load('c');await c.event('install');await c.event('activate');assert.equal((await c.get('ide-build/a/compiler.js','cors')).status,404);
 
});
