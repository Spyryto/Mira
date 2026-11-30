import {chromium} from 'playwright';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import assert from 'node:assert/strict';
const base=resolve('dist/studio'),out=resolve('dist/studio-screenshots');
await mkdir(out,{recursive:true});
const mime={'.html':'text/html','.css':'text/css','.js':'text/javascript'};
const server=createServer(async(req,res)=>{
 try{const p=resolve(base,'.'+decodeURIComponent(new URL(req.url,'http://localhost').pathname));if(!p.startsWith(base+sep))throw Error('outside');const bytes=await readFile(p);res.writeHead(200,{'Content-Type':mime[extname(p)]||'text/plain'});res.end(bytes)}catch{res.writeHead(404);res.end()}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const browser=await chromium.launch();
try{
 for(const [name,width,height] of [['phone',390,844],['tablet',768,1024],['desktop',1440,900]]){
  const context=await browser.newContext({viewport:{width,height},isMobile:name==='phone',hasTouch:name!=='desktop',serviceWorkers:'block'});
  const page=await context.newPage(),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto('http://127.0.0.1:'+server.address().port+'/kit-lab.html');
  await page.locator('#kit-status').filter({hasText:'Pronto'}).waitFor();
  const field=page.locator('#kit-app').getByRole('textbox',{name:'Titolo della lezione'});
  await field.fill('Armonia e improvvisazione');
  await page.getByRole('button',{name:'Registra lezione',exact:true}).click();
  await page.locator('#kit-app').getByText('Armonia e improvvisazione',{exact:true}).waitFor();
  await page.locator('#kit-app').getByRole('switch').check();
  await field.fill('Accordi di settima');
  await page.getByRole('button',{name:'Registra lezione',exact:true}).click();
  await page.locator('#kit-app').getByText('Accordi di settima',{exact:true}).waitFor();
  await page.locator('#kit-app').getByRole('button',{name:'Ripristina',exact:true}).click();
  for(const theme of ['Lichene','Prisma','Notturno']){
   await page.locator('#kit-theme').selectOption(theme);
   await page.locator('#kit-theme').evaluate(n=>n.blur());
   await page.evaluate(()=>scrollTo(0,0));
   await page.screenshot({path:resolve(out,name+'-kit-'+theme.toLowerCase()+'.png'),fullPage:true});
   const geometry=await field.evaluate(n=>({width:innerWidth,scroll:document.documentElement.scrollWidth,height:n.getBoundingClientRect().height,rootWidth:document.querySelector('.mk-page').getBoundingClientRect().width}));
   assert.ok(geometry.scroll<=geometry.width,name+' horizontal overflow');
   assert.ok(geometry.height>=44,name+' field height');
   assert.ok(geometry.rootWidth<=840,name+' page width');
   await page.locator('#kit-show-widgets').click();
   await page.locator('#kit-show-widgets').evaluate(n=>n.blur());
   await page.evaluate(()=>scrollTo(0,0));
   await page.screenshot({path:resolve(out,name+'-widgets-'+theme.toLowerCase()+'.png'),fullPage:true});
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),name+' widgets horizontal overflow');
   await page.locator('#kit-show-app').click();
  }
  assert.deepEqual(errors,[]);
  console.log('Verified standalone UI kit and captured screenshots: '+name+' '+width+'px');
  await context.close();
 }
}finally{await browser.close();await new Promise(r=>server.close(r))}
