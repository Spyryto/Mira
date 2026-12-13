import {chromium} from 'playwright';
import {createServer} from 'node:http';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import assert from 'node:assert/strict';
const base=resolve('dist/studio/ui-compare'),out=resolve('dist/ui-comparison-report');
const captureScreenshots=process.env.MIRA_CAPTURE_SCREENSHOTS!=='false';
const measure=process.env.MIRA_MEASURE_UI_COMPARISON!=='false';
await mkdir(out,{recursive:true});
const mime={'.html':'text/html','.css':'text/css','.js':'text/javascript','.json':'application/json','.woff2':'font/woff2'};
const server=createServer(async(req,res)=>{try{const p=resolve(base,'.'+decodeURIComponent(new URL(req.url,'http://localhost').pathname));if(!p.startsWith(base+sep))throw Error('outside');const bytes=await readFile(p);res.writeHead(200,{'Content-Type':mime[extname(p)]||'application/octet-stream'});res.end(bytes)}catch{if(!res.headersSent)res.writeHead(404);res.end()}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const browser=await chromium.launch(),results=[];
try{
 for(const [name,width,height] of [['phone',390,844],['tablet',768,1024],['desktop',1440,900]]){
  for(const theme of ['pico','beer','bulma','cozy']){
   const context=await browser.newContext({viewport:{width,height},hasTouch:name!=='desktop',isMobile:name==='phone'});
   const page=await context.newPage(),errors=[];
   page.on('pageerror',e=>errors.push(e.message));
   await page.goto('http://127.0.0.1:'+server.address().port+'/index.html?theme='+theme);
   await page.locator('#status').filter({hasText:'Pronto'}).waitFor();
   const field=page.locator('#app').getByRole('textbox',{name:'Titolo della lezione'});
   await field.fill('Armonia');
   await page.locator('#app').getByRole('button',{name:'Registra lezione'}).click();
   await page.locator('#app').getByText('Armonia',{exact:true}).waitFor();
   await page.locator('#app').getByRole('combobox').selectOption('Pianoforte');
   await page.locator('#app .mira-ui-step-button').last().click();
   assert.equal(await page.locator('#app .mira-ui-step-value').textContent(),'46');
   await page.locator('#app').getByRole('switch').check({force:true});
   const metrics=measure?await page.evaluate(()=>window.measureComparison()):{theme};
   assert.equal(await field.inputValue(),'Armonia');
   if(captureScreenshots){await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:resolve(out,name+'-'+theme+'-app.png'),fullPage:true});}
   const geometry=await field.evaluate(n=>({height:n.getBoundingClientRect().height,overflow:document.documentElement.scrollWidth>innerWidth}));
   await page.locator('#show-widgets').click();
   await page.locator('#widgets').getByRole('textbox').fill('');
   assert.equal(await page.locator('#widgets').getByRole('button',{name:'Applica',exact:true}).isDisabled(),true);
   await page.locator('#widgets').getByRole('textbox').fill('Widget');
   await page.locator('#widgets').getByRole('button',{name:'Applica',exact:true}).click();
   await page.locator('#widgets').getByText('Widget',{exact:true}).waitFor();
   await page.locator('#open-dialog').click();await page.locator('#widgets dialog').waitFor({state:'visible'});
   await page.keyboard.press('Escape');await page.locator('#widgets dialog').waitFor({state:'detached'});
   if(captureScreenshots){await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:resolve(out,name+'-'+theme+'-widgets.png'),fullPage:true});}
   const widgetOverflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth);
   await page.locator('#show-app').click();assert.equal(await field.inputValue(),'Armonia');
   assert.deepEqual(errors,[]);
   results.push({viewport:name,width,...metrics,fieldHeight:geometry.height,overflow:geometry.overflow,widgetOverflow});
   await context.close();
  }
 }
}finally{await writeFile(resolve(out,'measurements.json'),JSON.stringify({status:measure?'measured':'not-measured',method:measure?'Five samples of 100 synchronous state updates plus forced layout. Raw times, no cross-device performance claim. CSS only size; package assets, renderer and adapter not included.':'Functional comparison only; timing and stress measurement are explicit opt-in.',results},null,2));await browser.close();await new Promise(r=>server.close(r))}
