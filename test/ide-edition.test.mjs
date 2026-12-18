import test from 'node:test';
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
