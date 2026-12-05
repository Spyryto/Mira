import {chromium} from 'playwright';
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {resolve,extname,sep} from 'node:path';
import assert from 'node:assert/strict';

const root=resolve('dist/studio');
const prefix='/Mira/';
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};
let networkRequests=0, nextEdition=false, priorEdition='';
const replacementEdition='doc-update-test';
const server=createServer((req,res)=>{
 networkRequests++;
 try{
  const path=new URL(req.url,'http://localhost').pathname;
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
 for(const path of ['docs/index.html','docs/mira-doc/index.html','docs/mira-doc/island-checkpoint.js','docs/mira-doc/island-note.js','docs/mira-doc/island-benchmark.json','docs/evolution/data.json','ui-host.js','persistent-state.js','typed-data.js'])assert.ok(cacheInfo.assets.includes(prefix+path),path);
 await context.setOffline(true);
 const before=networkRequests;
 await page.goto(origin+'docs/mira-doc/cookbook.html');
 await page.getByRole('link',{name:'Calcolare compensi e saldo da incassare'}).click();
 const brick=page.locator('#mira-doc-bricks [data-doc-example]').last();
 await brick.getByRole('button',{name:'Esegui'}).click();
 await brick.locator('[data-example-output]').filter({hasText:/^150$/}).waitFor();
 const feedback=page.locator('atelier-feedback');
 await feedback.getByRole('button',{name:'✎ Feedback'}).click();
 await page.locator('#mira-doc-problem p').first().click();
 await feedback.getByRole('textbox',{name:'Commento',exact:true}).fill('Nota offline');
 await feedback.getByRole('button',{name:'Salva commento'}).click();
 const recipe=page.locator('#mira-doc-solution [data-doc-example="console"]');
 await recipe.getByRole('button',{name:'Esegui'}).click();
 await recipe.locator('[data-example-output]').filter({hasText:/"outstanding": 90/}).waitFor();
 await page.goto(origin+'docs/mira-doc/learn.html');
 await page.getByRole('link',{name:'1. Primi passi con Mira'}).click();
 await feedback.getByRole('button',{name:'Archivio commenti'}).click();
 const comments=JSON.parse(await feedback.getByRole('textbox',{name:'JSON da condividere'}).inputValue());
 assert.equal(comments.comments[0].comment,'Nota offline');
 await feedback.getByRole('button',{name:'Chiudi',exact:true}).click();
 const lessonExample=page.locator('[data-doc-example="console"]').first();
 await lessonExample.getByRole('button',{name:'Esegui'}).click();
 await lessonExample.locator('[data-example-output]').filter({hasText:'60'}).waitFor();
 await page.goto(origin+'docs/mira-doc/examples.html');
 const example=page.locator('[data-doc-example="console"]');
 await example.getByRole('textbox').fill('result = 21 * 2;');
 await example.getByRole('button',{name:'Esegui'}).click();
 await example.locator('[data-example-output]').filter({hasText:'42'}).waitFor();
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
 const report=await page.evaluate(async()=>await (await fetch('island-benchmark.json')).json());
 assert.equal(report.schemaVersion,1);
 assert.ok(report.status==='not-measured'||report.metrics.mountedNodes>0);
 const stale=await page.evaluate(async()=>await (await fetch('island-note.js?doc-build=wrong-revision')).status);
 assert.equal(stale,409);
 for(const [path,heading] of [['docs/evolution/','Atlante'],['docs/journeys/','Percorsi'],['docs/usage/','Utilizzi reali del codice'],['docs/knowledge/','Knowledge'],['docs/index.html','Documentazione'],['docs/mira-doc/index.html','Mira Doc']]){
  const response=await page.goto(origin+path);
  assert.equal(response.status(),200,path);
  const actual=await page.locator('h1').textContent();
  assert.ok(actual.toLowerCase().includes(heading.toLowerCase()),path+': '+actual);
 }
 for(const path of ['docs','docs/mira-doc']){
  const response=await page.goto(origin+path);
  assert.equal(response.status(),200);
  assert.ok(page.url().endsWith(path+'/'),'directory alias must preserve relative asset base');
 }
 const finalBuild=await page.locator('meta[name="mira-doc-build"]').getAttribute('content');
 assert.ok(finalBuild);
 assert.equal(await page.evaluate(async version=>(await fetch('island-note.js?doc-build='+version)).status,finalBuild),200);
 assert.equal(networkRequests,before,'offline documentation must not reach network');
 await assert.rejects(()=>page.goto(origin+'docs/not-in-manifest.html'));
 // A direct document visit must offer the same explicit update as Studio.
 await context.setOffline(false);
 await page.goto(origin+'docs/mira-doc/examples.html');
 priorEdition=await page.locator('meta[name="mira-doc-build"]').getAttribute('content');
 nextEdition=true;
 await page.evaluate(async()=>{const reg=await navigator.serviceWorker.getRegistration();await reg.update();});
 const update=page.getByRole('button',{name:'Aggiorna documento'});
 await update.waitFor({timeout:60000});
 const draft=page.locator('[data-doc-example="console"] textarea');
 await draft.fill('result = 123;');
 page.once('dialog',d=>d.dismiss());
 await update.click();
 assert.equal(await draft.inputValue(),'result = 123;');
 page.once('dialog',d=>d.accept());
 await update.click();
 await page.waitForFunction(version=>document.querySelector('meta[name="mira-doc-build"]')?.content===version,replacementEdition,{timeout:60000});
 await page.locator('[data-doc-example="console"] textarea').waitFor();
 await context.close();
 console.log('Offline document cache and uncached-before-disconnect island activation verified');
}finally{
 if(browser)await browser.close();
 await new Promise(r=>server.close(r));
}
