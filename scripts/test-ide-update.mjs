import {chromium} from 'playwright';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import assert from 'node:assert/strict';
import {replaceEditorSource,expectEditorSource} from './studio-editor-input.mjs';

const base=resolve('dist/studio'), prefix='/Mira/';
const html=await readFile(resolve(base,'ide.html'),'utf8'),sw=await readFile(resolve(base,'sw.js'),'utf8');
const build=html.match(/name="mira-ide-build" content="([a-f0-9]{64})"/)?.[1];
assert.ok(build,'Expected a pinned IDE build');
const next=build[0]==='a'?'b'.repeat(64):'a'.repeat(64);
const nextSw=sw.replaceAll(build,next).replace(/(const CACHE = ')[^']+/, '$1mira-studio-ide-update-test');
const originalVersion=JSON.parse(await readFile(resolve(base,'reference.json'),'utf8')).version;
const nextVersion=originalVersion+'-update-test';
let edition='old',brokenRequests=0,broken=false;
const mime={'.html':'text/html','.css':'text/css','.js':'text/javascript','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.webmanifest':'application/manifest+json'};
const server=createServer(async(req,res)=>{
 try{
  const path=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
  if(!path.startsWith(prefix))throw Error('outside');
  let name=path.slice(prefix.length)||'index.html',bytes;
  if(edition==='new'){
   if(name==='ide.html')bytes=html.replaceAll(build,next);
   else if(name==='sw.js')bytes=nextSw;
   else if(name.startsWith('ide-build/'+build+'/'))throw Error('old edition removed from deployment');
   else if(name.startsWith('ide-build/'+next+'/')){
    if(broken&&name.endsWith('/compiler.js')){brokenRequests++;throw Error('compiler not published');}
    const original=name.replace(next,build);
    bytes=await readFile(resolve(base,original));
    if(name.endsWith('/compiler.js'))bytes=bytes.toString()+'\n;globalThis.MiraStudioCompiler.version='+JSON.stringify(nextVersion)+';\n';
   }
  }
  const file=resolve(base,name);
  if(!file.startsWith(base+sep))throw Error('outside');
  bytes??=await readFile(file);
  res.writeHead(200,{'Content-Type':mime[extname(name)]||'application/octet-stream','Cache-Control':'no-store'});
  res.end(bytes);
 }catch{res.writeHead(404);res.end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const url='http://127.0.0.1:'+server.address().port+prefix+'ide.html';
const key='mira-ide:workspace:v1',projectKey='mira-ide:project:v1:Protetto';
const snapshot=(source,active='App.mira')=>({format:1,active,files:[{path:'App.mira',source},{path:'Other.mira',source:'result = 7;'}]});
let browser;
try{
 browser=await chromium.launch();
 const context=await browser.newContext();
 const page=await context.newPage();
 await page.goto(url);
 await page.locator('#status').filter({hasText:'Verificato'}).waitFor();
 await page.waitForFunction(()=>navigator.serviceWorker.controller!==null,{},{timeout:60000});
 assert.equal(await page.locator('#version').textContent(),'Mira '+originalVersion);
 // Start with a multi-file workspace and keep a second, independent project.
 await page.evaluate(({key,projectKey,workspace,protectedWorkspace})=>{
  localStorage.setItem(key,JSON.stringify(workspace));
  localStorage.setItem(projectKey,JSON.stringify(protectedWorkspace));
 },{key,projectKey,workspace:snapshot('result = 31;'),protectedWorkspace:snapshot('result = 51;')});
 await page.reload();
 await page.locator('#status').filter({hasText:'Verificato'}).waitFor();
 await replaceEditorSource(page,'App.mira','result = 31;','result = 42;');
 await page.locator('#status').filter({hasText:'Verificato'}).waitFor();
 const saved=await page.evaluate(key=>localStorage.getItem(key),key);
 assert.deepEqual(Object.fromEntries(JSON.parse(saved).files.map(f=>[f.path,f.source])),{'App.mira':'result = 42;','Other.mira':'result = 7;'});

 const other=await context.newPage();
 await other.goto(url);
 await other.locator('#status').filter({hasText:'Verificato'}).waitFor();
 await other.locator('#browser-project').selectOption('Protetto');
 await other.locator('#status').filter({hasText:'Verificato'}).waitFor();
 const external=JSON.stringify(snapshot('result = 71;'));
 await page.evaluate(({projectKey,external})=>localStorage.setItem(projectKey,external),{projectKey,external});
 await replaceEditorSource(other,'App.mira','result = 51;','result = 99;');
 await other.locator('#save-state').filter({hasText:'altra scheda'}).waitFor();
 // A failed installation must not activate a partially downloaded edition.
 edition='new';broken=true;
 await page.evaluate(async()=>{
  const r=await navigator.serviceWorker.getRegistration();await r.update();
  const worker=r.installing;
  if(worker)await new Promise(resolve=>{
   const check=()=>{if(worker.state==='redundant'){worker.removeEventListener('statechange',check);resolve();}};
   worker.addEventListener('statechange',check);check();
  });
 });
 assert.ok(brokenRequests>0,'Expected rejected compiler download');
 assert.equal(await page.locator('#version').textContent(),'Mira '+originalVersion);
 assert.equal(await page.locator('meta[name="mira-ide-build"]').getAttribute('content'),build);
 // A browser online event triggers the real updater, no manual activation.
 broken=false;
 await page.evaluate(()=>window.dispatchEvent(new Event('online')));
 await page.waitForFunction(id=>document.querySelector('meta[name="mira-ide-build"]')?.content===id,next,{timeout:60000});
 await page.waitForFunction(version=>document.querySelector('#version')?.textContent==='Mira '+version,nextVersion,{timeout:60000});
 await expectEditorSource(page,'App.mira','result = 42;');
 assert.equal(await page.evaluate(key=>localStorage.getItem(key),key),saved);
 await other.locator('#ide-update-status').filter({hasText:'in attesa'}).waitFor();
 assert.equal(await other.locator('#version').textContent(),'Mira '+originalVersion);
 await expectEditorSource(other,'App.mira','result = 99;');
 assert.equal(await other.evaluate(key=>localStorage.getItem(key),projectKey),external);
 // A deferred old tab can still execute via its retained pinned assets.
 await other.getByRole('button',{name:'Esegui',exact:true}).click();
 await other.locator('#run-result').filter({hasText:'99'}).waitFor();
 const oldAsset=await other.evaluate(async id=>{
  const response=await fetch('./ide-build/'+id+'/compiler.js');
  return response.ok;
 },build);
 assert.equal(oldAsset,true);
 // Offline reload of the new edition must keep its exact compiler and source.
 await context.setOffline(true);
 await page.reload();
 await page.waitForFunction(version=>document.querySelector('#version')?.textContent==='Mira '+version,nextVersion,{timeout:60000});
 await expectEditorSource(page,'App.mira','result = 42;');
 await page.getByRole('button',{name:'Esegui',exact:true}).click();
 await page.locator('#run-result').filter({hasText:'42'}).waitFor();
 assert.equal(await page.evaluate(key=>localStorage.getItem(key),key),saved);
 assert.equal(await page.evaluate(key=>localStorage.getItem(key),projectKey),external);
 console.log('IDE: failed install, automatic activation, preserved workspace, conflict deferral and offline edition verified');
 await context.close();
}finally{
 if(browser)await browser.close();
 await new Promise(r=>server.close(r));
}
