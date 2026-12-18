import {chromium} from 'playwright';
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {resolve,extname,sep} from 'node:path';
import assert from 'node:assert/strict';

const root=resolve('dist/studio');
const prefix='/Mira/';
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};
let offlinePhase=false, nextEdition=false, priorEdition='';
const offlineRequests=[], offlineWorkerUpdates=[];
const replacementEdition='doc-update-test';
const server=createServer((req,res)=>{
 const path=new URL(req.url,'http://localhost').pathname;
 if(offlinePhase){
  // Chromium's browser-managed service worker update can outlive a page's
  // network emulation. It is not a document resource fetch. Refuse it too,
  // but record it separately from application requests.
  const workerUpdate=req.method==='GET'&&path===prefix+'sw.js'&&req.headers['service-worker']==='script';
  (workerUpdate?offlineWorkerUpdates:offlineRequests).push({method:req.method,url:req.url,destination:req.headers['sec-fetch-dest']??null});
  res.writeHead(503,{'Cache-Control':'no-store','Content-Type':'text/plain'});
  res.end('Test server disconnected');
  return;
 }
 try{
  if(!path.startsWith(prefix))throw Error('outside scope');
  const relative=path.slice(prefix.length);
  const file=resolve(root,relative+(relative.endsWith('/')||!relative?'index.html':''));
  if(!file.startsWith(root+sep))throw Error('outside root');
  let data=readFileSync(file);
 if(nextEdition&&priorEdition&&['.html','.js','.css','.json'].includes(extname(file)))data=Buffer.from(data.toString('utf8').replaceAll(priorEdition,replacementEdition));
  res.writeHead(200,{'Content-Type':mime[extname(file)]||'text/plain'});res.end(data);
 }catch{res.statusCode=404;res.end('not found');}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port+prefix;
let browser;
try{
 browser=await chromium.launch();
 const context=await browser.newContext({viewport:{width:375,height:812}});
 const page=await context.newPage();
 await page.goto(origin+'docs/');
 await page.waitForFunction(()=>navigator.serviceWorker.controller?.scriptURL.endsWith('/Mira/sw.js'),{},{timeout:60000});
 const cacheInfo=await page.evaluate(async()=>{
  const keys=(await caches.keys()).filter(k=>k.startsWith('mira-studio-'));
  if(keys.length!==1)throw Error('Expected one installed Studio edition');
  const entries=await (await caches.open(keys[0])).keys();
  return {key:keys[0],assets:entries.map(r=>new URL(r.url).pathname)};
 });
 for(const path of ['docs/index.html','docs/applications/index.html','docs/applications/source/Project.mira','docs/mira-doc/index.html','docs/mira-doc/island-checkpoint.js','docs/mira-doc/island-note.js','docs/mira-doc/island-grammar-explorer.js','docs/mira-doc/island-benchmark.json','docs/evolution/data.json','ui-host.js','persistent-state.js','typed-data.js'])assert.ok(cacheInfo.assets.includes(prefix+path),path);
 await context.setOffline(true);
 offlinePhase=true;
 await page.goto(origin+'docs/mira-doc/examples.html');
 const consoleExample=()=>page.locator('[data-doc-example="console"]').filter({hasText:'Trasformare una collezione'});
 const normalizationExample=()=>page.locator('[data-doc-example="console"]').filter({hasText:'N0 — Grammatica A: raggruppamento (compilatore reale)'});
 const example=consoleExample();
 assert.equal(await example.count(),1);
 assert.equal(await normalizationExample().count(),1);
 await example.getByRole('textbox').fill('result = 21 * 2;');
 await example.getByRole('button',{name:'Esegui'}).click();
 await example.locator('[data-example-output]').filter({hasText:'42'}).waitFor();
 const normalization=normalizationExample();
 await normalization.getByRole('button',{name:'Esegui'}).click();
 await normalization.locator('[data-example-output]').filter({hasText:/\b360\b/}).waitFor();
 await page.goto(origin+'docs/');
 await page.getByRole('link',{name:'Mira Doc — sistema documentale a componenti'}).click();
 await page.locator('h1').filter({hasText:'Mira Doc'}).waitFor();
 assert.equal(await page.locator('script[src*="island-checkpoint.js"]').count(),0);
 const b=page.locator('[data-doc-suspend="true"]');
 await b.scrollIntoViewIfNeeded();
 await b.locator('select').waitFor();
 await b.locator('select').selectOption('1');
 await b.locator('p.mira-ui-text').filter({hasText:/^2000$/}).waitFor();
 const note=page.locator('[data-doc-program="note"]');
 await note.scrollIntoViewIfNeeded();
 await note.locator('input[type="checkbox"]').check();
 await note.locator('p.mira-ui-text').filter({hasText:'Ogni programma viene caricato soltanto quando serve.'}).waitFor();
 const grammarIsland=page.locator('[data-doc-program="grammar-explorer"]');
 await grammarIsland.scrollIntoViewIfNeeded();
 await grammarIsland.locator('select').selectOption('Parenthesized');
 await grammarIsland.locator('p.mira-ui-text').filter({hasText:/^Sequence$/}).waitFor();
 await grammarIsland.locator('p.mira-ui-text').filter({hasText:/^Riconosciuta$/}).waitFor();
 await grammarIsland.locator('select').selectOption('B — nullario');
 await grammarIsland.locator('p.mira-ui-text').filter({hasText:/^nullary$/}).first().waitFor();
 const report=await page.evaluate(async()=>await (await fetch('island-benchmark.json')).json());
 assert.equal(report.schemaVersion,1);
 assert.ok(report.status==='not-measured'||report.metrics.mountedNodes>0);
 const stale=await page.evaluate(async()=>await (await fetch('island-note.js?doc-build=wrong-revision')).status);
 assert.equal(stale,409);
 for(const [path,heading] of [['docs/evolution/','Atlante'],['docs/journeys/','Percorsi'],['docs/usage/','Utilizzi reali del codice'],['docs/knowledge/','Knowledge'],['docs/index.html','Documentazione'],['docs/applications/','Costruire una applicazione'],['docs/mira-doc/index.html','Mira Doc']]){
  const response=await page.goto(origin+path);
  assert.equal(response.status(),200,path);
  const actual=await page.locator('h1').textContent();
  assert.ok(actual.toLowerCase().includes(heading.toLowerCase()),path+': '+actual);
 }
 await page.goto(origin+'docs/applications/');
 const tutorial=await page.evaluate(async()=>{
  const data=await (await fetch('data.json')).json();
  const sources=await Promise.all(data.files.map(async f=>({name:f.name,text:await (await fetch(f.url)).text()})));
  return {data,sources};
 });
 assert.equal(tutorial.sources.length,7);
 assert.ok(tutorial.sources.find(f=>f.name==='Project.mira').text.includes('sqlite-rpc-table'));
 assert.ok(tutorial.sources.find(f=>f.name==='schema.sql').text.includes('CREATE TABLE IF NOT EXISTS items'));
 for(const path of ['docs','docs/mira-doc']){
  const response=await page.goto(origin+path);
  assert.equal(response.status(),200);
  assert.ok(page.url().endsWith(path+'/'),'directory alias must preserve relative asset base');
 }
 const finalBuild=await page.locator('meta[name="mira-doc-build"]').getAttribute('content');
 assert.ok(finalBuild);
 assert.equal(await page.evaluate(async version=>(await fetch('island-note.js?doc-build='+version)).status,finalBuild),200);
 assert.deepEqual(offlineRequests,[],'offline documentation must not reach network: '+JSON.stringify(offlineRequests));
 console.log('Blocked browser service worker update requests during offline phase: '+JSON.stringify(offlineWorkerUpdates));
 await assert.rejects(()=>page.goto(origin+'docs/not-in-manifest.html'));
 // A direct document visit must offer the same explicit update as Studio.
 offlinePhase=false;
 await context.setOffline(false);
 await page.goto(origin+'docs/mira-doc/examples.html');
 priorEdition=await page.locator('meta[name="mira-doc-build"]').getAttribute('content');
 nextEdition=true;
 await page.evaluate(async()=>{const reg=await navigator.serviceWorker.getRegistration();await reg.update();});
 const update=page.getByRole('button',{name:'Aggiorna documento'});
 await update.waitFor({timeout:60000});
 const draft=consoleExample().getByRole('textbox');
 await draft.fill('result = 123;');
 page.once('dialog',d=>d.dismiss());
 await update.click();
 assert.equal(await draft.inputValue(),'result = 123;');
 page.once('dialog',d=>d.accept());
 await update.click();
 await page.waitForFunction(version=>document.querySelector('meta[name="mira-doc-build"]')?.content===version,replacementEdition,{timeout:60000});
 await consoleExample().getByRole('textbox').waitFor();
 await normalizationExample().getByRole('textbox').waitFor();
 await context.close();
 console.log('Offline document cache and uncached-before-disconnect island activation verified');
}finally{
 if(browser)await browser.close();
 await new Promise(r=>server.close(r));
}
