import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createServer} from 'node:http';
import {resolve,extname,join} from 'node:path';
const root=resolve('dist/studio');

// Geometry is a contract, not just a screenshot: every version and branch
// uses the very same text column, on mobile, desktop and with JS disabled.
async function assertTreeColumn(page){
 const layout=await page.locator('.tree-version:visible,.tree-branch:visible').evaluateAll(nodes=>nodes.map(n=>{const box=n.getBoundingClientRect(),row=n.closest('.tree-row'),r=row.getBoundingClientRect();return {left:box.left,right:box.right,gutter:box.left-r.left,main:parseFloat(getComputedStyle(row).getPropertyValue('--tree-main')),side:parseFloat(getComputedStyle(row).getPropertyValue('--tree-side'))}}));
 assert.ok(layout.length>0);
 const first=layout[0];
 for(const item of layout){
  assert.ok(Math.abs(item.left-first.left)<=1&&Math.abs(item.right-first.right)<=1,'text column mismatch '+JSON.stringify(item));
  assert.ok(item.gutter>=30&&item.gutter<=64&&item.side<item.main&&item.main<item.gutter,'graph must stay in the left gutter '+JSON.stringify(item));
 }
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'tree must not overflow viewport');
}

const data=JSON.parse(readFileSync(join(root,'docs/evolution/data.json'),'utf8'));
assert.equal(data.ere.length,9);assert.equal(data.roadmap.length,21);assert.equal(data.alternative.length,11);
const versions=data.ere.flatMap(e=>e.versioni);assert.equal(new Set(versions.map(v=>v.versione)).size,versions.length);assert.ok(versions.some(v=>v.versione==='0.108'));assert.ok(data.ecosistema.length>=12);
const evidence=JSON.parse(readFileSync(join(root,'docs/evolution/evidence.json'),'utf8'));
assert.equal(evidence.pullRequest.length,203);
assert.equal(data.pullRequestEsaminate,evidence.pullRequest.length);
assert.deepEqual(evidence.pullRequest.slice(176).map(p=>p.numero),Array.from({length:27},(_,i)=>177+i));
assert.ok(evidence.pullRequest.slice(176).every(p=>p.collocazione==='ecosistema-post-0.108'));
assert.equal(evidence.pullRequest.find(p=>p.numero===203).stato,'aperta');
const notebook=readFileSync(join(root,'design-notes.html'),'utf8');
for(const marker of ['id="notebook-0"','Dal Knowledge Graph alle astrazioni statiche','KG-01','TYPE-12','Core Library','Mira Knowledge Graph','Annotazioni esplicite delle viste GUI'])assert.ok(notebook.includes(marker),marker);
const graph=JSON.parse(readFileSync(join(root,'docs/evolution/tree.json'),'utf8'));
assert.equal(graph.nodi.filter(n=>n.tipo==='versione').length,versions.length);
assert.deepEqual(graph.nodi.filter(n=>n.tipo==='versione').map(n=>n.versione),versions.map(v=>v.versione));
assert.equal(graph.archi.length,graph.nodi.length-1);assert.equal(new Set(graph.nodi.map(n=>n.id)).size,graph.nodi.length);
assert.equal(graph.nodi.filter(n=>n.tipoNodo==='diramazione').length,data.albero.rami.length);
assert.ok(graph.nodi.some(n=>n.versioneIpotizzata==='0.109'&&n.stato==='non-integrato'));
assert.ok(graph.nodi.some(n=>n.versioneIpotizzata==='0.93'&&n.tipo==='piano-numerato'));
assert.ok(graph.nodi.some(n=>n.versioneIpotizzata==='0.94'&&n.stato==='riprogrammata'));
const safety=graph.nodi.find(n=>n.id==='ramo-r21');
assert.equal(safety.stato,'pianificata');assert.equal(safety.versioneIpotizzata,null);assert.equal(safety.destinazione,'r21');
assert.equal(safety.ancoraggio,'indicativo');
assert.match(data.roadmap.find(r=>r.id==='r21').daCompletare,/MOD-SAFE-01/);
assert.ok(graph.archi.some(a=>a.da==='v-0.108'&&a.a==='ramo-r21'&&a.tipo==='diramazione'));
const allQuestions=new Set(graph.nodi.flatMap(n=>n.questioni.map(q=>q.id)));
assert.ok(evidence.questioni.every(q=>allQuestions.has(q.id)), 'all historical questions must be discoverable');
assert.ok(graph.nodi.find(n=>n.id==='ramo-funzioni').questioni.some(q=>q.id==='SYN-05'));
assert.ok(graph.nodi.find(n=>n.id==='v-0.2').pullRequest.some(p=>p.numero===4));
assert.ok(graph.nodi.find(n=>n.id==='ramo-pr-152').pullRequest.some(p=>p.numero===152&&p.stato==='aperta'));
const journeys=JSON.parse(readFileSync(join(root,'docs/journeys/data.json'),'utf8'));
const jr=journeys.righe.filter(r=>r.tipo==='pr');
assert.deepEqual(jr.map(r=>r.pr.numero),evidence.pullRequest.map(p=>p.numero));
assert.ok(journeys.righe.filter(r=>r.tipo==='proposta').every(r=>r.data===null));
const order=id=>journeys.righe.findIndex(r=>r.id===id);
assert.ok(order('pr-134')<order('idea-plan093')&&order('idea-plan093')<order('idea-plan094')&&order('idea-plan094')<order('pr-135'));
assert.ok(journeys.righe.find(r=>r.id==='idea-plan094').realizzatoPiuTardi.some(p=>p.numero===173));
assert.ok(journeys.righe.find(r=>r.id==='idea-currying').questioni.some(q=>q.id==='SYN-05'));
const allJourneyQuestions=new Set([...journeys.righe.flatMap(r=>r.questioni??[]),...journeys.registroNonCollocato].map(q=>q.id));
assert.equal(allJourneyQuestions.size,evidence.questioni.length);
assert.equal(journeys.righe.find(r=>r.id==='idea-knowledge-full-history').data,null);
assert.equal(journeys.righe.find(r=>r.id==='idea-type-user-predicates').data,null);
assert.equal(journeys.righe.find(r=>r.id==='pr-203').stato,'tentativo');
const server=createServer((req,res)=>{try{let path=new URL(req.url,'http://localhost').pathname.replace(/^\/Mira\//,'');if(!path||path.endsWith('/'))path+='index.html';const file=resolve(root,path);if(!file.startsWith(root+'/')&&!file.startsWith(root+'\\'))throw Error('path');res.setHeader('Content-Type',({'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.json':'application/json'})[extname(file)]||'application/octet-stream');res.end(readFileSync(file))}catch{res.statusCode=404;res.end('not found')}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser;
try{browser=await chromium.launch({headless:true});const page=await browser.newPage({viewport:{width:375,height:812},serviceWorkers:'block'});const origin='http://127.0.0.1:'+server.address().port+'/Mira/docs/';await page.goto(origin);await page.getByRole('link',{name:'Atlante dell’evoluzione'}).click();assert.ok(page.url().endsWith('/docs/evolution/'));assert.equal(await page.locator('[data-roadmap]').count(),data.roadmap.length);assert.equal(await page.locator('tr[id^="v-"]').count(),versions.length);assert.equal(await page.locator('[data-tree-version]').count(),versions.length);assert.equal(await page.locator('[data-tree-status]').count(),data.albero.rami.length);await assertTreeColumn(page);await page.setViewportSize({width:1440,height:900});await assertTreeColumn(page);await page.setViewportSize({width:375,height:812});await page.getByRole('button',{name:'Solo punti di diramazione'}).click();assert.ok(await page.locator('[data-tree-version]:visible').count()<versions.length);await page.locator('#tree-status').selectOption('alternative');assert.equal(await page.locator('[data-tree-status]:visible').count(),8);await assertTreeColumn(page);await page.locator('#tree-status').selectOption('tutti');await page.getByRole('button',{name:'Tutte le versioni'}).click();assert.equal(await page.locator('[data-tree-version]:visible').count(),versions.length);await page.locator('[id="nodo-v-0.2"] > summary').click();assert.ok(await page.locator('[id="nodo-v-0.2"] .tree-pr a').first().isVisible());await page.locator('#ramo-funzioni > summary').click();await page.locator('#ramo-funzioni .tree-question summary').filter({hasText:'SYN-05'}).click();assert.ok(await page.locator('#ramo-funzioni .tree-question[open]').innerText().then(s=>s.includes('Currying/partial application')));await page.locator('#ramo-r1 > summary').click();await page.locator('#ramo-r1 > p > a').filter({hasText:'Approfondisci'}).click();await page.waitForFunction(id=>location.hash==='#'+id&&document.getElementById(id)?.open&&!document.getElementById(id).hidden,'r1');await page.getByRole('button',{name:'Rinviate',exact:true}).click();assert.equal(await page.locator('[data-roadmap]:visible').count(),data.roadmap.filter(r=>r.stato==='rinviata').length);await page.getByRole('button',{name:'Tutte',exact:true}).click();await page.locator('#cerca-roadmap').fill('Go');await page.locator('#r14 summary').click();assert.ok(await page.locator('#r14').evaluate(e=>e.open));await page.goto(origin+'evolution/#ramo-r21');await page.waitForFunction(()=>document.getElementById('ramo-r21').open);await page.locator('#ramo-r21 > p > a').filter({hasText:'Approfondisci'}).click();await page.waitForFunction(id=>location.hash==='#'+id&&document.getElementById(id)?.open&&!document.getElementById(id).hidden,'r21');assert.match(await page.locator('#r21').innerText(),/MOD-SAFE-01/);await page.goto(origin+'evolution/#r1');await page.waitForFunction(()=>document.getElementById('r1').open);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));assert.deepEqual(await (await page.request.get(origin+'evolution/data.json')).json(),data);const nojs=await browser.newContext({serviceWorkers:'block',javaScriptEnabled:false,viewport:{width:375,height:812}});const staticPage=await nojs.newPage();await staticPage.goto(origin+'evolution/');assert.equal(await staticPage.locator('[data-roadmap]').count(),data.roadmap.length);assert.equal(await staticPage.locator('[data-tree-version]:visible').count(),versions.length);assert.equal(await staticPage.locator('[data-tree-status]:visible').count(),data.albero.rami.length);await staticPage.setViewportSize({width:375,height:812});await assertTreeColumn(staticPage);await staticPage.locator('#ramo-funzioni > summary').click();assert.ok(await staticPage.locator('#ramo-funzioni .tree-question summary').filter({hasText:'SYN-05'}).isVisible());await staticPage.locator('#r1 summary').click();assert.ok(await staticPage.locator('#r1').getAttribute('open')!==null);await staticPage.goto(origin+'journeys/');await staticPage.locator('#idea-plan093 > summary').click();assert.ok(await staticPage.locator('#idea-plan093 .journey-question').first().isVisible());await nojs.close();await page.goto(origin);await page.getByRole('link',{name:'Percorsi di sviluppo',exact:true}).click();assert.ok(page.url().endsWith('/journeys/'));assert.equal(await page.locator('.journey-row').count(),journeys.righe.length);await page.locator('#idea-currying > summary').click();await page.locator('#idea-currying .journey-question > summary').filter({hasText:'SYN-05'}).click();assert.ok(await page.locator('#idea-currying .journey-question[open]').isVisible());assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.goto(origin+'journeys/#idea-plan094');await page.waitForFunction(()=>document.getElementById('idea-plan094').open);assert.ok(await page.locator('#idea-plan094 a[href="#pr-173"]').isVisible());await page.locator('#idea-plan094 a[href="#pr-173"]').click();await page.waitForFunction(()=>document.getElementById('pr-173').open);assert.deepEqual(await (await page.request.get(origin+'journeys/data.json')).json(),journeys);await page.goto(origin+'usage/');const usage=JSON.parse(readFileSync(join(root,'docs/usage/data.json'),'utf8'));const groups=page.locator('.usage-group');assert.equal(await groups.count(),new Set(usage.occurrences.map(x=>x.symbolId)).size);const indexGroup=page.locator('[data-symbol="native:index:by:"]');await indexGroup.locator('summary').click();assert.ok(await indexGroup.locator('.usage-line.focus').filter({hasText:'index: (g ~ edges), by: (edge source: _);'}).isVisible());assert.equal(await indexGroup.locator('.usage-occurrence').count(),usage.occurrences.filter(x=>x.symbolId==='native:index:by:').length);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));const plain=await browser.newContext({serviceWorkers:'block',javaScriptEnabled:false});const plainPage=await plain.newPage({viewport:{width:375,height:812}});await plainPage.goto(origin+'usage/');await plainPage.locator('[data-symbol="native:index:by:"] summary').click();assert.ok(await plainPage.locator('[data-symbol="native:index:by:"] .usage-line.focus').filter({hasText:'index: (g ~ edges), by: (edge source: _);'}).isVisible());await plain.close();await page.goto(origin+'usage/#'+encodeURIComponent('usage-native:index:by:'));await page.waitForFunction(()=>document.getElementById('usage-native:index:by:').closest('details').open);assert.ok(await page.locator('[data-symbol="native:index:by:"] .usage-line.focus').filter({hasText:'index: (g ~ edges), by: (edge source: _);'}).isVisible());const studioResponse=await page.goto(origin+'../#/feature/native-sequences');assert.equal(studioResponse.status(),200,'Studio root must serve index.html');const featureLink=page.locator('a[href="./docs/usage/#'+encodeURIComponent('usage-native:index:by:')+'"]');await featureLink.waitFor();await featureLink.click();await page.waitForFunction(()=>document.getElementById('usage-native:index:by:')?.closest('details').open);assert.ok(await page.locator('[data-symbol="native:index:by:"] .usage-line.focus').filter({hasText:'index: (g ~ edges), by: (edge source: _);'}).isVisible());await page.goto(origin+'knowledge/');const kg=JSON.parse(readFileSync(join(root,'docs/knowledge/graph.json'),'utf8'));assert.equal(await page.locator('.kg-node').count(),kg.graph.nodes.length);const anchor=id=>'node-'+Buffer.from(id,'utf8').toString('base64url');const featureId=anchor('feature:native-sequences'),symbolId=anchor('symbol:native:index:by:');await page.goto(origin+'knowledge/#'+featureId);const featureNode=page.locator('#'+featureId);await featureNode.locator('a[href="#'+symbolId+'"]').click();await page.waitForFunction(id=>document.getElementById(id)?.closest('details').open,symbolId);assert.ok(await page.locator('#'+symbolId+' a[href*="../usage/"]').isVisible());assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.locator('#'+symbolId+' a[href*="../usage/"]').click();await page.waitForFunction(()=>document.getElementById('usage-native:index:by:')?.closest('details').open);
await page.goto(origin);
let docBundleRequests=0,noteRequests=0;
page.on('request',req=>{
 const path=new URL(req.url()).pathname;
 if(path.endsWith('/island-checkpoint.js'))docBundleRequests++;
 if(path.endsWith('/island-note.js'))noteRequests++;
});
await page.locator('a[href="mira-doc/"]').click();
await page.locator('h1').filter({hasText:'Mira Doc'}).waitFor();
await page.waitForLoadState('load');
assert.equal(docBundleRequests,0,'Below-fold islands must not fetch their program on page load');
assert.equal(noteRequests,0);
assert.equal(await page.locator('script[src*="island-checkpoint.js"]').count(),0);
assert.ok(await page.locator('#checkpoint-fallback').isVisible());
assert.ok(await page.locator('#checkpoint-view').isHidden());
assert.equal(await page.locator('#static-document [data-doc-mount]:visible').count(),0);
for(const width of [375,1152]){
 await page.setViewportSize({width,height:812});
 const layout=await page.evaluate(()=>({
  viewport:innerWidth, documentWidth:document.documentElement.scrollWidth,
  outside:[...document.querySelectorAll('main, .mira-doc-group, .mira-doc-section, figure, .table-wrap, .mira-doc-graph svg')].map(e=>({tag:e.tagName,class:e.getAttribute('class'),right:Math.round(e.getBoundingClientRect().right),width:Math.round(e.getBoundingClientRect().width)})).filter(e=>e.right>innerWidth+1)
 }));
 assert.ok(layout.documentWidth<=layout.viewport,'Mira Doc horizontal overflow '+width+' '+JSON.stringify(layout));
}
assert.equal(await page.locator('#componenti .summary li').count(),4);
const checkpointView=page.locator('#checkpoint-view');
await page.locator('#checkpoint-lab').scrollIntoViewIfNeeded();
await checkpointView.waitFor({state:'visible'});
assert.equal(docBundleRequests,1);
assert.ok(await page.locator('#checkpoint-fallback').isHidden());
assert.ok(await checkpointView.locator('p.mira-ui-text').filter({hasText:/^505000$/}).isVisible());
const checkpointSelect=checkpointView.locator('select.mira-ui-input');
assert.equal(await checkpointSelect.count(),1);
for(const [choice,expected] of [['10000','50005000'],['1','10000'],['10','55000'],['100','505000']]){
 await checkpointSelect.selectOption(choice);
 await checkpointView.locator('p.mira-ui-text').filter({hasText:new RegExp('^'+expected+'$')}).waitFor();
}
assert.ok(await page.locator('#checkpoint-status').isHidden());
assert.equal(await page.locator('script[src*="compiler.js"]').count(),0,'Mira Doc must use the precompiled program');
assert.equal(await page.locator('script[src*="island-checkpoint.js"]').count(),1);
const islands=page.locator('#static-document .mira-doc-island[data-doc-program="checkpoint"]');
assert.equal(await islands.count(),2);
const islandA=islands.nth(0),islandB=islands.nth(1);
for(const [island,initial,value] of [[islandA,'10',/^55000$/],[islandB,'10000',/^10001000$/]]){
 await island.scrollIntoViewIfNeeded();
 await island.locator('[data-doc-mount] select').waitFor();
 assert.ok(await island.locator('[data-doc-fallback]').isHidden());
 if(island===islandA)assert.match(await island.locator('[data-doc-status]').textContent(),/Nessun dato salvato/);
 else assert.ok(await island.locator('[data-doc-status]').isHidden());
 assert.equal(await island.locator('select').inputValue(),initial);
 assert.ok(await island.locator('p.mira-ui-text').filter({hasText:value}).isVisible());
}
await islandA.locator('select').selectOption('100');
await islandA.locator('p.mira-ui-text').filter({hasText:/^505000$/}).waitFor();
assert.equal(await islandB.locator('select').inputValue(),'10000');
assert.ok(await islandB.locator('p.mira-ui-text').filter({hasText:/^10001000$/}).isVisible());
await islandB.locator('select').selectOption('1');
await islandB.locator('p.mira-ui-text').filter({hasText:/^2000$/}).waitFor();
assert.equal(await islandA.locator('select').inputValue(),'100');
// Leaving and re-entering the viewport never remounts or reloads a program.
await page.evaluate(()=>window.scrollTo(0,0));
await islandB.scrollIntoViewIfNeeded();
await islandB.locator('select').waitFor();
assert.equal(await islandB.locator('select').inputValue(),'1');
assert.equal(await islandA.locator('select').inputValue(),'100');
assert.equal(await checkpointSelect.inputValue(),'100');
assert.equal(docBundleRequests,1);
assert.equal(await page.locator('script[src*="island-checkpoint.js"]').count(),1);
// A fresh page can activate one program without fetching the other.
const isolated=await browser.newContext({serviceWorkers:'block',viewport:{width:375,height:812}});
try {
 const separate=await isolated.newPage(),requested=[];
 separate.on('request',req=>{const path=new URL(req.url()).pathname;if(/\/island-(checkpoint|note)\.js$/.test(path))requested.push(path.split('/').pop());});
 await separate.goto(origin+'mira-doc/');
 await separate.locator('#checkpoint-lab').scrollIntoViewIfNeeded();
 await separate.locator('#checkpoint-view').waitFor({state:'visible'});
 assert.deepEqual(requested,['island-checkpoint.js']);
 const note=separate.locator('[data-doc-program="note"]');
 await note.scrollIntoViewIfNeeded();
 await note.locator('[data-doc-mount] input[type="checkbox"]').waitFor();
 assert.equal(requested.filter(x=>x==='island-note.js').length,1);
 assert.equal(requested.filter(x=>x==='island-checkpoint.js').length,1);
 assert.ok(await note.locator('[data-doc-fallback]').isHidden());
 await note.locator('input[type="checkbox"]').check();
 await note.locator('p.mira-ui-text').filter({hasText:'Ogni programma viene caricato soltanto quando serve.'}).waitFor();
} finally { await isolated.close(); }
// An opt-in volatile island releases DOM while far away, keeps its root value,
// and resumes without downloading the program again. Non-opt-in stays mounted.
const suspensionContext=await browser.newContext({serviceWorkers:'block',viewport:{width:375,height:812}});
try {
 const p=await suspensionContext.newPage();let requests=0;
 p.on('request',req=>{if(new URL(req.url()).pathname.endsWith('/island-checkpoint.js'))requests++;});
 await p.goto(origin+'mira-doc/');
 const a=p.locator('[data-doc-storage="checkpoint-a"]'),b=p.locator('[data-doc-suspend="true"]');
 await a.scrollIntoViewIfNeeded();await a.locator('select').waitFor();
 await b.scrollIntoViewIfNeeded();await b.locator('select').waitFor();
 await b.locator('select').selectOption('1');
 const before=await b.locator('[data-doc-mount]').evaluate(e=>e.getBoundingClientRect().height);
 await b.locator('select').focus();
 await p.evaluate(()=>window.scrollTo(0,0));
 // The far observer must have delivered before checking the focus guard.
 await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 assert.equal(await b.locator('select').count(),1);
 await b.locator('select').evaluate(e=>e.blur());
 await p.waitForFunction(()=>document.querySelector('[data-doc-suspend="true"]').dataset.docSuspended==='true');
 assert.equal(await b.locator('[data-doc-mount] *').count(),0);
 assert.equal(await a.locator('select').count(),1);
 const during=await b.locator('[data-doc-mount]').evaluate(e=>e.getBoundingClientRect().height);
 assert.ok(Math.abs(before-during)<=1,'suspended island retains mount height');
 await b.scrollIntoViewIfNeeded();
 await b.locator('select').waitFor();
 assert.equal(await b.locator('select').inputValue(),'1');
 assert.equal(await b.getAttribute('data-doc-suspended'),null);
 assert.equal(requests,1);
} finally { await suspensionContext.close(); }
// Check the lifecycle API against a real compiled stateful Mira component in the browser.
const lifecycle=await page.evaluate(()=>{
 const registration=globalThis.MiraDocPrograms.checkpoint;
 const program=registration.factory(),config={elements:10000,versions:'10'};
 const mount=document.createElement('div');
 const host=globalThis.MiraUiHost.createUiHost(document,mount);
 const view=state=>program.view(config,state);
 const owner=host.renderState(view,program.initial(config));
 owner.dispatch(()=> '100');
 const snapshot=owner.getState(),oldSelect=mount.querySelector('select');
 const before=mount.querySelectorAll('*').length;
 const released=host.unmount(),after=mount.querySelectorAll('*').length;
 const stale=owner.dispatch(()=> '1');
 oldSelect.value='1';oldSelect.dispatchEvent(new Event('change'));
 const resumed=host.renderState(view,snapshot);
 return {before,after,released,stale,oldActive:owner.isActive(),snapshot,
  resumed:resumed.getState(),selection:mount.querySelector('select').value,newActive:resumed.isActive(),
  fresh:oldSelect!==mount.querySelector('select')};
});
assert.ok(lifecycle.before>0);
assert.deepEqual({...lifecycle,before:0},{before:0,after:0,released:true,stale:false,oldActive:false,snapshot:'100',resumed:'100',selection:'100',newActive:true,fresh:true});
// Semantic inspector checks have their own lexical scope.
{
await page.setViewportSize({width:375,height:812});
await page.locator('#semantic-source summary').click();
const inspectMode=page.locator('#semantic-inspect-mode');
await inspectMode.waitFor({state:'visible'});
await inspectMode.click();
assert.equal(await inspectMode.getAttribute('aria-pressed'),'true');
const inspectCode=page.locator('#checkpoint-source');
const refChoice=inspectCode.locator('a.mira-semantic-binding-parameter').filter({hasText:/^choice$/}).first();
const key=await refChoice.getAttribute('data-semantic-key');
assert.ok(key);
const beforeHash=new URL(page.url()).hash;
await refChoice.click();
const inspector=page.locator('#semantic-inspector');
await inspector.waitFor({state:'visible'});
assert.match(await inspector.textContent(),/choice/);
assert.match(await inspector.textContent(),/Tipo \(reference\): Text/);
const groups=await inspectCode.locator('[data-semantic-key]').evaluateAll((nodes,key)=>({
 matching:nodes.filter(n=>n.dataset.semanticKey===key).length,
 selected:nodes.filter(n=>n.classList.contains('mira-semantic-selected')).map(n=>n.dataset.semanticKey)
}),key);
assert.ok(groups.matching>1);
assert.deepEqual(groups.selected,Array(groups.matching).fill(key));
assert.equal(new URL(page.url()).hash,beforeHash);
const otherChoice=inspectCode.locator('span.mira-semantic-binding-parameter').filter({hasText:/^choice$/}).last();
const otherKey=await otherChoice.getAttribute('data-semantic-key');
assert.notEqual(otherKey,key);
await otherChoice.focus();
await otherChoice.press('Enter');
assert.ok(await otherChoice.evaluate(n=>n.classList.contains('mira-semantic-selected')));
assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
await inspectMode.click();
assert.equal(await inspectMode.getAttribute('aria-pressed'),'false');
assert.ok(await inspector.isHidden());
assert.equal(await inspectCode.locator('.mira-semantic-selected').count(),0);
assert.equal(await otherChoice.getAttribute('role'),null);
const originalHref=await refChoice.getAttribute('href');
await refChoice.click();
assert.equal(new URL(page.url()).hash,originalHref);
}
// Persistent and volatile occurrences of the same program survive reload differently.
const persistenceContext=await browser.newContext({serviceWorkers:'block',viewport:{width:375,height:812}});
try {
 const p=await persistenceContext.newPage();
 await p.goto(origin+'mira-doc/');
 const a=p.locator('[data-doc-storage="checkpoint-a"]'),b=p.locator('#static-document [data-doc-program="checkpoint"]').nth(1);
 async function mount(island){await island.scrollIntoViewIfNeeded();await island.locator('select').waitFor();}
 await mount(a);await a.locator('select').selectOption('100');
 await a.locator('[data-doc-status]').filter({hasText:'Salvato su questo dispositivo'}).waitFor();
 await mount(b);await b.locator('select').selectOption('1');
 const keys=await p.evaluate(()=>Object.keys(localStorage).filter(key=>key.startsWith('mira:doc:')));
 assert.equal(keys.length,1);
 const storageKey=keys[0];
 assert.deepEqual(await p.evaluate(key=>JSON.parse(localStorage.getItem(key)),storageKey),{version:1,data:'100'});
 await p.reload();await mount(a);await mount(b);
 assert.equal(await a.locator('select').inputValue(),'100');
 assert.equal(await b.locator('select').inputValue(),'10000');
 assert.match(await a.locator('[data-doc-status]').textContent(),/Dati ripristinati/);
 const broken='{"version":99,"data":"1"}';
 await p.evaluate(({key,broken})=>localStorage.setItem(key,broken),{key:storageKey,broken});
 await p.reload();await mount(a);
 assert.equal(await a.locator('select').inputValue(),'10');
 assert.match(await a.locator('[data-doc-status]').textContent(),/Archivio non leggibile/);
 await a.locator('select').selectOption('1');
 assert.equal(await p.evaluate(key=>localStorage.getItem(key),storageKey),broken);
 p.once('dialog',dialog=>dialog.accept());
 await a.getByRole('button',{name:'Azzera stato salvato'}).click();
 assert.equal(await a.locator('select').inputValue(),'10');
 assert.equal(await p.evaluate(key=>localStorage.getItem(key),storageKey),null);
} finally { await persistenceContext.close(); }
// A failed program load must not erase the static content.
const unavailableContext=await browser.newContext({serviceWorkers:'block',viewport:{width:375,height:812}});
try {
 const unavailablePage=await unavailableContext.newPage();
 await unavailablePage.route(/\/island-checkpoint\.js(?:\?|$)/,route=>route.abort());
 await unavailablePage.goto(origin+'mira-doc/');
 const failed=unavailablePage.locator('#static-document .mira-doc-island[data-doc-program="checkpoint"]').first();
 await failed.scrollIntoViewIfNeeded();
 await failed.locator('[data-doc-status]').waitFor({state:'visible'});
 assert.match(await failed.locator('[data-doc-status]').textContent(),/Programma non disponibile/);
 assert.ok(await failed.locator('[data-doc-fallback]').isVisible());
 assert.ok(await failed.locator('[data-doc-mount]').isHidden());
 const independent=unavailablePage.locator('[data-doc-program="note"]');
 await independent.scrollIntoViewIfNeeded();
 await independent.locator('[data-doc-mount] input[type="checkbox"]').waitFor();
 assert.ok(await independent.locator('[data-doc-fallback]').isHidden());
 assert.ok(await independent.locator('[data-doc-status]').isHidden());
} finally { await unavailableContext.close(); }
// No IntersectionObserver: progressive enhancement still works.
const oldBrowser=await browser.newContext({serviceWorkers:'block',viewport:{width:375,height:812}});
try {
 await oldBrowser.addInitScript(()=>{globalThis.IntersectionObserver=undefined;});
 const eager=await oldBrowser.newPage();
 await eager.goto(origin+'mira-doc/');
 await eager.locator('#checkpoint-view').waitFor({state:'visible'});
 await eager.locator('[data-doc-program="note"] [data-doc-mount]').waitFor({state:'visible'});
 assert.equal(await eager.locator('#static-document [data-doc-mount]:visible').count(),3);
 assert.equal(await eager.locator('script[src*="island-checkpoint.js"]').count(),1);
} finally { await oldBrowser.close(); }
// Real Mira GUI chrome with a native highlighted source editor.
const examplesPage=await browser.newPage({viewport:{width:375,height:812},serviceWorkers:'block'});
// Keep the real compiler, but make its pending state reliably observable.
await examplesPage.addInitScript(()=>{
 const NativeWorker=window.Worker;
 window.Worker=class extends NativeWorker{
  postMessage(message,...args){
   if(message?.kind==='build')setTimeout(()=>super.postMessage(message,...args),350);
   else super.postMessage(message,...args);
  }
 };
});
try{
 const requests=[];examplesPage.on('request',req=>requests.push(new URL(req.url()).pathname));
 await examplesPage.goto(origin+'mira-doc/examples.html');
 const consoleExample=examplesPage.locator('[data-doc-example="console"]');
 const guiExample=examplesPage.locator('[data-doc-example="gui"]');
 await consoleExample.locator('.mira-ui-tabs').waitFor();
 assert.equal(requests.some(p=>p.endsWith('/compiler.js')),false,'visible editors must not load compiler');
 assert.deepEqual(await consoleExample.locator('.mira-ui-tabs button').allTextContents(),['Mira','JavaScript','PHP','Output']);
 const input=consoleExample.getByRole('textbox');
 const height=await consoleExample.locator('.doc-example-viewport').evaluate(node=>node.clientHeight);
 await input.fill('result = 7 * 6;');
 assert.ok(await consoleExample.locator('.doc-example-highlight .mira-syntax-number').count()>0);
 await consoleExample.getByRole('button',{name:'Esegui'}).click();
 await consoleExample.locator('[data-example-output]').filter({hasText:'42'}).waitFor();
 assert.equal(await consoleExample.locator('.doc-example-diagnostic').getAttribute('data-compile-state'),'success');
 assert.equal(await consoleExample.locator('.doc-example-viewport').evaluate(node=>node.clientHeight),height);
 await consoleExample.getByRole('button',{name:'PHP',exact:true}).click();
 await consoleExample.locator('[data-example-generated="php"]').filter({hasText:'<?php'}).waitFor();
 await consoleExample.getByRole('button',{name:'JavaScript',exact:true}).click();
 await consoleExample.locator('[data-example-generated="js"]').waitFor();
 assert.ok(await consoleExample.getByRole('button',{name:'Ripristina'}).isVisible());
 await consoleExample.getByRole('button',{name:'Mira',exact:true}).click();
 assert.equal(await input.inputValue(),'result = 7 * 6;');
 await input.fill('result = ;');
 await consoleExample.getByRole('button',{name:'Esegui'}).click();
 await consoleExample.locator('.doc-example-diagnostic[data-compile-state="error"] .doc-example-status').filter({hasText:/^Errore: .+/}).waitFor();
 assert.ok(await input.isVisible());
 assert.equal(await consoleExample.locator('[data-example-output]').textContent(),'');
 await consoleExample.getByRole('button',{name:'JavaScript',exact:true}).click();
 await consoleExample.locator('.doc-example-diagnostic[data-compile-state="error"]').waitFor();
 assert.equal(await consoleExample.locator('[data-example-generated="js"]').textContent(),'');
 await consoleExample.getByRole('button',{name:'Ripristina'}).click();
 await consoleExample.getByRole('button',{name:'Mira',exact:true}).click();
 assert.equal(await input.evaluate(node=>document.activeElement===node),false,'reset/tab must not summon the keyboard');
 assert.match(await input.inputValue(),/collect:/);
 // Compare relative geometry, not page scroll. No transient diagnostic row
 // may grow the card or shrink the full-screen pane during a successful build.
 const geometry=locator=>locator.evaluate(node=>{
  const card=node.getBoundingClientRect();
  const pane=node.querySelector('.doc-example-viewport').getBoundingClientRect();
  const toolbar=node.querySelector('.doc-example-toolbar').getBoundingClientRect();
  return {cardHeight:card.height,paneHeight:pane.height,toolbarTop:toolbar.top-card.top};
 });
 for(const target of ['JavaScript','PHP']){
  await consoleExample.getByRole('button',{name:'Ripristina'}).click();
  const before=await geometry(consoleExample);
  await consoleExample.getByRole('button',{name:target,exact:true}).click();
  await consoleExample.locator('.doc-example-diagnostic[data-compile-state="pending"]').waitFor();
  assert.deepEqual(await geometry(consoleExample),before,target+' pending layout');
  await consoleExample.locator('.doc-example-diagnostic[data-compile-state="success"]').waitFor();
  assert.deepEqual(await geometry(consoleExample),before,target+' successful layout');
 }
 await consoleExample.getByRole('button',{name:'Esegui'}).click();
 await consoleExample.locator('[data-example-output]').filter({hasText:'10'}).waitFor();
 const guiInput=guiExample.getByRole('textbox');
 const edited=(await guiInput.inputValue()).replace('Mira counter','Mira modified');
 await guiInput.fill(edited);
 await guiExample.getByRole('button',{name:'Esegui'}).click();
 const dialog=examplesPage.getByRole('dialog',{name:'Contatore GUI'});
 await dialog.waitFor();
 const inside=dialog.frameLocator('iframe');
 await inside.getByText('Mira modified',{exact:true}).waitFor();
 await inside.getByRole('button',{name:'+1'}).click();
 await inside.locator('.mira-ui-text').filter({hasText:/^1$/}).waitFor();
 await dialog.getByRole('button',{name:'Chiudi'}).click();
 assert.equal(await dialog.count(),0);
 assert.equal(await guiInput.inputValue(),edited);
 await guiExample.getByRole('button',{name:'Output',exact:true}).click();
 const guiOutput=guiExample.locator('[data-example-output]');
 await guiOutput.filter({hasText:'Avvio GUI'}).waitFor();
 assert.match(await guiOutput.textContent(),/\n1$/);
 const guiHeight=await guiExample.locator('.doc-example-viewport').evaluate(node=>node.clientHeight);
 await guiExample.getByRole('button',{name:'PHP',exact:true}).click();
 const php=guiExample.locator('[data-example-generated="php"]');
 await php.filter({hasText:'<?php'}).waitFor();
 assert.equal(await guiExample.locator('.doc-example-viewport').evaluate(node=>node.clientHeight),guiHeight);
 assert.ok(await php.evaluate(node=>node.scrollHeight>node.clientHeight),'long generated code must scroll internally');
 await php.evaluate(node=>{node.scrollTop=100;});
 assert.ok(await php.evaluate(node=>node.scrollTop>0));
 await guiExample.getByRole('button',{name:'Espandi esempio'}).click();
 const expanded=examplesPage.getByRole('dialog',{name:'Contatore GUI'});
 await expanded.waitFor();
 assert.ok(await expanded.locator('.doc-example-viewport').evaluate(node=>node.clientHeight)>guiHeight);
 assert.ok(await expanded.getByRole('button',{name:'Esegui'}).isVisible());
 const expandedBefore=await geometry(guiExample);
 // JS already compiled for Run; PHP already compiled in the inline pane.
 // Rebuild a fresh draft in full-screen mode without altering the source.
 await expanded.getByRole('button',{name:'Mira',exact:true}).click();
 await guiInput.fill(edited+'\n');
 await guiInput.fill(edited);
 await guiInput.blur();
 await expanded.getByRole('button',{name:'JavaScript',exact:true}).click();
 await expanded.locator('.doc-example-diagnostic[data-compile-state="pending"]').waitFor();
 assert.deepEqual(await geometry(guiExample),expandedBefore,'expanded pending layout');
 await expanded.locator('.doc-example-diagnostic[data-compile-state="success"]').waitFor();
 assert.deepEqual(await geometry(guiExample),expandedBefore,'expanded successful layout');
 await expanded.getByRole('button',{name:'Mira',exact:true}).click();
 assert.equal(await guiInput.inputValue(),edited);
 assert.equal(await guiInput.evaluate(node=>document.activeElement===node),false);
 await expanded.getByRole('button',{name:'Riduci esempio'}).click();
 assert.equal(await expanded.count(),0);
 assert.equal(await guiExample.locator('.doc-example-viewport').evaluate(node=>node.clientHeight),guiHeight);
 assert.equal(await guiInput.inputValue(),edited);
 assert.ok(await examplesPage.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
}finally{await examplesPage.close();}
// Real tutorial pages, same shared editor and actual compiler.
const learningPage=await browser.newPage({viewport:{width:375,height:812},serviceWorkers:'block'});
try{
 await learningPage.goto(origin);
 await learningPage.getByRole('link',{name:'Impara Mira',exact:true}).click();
 await learningPage.getByRole('link',{name:'1. Primi passi con Mira'}).click();
 const first=learningPage.locator('[data-doc-example="console"]').first();
 await first.getByRole('button',{name:'Esegui'}).click();
 await first.locator('[data-example-output]').filter({hasText:'60'}).waitFor();
 await first.getByRole('button',{name:'Mira',exact:true}).click();
 await first.getByRole('textbox').fill('hours = 3;\nrate = 30;\nresult = hours * rate;');
 await first.getByRole('button',{name:'Esegui'}).click();
 await first.locator('[data-example-output]').filter({hasText:'90'}).waitFor();
 await learningPage.getByRole('link',{name:/2\. Funzioni, record e collezioni/}).click();
 const last=learningPage.locator('[data-doc-example="console"]').last();
 await last.getByRole('button',{name:'Esegui'}).click();
 await last.locator('[data-example-output]').filter({hasText:'60'}).waitFor();
 await learningPage.getByRole('link',{name:/3\. Programmare con i tipi/}).click();
 const typed=learningPage.locator('[data-doc-example="console"]').first();
 await typed.getByRole('textbox').fill('rate (Number) = 30;\nfee: hours (Number) -> Number = hours * rate;\nresult = fee: "due";');
 await typed.getByRole('button',{name:'Esegui'}).click();
 await typed.locator('[data-compile-state="error"]').waitFor();
 await typed.getByRole('button',{name:'Ripristina'}).click();
 await typed.getByRole('button',{name:'Esegui'}).click();
 await typed.locator('[data-example-output]').filter({hasText:'60'}).waitFor();
 await learningPage.getByRole('link',{name:/4\. La tua prima GUI/}).click();
 const form=learningPage.locator('[data-doc-example="gui"]').last();
 await form.getByRole('button',{name:'Esegui'}).click();
 const dialog=learningPage.getByRole('dialog',{name:'Un input collegato al modello'});
 const inside=dialog.frameLocator('iframe');
 await inside.getByRole('textbox',{name:'Nome'}).fill('Ada');
 await inside.locator('.mira-ui-text').filter({hasText:/^Ada$/}).waitFor();
 await inside.getByRole('checkbox',{name:'Attivo'}).uncheck();
 await inside.locator('.mira-ui-text').filter({hasText:/^Ada$/}).waitFor();
 await dialog.getByRole('button',{name:'Chiudi'}).click();
 await learningPage.getByRole('link',{name:/5\. Dal browser al tuo computer/}).click();
 assert.ok(await learningPage.getByRole('heading',{name:'5. Dal browser al tuo computer'}).isVisible());
 assert.ok(await learningPage.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
}finally{await learningPage.close();}
// Cookbook is a task-oriented sibling of the course, not a second runtime.
const cookbookPage=await browser.newPage({viewport:{width:375,height:812},serviceWorkers:'block'});
try{
 await cookbookPage.goto(origin);
 await cookbookPage.getByRole('link',{name:'Mira Cookbook',exact:true}).click();
 assert.equal(await cookbookPage.locator('main article.panel').count(),6);
 await cookbookPage.getByRole('link',{name:'Calcolare compensi e saldo da incassare'}).click();
 const bricks=cookbookPage.locator('#mira-doc-bricks [data-doc-example]');
 assert.equal(await bricks.count(),3);
 assert.ok(await cookbookPage.evaluate(()=>{
  const ids=['problem','bricks','strategy','solution','try','limits'];
  const nodes=ids.map(id=>document.getElementById('mira-doc-'+id));
  return nodes.every(Boolean)&&nodes.slice(1).every((node,i)=>Boolean(nodes[i].compareDocumentPosition(node)&Node.DOCUMENT_POSITION_FOLLOWING));
 }));
 await bricks.last().getByRole('button',{name:'Esegui'}).click();
 await bricks.last().locator('[data-example-output]').filter({hasText:/^150$/}).waitFor();
 const example=cookbookPage.locator('#mira-doc-solution [data-doc-example="console"]');
 await example.getByRole('button',{name:'Esegui'}).click();
 await example.locator('[data-example-output]').filter({hasText:/"outstanding": 90/}).waitFor();
 await example.getByRole('button',{name:'Mira',exact:true}).click();
 const source=await example.getByRole('textbox').inputValue();
 await example.getByRole('textbox').fill(source.replace('paid: false','paid: true'));
 await example.getByRole('button',{name:'Esegui'}).click();
 await example.locator('[data-example-output]').filter({hasText:/"outstanding": 0/}).waitFor();
 await cookbookPage.goto(origin+'mira-doc/ricetta-scheda-lezione.html');
 const form=cookbookPage.locator('#mira-doc-solution [data-doc-example="gui"]');
 await form.getByRole('button',{name:'Esegui'}).click();
 const dialog=cookbookPage.getByRole('dialog',{name:'Programma completo'});
 const inside=dialog.frameLocator('iframe');
 await inside.locator('.mira-ui-text').filter({hasText:/^60$/}).waitFor();
 await inside.getByRole('button',{name:'+1 ora'}).click();
 await inside.locator('.mira-ui-text').filter({hasText:/^90$/}).waitFor();
 await inside.getByRole('checkbox',{name:'Pagato'}).check();
 await inside.locator('.mira-ui-text').filter({hasText:/^Saldato$/}).waitFor();
 await dialog.getByRole('button',{name:'Chiudi'}).click();
 await cookbookPage.goto(origin+'mira-doc/ricetta-identita-gui.html');
 await cookbookPage.locator('#mira-doc-solution [data-doc-example="gui"]').getByRole('button',{name:'Esegui'}).click();
 const keyed=cookbookPage.getByRole('dialog',{name:'Programma completo'}).frameLocator('iframe');
 await keyed.getByRole('textbox',{name:'Note'}).first().fill('Ada note');
 await keyed.getByRole('button',{name:'Inverti'}).click();
 assert.equal(await keyed.getByRole('textbox',{name:'Note'}).last().inputValue(),'Ada note');
 await keyed.getByRole('button',{name:'Mostra/nascondi Ada'}).click();
 await keyed.getByRole('button',{name:'Mostra/nascondi Ada'}).click();
 assert.equal(await keyed.getByRole('textbox',{name:'Note'}).last().inputValue(),'');
 assert.ok(await cookbookPage.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
}finally{await cookbookPage.close();}
// Mira Feedback: same archive across logical documents, stable section
// anchors, explicit selection and no collection of edited source values.
const feedbackPage=await browser.newPage({viewport:{width:375,height:812},serviceWorkers:'block'});
try{
 await feedbackPage.goto(origin+'mira-doc/ricetta-compensi.html');
 const host=feedbackPage.locator('atelier-feedback');
 const paragraph=feedbackPage.locator('#mira-doc-brick-3 p').first();
 await host.getByRole('button',{name:'✎ Feedback'}).click();
 await paragraph.click();
 await host.getByRole('textbox',{name:'Commento',exact:true}).fill('Spiegare accumulatore');
 await host.getByRole('button',{name:'Salva commento'}).click();
 await feedbackPage.goto(origin+'mira-doc/ricetta-liste.html');
 await host.getByRole('button',{name:'Archivio commenti'}).click();
 let exported=JSON.parse(await host.getByRole('textbox',{name:'JSON da condividere'}).inputValue());
 assert.equal(exported.schema,'mira-feedback/1');
 assert.equal(exported.comments.length,1);
 assert.equal(exported.comments[0].document,'docs/mira-doc/ricetta-compensi');
 assert.equal(exported.comments[0].section,'mira-doc-brick-3');
 assert.ok(exported.comments[0].revision.build);
 await host.getByRole('button',{name:'Chiudi',exact:true}).click();
 await feedbackPage.locator('#mira-doc-problem p').first().evaluate(node=>{
  const range=document.createRange();range.selectNodeContents(node);
  const sel=window.getSelection();sel.removeAllRanges();sel.addRange(range);
  document.dispatchEvent(new Event('selectionchange'));
 });
 await host.getByRole('button',{name:'Commenta il testo selezionato'}).click();
 await host.getByRole('textbox',{name:'Commento',exact:true}).fill('Testo da chiarire');
 await host.getByRole('button',{name:'Salva commento'}).click();
 await host.getByRole('button',{name:'Archivio commenti'}).click();
 exported=JSON.parse(await host.getByRole('textbox',{name:'JSON da condividere'}).inputValue());
 assert.equal(exported.comments.length,2);
 assert.equal(exported.comments[1].kind,'text');
 assert.equal(exported.comments[1].section,'mira-doc-problem');
 assert.match(exported.comments[1].quote,/aggiungere una riga/);
 await host.getByRole('button',{name:'Commenta questa pagina'}).click();
 await host.getByRole('textbox',{name:'Commento',exact:true}).fill('Nota generale');
 await host.getByRole('button',{name:'Salva commento'}).click();
 await feedbackPage.reload();
 await host.getByRole('button',{name:'Archivio commenti'}).click();
 exported=JSON.parse(await host.getByRole('textbox',{name:'JSON da condividere'}).inputValue());
 assert.equal(exported.comments.length,3);
 assert.equal(exported.comments[2].kind,'page');
 assert.equal(exported.comments[2].section,null);
 assert.ok(await host.getByText('Nota generale',{exact:true}).isVisible());
}finally{await feedbackPage.close();}
const specimenPlain=await browser.newContext({serviceWorkers:'block',javaScriptEnabled:false,viewport:{width:375,height:812}});
try{
 const plainDoc=await specimenPlain.newPage();
 await plainDoc.goto(origin+'mira-doc/ricetta-compensi.html');
 assert.equal(await plainDoc.locator('[data-example-source]:visible').count(),4);
 assert.equal(await plainDoc.locator('textarea').count(),0);
 await plainDoc.goto(origin+'mira-doc/primi-passi.html');
 assert.equal(await plainDoc.locator('[data-example-source]:visible').count(),3);
 assert.equal(await plainDoc.locator('textarea').count(),0);
 await plainDoc.goto(origin+'mira-doc/examples.html');
 assert.equal(await plainDoc.locator('[data-example-source]:visible').count(),2);
 assert.equal(await plainDoc.locator('.mira-ui-tabs').count(),0);
 await plainDoc.goto(origin+'mira-doc/');
 assert.equal((await plainDoc.locator('#checkpoint-fallback .lab-result').textContent()).replace(/\D/g,''),'505000');
 assert.ok(await plainDoc.locator('#checkpoint-fallback').isVisible());
 assert.ok(await plainDoc.locator('#checkpoint-view').isHidden());
 assert.ok(await plainDoc.locator('#semantic-inspect-mode').isHidden());
 assert.ok(await plainDoc.locator('#semantic-inspector').isHidden());
 assert.equal(await plainDoc.locator('#checkpoint-view select').count(),0);
 assert.ok(await plainDoc.locator('#componenti .summary').isVisible());
 const staticDoc=plainDoc.locator('#static-document');
 const staticIslands=staticDoc.locator('.mira-doc-island[data-doc-program="checkpoint"]');
 assert.ok(await staticDoc.locator('[data-doc-program="note"] [data-doc-fallback]').isVisible());
 assert.ok(await staticDoc.locator('[data-doc-program="note"] [data-doc-mount]').isHidden());
 assert.equal(await staticIslands.count(),2);
 for(const [index,value] of ['55000','10001000'].entries()){
  const island=staticIslands.nth(index);
  assert.ok(await island.locator('[data-doc-fallback]').isVisible());
  assert.match(await island.locator('[data-doc-fallback]').textContent(),new RegExp(value));
  assert.ok(await island.locator('[data-doc-mount]').isHidden());
  assert.equal(await island.locator('select').count(),0);
 }
 assert.equal(await staticDoc.locator(':scope > h3').textContent(),'Un documento è un valore');
 assert.equal(await staticDoc.locator('ul.summary > li').count(),3);
 assert.equal(await staticDoc.locator(':scope > pre code').textContent(),'result = 2 < 3;');
 assert.equal(await staticDoc.locator('p strong em').textContent(),' e contenuto');
 assert.equal(await staticDoc.locator('p code').textContent(),'Doc Inline');
 assert.equal(await staticDoc.locator('p a[href^="https:"]').getAttribute('href'),'https://github.com/Spyryto/Mira');
 const toc=staticDoc.locator('nav.mira-doc-toc');
 assert.equal(await toc.locator('ol > li > ol > li > a').textContent(),'Un componente riutilizzabile');
 assert.deepEqual(await toc.locator('a').allTextContents(),['Struttura gerarchica','Un componente riutilizzabile','Un secondo programma']);
 assert.deepEqual(await toc.locator('a').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('href'))),['#mira-doc-structure','#mira-doc-composition','#mira-doc-independent-program']);
 for(const href of await staticDoc.locator('a[href^="#mira-doc-"]').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('href'))))assert.equal(await plainDoc.locator(href).count(),1);
 await staticDoc.locator('p a[href="#mira-doc-structure"]').click();
 assert.equal(new URL(plainDoc.url()).hash,'#mira-doc-structure');
 const nestedDoc=staticDoc.locator(':scope > section#mira-doc-structure');
 assert.equal(await staticDoc.locator(':scope > section#mira-doc-independent-program > h3').textContent(),'Un secondo programma');
 assert.equal(await nestedDoc.locator(':scope > h3').textContent(),'Struttura gerarchica');
 assert.equal(await nestedDoc.locator(':scope > .mira-doc-group > section > h4').textContent(),'Un componente riutilizzabile');
 const staticTable=staticDoc.getByRole('table',{name:'Il modello statico di Mira Doc'});
 assert.equal(await staticTable.locator('th[scope="col"]').count(),2);
 assert.equal(await staticTable.locator('tbody tr').count(),3);
 assert.equal(await staticTable.locator('tbody tr').last().locator('td').first().textContent(),'TableBlock');
 const metric=staticDoc.locator('.metric');
 assert.equal(await metric.textContent(),'0 script richiesti');
 const comparison=staticDoc.locator('figure').filter({hasText:'Applicare una funzione contenuta in un record'});
 assert.deepEqual(await comparison.locator('pre code').allTextContents(),['row >> (column ~ cell)','project = column ~ cell;\nrow >> project']);
 assert.match(await comparison.locator('figcaption').textContent(),/PR #263/);
 const chart=staticDoc.locator('figure.mira-doc-chart').filter({hasText:'Slot logici conservati con 10000 elementi'});
 assert.equal(await chart.count(),1);
 assert.deepEqual(await chart.locator('svg rect').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('width'))),['300','33','6']);
 assert.deepEqual(await chart.getByRole('table').locator('tbody tr').evaluateAll(rows=>rows.map(r=>Array.from(r.cells,c=>c.textContent))),[['100 versioni','505000'],['10 versioni','55000'],['1 versione','10000']]);
 assert.equal(await chart.locator('div[aria-hidden="true"] svg').count(),3);
 assert.match(await chart.locator('figcaption').textContent(),/non byte/);
 const generatedFlow=staticDoc.locator('figure.mira-doc-flow');
 assert.equal(await generatedFlow.count(),1);
 assert.deepEqual(await generatedFlow.locator('ol.flow > li > strong').allTextContents(),['collect','scopes','expressions','checking','pruning','emission']);
 assert.equal(await generatedFlow.getByRole('listitem').count(),6);
 assert.match(await generatedFlow.locator('figcaption').textContent(),/docs\/performance.md/);
 const decision=staticDoc.locator('article.mira-doc-decision');
 assert.equal(await decision.count(),1);
 assert.deepEqual(await decision.locator('dt').allTextContents(),['Stato','Problema','Scelta','Motivazione','Alternative','Compromessi e limiti','Fonte']);
 assert.equal(await decision.locator('dd').first().textContent(),'adopted');
 assert.equal(await decision.locator('ul').count(),2);
 assert.match(await decision.locator('dd').last().textContent(),/docs\/core-library.md/);
 const timing=staticDoc.getByRole('table',{name:'Tempi di compilazione'});
 assert.deepEqual(await timing.locator('tbody tr').evaluateAll(rows=>rows.map(r=>Array.from(r.cells,c=>c.textContent))),[['JS','69.67','15.53','55','4'],['PHP','62.52','19.69','49','4']]);
 const bytes=staticDoc.locator('figure.mira-doc-chart').filter({hasText:'Dimensioni del codice emesso'});
 assert.deepEqual(await bytes.getByRole('table').locator('tbody tr').evaluateAll(rows=>rows.map(r=>Array.from(r.cells,c=>c.textContent))),[['JS checked','48610'],['JS + pruning','13786'],['PHP checked','81372'],['PHP + pruning','17100']]);
 assert.equal(await staticDoc.getByText('Metodo: Progetto sintetico a diamante con 66 moduli. Campioni singoli (non mediane) per JS e PHP.',{exact:true}).count(),1);
 assert.equal(await staticDoc.getByText(/Limiti: Campione esplorativo:/).count(),1);
 assert.equal(await staticDoc.getByText(/Fonte: docs\/performance.md, Primo campione CI/).count(),1);
 const graph=staticDoc.locator('figure.mira-doc-graph');
 assert.equal(await graph.count(),1);
 assert.equal(await graph.locator('svg g').count(),7);
 assert.equal(await graph.locator('svg path').count(),6);
 assert.equal(await graph.locator('svg').getAttribute('viewBox'),'0 0 600 468');
 assert.deepEqual(await graph.getByRole('table',{name:'Relazioni dirette'}).locator('tbody tr').evaluateAll(rows=>rows.slice(-2).map(r=>Array.from(r.cells,c=>c.textContent))),[['ast','js','target JavaScript','ast-js'],['ast','php','target PHP','ast-php']]);
 assert.equal(await graph.getByRole('table',{name:'Nodi'}).locator('tbody tr').count(),7);
 assert.equal(await graph.locator('svg').getAttribute('aria-hidden'),'true');
 assert.ok(await graph.evaluate(e=>[...e.querySelectorAll('.table-wrap,svg')].every(child=>child.getBoundingClientRect().right<=e.getBoundingClientRect().right+1)),'Graph children must fit their figure; wide tables scroll locally');
 assert.ok(await plainDoc.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Static document must fit mobile viewport without JavaScript');
 assert.equal(await staticDoc.locator('script').count(),0);
 assert.ok(await staticDoc.isVisible());
 await plainDoc.locator('#semantic-source summary').click();
 const code=plainDoc.locator('#checkpoint-source');
 assert.equal(await code.textContent(),readFileSync(join(root,'docs/mira-doc/checkpoint.mira'),'utf8'));
 assert.ok(await code.locator('.mira-semantic-selector-declared').count()>0);
 assert.ok(await code.locator('.mira-semantic-comment').count()>0);
 // Numeric literals now belong to the shared model, not the GUI projection.
 assert.equal(await code.locator('.mira-semantic-number').count(),0);
 await plainDoc.locator('#checkpoint-model-source summary').click();
 const modelCode=plainDoc.locator('#checkpoint-model-code');
 assert.equal(await modelCode.textContent(),readFileSync(join(root,'docs/mira-doc/checkpoint-model.mira'),'utf8'));
 assert.ok(await modelCode.locator('.mira-semantic-number').count()>0);
 assert.ok(await modelCode.locator('.mira-semantic-number').filter({hasText:/^100000$/}).isVisible());
 for(const href of await modelCode.locator('a[href^="#"]').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('href'))))assert.equal(await plainDoc.locator(href).count(),1);
 assert.ok(await code.locator('[title*="Tipo ("]').count()>0);
 const jump=code.locator('a.mira-semantic-selector-declared').filter({hasText:'slots'}).first();
 const href=await jump.getAttribute('href');
 assert.ok(href?.startsWith('#checkpoint-source-decl-'));
 const destination=plainDoc.locator(href);
 assert.equal(await destination.count(),1);
 assert.equal(await destination.textContent(),'checkpoint');
 await jump.click();
 assert.equal(new URL(plainDoc.url()).hash,href);
 assert.ok(await destination.isVisible());
 const links=await code.locator('a[href]').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('href')));
 for(const link of links)assert.equal(await plainDoc.locator(link).count(),1);
 assert.equal(await code.locator('a[title^="doc panel:"]').count(),0);
 assert.ok(await plainDoc.locator('#checkpoint-types tbody tr').count()>0);
 assert.match(await plainDoc.locator('#checkpoint-types').textContent(),/checkpoint slots:/);
 assert.ok(await plainDoc.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
}finally{await specimenPlain.close();}
console.log('Mira Doc specimen: navigation, responsive layout, calculator and no-script fallback verified.');
console.log('Evolution Atlas, Usage Index e Knowledge Graph: navigazione, relazioni, mobile verificati.');}finally{await browser?.close();await new Promise(r=>server.close(r))}
