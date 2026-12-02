// Real browser smoke checks and reviewable screenshots, not approved pixel baselines.
import {chromium} from 'playwright';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import assert from 'node:assert/strict';
const base=resolve('dist/studio'), out=resolve('dist/studio-screenshots');
const captureScreenshots=process.env.MIRA_CAPTURE_SCREENSHOTS!=='false';
await mkdir(out,{recursive:true});
const mime={'.html':'text/html','.css':'text/css','.js':'text/javascript','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.webmanifest':'application/manifest+json'};
const server=createServer(async(req,res)=>{
  try {
    const path=resolve(base,'.'+decodeURIComponent(new URL(req.url,'http://localhost').pathname.replace(/\/$/,'/index.html')));
    if(!path.startsWith(base+sep))throw Error('outside root');
    const data=await readFile(path);res.writeHead(200,{'Content-Type':mime[extname(path)]||'text/plain'});res.end(data);
  }catch{res.writeHead(404);res.end('Not found');}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const url='http://127.0.0.1:'+server.address().port+'/';
const browser=await chromium.launch();
const failures=[];
try{
 for(const [name,width,height] of [['small-phone',320,720],['phone',390,844],['tablet',768,1024],['desktop',1440,900],['tv',1920,1080]]){
  const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:1,serviceWorkers:'block'});
  try{
   await page.goto(url+'index.html');
   await page.locator('#source').waitFor();
   assert.equal(await page.locator('body').getAttribute('data-ui-status'),'provisional');
   assert.equal(await page.locator('body').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(83, 99, 135)');
   assert.equal(await page.locator('.workspace-heading').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(229, 231, 235)');
   assert.equal(await page.locator('#compile').evaluate(e=>getComputedStyle(e).borderRadius),'6px');
   if(captureScreenshots) await page.screenshot({path:resolve(out,name+'-editor.png'),fullPage:true});
   const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1);
   assert.equal(overflow,false,name+' home horizontal overflow');
   await page.locator('#tab-reference').click();
   await page.locator('.reference-search').waitFor();
   await page.locator('.reference-controls a',{hasText:'Esempi'}).click();
   await page.waitForURL('**/index.html#/guide/examples');
   await page.locator('.reference-controls a[aria-current="page"]',{hasText:'Esempi'}).waitFor();
   await page.locator('.reference-search').fill('gui');
   await page.waitForFunction(()=>document.querySelector('.reference-search')?.value==='gui'&&document.querySelector('.reference-example-card'));
   assert.equal(await page.locator('.reference-search').inputValue(),'gui');
   assert.ok(await page.locator('.reference-example-card').count()>0);
   assert.equal(await page.locator('.reference-example-card').first().locator('.reference-meta span').first().textContent(),'GUI',name+' semantic search ranking');
   await page.locator('.reference-search').scrollIntoViewIfNeeded();
   if(captureScreenshots) await page.screenshot({path:resolve(out,name+'-examples.png'),fullPage:false});
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,name+' guide horizontal overflow');
   if(name==='phone'){
     await page.locator('.reference-search').fill('');
     await page.locator('.reference-filter-panel summary').click();
     await page.getByLabel('Funzione chiamata (AST)').selectOption('fold:with:from:');
     assert.equal(await page.locator('.reference-example-card').count(),10,'fold call facet');
   }
   if(name==='phone'){
     await page.goto(url+'#/guide/quickstart');
     await page.getByRole('heading',{name:'Quickstart · Dal codice all’app'}).waitFor();
     await page.getByText('Apri lib/gui.mira',{exact:true}).click();
     assert.ok(await page.locator('#reference details').filter({has:page.getByText('Apri lib/gui.mira',{exact:true})}).locator('pre').textContent().then(t=>t.includes('column: items')));
     assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,'quickstart horizontal overflow');
     if(captureScreenshots) await page.screenshot({path:resolve(out,name+'-quickstart.png'),fullPage:false});
     page.once('dialog',d=>d.accept());
     await page.getByRole('button',{name:'Prova nell’editor'}).first().click();
     assert.match(await page.locator('#source').inputValue(),/hours = 3/);
     await page.locator('[data-target="js"]').click();
     await page.locator('#run').click();
     await page.waitForFunction(()=>document.querySelector('#runOutput')?.textContent.includes('150'));
     await page.locator('#tab-reference').click();
     await page.getByRole('heading',{name:'Quickstart · Dal codice all’app'}).waitFor();
     page.once('dialog',d=>d.accept());
     await page.getByRole('button',{name:'Prova nell’editor'}).last().click();
     assert.match(await page.locator('#source').inputValue(),/import "lib\/gui.mira"/);
     await page.locator('#previewUI').click();
     const preview=page.frameLocator('iframe.mira-ui-frame');
     await preview.getByText('Mira counter',{exact:true}).waitFor();
     await preview.getByRole('button',{name:'+1',exact:true}).click();
     await preview.getByText('1',{exact:true}).waitFor();
   }
   if(name==='small-phone'||name==='desktop'){
    const feedbackPage=name==='small-phone'?await browser.newPage({viewport:{width,height},deviceScaleFactor:1,hasTouch:true,serviceWorkers:'block'}):page;
    try{
    const feedbackErrors=[];
    feedbackPage.on('pageerror',error=>feedbackErrors.push(error.message));
    await feedbackPage.goto(url+'atelier-lab.html');
    const host=feedbackPage.locator('atelier-feedback');
    if(name==='small-phone'){
      await host.locator('#pick').tap();
      await feedbackPage.locator('#tab-inspector').tap();
    }else{
      await host.locator('#pick').click();
      await feedbackPage.locator('#tab-inspector').click();
    }
    await host.locator('#comment').fill('Test: controllo da rivedere');
    await host.getByRole('button',{name:'Salva commento'}).click();
    assert.equal(await feedbackPage.locator('#tab-gallery').getAttribute('aria-selected'),'true','annotation must not activate tab');
    await feedbackPage.reload();
    await host.locator('#archive').click();
    const exported=JSON.parse(await host.locator('#export').inputValue());
    assert.equal(exported.schema,'atelier-feedback/1');
    assert.equal(exported.comments.length,1);
    const record=exported.comments[0];
    assert.equal(record.comment,'Test: controllo da rivedere');
    assert.equal(record.element.selector,'#tab-inspector');
    assert.equal(record.viewport.width,width);
    assert.equal(record.viewport.height,height);
    if(captureScreenshots) await feedbackPage.screenshot({path:resolve(out,name+'-atelier-feedback.png')});
    await host.locator('#close').click();
    await host.locator('#pick').click();
    await feedbackPage.keyboard.press('Escape');
    assert.equal(await host.locator('#pick').getAttribute('aria-pressed'),'false');
    assert.equal(await feedbackPage.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
    // Geometry from iPhone review: test narrow portrait and short landscape.
    for(const viewport of [{width:375,height:626},{width:724,height:315},{width:1440,height:900}]){
      await feedbackPage.setViewportSize(viewport);
      await feedbackPage.locator('#tab-gallery').click();
      const geometry=await feedbackPage.evaluate(()=>{
        const rect=id=>document.getElementById(id).getBoundingClientRect();
        const field=id=>document.getElementById(id).closest('.field').getBoundingClientRect();
        const select=rect('select-sample'),text=rect('text-sample'),date=rect('date-sample'),time=rect('time-sample');
        return {heightOK:Math.abs(select.height-text.height)<=1&&Math.abs(date.height-text.height)<=1&&Math.abs(time.height-text.height)<=1,
          contained:date.right<=field('date-sample').right+1&&time.right<=field('time-sample').right+1,
          nonOverlap:time.left>=date.right||time.top>=date.bottom,
          overflow:document.documentElement.scrollWidth>innerWidth+1};
      });
      assert.deepEqual(geometry,{heightOK:true,contained:true,nonOverlap:true,overflow:false});
      assert.deepEqual(await feedbackPage.locator('#density option').evaluateAll(options=>options.map(o=>o.value)),['normal','compact']);
      const measure=()=>feedbackPage.locator('#text-sample').evaluate(el=>el.getBoundingClientRect().height);
      const standardHeight=await measure();
      await feedbackPage.locator('#density').selectOption('compact');
      assert.equal(await measure(),30);
      assert.ok(standardHeight>30);
      await feedbackPage.locator('#density').selectOption('normal');
      assert.equal(await measure(),standardHeight);
      await feedbackPage.locator('#combo-sample').fill('Viola');
      assert.equal(await feedbackPage.locator('#combo-sample').inputValue(),'Viola');
      await feedbackPage.locator('#combo-options').selectOption('Verde');
      assert.equal(await feedbackPage.locator('#combo-sample').inputValue(),'Verde');
      await feedbackPage.locator('#combo-options').selectOption('Blu');
      assert.equal(await feedbackPage.locator('#combo-sample').inputValue(),'Blu');
      const flatIcons=feedbackPage.locator('.demo-flat-toolbar .btn.icon');
      assert.equal(await flatIcons.count(),2);
      assert.equal(await flatIcons.first().evaluate(el=>{const b=el.getBoundingClientRect();return Math.abs(b.width-b.height)<=1;}),true);
      assert.equal(await feedbackPage.locator('.demo-flat-toolbar .btn:has(svg):not(.icon)').count(),1);
      const flatLayout=await feedbackPage.locator('.flat-toolbar').last().evaluate(bar=>{
        const buttons=[...bar.querySelectorAll('button')],r=buttons.map(b=>b.getBoundingClientRect()),css=getComputedStyle(bar);
        return {gap:css.gap,padding:css.padding,adjacent:r.every((b,i)=>!i||Math.abs(b.left-r[i-1].right)<1||b.top>r[i-1].top),margin:getComputedStyle(buttons[0]).margin};
      });
      assert.deepEqual(flatLayout,{gap:'0px',padding:'0px',adjacent:true,margin:'0px'});


      const sortButtons=feedbackPage.locator('[data-sortable] .sort-head');
      const sortHeaders=feedbackPage.locator('[data-sortable] th');
      const channelNames=()=>feedbackPage.locator('[data-sortable] tbody tr td:first-child').allTextContents();
      await sortButtons.nth(3).click();
      assert.deepEqual(await channelNames(),['Canale 02','Canale 01','Canale 03'],viewport.width+' numeric ascending');
      assert.equal(await sortHeaders.nth(3).getAttribute('aria-sort'),'ascending');
      await sortButtons.nth(3).click();
      assert.deepEqual(await channelNames(),['Canale 01','Canale 02','Canale 03'],viewport.width+' numeric descending');
      assert.equal(await sortHeaders.nth(3).getAttribute('aria-sort'),'descending');
      await sortButtons.first().click();
      assert.equal(await sortHeaders.nth(3).getAttribute('aria-sort'),'none');
      assert.equal(await sortHeaders.first().getAttribute('aria-sort'),'ascending');
      assert.deepEqual(await channelNames(),['Canale 01','Canale 02','Canale 03']);
      await feedbackPage.locator('#file-sample').setInputFiles({name:'demo.txt',mimeType:'text/plain',buffer:Buffer.from('test')});
      assert.equal(await feedbackPage.locator('#file-name').textContent(),'demo.txt');
      await feedbackPage.locator('#tab-cms').click();
      if(viewport.width===724)assert.equal(await feedbackPage.evaluate(()=>{const a=document.querySelector('#cms .cms-layout').children;return a[1].getBoundingClientRect().top>=a[0].getBoundingClientRect().bottom;}),true);
      await feedbackPage.locator('#cms-title').focus();
      assert.equal(await feedbackPage.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
      await feedbackPage.locator('#tab-form').click();
      assert.equal(await feedbackPage.evaluate(()=>{const el=document.querySelector('#start-date');return el.getBoundingClientRect().right<=el.closest('.field').getBoundingClientRect().right+1;}),true);
      await feedbackPage.locator('#tab-inspector').click();
      await feedbackPage.locator('#scene-nodes .node').last().click();
      assert.equal(await feedbackPage.locator('#scene-nodes .node').last().getAttribute('aria-current'),'true');
      assert.equal(await feedbackPage.locator('#inspector .fold summary').first().evaluate(el=>getComputedStyle(el).fontSize),'14px');
      assert.deepEqual(await feedbackPage.locator('#inspector .fold summary').first().evaluate(el=>{const css=getComputedStyle(el);return [css.display,css.alignItems,css.paddingTop,css.paddingBottom];}),['flex','center','0px','0px']);
      if(captureScreenshots) await feedbackPage.screenshot({path:resolve(out,name+'-atelier-'+viewport.width+'.png'),fullPage:true});
    }
    // Desktop feedback: compare computed surfaces, switch states and unchanged geometry.
    await feedbackPage.setViewportSize({width:1152,height:1299});
    await feedbackPage.locator('#tab-inspector').click();
    const themeSelect=feedbackPage.locator('#theme');
    const sw=feedbackPage.locator('#prop-visible');
    await feedbackPage.locator('#inspector .fold').first().evaluate(el=>el.open=true);
    const palette=()=>feedbackPage.evaluate(()=>{
      const css=(el,property,pseudo)=>getComputedStyle(el,pseudo).getPropertyValue(property);
      const q=s=>document.querySelector(s),field=q('#prop-name'),toggle=q('#prop-visible'),panel=field.closest('.panel');
      const box=field.getBoundingClientRect();
      return {panel:css(panel,'background-color'),header:css(panel.querySelector('.panel-head'),'background-color'),field:css(field,'background-color'),border:css(field,'border-top-color'),switchTrack:css(toggle,'background-color'),thumb:css(toggle,'background-color','::before'),height:box.height,width:box.width};
    });
    const rgb=s=>s.match(/\d+/g).slice(0,3).map(Number);
    const lum=s=>rgb(s).map(x=>{x/=255;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4;}).reduce((a,x,i)=>a+x*[.2126,.7152,.0722][i],0);
    const contrast=(a,b)=>(Math.max(lum(a),lum(b))+.05)/(Math.min(lum(a),lum(b))+.05);
    await themeSelect.selectOption('light');
    const light=await palette();
    assert.equal(light.header,'rgb(179, 197, 211)');
    assert.ok(contrast(light.panel,light.header)>1.65,'light header distinction');
    const workspace=await feedbackPage.evaluate(()=>[getComputedStyle(document.body).backgroundColor,getComputedStyle(document.querySelector('.section-title')).color]);
    assert.ok(contrast(...workspace)>=4.5,'workspace title readability');
    if(captureScreenshots) await feedbackPage.screenshot({path:resolve(out,name+'-atelier-blue-light.png'),fullPage:true});
    await themeSelect.selectOption('dark');
    await sw.uncheck();
    const darkOff=await palette();
    await sw.check();
    const darkOn=await palette();
    assert.equal(darkOff.header,'rgb(28, 38, 49)','preserve dark header');
    assert.equal(darkOff.field,darkOff.panel);
    assert.ok(lum(darkOff.switchTrack)<lum('rgb(175, 192, 208)'));
    assert.ok(lum(darkOn.switchTrack)<lum('rgb(130, 216, 184)'));
    assert.ok(contrast(darkOff.thumb,darkOff.switchTrack)>=3);
    assert.ok(contrast(darkOn.thumb,darkOn.switchTrack)>=3);
    assert.notEqual(darkOn.switchTrack,darkOff.switchTrack);
    if(captureScreenshots) await feedbackPage.screenshot({path:resolve(out,name+'-atelier-dark.png'),fullPage:true});
    await themeSelect.selectOption('dark-inset');
    const inset=await palette();
    assert.ok(lum(inset.field)<lum(inset.panel));
    assert.ok(lum(inset.border)<lum(darkOff.border));
    assert.equal(inset.switchTrack,darkOn.switchTrack);
    assert.deepEqual([inset.width,inset.height],[darkOn.width,darkOn.height]);
    if(captureScreenshots) await feedbackPage.screenshot({path:resolve(out,name+'-atelier-dark-inset.png'),fullPage:true});
    await themeSelect.selectOption('light');
    await feedbackPage.setViewportSize({width,height});
    assert.deepEqual(feedbackErrors,[],'Atelier uncaught JavaScript errors');
    }finally{if(feedbackPage!==page)await feedbackPage.close();}
   }
   await page.goto(url+'theme-native-lab.html');
   await page.locator('#theme-preview .mira-ui-button').first().waitFor();
   if(captureScreenshots) await page.screenshot({path:resolve(out,name+'-widgets.png'),fullPage:true});
   if(name==='phone'||name==='desktop'){
    for(const route of ['type-lab','grammar-lab','host-module-lab','module-explorer','projection-lab','lesson-import','persistent-ledger','effects-demo','gui-benchmark','theme-lab','laboratory','design-notes']){
     await page.goto(url+route+'.html');
     if(captureScreenshots) await page.screenshot({path:resolve(out,name+'-'+route+'.png'),fullPage:false});
     if(['type-lab','grammar-lab','module-explorer','host-module-lab'].includes(route))assert.ok((await page.locator('textarea#source').boundingBox()).height>=180,name+' '+route+' editor too short');
     if(route==='gui-benchmark'){
      const presentation=await page.evaluate(()=>{
       const b=document.body.getBoundingClientRect();
       return {centered:Math.abs(b.left-(innerWidth-b.right))<=2,body:getComputedStyle(document.body).backgroundColor,root:getComputedStyle(document.documentElement).backgroundColor};
      });
      assert.deepEqual(presentation,{centered:true,body:'rgb(229, 231, 235)',root:'rgb(229, 231, 235)'},name+' benchmark centered and neutral');
     }
    }
   }
  }catch(error){failures.push(name+': '+error.message);}finally{await page.close();}
 }
 // Exercise the common feedback archive independently of application state.
 for(const mobile of [false,true]){
  const context=await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1440,height:900},hasTouch:mobile,serviceWorkers:'allow'});
  const page=await context.newPage();
  try{
   await page.goto(url+'guide.html#/guide');
   const host=page.locator('atelier-feedback');
   await host.locator('#pick').waitFor();
   if(mobile)await host.locator('#pick').tap();
   else await page.keyboard.press('Control+Shift+Period');
   assert.equal(await host.locator('#pick').getAttribute('aria-pressed'),'true');
   const link=page.getByRole('navigation',{name:'Aree di Studio'}).getByRole('link',{name:'Laboratori'});
   if(mobile)await link.tap();else await link.click();
   assert.match(page.url(),/guide\.html/,'annotation must not navigate');
   await host.locator('#comment').fill('Studio visual feedback');
   await host.getByRole('button',{name:'Salva commento'}).click();
   await page.goto(url+'labs.html');
   await host.locator('#archive').click();
   const data=JSON.parse(await host.locator('#export').inputValue());
   assert.equal(data.schema,'mira-studio-feedback/1');
   assert.equal(data.comments.length,1);
   const record=data.comments[0];
   assert.equal(record.comment,'Studio visual feedback');
   assert.match(record.page,/guide\.html$/);
   assert.equal(record.route,'#/guide');
   assert.equal(record.element.label,'Laboratori');
   assert.ok(record.version&&record.build);
   assert.equal(record.viewport.width,mobile?390:1440);
   await host.locator('#close').click();
   await page.waitForFunction(()=>navigator.serviceWorker.controller!==null);
   assert.ok(await page.evaluate(async()=>!!(await caches.match(document.querySelector('script[data-feedback-scope]').src))));
   await context.setOffline(true);
   await page.reload();
   await host.locator('#archive').click();
   assert.equal(JSON.parse(await host.locator('#export').inputValue()).comments[0].id,record.id);
   await host.locator('#close').click();
   await context.setOffline(false);
   // IDE may not be present in a compiler-only Studio build.
   if((await page.request.get(url+'ide.html')).ok()){
     await page.goto(url+'ide.html');
     await host.locator('#archive').click();
     assert.equal(JSON.parse(await host.locator('#export').inputValue()).comments[0].id,record.id);
   }
  }catch(error){failures.push('Studio feedback '+(mobile?'mobile':'desktop')+': '+error.message);}
  finally{await context.close();}
 }
}finally{await browser.close();await new Promise(r=>server.close(r));}
assert.deepEqual(failures,[]);
