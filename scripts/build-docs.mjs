import {buildSoilJsonValidator} from './soil-json-validator-project.mjs';
import {readDocMeasurements} from './doc-measurements.mjs';
import assert from 'node:assert/strict';
import {buildKnowledgeGraph} from './build-knowledge-graph.mjs';
import {renderSemanticCode} from './render-semantic-code.mjs';
import {createDocStaticEnvironment,validateDocIslands} from './doc-static-host.mjs';
import {renderUsage} from './render-usage.mjs';
import {buildUsageIndex} from './usage-index.mjs';
import {runInNewContext} from 'node:vm';
import {buildJourneys,renderJourneys} from './development-journeys.mjs';
import {evolutionTree,renderEvolutionTree} from './evolution-tree.mjs';
import {mkdirSync,readFileSync,writeFileSync,copyFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
const root=fileURLToPath(new URL('../',import.meta.url));
const dest=resolve(root,'dist/studio/docs'),evo=resolve(dest,'evolution');
mkdirSync(evo,{recursive:true});
const data=JSON.parse(readFileSync(resolve(root,'docs/evolution/data.json'),'utf8'));
const {version}=JSON.parse(readFileSync(resolve(root,'package.json'),'utf8'));
if(data.versioneAttuale!==version||data.ere.flatMap(e=>e.versioni).at(-1)?.versione!==version)throw Error('Atlante non allineato alla versione '+version);
const esc=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'","&#39;");
const p=v=>String(v).split('\n').map(s=>'<p>'+esc(s)+'</p>').join('');
const link=(url,t)=>'<a href="'+esc(url)+'">'+esc(t)+'</a>';
const html=(title,body,css,nav,script='')=>'<!doctype html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+esc(title)+'</title><link rel="stylesheet" href="'+css+'"></head><body><header><nav aria-label="Navigazione principale">'+nav+'</nav></header><main>'+body+'</main><footer><small>Mira · Documentazione centrale · Contenuto versionato nel repository</small></footer>'+script+'<script src="'+css.replace(/style\.css$/,'offline.js')+'" defer></script></body></html>\n';
const table=(head,rows)=>'<div class="table-wrap"><table><thead><tr>'+head.map(x=>'<th scope="col">'+esc(x)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr'+(r.id?' id="'+esc(r.id)+'"':'')+'>'+r.cells.map(c=>'<td>'+c+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
const legend=Object.entries(data.legenda).map(([k,v])=>'<span class="chip '+k+'">'+esc(v)+'</span>').join(' ');
const nav=link('../','Documentazione')+' '+link('../journeys/','Percorsi di sviluppo')+' '+link('../../','Mira Studio')+' '+link('data.json','Dati JSON');
const ids=new Set(data.roadmap.map(r=>r.id));
if(ids.size!==data.roadmap.length||!Array.from({length:20},(_,i)=>'r'+(i+1)).every(id=>ids.has(id))||data.ere.length!==9||data.schemaVersion!==1)throw Error('Fotografia evolutiva incompleta');
const map='<svg viewBox="0 0 360 850" role="group" aria-label="Mappa evolutiva: seleziona una fase o una diramazione"><path class="track" d="M87 45 V808"/>'+data.mappa.map((m,i)=>{const y=45+i*95,era=data.ere[i];return '<a href="#era-'+m.era+'"><rect class="node" x="4" y="'+(y-28)+'" width="166" height="58" rx="7"/><text x="87" y="'+(y-9)+'" text-anchor="middle" font-size="13" font-weight="bold">'+esc(era.intervallo)+'</text><text x="87" y="'+(y+7)+'" font-size="11" text-anchor="middle">'+esc(m.titolo)+'</text><text x="87" y="'+(y+22)+'" text-anchor="middle" font-size="9">'+esc(era.date.replace('novembre','nov'))+'</text></a>'+m.rami.map((r,j)=>{const by=y+(j-1)*19;return '<path class="branch" d="M170 '+y+' H184 V'+by+' H192"/><a href="#'+esc(r.destinazione)+'"><rect x="192" y="'+(by-9)+'" width="165" height="18" fill="transparent" stroke="transparent" rx="3"/><text x="196" y="'+(by+4)+'" font-size="10.5">'+esc(r.nome)+'</text></a>'}).join('')}).join('')+'</svg>';
const diagrams=Object.fromEntries(data.diagrammi.map(d=>[d.era,'<figure><h3>'+esc(d.titolo)+'</h3><div class="diagram-flow '+(d.parallelo?'parallel':'')+'"><ol class="steps">'+d.passi.map(s=>'<li>'+esc(s)+'</li>').join('')+'</ol>'+(d.rami.length?'<div class="branches">'+d.rami.map(([n,s,id])=>'<a class="'+esc(s)+'" href="#'+esc(id)+'">'+esc(n)+'</a>').join('')+'</div>':'')+'</div>'+(d.nota?'<figcaption>'+esc(d.nota)+'</figcaption>':'')+'</figure>']));
const ecosystem=data.ecosistema.map(x=>'<div class="panel"><strong>'+esc(x.titolo)+'</strong> <span class="status '+x.stato+'">'+esc(x.stato)+'</span>'+p(x.descrizione)+'<small>PR '+esc(x.pr)+' '+esc(x.nota)+'</small></div>').join('');
const eras=data.ere.map(e=>'<article class="era" id="era-'+e.id+'"><h3>Era '+e.id+' — '+esc(e.titolo)+'</h3><p class="meta">'+esc(e.date)+' · '+esc(e.intervallo)+'</p>'+(e.versioni.length?table(['Versione','Innovazione principale'],e.versioni.map(v=>({id:'v-'+v.versione,cells:[esc(v.versione),esc(v.innovazione)]}))):'')+(e.id==='IX'?ecosystem:'')+(diagrams[e.id]||'')+p(e.commento)+'</article>').join('');
const statuses=['parziale','rinviata','pianificata'];const counts=statuses.map(s=>data.roadmap.filter(r=>r.stato===s).length);
const road='<div class="panel"><div class="stats">'+counts.map((c,i)=>'<div><strong>'+c+'</strong>'+['Parziali','Rinviate','Pianificate'][i]+'</div>').join('')+'</div><div class="controls"><button data-filtro="tutte" aria-pressed="true">Tutte</button><button data-filtro="parziale" aria-pressed="false">Parziali</button><button data-filtro="rinviata" aria-pressed="false">Rinviate</button><button data-filtro="pianificata" aria-pressed="false">Proposte</button></div><p><label for="cerca-roadmap">Cerca nelle roadmap</label><br><input type="search" id="cerca-roadmap" placeholder="Nome, versione o contenuto"></p><div class="controls"><button id="apri-roadmap">Espandi visibili</button><button id="chiudi-roadmap">Comprimi</button><output id="risultati-roadmap" aria-live="polite">'+data.roadmap.length+' roadmap visibili</output></div>'+data.roadmap.map(r=>'<details id="'+r.id+'" data-roadmap="'+r.stato+'"><summary>'+esc(r.titolo)+' <span class="status '+r.stato+'">'+esc(r.stato)+'</span><small>'+esc(r.origine)+'</small></summary><h4>Realizzato</h4>'+p(r.realizzato)+'<h4>Da completare</h4>'+p(r.daCompletare)+'</details>').join('')+'<p class="meta">Tocca una roadmap per visualizzare il punto raggiunto e ciò che rimane da realizzare. Le voci raggruppano questioni tecniche più granulari.</p></div>';
const chartX=i=>40+i*282/Math.max(1,data.progressione.length-1);
const chart='<svg viewBox="0 0 350 210" role="img" aria-label="Progressione della versione minor: '+esc(data.progressione.map(d=>d.minor).join(', '))+'">'+[0,30,60,90,120].map(n=>{const y=175-n*1.25;return '<path d="M35 '+y+' H330" stroke="currentColor" opacity=".18"/><text x="30" y="'+(y+3)+'" text-anchor="end" font-size="9">'+n+'</text>'}).join('')+'<polyline class="track" points="'+data.progressione.map((d,i)=>(chartX(i))+','+(175-d.minor*1.25)).join(' ')+'"/>'+data.progressione.map((d,i)=>{const x=chartX(i),y=175-d.minor*1.25;return '<circle class="point" cx="'+x+'" cy="'+y+'" r="4"><title>'+esc(d.data)+': '+d.minor+'</title></circle><text x="'+x+'" y="'+(y-9)+'" text-anchor="middle" font-size="10">'+d.minor+'</text><text x="'+x+'" y="194" text-anchor="middle" font-size="9">'+esc(d.data)+'</text>'}).join('')+'</svg>';
const c=data.concept;
const mock='<figure><figcaption>Concept dell’interfaccia · Mira Evolution Atlas</figcaption><div class="concept"><h3>Evolution Atlas</h3><div class="tabs">'+c.schede.map((s,i)=>link(['#cronologia','#roadmap','#fonti','#alternative'][i],s)).join('')+'</div><svg viewBox="0 0 300 245" role="img" aria-label="Concept: GUI e ritorno alla GUI Checked"><path d="M36 17 V229" stroke="#80d6b1" stroke-width="3"/><path d="M36 55 H72 V94 H110 V177 H36" stroke="#9daeff" stroke-width="2" fill="none"/><path d="M72 94 H183 V136" stroke="#ffc875" stroke-width="2" stroke-dasharray="5 4" fill="none"/><path d="M36 109 H69 V138" stroke="#b7bdc8" stroke-dasharray="4 3" fill="none"/>'+c.nodi.map(([v,t],i)=>{const y=[17,55,109,149,177,229][i];return '<a href="#v-'+esc(v)+'"><circle cx="36" cy="'+y+'" r="5" fill="#80d6b1"/><text x="26" y="'+(y+3)+'" font-size="9" text-anchor="end">'+esc(v)+'</text><text x="'+(i===0||i===5?49:122)+'" y="'+(y+4)+'" font-size="11">'+esc(t)+'</text></a>'}).join('')+'<text x="118" y="87" font-size="11">Rendering ibrido</text><a href="#r1"><rect x="126" y="136" width="170" height="33" rx="6" fill="#4b3d2b" stroke="#ffc875"/><text x="211" y="149" text-anchor="middle" font-size="10">Specializzazione completa</text><text x="211" y="161" text-anchor="middle" font-size="9">In sospeso</text></a></svg><div class="selection"><small>VERSIONE SELEZIONATA</small><br><strong>'+esc(c.selezione)+'</strong><br>'+esc(c.dettagli.join(' · '))+'</div></div><figcaption>Bozza concettuale, non una schermata già implementata nella ricostruzione originale.</figcaption></figure>';
const evidence=JSON.parse(readFileSync(resolve(root,'docs/evolution/evidence.json'),'utf8'));
const graph=evolutionTree(data,evidence);
copyFileSync(resolve(root,'docs/evolution/evidence.json'),resolve(evo,'evidence.json'));
const tree=renderEvolutionTree(data,graph,esc);
writeFileSync(resolve(evo,'tree.json'),JSON.stringify(graph,null,2)+'\n');
const body='<p class="eyebrow">MIRA / DOCUMENTAZIONE / EVOLUZIONE</p><h1>'+esc(data.titolo)+'</h1><p class="meta">'+esc(data.periodo)+'</p>'+data.introduzione.map(p).join('')+'<p>'+legend+'</p><nav aria-label="Indice">'+[['mappa','Mappa'],['albero','Albero'],['cronologia','Cronologia'],['roadmap','Roadmap'],['alternative','PR alternative'],['ritmo','Ritmo'],['concept','Concept'],['fonti','Fonti e limiti']].map(([id,t])=>link('#'+id,t)).join(' ')+'</nav><section id="mappa"><h2>1. La grande mappa evolutiva</h2><figure>'+map+'<figcaption>Linea verde: evoluzione principale. Diramazioni tratteggiate: percorsi laterali, obiettivi parzialmente raggiunti o rinviati. Non rappresentano necessariamente branch Git. Seleziona un nodo per approfondire.</figcaption></figure></section>'+tree+'<section id="cronologia"><h2>2. Cronologia completa delle versioni</h2>'+eras+'</section><section id="roadmap"><h2>3. Atlante dei rami incompiuti</h2><p>Questa è forse la parte più preziosa della ricostruzione: tutto ciò che rischiamo di dimenticare continuando a sviluppare nuove funzionalità.</p>'+road+'</section><section id="alternative"><h2>4. I rami alternativi rimasti nel repository</h2><p>Non tutte le deviazioni sono puramente concettuali. Alcune hanno lasciato vere pull request non integrate.</p>'+table(['PR','Percorso alternativo','Stato'],data.alternative.map(a=>({id:'pr-'+a.pr,cells:[link(a.url,'#'+a.pr),esc(a.titolo),esc(a.stato)]})))+'<p>La presenza di una PR aperta non implica necessariamente che la funzionalità manchi: in alcuni casi è stata portata avanti attraverso un’altra PR. Non chiuderei o integrerei automaticamente questi rami senza confrontarne i diff.</p></section><section id="ritmo"><h2>5. Come è cambiato il ritmo di sviluppo</h2><figure><h3>Progressione del linguaggio</h3><figcaption>Numero progressivo della versione minor documentata</figcaption>'+chart+'<details><summary>Dati del grafico</summary>'+table(['Data','Minor'],data.progressione.map(d=>({cells:[esc(d.data),esc(d.minor)]})))+'</details><div class="stats"><div><strong>'+esc(data.versioneAttuale)+'</strong>Versione attuale nel package.json</div><div><strong>'+data.pullRequestEsaminate+'</strong>PR esaminate per titolo e stato</div></div></figure>'+p(data.ritmo)+'</section><section id="concept"><h2>6. '+esc(c.titolo)+'</h2>'+p(c.introduzione)+mock+'<p>Ogni nodo dovrebbe permettere di consultare:</p><ul>'+c.obiettivi.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul>'+p(c.nota)+'</section><section id="fonti"><h2>Fonti e limiti della ricostruzione</h2><ul>'+data.fonti.map(f=>'<li>'+link(f.url,f.titolo)+'</li>').join('')+'</ul>'+data.limiti.map(p).join('')+'<p class="meta">'+esc(data.provenienza)+'</p><p><strong>'+esc(data.conclusione)+'</strong></p><p class="note">Fotografia storica del '+esc(data.fotografia)+', non un indicatore live del repository. Le roadmap sono ricostruzioni editoriali, non impegni di implementazione.</p><p>'+link('../../design-notes.html#notebook-0','Dal Knowledge Graph alle astrazioni statiche')+'</p></section>';
writeFileSync(resolve(evo,'index.html'),html(data.titolo,body,'../style.css',nav,'<script src="app.js" defer></script>'));
copyFileSync(resolve(root,'docs/evolution/data.json'),resolve(evo,'data.json'));
copyFileSync(resolve(root,'docs/evolution/app.js'),resolve(evo,'app.js'));
copyFileSync(resolve(root,'docs/site.css'),resolve(dest,'style.css'));
copyFileSync(resolve(root,'docs/offline.js'),resolve(dest,'offline.js'));
const journeysDir=resolve(dest,'journeys');
mkdirSync(journeysDir,{recursive:true});
const journeysConfig=JSON.parse(readFileSync(resolve(root,'docs/journeys/paths.json'),'utf8'));
const journeys=buildJourneys(journeysConfig,evidence);
writeFileSync(resolve(journeysDir,'data.json'),JSON.stringify(journeys,null,2)+'\n');
writeFileSync(resolve(journeysDir,'index.html'),html(journeys.titolo,renderJourneys(journeys,esc),'../style.css',link('../','Documentazione')+' '+link('../evolution/','Atlante dell’evoluzione')+' '+link('data.json','Dati JSON'),'<script src="app.js" defer></script>'));
copyFileSync(resolve(root,'docs/journeys/app.js'),resolve(journeysDir,'app.js'));
const usageDir=resolve(dest,'usage');
mkdirSync(usageDir,{recursive:true});
const usageContext={};
runInNewContext(readFileSync(resolve(root,'dist/studio/compiler.js'),'utf8'),usageContext);
const usage=buildUsageIndex(root,usageContext.MiraStudioCompiler);
// Feature-to-selector relationships are explicit editorial contracts, not
// inferred from unrelated calls occurring in the feature's teaching examples.
const featureManifest=JSON.parse(readFileSync(resolve(root,'catalog/manifest.json'),'utf8'));
const usageIds=new Set(usage.occurrences.map(x=>x.symbolId));
for(const feature of featureManifest.features)for(const selector of feature.usageSelectors??[]){
 if(!usageIds.has('native:'+selector))throw Error('Feature usage link has no native occurrence: '+feature.id+' / '+selector);
}
writeFileSync(resolve(usageDir,'data.json'),JSON.stringify(usage,null,2)+'\n');
const knowledgeDir=resolve(dest,'knowledge');
mkdirSync(knowledgeDir,{recursive:true});
const {html:knowledgeHtml,...knowledge}=buildKnowledgeGraph(root,usageContext.MiraStudioCompiler,usage,'js',true);
writeFileSync(resolve(knowledgeDir,'index.html'),html('Mira Knowledge Graph',knowledgeHtml,'../style.css',link('../','Documentazione')+' '+link('../usage/','Usage Index')+' '+link('graph.json','Grafo JSON')));
writeFileSync(resolve(knowledgeDir,'graph.json'),JSON.stringify(knowledge,null,2)+'\n');
console.log('Knowledge Graph: '+knowledge.graph.nodes.length+' nodes, '+knowledge.graph.edges.length+' edges, audit valid.');
writeFileSync(resolve(usageDir,'index.html'),html('Mira Usage Index',renderUsage(root,usageContext.MiraStudioCompiler,usage),'../style.css',link('../','Documentazione')+' '+link('data.json','Dati JSON')));
// Mira Doc specimen: checked, repository-owned reactive view. No browser compiler.
const docSpecimen=resolve(dest,'mira-doc');
mkdirSync(docSpecimen,{recursive:true});
for(const file of ['index.html','checkpoint.js','checkpoint.mira','checkpoint-model.mira','note.mira','inspector.js','inspector.mira','static-example.mira'])
 copyFileSync(resolve(root,'docs/mira-doc',file),resolve(docSpecimen,file));
const docLibrary=readFileSync(resolve(root,'lib/doc.mira'),'utf8');
writeFileSync(resolve(docSpecimen,'doc.mira'),docLibrary);
const docSource=readFileSync(resolve(root,'docs/mira-doc/checkpoint.mira'),'utf8');
const checkpointModel=readFileSync(resolve(root,'docs/mira-doc/checkpoint-model.mira'),'utf8');
const docModules=JSON.stringify({'lib/doc.mira':docLibrary,'docs/mira-doc/checkpoint-model.mira':checkpointModel});
const docEnvironment=createDocStaticEnvironment(usageContext.MiraStudioCompiler,[
 {key:'checkpoint',source:docSource,modules:docModules,stateVersion:1},
 {key:'note',source:readFileSync(resolve(root,'docs/mira-doc/note.mira'),'utf8'),modules:docModules}
]);
const {docStaticManifest,docStaticHost,catalog,catalogScript,bundles,programs}=docEnvironment;
const semantic=usageContext.MiraStudioCompiler.semanticTokens(docSource,null,docModules);
if(!semantic.ok)throw Error('Mira Doc semantic source: '+semantic.message);
const semanticReport=JSON.parse(semantic.output);
if(semanticReport.resolution!=='resolved-selectors')throw Error('Mira Doc semantic resolution failed: '+JSON.stringify(semanticReport.diagnostic));
if(semanticReport.typing!=='checked')throw Error('Mira Doc type inspection failed: '+JSON.stringify(semanticReport.typeDiagnostic));
const specimenPath=resolve(docSpecimen,'index.html');
const specimen=readFileSync(specimenPath,'utf8');
const semanticMarker='<!-- MIRA_SEMANTIC_SOURCE -->';
if(specimen.split(semanticMarker).length!==2)throw Error('Missing or duplicated semantic source marker');
const typesMarker='<!-- MIRA_DECLARATION_TYPES -->';
if(specimen.split(typesMarker).length!==2)throw Error('Missing or duplicated declaration types marker');
const typeRows=semanticReport.types.declarations.map(d=>'<tr><th scope="row"><code>'+esc(d.name)+'</code></th><td><code>'+esc(d.type)+'</code></td></tr>').join('');
writeFileSync(specimenPath,specimen.replace(semanticMarker,()=>renderSemanticCode(docSource,semanticReport,{idPrefix:'checkpoint-source'})).replace(typesMarker,()=>typeRows));
writeFileSync(resolve(docSpecimen,'checkpoint-tokens.json'),JSON.stringify(semanticReport,null,2)+'\n');
const modelSemantic=usageContext.MiraStudioCompiler.semanticTokens(checkpointModel);
if(!modelSemantic.ok)throw Error('Mira Doc model semantic source: '+modelSemantic.message);
const modelReport=JSON.parse(modelSemantic.output);
if(modelReport.resolution!=='resolved-selectors'||modelReport.typing!=='checked')throw Error('Mira Doc model semantic checking failed: '+JSON.stringify(modelReport));
const modelMarker='<!-- MIRA_CHECKPOINT_MODEL_SOURCE -->';
const modelPage=readFileSync(specimenPath,'utf8');
if(modelPage.split(modelMarker).length!==2)throw Error('Missing or duplicated model source marker');
writeFileSync(specimenPath,modelPage.replace(modelMarker,()=>renderSemanticCode(checkpointModel,modelReport,{idPrefix:'checkpoint-model-code'})));
writeFileSync(resolve(docSpecimen,'checkpoint-model-tokens.json'),JSON.stringify(modelReport,null,2)+'\n');
writeFileSync(resolve(docSpecimen,'island-catalog.js'),catalogScript);
for(const [key,asset] of Object.entries(catalog)){
 writeFileSync(resolve(docSpecimen,asset),bundles[key]);
 writeFileSync(resolve(root,'dist/doc-'+key+'.php'),programs[key].php);
}
const inspectorSource=readFileSync(resolve(root,'docs/mira-doc/inspector.mira'),'utf8');
const inspectorJs=usageContext.MiraStudioCompiler.compile(inspectorSource,'js',null,false,docModules,true);
const inspectorPhp=usageContext.MiraStudioCompiler.compile(inspectorSource,'php',null,false,docModules,true);
if(!inspectorJs.ok||!inspectorPhp.ok)throw Error('Mira Doc inspector compilation: '+(inspectorJs.message||inspectorPhp.message));
writeFileSync(resolve(docSpecimen,'inspector-program.js'),'globalThis.MiraDocInspector = (function(){\n'+inspectorJs.output+'\nreturn result;\n})();\n');
writeFileSync(resolve(root,'dist/doc-inspector.php'),inspectorPhp.output);

// Static document generation: only repository-owned checked Mira is executed.
// The reader receives HTML, never the generator or the native text adapters.
const staticLibrary=readFileSync(resolve(root,'lib/doc-static.mira'),'utf8');
const staticSource=readFileSync(resolve(root,'docs/mira-doc/static-example.mira'),'utf8');
const staticGraphLibrary=readFileSync(resolve(root,'lib/graph/graph.mira'),'utf8');
const staticModules=JSON.stringify({'lib/doc-static.mira':staticLibrary,'lib/graph/graph.mira':staticGraphLibrary,'docs/mira-doc/checkpoint-model.mira':checkpointModel});
const staticJs=usageContext.MiraStudioCompiler.compile(staticSource,'js',docStaticManifest,false,staticModules,true);
const staticPhp=usageContext.MiraStudioCompiler.compile(staticSource,'php',docStaticManifest,false,staticModules,true);
if(!staticJs.ok||!staticPhp.ok)throw Error('Mira Doc static compilation: '+(staticJs.message||staticPhp.message));
const staticReport=runInNewContext(staticJs.output+'\nresult',{__miraHost:docStaticHost},{timeout:2000});
if(typeof staticReport?.html!=='string'||!Array.isArray(staticReport.errors))throw Error('Invalid document render report');
if(staticReport.errors.length)throw Error('Invalid document references: '+JSON.stringify(staticReport.errors));
const staticHtml=staticReport.html;
// Validate structural references using the same program contract as the browser.
validateDocIslands(docEnvironment,staticReport.islands);
const staticMarker='<!-- MIRA_STATIC_DOCUMENT -->';
const staticPage=readFileSync(specimenPath,'utf8');
if(staticPage.split(staticMarker).length!==2)throw Error('Missing or duplicated static document marker');
writeFileSync(specimenPath,staticPage.replace(staticMarker,()=>staticHtml));
writeFileSync(resolve(docSpecimen,'doc-static.mira'),staticLibrary);
writeFileSync(resolve(docSpecimen,'graph.mira'),staticGraphLibrary);
writeFileSync(resolve(root,'dist/doc-static.php'),staticPhp.output);

 // Editable examples are a distinct document: no compiler loads until a reader requests it.
const examplesSource=readFileSync(resolve(root,'docs/mira-doc/editable-examples.mira'),'utf8');
const examplesJs=usageContext.MiraStudioCompiler.compile(examplesSource,'js',docStaticManifest,false,staticModules,true);
const examplesPhp=usageContext.MiraStudioCompiler.compile(examplesSource,'php',docStaticManifest,false,staticModules,true);
if(!examplesJs.ok||!examplesPhp.ok)throw Error('Mira Doc examples compilation: '+(examplesJs.message||examplesPhp.message));
const examplesReport=runInNewContext(examplesJs.output+'\nresult',{__miraHost:docStaticHost},{timeout:2000});
if(examplesReport.errors.length||examplesReport.islands.length)throw Error('Invalid example document');
const exampleHosts={console:JSON.parse(readFileSync(resolve(root,'sdk/console-host.json'),'utf8')),gui:JSON.parse(readFileSync(resolve(root,'sdk/gui-host.json'),'utf8'))};
for(const [source,mode] of [["numbers = [1, 2, 3, 4, 5];\nresult = collect: numbers, with: (_ * 2);",'console'],["import \"lib/gui.mira\";\nlog \"Avvio GUI\";\ncounter: n = column: [\n  title: \"Mira counter\",\n  text: n,\n  button: \"+1\", update: {old | log (old + 1)}\n];\nrender (state: 0, view: (counter: _));",'gui']]){
 for(const target of ['js','php']){
  const checked=usageContext.MiraStudioCompiler.compile(source,target,JSON.stringify(exampleHosts[mode]),true,null,true);
  if(!checked.ok)throw Error('Mira Doc '+mode+' '+target+' fixture: '+checked.message);
 }
}
const exampleChrome=readFileSync(resolve(root,'docs/mira-doc/example-chrome.mira'),'utf8');
const exampleChromeModules=JSON.stringify({'lib/gui-components.mira':readFileSync(resolve(root,'lib/gui-components.mira'),'utf8')});
for(const target of ['js','php']){
 const compiled=usageContext.MiraStudioCompiler.compile(exampleChrome,target,null,false,exampleChromeModules,true);
 if(!compiled.ok)throw Error('Mira Doc example chrome '+target+': '+compiled.message);
 if(target==='js')writeFileSync(resolve(docSpecimen,'example-chrome.js'),'globalThis.MiraDocExampleChrome = (function(){\n'+compiled.output+'\nreturn result;\n})();\n');
 else writeFileSync(resolve(root,'dist/doc-example-chrome.php'),compiled.output);
}
const examplePage=html('Esempi editabili in Mira Doc','<p class="eyebrow">MIRA DOC / ESEMPI</p><h1>Esempi editabili in Mira Doc</h1><h2>Editor nativo leggero</h2>'+examplesReport.html,'../style.css',link('./','Mira Doc')+' '+link('../','Documentazione')+' '+link('editable-examples.mira','Sorgente del documento'),'<script src="../../ui-host.js" defer></script><script src="example-chrome.js" defer></script><script src="examples.js" defer></script>').replace('</head>','<link rel="stylesheet" href="../../atelier-tokens.css"><link rel="stylesheet" href="../../mira-atelier.css"><link rel="stylesheet" href="examples.css"></head>');
writeFileSync(resolve(docSpecimen,'examples.html'),examplePage);
for(const file of ['editable-examples.mira','example-chrome.mira','examples.js','examples.css'])copyFileSync(resolve(root,'docs/mira-doc',file),resolve(docSpecimen,file));
writeFileSync(resolve(docSpecimen,'example-hosts.json'),JSON.stringify(exampleHosts));
const exampleWorker=readFileSync(resolve(root,'studio/ide/ide-analysis-worker.js'),'utf8').replace("importScripts('./compiler.js');","const url=new URL('../../compiler.js',location.href);const edition=new URL(location.href).searchParams.get('doc-build');if(edition)url.searchParams.set('doc-build',edition);importScripts(url.href);");
writeFileSync(resolve(docSpecimen,'example-compile-worker.js'),exampleWorker);
// Existing generic preview; no compiler needed inside the sandbox.
const examplePreview=readFileSync(resolve(root,'studio/ui-preview.html'),'utf8').replace(/<script src="\.\/compiler\.js"><\/script>/,'').replace(/(src|href)="\.\//g,'$1="../../').replace('<details id="renderer-inspector">','<details id="renderer-inspector" hidden>');
writeFileSync(resolve(docSpecimen,'example-preview.html'),examplePreview);

// Soil is a real Mira-authored static document, using the existing Doc renderer.
const soilDir=resolve(dest,'soil');
mkdirSync(soilDir,{recursive:true});
const soilSource=readFileSync(resolve(root,'docs/mira-doc/soil.mira'),'utf8');
const lessonComparison=JSON.parse(readFileSync(resolve(root,'dist/lesson-storage-comparison.json'),'utf8'));
const measureLines=[['lesson legacy js',lessonComparison.targets.js.legacyBytes],['lesson soil js',lessonComparison.targets.js.soilBytes],['lesson legacy php',lessonComparison.targets.php.legacyBytes],['lesson soil php',lessonComparison.targets.php.soilBytes]];
if(measureLines.some(([,n])=>!Number.isSafeInteger(n)||n<0||n>1000000000))throw Error('Invalid Soil source measure');
const measureDocs=process.env.MIRA_MEASURE_DOCS==='true';
const unmeasured=version=>({schemaVersion:version,status:'not-measured',reason:'Use the dedicated Mira Soil performance workflow (MIRA_MEASURE_DOCS=true).',revision:process.env.GITHUB_SHA??null});
const measurements=measureDocs?readDocMeasurements():null;
const storageBenchmark=measurements?.storage??unmeasured(2);
const unavailableRow=width=>[Array.from({length:width},(_,i)=>i===0?'Non misurato':'n.d.')];
const benchmarkRows=[];
for(const [target,data] of Object.entries(storageBenchmark.targets??{})){
 for(const scenario of storageBenchmark.workload.scenarios){
  const row=data.scenarios?.[scenario.id];
  benchmarkRows.push([target==='js'?'Node / Map':'PHP / filesystem',scenario.label,
   row?(row.legacy.medianNs/1000).toFixed(3):'non misurato',
   row?(row.soil.medianNs/1000).toFixed(3):'non misurato',
   row&&row.legacy.medianNs>0?(row.soil.medianNs/row.legacy.medianNs).toFixed(2)+'x':'n.d.']);
 }
}
const comparisonRows=[],emittedRows=[],representationRows=[],providerRows=[];
for(const [target,data] of Object.entries(storageBenchmark.targets??{})){
 for(const scenario of storageBenchmark.workload.scenarios){
  const row=data.scenarios?.[scenario.id];
  const fmt=k=>row?.[k]?(row[k].medianNs/1000).toFixed(3):'n.d.';
  comparisonRows.push([target==='js'?'Node / Map':'PHP / filesystem',scenario.label,fmt('soilBeforeFields'),fmt('soilBeforeMatch'),fmt('soilBeforeBlocks'),fmt('soilBeforeForwarding'),fmt('soil')]);
  representationRows.push([target==='js'?'Node / Map':'PHP / filesystem',scenario.label,fmt('soil'),fmt('soilScalarExperimental')]);
  providerRows.push([target==='js'?'Node / Map':'PHP / filesystem',scenario.label,fmt('soil'),fmt('soilExtern')]);
 }
 for(const kind of ['soilBeforeFields','soilBeforeMatch','soilBeforeBlocks','soilBeforeForwarding','soil','soilScalarExperimental','soilExtern']){
  const row=storageBenchmark.compilerComparison.emitted[target][kind];
  emittedRows.push([target.toUpperCase(),kind==='soil'?'Option / Text Host':kind==='soilScalarExperimental'?'Scalare sperimentale':kind==='soilExtern'?'Option / Text Extern':kind==='soilBeforeFields'?'Prima delle proiezioni':kind==='soilBeforeMatch'?'Prima del match':kind==='soilBeforeBlocks'?'Prima dei blocchi':'Prima degli inoltri',row?String(row.bytes):'n.d.',row?String(row.handlerReferences):'n.d.',row?String(row.fieldGuardSites):'n.d.']);
 }
}
const {decoder,generated}=buildSoilJsonValidator(usageContext.MiraStudioCompiler);
const generatedMetrics={jsBytes:Buffer.byteLength(generated.js),phpBytes:Buffer.byteLength(generated.php),nodes:generated.nodes};
const jsonValidation={generated,report:measurements?.json??{...unmeasured(1),schema:decoder.schema,generated:generatedMetrics}};
assert.deepEqual(JSON.parse(JSON.stringify(jsonValidation.report.schema)),JSON.parse(JSON.stringify(decoder.schema)));
assert.deepEqual(JSON.parse(JSON.stringify(jsonValidation.report.generated)),JSON.parse(JSON.stringify(generatedMetrics)));
const jsonRows=[];
for(const [target,scenarios] of Object.entries(jsonValidation.report.targets??{}))for(const s of jsonValidation.report.workloads){
 const row=scenarios[s.id];
 jsonRows.push([target.toUpperCase(),s.label,(row.interpreted.medianNs/1000).toFixed(3),(row.specialized.medianNs/1000).toFixed(3),(row.interpreted.medianNs/row.specialized.medianNs).toFixed(2)+'x']);
}
const jsonCodecRows=[];
for(const [target,scenarios] of Object.entries(jsonValidation.report.codecComparison?.targets??{}))for(const s of jsonValidation.report.codecComparison.workloads){
 const row=scenarios[s.id];
 jsonCodecRows.push([target.toUpperCase(),s.label,(row.interpreted.medianNs/1000).toFixed(3),(row.specialized.medianNs/1000).toFixed(3),(row.interpreted.medianNs/row.specialized.medianNs).toFixed(2)+'x']);
}
const jsonSizes=[['JS',String(jsonValidation.report.generated.jsBytes)],['PHP',String(jsonValidation.report.generated.phpBytes)]];
const measureSource=measureLines.map(([name,n])=>name+' = '+n+';').join('\n')+'\nstorage benchmark rows = '+JSON.stringify(measureDocs?benchmarkRows:unavailableRow(5))+';\nstorage compiler rows = '+JSON.stringify(measureDocs?comparisonRows:unavailableRow(7))+';\nstorage emitted rows = '+JSON.stringify(measureDocs?emittedRows:unavailableRow(5))+';\nstorage representation rows = '+JSON.stringify(measureDocs?representationRows:unavailableRow(4))+';\nstorage provider rows = '+JSON.stringify(measureDocs?providerRows:unavailableRow(4))+';\njson validation rows = '+JSON.stringify(measureDocs?jsonRows:unavailableRow(5))+';\njson validator sizes = '+JSON.stringify(jsonSizes)+';\njson codec rows = '+JSON.stringify(measureDocs?jsonCodecRows:unavailableRow(5))+';\nstorage compiler status = '+JSON.stringify(!measureDocs?'Non misurato in questa build.':storageBenchmark.compilerComparison.status==='measured'?'Revisioni disponibili; confronto eseguito.':'Revisioni Git non disponibili: confronto storico non eseguito.')+';\n';
const soilModules=JSON.stringify({...JSON.parse(staticModules),'docs/mira-doc/soil-measures.mira':measureSource});
const soilJs=usageContext.MiraStudioCompiler.compile(soilSource,'js',docStaticManifest,false,soilModules,true);
const soilPhp=usageContext.MiraStudioCompiler.compile(soilSource,'php',docStaticManifest,false,soilModules,true);
if(!soilJs.ok||!soilPhp.ok)throw Error('Mira Soil document: '+(soilJs.message||soilPhp.message));
const soilReport=runInNewContext(soilJs.output+'\nresult',{__miraHost:docStaticHost},{timeout:2000});
if(typeof soilReport.html!=='string'||soilReport.errors.length||soilReport.islands.length)throw Error('Invalid Soil document');
const soilFiles=['lib/common/Data/Soil Storage Policy.mira','lib/storage/Providers/Soil Storage Browser.mira','lib/storage/Providers/Soil Storage Files.mira','lib/storage/soil-storage-host.js','lib/storage/storage-host.php'];
const soilData={schemaVersion:1,scope:'Selected handwritten sources, including legacy PHP implementation; not whole-library totals',files:soilFiles.map(path=>({path,lines:readFileSync(resolve(root,path),'utf8').trimEnd().split('\n').length})),performance:storageBenchmark.status,lessonImport:lessonComparison};
writeFileSync(resolve(soilDir,'data.json'),JSON.stringify(soilData,null,2)+'\n');
writeFileSync(resolve(soilDir,'storage-benchmark.json'),JSON.stringify(storageBenchmark,null,2)+'\n');
writeFileSync(resolve(soilDir,'json-validation.json'),JSON.stringify(jsonValidation.report,null,2)+'\n');
writeFileSync(resolve(soilDir,'json-validator.mjs'),jsonValidation.generated.js);
writeFileSync(resolve(soilDir,'json-validator.php'),jsonValidation.generated.php);
writeFileSync(resolve(soilDir,'soil.mira'),soilSource);
writeFileSync(resolve(soilDir,'soil-measures.mira'),measureSource);
writeFileSync(resolve(soilDir,'index.html'),html('Mira Soil','<p class="eyebrow">MIRA / DOCUMENTAZIONE / SOIL</p><h1>Mira Soil</h1><h2>La libreria fondamentale</h2>'+soilReport.html+'<p>'+link('soil.mira','Sorgente Mira Doc')+' · '+link('soil-measures.mira','Dati Mira della build')+' · '+link('data.json','Misure JSON')+' · '+link('storage-benchmark.json','Benchmark Storage JSON')+' · '+link('json-validation.json','Benchmark JSON')+' · '+link('json-validator.mjs','Validatore JS generato')+' · '+link('json-validator.php','Validatore PHP generato')+'</p>','../style.css',link('../','Documentazione')+' '+link('../../','Mira Studio')));
writeFileSync(resolve(root,'dist/doc-soil.php'),soilPhp.output);

// Static terminal guide. Compile the same document for both targets.
const mtrDir=resolve(dest,'mtr');
mkdirSync(mtrDir,{recursive:true});
const mtrSource=readFileSync(resolve(root,'docs/mira-doc/mtr.mira'),'utf8');
const mtrHead=process.env.GITHUB_EVENT_PATH && process.env.GITHUB_EVENT_NAME==='pull_request'
 ? JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH,'utf8')).pull_request.head.sha : process.env.GITHUB_SHA;
const mtrIndex={id:'mtr',titolo:'Strumenti · Mira Task Runner',url:'mtr/',dati:'mtr/data.json',descrizione:'Installa MTR, verifica la CLI e segui un turno di Codex Cloud.'};
const mtrRuns='https://github.com/Spyryto/Mira/actions/workflows/mtr.yml';
const mtrLink=/^[0-9]+$/.test(process.env.MTR_RUN_ID||'')?'https://github.com/Spyryto/Mira/actions/runs/'+process.env.MTR_RUN_ID:mtrRuns;
for(const target of ['js','php']){
 const compiled=usageContext.MiraStudioCompiler.compile(mtrSource,target,docStaticManifest,false,staticModules,true);
 if(!compiled.ok)throw Error('MTR document: '+compiled.message);
 if(target==='js'){
  const report=runInNewContext(compiled.output+'\nresult',{__miraHost:docStaticHost},{timeout:2000});
  assert.deepEqual([...report.errors],[]);
  assert.equal(report.islands.length,0);
  const sections=[...mtrSource.matchAll(/Section: \{id: "([^"]+)", heading: "([^"]+)"/g)];
  const nav=sections.map(([,id,title])=>link('#mira-doc-'+id,title)).join(' · ');
  const intro='<p class="eyebrow">MIRA / STRUMENTI</p><h1>Mira Task Runner</h1><nav aria-label="Indice">'+nav+'</nav><p>'+
    link(mtrLink,'Scarica mtr-portable dalla CI MTR')+(mtrHead?' · revisione '+esc(mtrHead.slice(0,7)):'')+'</p>';
  const footer='<p>'+link('mtr.mira','Sorgente Mira Doc')+' · '+link('https://github.com/Spyryto/Mira/releases/tag/sdk-v0.110.1','SDK per sviluppatori')+'</p>';
  writeFileSync(resolve(mtrDir,'index.html'),html(mtrIndex.titolo,intro+'<div class="terminal-guide">'+report.html+'</div>'+footer,'../style.css',link('../','Documentazione')+' '+link('../externs/','Native extern')));
 }
}
writeFileSync(resolve(mtrDir,'mtr.mira'),mtrSource);
writeFileSync(resolve(mtrDir,'data.json'),JSON.stringify({...mtrIndex,head:mtrHead,workflow:mtrLink},null,2)+'\n');
// Native extern documentation is static: no untrusted native code is run.
const externDir=resolve(dest,'externs');
mkdirSync(externDir,{recursive:true});
const externSource=readFileSync(resolve(root,'docs/mira-doc/externs.mira'),'utf8');
const textComparison=measurements?.text??unmeasured(2);
const chartDefinitions=[[{"label":"JS host","target":"js","kind":"legacy","metric":"bytes"},{"label":"JS extern","target":"js","kind":"extern","metric":"bytes"},{"label":"JS nativo","target":"js","kind":"native","metric":"bytes"},{"label":"PHP host","target":"php","kind":"legacy","metric":"bytes"},{"label":"PHP extern","target":"php","kind":"extern","metric":"bytes"},{"label":"PHP nativo","target":"php","kind":"native","metric":"bytes"}],[{"label":"Host","target":"js","kind":"legacy","metric":"ns"},{"label":"Extern","target":"js","kind":"extern","metric":"ns"},{"label":"Nativo","target":"js","kind":"native","metric":"ns"}],[{"label":"Host","target":"php","kind":"legacy","metric":"ns"},{"label":"Extern","target":"php","kind":"extern","metric":"ns"},{"label":"Nativo","target":"php","kind":"native","metric":"ns"}],[{"label":"Host","target":"js","kind":"legacy","metric":"throughput"},{"label":"Extern","target":"js","kind":"extern","metric":"throughput"},{"label":"Nativo","target":"js","kind":"native","metric":"throughput"}],[{"label":"Host","target":"php","kind":"legacy","metric":"throughput"},{"label":"Extern","target":"php","kind":"extern","metric":"throughput"},{"label":"Nativo","target":"php","kind":"native","metric":"throughput"}],[{"label":"Host","target":"js","kind":"legacy","metric":"relative"},{"label":"Extern","target":"js","kind":"extern","metric":"relative"},{"label":"Nativo","target":"js","kind":"native","metric":"relative"}],[{"label":"Host","target":"php","kind":"legacy","metric":"relative"},{"label":"Extern","target":"php","kind":"extern","metric":"relative"},{"label":"Nativo","target":"php","kind":"native","metric":"relative"}],[{"label":"JS host","target":"js","kind":"legacy","metric":"total bytes"},{"label":"JS extern","target":"js","kind":"extern","metric":"total bytes"},{"label":"JS nativo","target":"js","kind":"native","metric":"total bytes"},{"label":"PHP host","target":"php","kind":"legacy","metric":"total bytes"},{"label":"PHP extern","target":"php","kind":"extern","metric":"total bytes"},{"label":"PHP nativo","target":"php","kind":"native","metric":"total bytes"}]];
const chartWords=['one','two','three','four','five','six','seven','eight'];
const textChartSource=chartDefinitions.map((entries,i)=>{
 const points=measureDocs?entries.map(e=>{
   const row=textComparison.targets[e.target][e.kind];
   const value=e.metric==='total bytes'?row.totalBytes:e.metric==='bytes'?row.bytes:e.metric==='ns'?row.medianNs:e.metric==='throughput'?row.callsPerSecond:Math.round(row.relativeToNative*100);
   return {label:e.label,value};
 }):[];
 return 'text chart '+chartWords[i]+' points ([Doc Chart Point]) = '+JSON.stringify(points)+';';
}).join('\n')+'\n';

const compositionRows=measureDocs?['js','php'].map(target=>{
  const rows=textComparison.targets[target],before=rows.externBeforeComposition,after=rows.extern;
  return [target.toUpperCase(),before?String(before.bytes):'n.d.',String(after.bytes),before?(before.medianNs/1000).toFixed(3):'n.d.',(after.medianNs/1000).toFixed(3),before?String(before.compositionWrappers.length):'n.d.',after.compositionWrappers?String(after.compositionWrappers.length):'n.d.'];
}):unavailableRow(7);
const nativeInlineRows=measureDocs?['js','php'].map(target=>{
 const rows=textComparison.targets[target],before=rows.externBeforeNative,after=rows.extern;
 return [target.toUpperCase(),before?String(before.bytes):'n.d.',String(after.bytes),before?(before.medianNs/1000).toFixed(3):'n.d.',(after.medianNs/1000).toFixed(3),before?String(before.rawBytesWrapper):'n.d.',after.rawBytesWrapper===undefined?'n.d.':String(after.rawBytesWrapper)];
}):unavailableRow(7);
const builtinRows=measureDocs?['js','php'].map(target=>{
 const rows=textComparison.targets[target],before=rows.externBeforeBuiltins,after=rows.extern;
 return [target.toUpperCase(),before?String(before.bytes):'n.d.',String(after.bytes),before?(before.medianNs/1000).toFixed(3):'n.d.',(after.medianNs/1000).toFixed(3),before?String(before.builtinWrappers.length):'n.d.',after.builtinWrappers?String(after.builtinWrappers.length):'n.d.'];
}):unavailableRow(7);
const textScalarSource=measureDocs?['js','php'].flatMap(target=>['legacy','extern','native'].flatMap(kind=>{
  const row=textComparison.targets[target][kind];
  return [['text '+target+' '+kind+' bytes',row.bytes],['text '+target+' '+kind+' total bytes',row.totalBytes],['text '+target+' '+kind+' ns',row.medianNs],['text '+target+' '+kind+' throughput',row.callsPerSecond],['text '+target+' '+kind+' relative',Math.round(row.relativeToNative*100)]];
})).map(([name,value])=>name+' = '+value+';').join('\n')+'\n':'';
const textMeasureSource='text measurements available = '+measureDocs+';\n'+textChartSource+textScalarSource+'text composition rows = '+JSON.stringify(compositionRows)+';\ntext native inline rows = '+JSON.stringify(nativeInlineRows)+';\ntext builtin rows = '+JSON.stringify(builtinRows)+';\n';
const externModules=JSON.stringify({...JSON.parse(staticModules),'docs/mira-doc/extern-text-measures.mira':textMeasureSource});
writeFileSync(resolve(externDir,'extern-text-measures.mira'),textMeasureSource);
writeFileSync(resolve(externDir,'text-comparison.json'),JSON.stringify(textComparison,null,2)+'\n');
for(const target of ['js','php']){
 const compiled=usageContext.MiraStudioCompiler.compile(externSource,target,docStaticManifest,false,externModules,true);
 if(!compiled.ok)throw Error('Mira extern document: '+compiled.message);
 if(target==='js'){
  const report=runInNewContext(compiled.output+'\nresult',{__miraHost:docStaticHost},{timeout:2000});
  if(typeof report.html!=='string'||report.errors.length||report.islands.length)throw Error('Invalid extern document');
  writeFileSync(resolve(externDir,'index.html'),html('Mira · Native extern','<p class="eyebrow">MIRA / DOCUMENTAZIONE / COMPILATORE</p><h1>Native extern</h1><p id="mira-doc-mtr">Esempio da terminale con extern Node · '+link('../mtr/','Mira Task Runner')+'</p><h2>Interoperabilità statica</h2>'+report.html+'<p>'+link('externs.mira','Sorgente Mira Doc')+' · '+link('text-comparison.json','Confronto Text: stato e dati della misurazione')+' · '+link('extern-text-measures.mira','Misure in Mira')+'</p>','../style.css',link('../','Documentazione')+' '+link('../../','Mira Studio')));
 }
}
writeFileSync(resolve(externDir,'externs.mira'),externSource);
writeFileSync(resolve(externDir,'data.json'),JSON.stringify({schemaVersion:1,status:'experimental',forms:['expression','body'],checked:true,permission:'allowExterns',inline:'php-exact-text-builtins'},null,2)+'\n');

// Full-stack guide: exact source data from the verified application, not
// duplicated snippets. No PHP execution in the browser or additional runtime.
const applicationDir=resolve(dest,'applications');
const applicationFiles=[
 ['schema.sql','inventory schema'],['Statements.mira','inventory statements'],
 ['App.mira','inventory server'],['Protocol.mira','inventory protocol'],
 ['services.mira','inventory services'],['Client.mira','inventory client'],
 ['Project.mira','inventory project']
];
mkdirSync(resolve(applicationDir,'source'),{recursive:true});
const applicationSources=applicationFiles.map(([name,selector])=>({
 name,selector,source:readFileSync(resolve(root,'examples/inventory',name),'utf8')
}));
const applicationData={schemaVersion:1,profile:'sqlite-rpc-table',source:'examples/inventory',
 files:applicationSources.map(({name,source})=>({name,lines:source.trimEnd().split('\n').length,url:'source/'+name}))};
const applicationModule=applicationSources.map(({selector,source})=>selector+' = '+JSON.stringify(source)+';').join('\n')+
 '\nrpc table transition source = '+JSON.stringify(readFileSync(resolve(root,'sdk/rpc-table-transition.mira'),'utf8'))+';'+
 '\ninventory lines = ['+applicationData.files.map(f=>'{label: '+JSON.stringify(f.name)+', value: '+f.lines+'}').join(', ')+'];\n';
const applicationSource=readFileSync(resolve(root,'docs/mira-doc/application-guide.mira'),'utf8');
const applicationModules=JSON.stringify({...JSON.parse(staticModules),'docs/mira-doc/application-sources.mira':applicationModule});
const applicationJs=usageContext.MiraStudioCompiler.compile(applicationSource,'js',docStaticManifest,false,applicationModules,true);
const applicationPhp=usageContext.MiraStudioCompiler.compile(applicationSource,'php',docStaticManifest,false,applicationModules,true);
if(!applicationJs.ok||!applicationPhp.ok)throw Error('Mira application guide: '+(applicationJs.message||applicationPhp.message));
const applicationReport=runInNewContext(applicationJs.output+'\nresult',{__miraHost:docStaticHost},{timeout:2000});
if(typeof applicationReport.html!=='string'||applicationReport.errors.length||applicationReport.islands.length)throw Error('Invalid application guide');
for(const f of applicationSources)writeFileSync(resolve(applicationDir,'source',f.name),f.source);
writeFileSync(resolve(applicationDir,'data.json'),JSON.stringify(applicationData,null,2)+'\n');
writeFileSync(resolve(applicationDir,'application-guide.mira'),applicationSource);
writeFileSync(resolve(applicationDir,'application-sources.mira'),applicationModule);
writeFileSync(resolve(applicationDir,'index.html'),html('Costruire una applicazione full-stack','<p class="eyebrow">MIRA / DOCUMENTAZIONE / APPLICAZIONI</p><h1>Costruire una applicazione full-stack</h1><h2>Laboratorio inventario</h2>'+applicationReport.html+'<h2>Sorgenti completi da salvare</h2><ul>'+applicationData.files.map(f=>'<li>'+link(f.url,f.name)+' · '+f.lines+' righe</li>').join('')+'</ul><p>'+link('application-guide.mira','Sorgente Mira Doc')+' · '+link('application-sources.mira','Dati Mira della build')+' · '+link('data.json','Indice JSON')+'</p>','../style.css',link('../','Documentazione')+' '+link('../soil/','Mira Soil')+' '+link('../../','Mira Studio')));
writeFileSync(resolve(root,'dist/doc-applications.php'),applicationPhp.output);


const index={schemaVersion:1,lingua:'it',titolo:'Mira · Documentazione centrale',sezioni:[mtrIndex,{id:'applications',titolo:'Costruire una applicazione full-stack',url:'applications/',dati:'applications/data.json',descrizione:'Guida progressiva con sette sorgenti reali, GUI checked, RPC, SQLite, transazioni e laboratorio locale.'},{id:'externs',titolo:'Native extern — interoperabilità statica',url:'externs/',dati:'externs/data.json',descrizione:'Firme Mira, espressioni e corpi nativi; confine di fiducia esplicito.'},{id:'soil',titolo:'Mira Soil — libreria fondamentale',url:'soil/',dati:'soil/data.json',descrizione:'Architettura, Text, Storage, migrazioni e misure dei sorgenti.'},{id:'knowledge',titolo:'Knowledge Graph — esplora le relazioni',url:'knowledge/',dati:'knowledge/graph.json',descrizione:'Grafo tipizzato in Mira: versioni, PR, questioni, ere, diramazioni, roadmap, percorsi, passi, file, simboli, occorrenze e feature.'},{id:'usage',titolo:'Usage Index — utilizzi reali',url:'usage/',dati:'usage/data.json',descrizione:'Riferimenti risolti dal compilatore nel catalogo e nei programmi reali, con posizioni e contesto sorgente.'},{id:'evolution',titolo:'Atlante dell’evoluzione',url:'evolution/',dati:'evolution/data.json',grafo:'evolution/tree.json',descrizione:'Versioni, diramazioni, decisioni e roadmap dal primo commit.'},{id:'journeys',titolo:'Percorsi di sviluppo',url:'journeys/',dati:'journeys/data.json',descrizione:'Storia progettuale a corsie: PR reali, passi ipotizzati senza data e ritorni al tronco.'}]};
writeFileSync(resolve(dest,'index.json'),JSON.stringify(index,null,2)+'\n');
writeFileSync(resolve(dest,'index.html'),html(index.titolo,'<p class="eyebrow">MIRA / DOCUMENTAZIONE</p><h1>'+esc(index.titolo)+'</h1><p>Il punto di accesso alla documentazione centrale di Mira, leggibile da persone e programmi.</p>'+index.sezioni.map(s=>'<article class="panel"><h2>'+link(s.url,s.titolo)+'</h2>'+p(s.descrizione)+link(s.dati,'Dati JSON')+'</article>').join('')+'<article class="panel"><h2>'+link('mira-doc/','Mira Doc — sistema documentale a componenti')+'</h2><p>Proposta progettuale, catalogo visuale e prototipo statico/dinamico.</p></article>'+'<article class="panel"><h2>'+link('../design-notes.html#notebook-0','Dal Knowledge Graph alle astrazioni statiche')+'</h2><p>Decisioni, perché, alternative e residui delle discussioni.</p></article><p>'+link('index.json','Indice delle sezioni in JSON')+'</p>','style.css',link('../','Mira Studio')));
console.log('Documentazione centrale: '+data.ere.reduce((n,e)=>n+e.versioni.length,0)+' versioni, '+data.roadmap.length+' roadmap; dist/studio/docs');

 // An ordinary local build has no fabricated timing report. CI replaces this
 // placeholder before packaging, and both forms are valid offline assets.
writeFileSync(resolve(docSpecimen,'island-benchmark.json'),JSON.stringify({schemaVersion:1,status:'not-measured',reason:'Run scripts/benchmark-doc-islands.mjs after building Studio.'},null,2)+'\n');
export const docOfflineAssets=[
 'index.html','index.json','style.css','offline.js','mtr/index.html','mtr/mtr.mira','mtr/data.json','externs/index.html','externs/data.json','externs/externs.mira','externs/text-comparison.json','externs/extern-text-measures.mira','applications/index.html','applications/data.json','applications/application-guide.mira','applications/application-sources.mira',...applicationFiles.map(([name])=>'applications/source/'+name),'soil/index.html','soil/data.json','soil/soil.mira','soil/soil-measures.mira','soil/storage-benchmark.json','soil/json-validation.json','soil/json-validator.mjs','soil/json-validator.php',
 'evolution/index.html','evolution/data.json','evolution/tree.json','evolution/evidence.json','evolution/app.js',
 'journeys/index.html','journeys/data.json','journeys/app.js',
 'usage/index.html','usage/data.json','knowledge/index.html','knowledge/graph.json',
 ...['index.html','examples.html','examples.js','examples.css','example-chrome.js','example-chrome.mira','editable-examples.mira','example-hosts.json','example-compile-worker.js','example-preview.html','checkpoint.js','checkpoint.mira','checkpoint-model.mira','note.mira','inspector.js','inspector.mira','static-example.mira','doc.mira','doc-static.mira','graph.mira','checkpoint-tokens.json','checkpoint-model-tokens.json','island-catalog.js','inspector-program.js','island-benchmark.json',...Object.values(catalog)].map(file=>'mira-doc/'+file)
].map(path=>'./docs/'+path);
