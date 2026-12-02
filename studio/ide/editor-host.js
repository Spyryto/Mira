import {basicSetup} from 'codemirror';
import {EditorState,RangeSetBuilder} from '@codemirror/state';
import {EditorView,Decoration,ViewPlugin,hoverTooltip,keymap} from '@codemirror/view';
import {autocompletion,snippetCompletion,startCompletion,completionKeymap} from '@codemirror/autocomplete';
import {setDiagnostics} from '@codemirror/lint';
import {diagnosticPath,diagnosticRange,optionalAccessEdit} from './diagnostic-location.js';
import {indentWithTab,indentMore,indentLess,undo,redo,isolateHistory} from '@codemirror/commands';
import {openSearchPanel} from '@codemirror/search';
import {indentUnit} from '@codemirror/language';
import {tokenizeMira} from '../syntax-highlight.js';
import {examples,catalogExamplesFrom,ideExampleSupported} from '../examples.js';
import {checkedGuiHostJson,checkedConsoleHostJson} from '../../dist/studio/checked-host.js';
import {astTreeNodes} from '../ast-inspector.js';
import {createTreeHost,fileTreeNodes} from '../tree-host.js';
import {tree_rows__selected} from '../../dist/ide/editor-services.js';
import {ide_panel_layout,ide_editor_toolbar,ide_editing_toolbar,ide_build_toolbar__command,ide_example_picker__open_example,ide_source_import__command,ide_token_inspector__command,ide_ast_stats} from '../../dist/ide/ide-layout.js';
import {studioNavigation,studioDensities,studio_density,studio_workspace_actions} from '../../dist/ide/editor-services.js';
import {ideInitial,ide_invalidate,ide_document_changed,ide_choose_target__in,ide_choose_gui__in,ide_primary_intent,ide_request_build__in,ide_accepts_build__revision__in,ide_compiled__ok__code__message__timing,ide_executed__ok__output__timing,ide_preview_event__message__in,ide_interrupt__in,ide_build_view} from '../../dist/ide/editor-services.js';
import {fieldContext,fieldRows,formatSchema} from './field-context.js';
import {editor_complete__from,editor_lookup__from,editor_tooltip,editor_templates,editor_fields__prefix__from,editor_field_lookup__name__from,editor_field_tooltip,editor_signature__returning,editor_visible__globals,editor_diagnostic_advice__proof} from '../../dist/ide/editor-services.js';

import {openWorkspaceStorage,projectPrefix,projectStorageKey,browserProjects,createBrowserProject,createBrowserProjectCopy,projectSelectionKey,buildOptions,withBuildOptions,update,get,modulesFor,newFile,importSource,validate,readFolder,saveDisk,logical,recoverWorkbench} from './workspace-host.js';
import {desktopEnabled,openDesktop,saveDesktop} from './desktop-host.js';
import {applyIdeTheme,ideThemeNames} from './ide-theme.js';
const $=id=>document.getElementById(id);
// Mount once, before initializing CodeMirror inside the native editor slot.
const slots=Object.fromEntries(['workspace','editor','inspector'].map(name=>[
 name,()=>document.importNode($('slot-'+name).content.firstElementChild,true)
]));
const shell=globalThis.MiraUiHost.createUiHost(document,$('ide-layout'),console.error,undefined,undefined,slots);
const compact=matchMedia('(max-width:850px)');
shell.render(ide_panel_layout(compact.matches));
// Name the native disclosure wrappers for the editor's existing adapters.
document.querySelector('#ide-layout nav').closest('details').id='workspace-tree';
document.querySelector('#ide-layout aside').closest('details').id='inspector-panel';
// Native binding of Mira navigation and the shared canonical Cozy provider.
$('studio-navigation').replaceChildren(...studioNavigation.map(item=>{
 const a=document.createElement('a');a.textContent=item.label;a.href=item.href;
 if(item.active)a.setAttribute('aria-current','page');return a;
}));
const themeSelect=$('studio-theme');
const atelierThemes=['Atelier','Atelier scuro','Atelier scuro incassato'];
const alternatives=document.createElement('optgroup');alternatives.label='Temi sperimentali';alternatives.append(...ideThemeNames().map(name=>new Option(name,name)));
themeSelect.replaceChildren(...atelierThemes.map(name=>new Option(name,name)),alternatives);
function applyTheme(name){themeSelect.value=applyIdeTheme(document.documentElement,name);}

let savedTheme='Atelier';try{savedTheme=localStorage.getItem('mira-ide:theme:v2')??savedTheme}catch{}
applyTheme(savedTheme);
themeSelect.onchange=()=>{applyTheme(themeSelect.value);try{localStorage.setItem('mira-ide:theme:v2',themeSelect.value)}catch{}};
const densitySelect=$('studio-density');
densitySelect.replaceChildren(...studioDensities.map(d=>new Option(d.name,d.name)));
function applyDensity(name){
 const d=studio_density(name);
 for(const [key,value] of Object.entries(d))if(key!=='name')document.documentElement.style.setProperty('--density-'+key,value+'px');
 densitySelect.value=d.name;
 document.documentElement.dataset.density=d.name==='Compatta'?'compact':d.name==='Comoda'?'comfortable':'normal';
}
let savedDensity=compact.matches?'Compatta':'Normale';
try{savedDensity=localStorage.getItem('mira-ide:density:v1')??savedDensity}catch{}
applyDensity(savedDensity);
densitySelect.onchange=()=>{applyDensity(densitySelect.value);try{localStorage.setItem('mira-ide:density:v1',densitySelect.value)}catch{}};


const initial='double: x (Number) -> Number = x * 2;\nitems = [1, 2, 3];\nresult = collect: items, with: {x | double: x};';
let workspace,localSession=null,localError='',selectedProject='';
try{
 if(desktopEnabled)workspace={format:1,active:'App.mira',files:[{path:'App.mira',source:''}]};
 else{
  try{selectedProject=sessionStorage.getItem(projectSelectionKey)||'';}catch{}
  localSession=openWorkspaceStorage(localStorage,initial,projectStorageKey(selectedProject));workspace=localSession.workspace;
 }
}catch(error){localError=error.message;workspace={format:1,active:'programma.mira',files:[{path:'programma.mira',source:initial}]};}
const states=new Map();let folder=null,baseline=new Map(),diskBusy=false,desktopError='',desktopName='Cartella desktop';
const saved=get(workspace,workspace.active).source;
const moduleJson=()=>JSON.stringify(modulesFor(workspace));
// Opt-in checked render capability. No unrestricted host manifest.
let session=ideInitial;
function restoreBuildOptions(){
 const options=buildOptions(workspace.options);
 session=ide_choose_target__in(options.target,session);
 session=ide_choose_gui__in(options.gui,session);
 $('build-target').value=options.target;
 $('gui-host').checked=options.gui;
}
// Compatibility with earlier links. Consume the GUI hint once, and only
// when a named browser project was selected without persisted options.
if(!desktopEnabled){
 const url=new URL(location.href);
 if(url.searchParams.get('gui')==='1'){
  if(selectedProject&&!workspace.options&&!localError)workspace=withBuildOptions(workspace,{target:'js',gui:true});
  url.searchParams.delete('gui');try{history.replaceState(null,'',url);}catch{}
 }
}
restoreBuildOptions();
function saveBuildOptions(){
 if(!desktopEnabled){
  workspace=withBuildOptions(workspace,{target:session.target,gui:session.gui});
  saveLocal();
 }
}
const hostJson=()=>session.gui?checkedGuiHostJson:checkedConsoleHostJson;
function dirtyDiskCount(){return (desktopEnabled||folder)?workspace.files.filter(f=>baseline.get(f.path)!==f.source).length:0;}
function hasUnsavedDisk(){return dirtyDiskCount()>0;}
function renderSaveState(){
 const status=$('save-state'),dirty=dirtyDiskCount();
 const project=desktopEnabled?desktopName:folder?folder.name:selectedProject||'Workspace iniziale';
 $('active-project').textContent=project;
 $('active-project').title=project;
 $('download-source').disabled=desktopEnabled&&!desktopReady;
 const state=localError||desktopError?'error':diskBusy?'busy':(desktopEnabled&&!desktopReady)?'busy':dirty?'dirty':'saved';
 status.dataset.state=state;
 status.textContent=localError?'⚠ '+localError:desktopError?'⚠ '+desktopError:diskBusy?'Salvataggio su disco…':(desktopEnabled&&!desktopReady)?'Apertura cartella…':dirty?'● '+dirty+(dirty===1?' file da salvare su disco':' file da salvare su disco'):desktopEnabled||folder?'✓ Salvato su disco':'✓ Salvato nel browser';
 status.title=localError||desktopError||'';
 $('save-recovery').hidden=!localError;
 $('active-file').classList.toggle('unsaved',Boolean((desktopEnabled||folder)&&baseline.get(workspace.active)!==get(workspace,workspace.active).source));
}
function saveLocal(){
 if(!desktopEnabled&&localSession)try{localSession.save(workspace);localError='';}catch(error){localError=error.message;}
 if(localError)$('persistence').textContent='Salvataggio locale non disponibile: '+localError+' · esporta il progetto.';
 else $('persistence').textContent=desktopEnabled?(hasUnsavedDisk()?'Modifiche non salvate su disco':'Workspace desktop · tutti i file salvati'):'Salvato nel browser'+(folder?' · '+folder.name:'');
 renderSaveState();
}
const fileTree=createTreeHost($('files'),id=>switchFile(id.slice(5)));
function renderFiles(){
 $('active-file').textContent=workspace.active;
 fileTree.render(tree_rows__selected(fileTreeNodes(workspace.files),'file:'+workspace.active));
}
function switchFile(path){
 if(path===workspace.active)return;
 states.set(workspace.active,editor.state);workspace={...workspace,active:path};
 lastValid=[];inspected=[];validRevision=-1;fieldCache=null;scopeCache=null;$('symbols').replaceChildren();
 editor.setState(states.get(path)||EditorState.create({doc:get(workspace,path).source,extensions}));
 renderFiles();saveLocal();analyze(editor);

}
function replaceWorkspace(next){
 workspace=validate(next);restoreBuildOptions();states.clear();lastValid=[];inspected=[];validRevision=-1;fieldCache=null;scopeCache=null;$('symbols').replaceChildren();
 editor.setState(EditorState.create({doc:get(workspace,workspace.active).source,extensions}));renderFiles();saveLocal();analyze(editor);
}
const worker=new Worker('./ide-analysis-worker.js');
let lastValid=[],validRevision=-1,timer,api=[],inspected=[];
const first=label=>label.split(':')[0];
const make=(label,signature,summary,snippet,origin,kind)=>({label,signature,summary,snippet,origin,first:first(label),kind});
const signature=formatSchema;
// Join real AST parameter names with the compiler's structured type report.
function namedSignature(item,def,schema){
 const labels=def?.labels||item.label.slice(0,-1).split(':');
 if(!item.label.endsWith(':')||(!def?.parameters&&schema?.kind!=='Function'))return item;
 const types=schema?.kind==='Function'?schema.parameters:[];
 const names=def?.parameters||[];
 if(labels.length!==(types.length||names.length))return item;
 const parameters=labels.map((selector,i)=>({selector,name:names[i]||'',type:formatSchema(types[i])}));
 const rich=editor_signature__returning(parameters,formatSchema(schema?.result));
 return {...item,rich};
}
function appendSignature(parent,rich,compact=false){
 rich.parameters.forEach((parts,i)=>{
  if(i)parent.append(document.createTextNode(', '));
  for(const part of parts){
   if(!part.text||(compact&&part.role==='selector'))continue;
   const node=document.createElement(part.role==='parameter'?'em':'span');node.className='mira-signature-'+part.role;node.textContent=part.text;parent.append(node);
  }
 });
 if(rich.result){const span=document.createElement('span');span.className='mira-signature-type';span.textContent=' → '+rich.result;parent.append(span)}
}
const snippet=(label,params=[])=>label.endsWith(':')?label.slice(0,-1).split(':').map((part,i)=>part+': \x24{'+(params[i]||'arg'+(i+1))+'}').join(', '):'';
const candidates=()=>[...lastValid,...editor_templates.filter(t=>!lastValid.some(s=>s.label===t.label))];
const provenance=()=>validRevision===session.revision?'Documento verificato':'Ultima analisi valida (non aggiornata)';
function renderTooltip(item){
 const info=editor_tooltip(item),el=document.createElement('div');el.className='mira-tooltip';
 const title=document.createElement('strong');title.textContent=info.title;el.append(title);
 if(item.rich||info.detail){const pre=document.createElement('pre');pre.className='mira-signature';if(item.rich)appendSignature(pre,item.rich);else pre.textContent=info.detail;el.append(pre)}
 const p=document.createElement('div');p.textContent=info.description;el.append(p);
 const source=document.createElement('small');source.textContent=info.provenance;el.append(source);return el;
}
function refreshInspector(){
 const items=inspected.map(item=>item.origin==='Documento verificato'||item.origin==='Ultima analisi valida (non aggiornata)'?{...(lastValid.find(s=>s.label===item.label)||item),origin:lastValid.some(s=>s.label===item.label)?provenance():'Simbolo non presente nell’ultima analisi'}:item);
 $('inspect').replaceChildren(...items.map(renderTooltip));if(!items.length)$('inspect').textContent='Nessuna informazione semantica disponibile per questa selezione.';
}
function inspect(items){inspected=items;refreshInspector();setFocusMode(false);$('inspector-panel').open=true;if(compact.matches)$('inspect').scrollIntoView({block:'nearest'});}
function wordAt(state,pos){
 const line=state.doc.lineAt(pos),offset=pos-line.from;
 const left=line.text.slice(0,offset).match(/[A-Za-z_][A-Za-z_0-9]*$/)?.[0]||'';
 const right=line.text.slice(offset).match(/^[A-Za-z_0-9]*/)?.[0]||'';
 return {from:pos-left.length,to:pos+right.length,name:left+right};
}
function lookup(name){return editor_lookup__from(name,candidates()).map(x=>lastValid.includes(x)?{...x,origin:provenance()}:x)}
let requestId=0,fieldCache=null;
const pendingFields=new Map();
function fieldsFor(base){
 if(fieldCache?.base===base)return fieldCache.promise;
 const request=++requestId;
 const promise=new Promise(resolve=>{pendingFields.set(request,resolve);worker.postMessage({kind:'fields',request,source:base,modules:moduleJson(),host:hostJson()});});
 fieldCache={base,promise};return promise;
}
const pendingScopes=new Map();
let scopeCache=null;
function queryScope(source,line,column){
 const key=JSON.stringify([source,line,column,moduleJson(),hostJson()]);
 if(scopeCache?.key===key)return scopeCache.promise;
 const request=++requestId;
 const promise=new Promise(resolve=>{pendingScopes.set(request,resolve);worker.postMessage({kind:'scope',request,source,line,column,modules:moduleJson(),host:hostJson()});});
 scopeCache={key,promise};return promise;
}
function localSuggestions(report,probe=false){
 return (report?.bindings||[]).map(x=>make(x.name,probe?'':x.type,
   probe?'Binding lessicale visibile; tipo da verificare nel sorgente completo.':'Binding lessicale verificato dal compilatore.',
   '',probe?'Contesto con segnaposto':'Scope lessicale verificato','variable'));
}
async function lookupAt(state,pos){
 const w=wordAt(state,pos),site=fieldContext(state.doc.toString(),w.to);
 if(!site){
   if(w.name){const line=state.doc.lineAt(w.from);const report=await queryScope(state.doc.toString(),line.number,w.from-line.from+1);
     if(report?.found){const local=editor_lookup__from(w.name,localSuggestions(report));if(local.length)return local;}}
   return lookup(w.name);
 }
 const rows=await fieldsFor(site.base);
 return editor_field_lookup__name__from(site.receiver,site.prefix,rows).map(editor_field_tooltip);
}
async function complete(context){
 const before=context.state.doc.lineAt(context.pos).text.slice(0,context.pos-context.state.doc.lineAt(context.pos).from);
 const path=before.match(/^\s*import\s+([A-Za-z_][A-Za-z_0-9 /]*|)$/);
 if(path){const prefix=path[1]||'',items=Object.keys(modulesFor(workspace)).map(name=>make(name,'','Modulo del progetto','','Workspace','namespace'));
  return {from:context.pos-prefix.length,options:editor_complete__from(prefix,items.map(item=>({...item,first:item.label}))).map(item=>({label:item.label,type:'namespace',apply:item.label})),filter:false};}

 const field=fieldContext(context.state.doc.toString(),context.pos);
 if(field){
   const rows=await fieldsFor(field.base);
   if(context.aborted||editor.state.doc!==context.state.doc)return null;
   const options=editor_fields__prefix__from(field.receiver,field.prefix,rows).map(editor_field_tooltip).map(item=>({label:item.label,type:'property',detail:item.signature,info:()=>renderTooltip(item)}));
   return {from:field.from,options,filter:false};
 }
 const prefix=context.matchBefore(/[A-Za-z_][A-Za-z_0-9]*/);
 if(!prefix&&!context.explicit)return null;
 const from=prefix?.from??context.pos;
 const match=prefix?.text??'';
 // Comments and strings must not offer language completions.
 const line=context.state.doc.lineAt(context.pos);
 const inToken=tokenizeMira(line.text.slice(0,context.pos-line.from)).at(-1);
 if(inToken?.kind==='comment'||inToken?.kind==='string')return null;
 // Ask the real checker first. A numeric probe may make an incomplete
 // identifier parseable; only its binding names, never inferred types, are used.
 let scope=null,probe=false;
 const source=context.state.doc.toString(),lineAt=context.state.doc.lineAt(from),column=from-lineAt.from+1;
 const end=wordAt(context.state,context.pos).to;
 if(match&&end>=context.pos)scope=await queryScope(source,lineAt.number,column);
 if(!scope?.found){
   const replacement=source.slice(0,from)+'0'+source.slice(end);
   const candidate=replacement.trimEnd().endsWith(';')?replacement:replacement+';';
   scope=await queryScope(candidate,lineAt.number,column);probe=true;
 }
 if(context.aborted||editor.state.doc!==context.state.doc)return null;
 const visible=scope?.found?editor_visible__globals(localSuggestions(scope,probe),candidates()):candidates();
 const items=editor_complete__from(match,visible);
 const options=items.map(item=>{
   const data=lastValid.includes(item)?{...item,origin:provenance()}:item;
   const option={label:item.label,type:item.kind,detail:item.rich?'':item.signature||item.origin,rich:item.rich,info:()=>renderTooltip(data)};
   return item.snippet?snippetCompletion(item.snippet,option):option;
 });
 return {from,options,filter:false};
}
function marks(state){
 const b=new RangeSetBuilder();let pos=0;
 for(const token of tokenizeMira(state.doc.toString())){
  const end=pos+token.text.length;
  if(token.kind!=='plain'&&end>pos)b.add(pos,end,Decoration.mark({class:'mira-syntax-'+token.kind}));
  pos=end;
 }
 return b.finish();
}
const syntax=ViewPlugin.fromClass(class{constructor(view){this.decorations=marks(view.state)}update(u){if(u.docChanged)this.decorations=marks(u.state)}},{decorations:x=>x.decorations});
function analyze(view){
 session=ide_document_changed(session);detachExecution();renderBuild();
 clearTimeout(timer);
 latestAst=null;astTree=null;$('ide-ast').textContent='Analisi…';
 invalidateTokens();invalidateAstStats();
 const rev=session.revision,source=view.state.doc.toString();
 inspected=inspected.filter(item=>item.kind!=='property'&&item.origin!=='Scope lessicale verificato'&&item.origin!=='Contesto con segnaposto');
 refreshInspector();
 $('status').textContent='Analisi…';$('status').className='status';
 clearDiagnosticReport();
 // A CodeMirror update listener cannot dispatch synchronously.
 queueMicrotask(()=>{if(rev===session.revision)editor.dispatch(setDiagnostics(editor.state,[]));});
 timer=setTimeout(()=>{
  worker.postMessage({revision:rev,source,modules:moduleJson(),host:hostJson()});
  requestTokens();
 },220);
}
const extensions=[
 basicSetup,syntax,autocompletion({override:[complete],activateOnTyping:true,addToOptions:[{position:90,render:option=>{if(!option.rich)return null;const span=document.createElement('span');span.className='mira-completion-signature';appendSignature(span,option.rich,true);return span}}]}),keymap.of(completionKeymap),indentUnit.of('  '),keymap.of([indentWithTab]),
 hoverTooltip(async(view,pos)=>{const state=view.state,w=wordAt(state,pos),items=await lookupAt(state,pos);return view.state.doc===state.doc&&items.length?{pos:w.from,end:w.to,above:true,create:()=>{const dom=document.createElement('div');dom.append(...items.map(renderTooltip));return {dom}}}:null}),
 EditorView.contentAttributes.of({'aria-label':'Codice sorgente Mira','spellcheck':'false','autocapitalize':'off'}),
 EditorView.updateListener.of(update=>{if(update.docChanged){workspace=updateWorkspaceSource(update.state.doc.toString());saveLocal();fieldCache=null;analyze(update.view)}})
];
function updateWorkspaceSource(source){return update(workspace,workspace.active,source)}
const editor=new EditorView({parent:$('editor'),state:EditorState.create({doc:saved,extensions})});
// Presentation-only changes: preserve the same EditorView and EditorState.
function setFocusMode(enabled){
 const previous=document.body.classList.contains('ide-focus');
 if(enabled===previous)return;
 document.body.classList.toggle('ide-focus',enabled);
 $('focus-mode').setAttribute('aria-pressed',String(enabled));
 $('focus-mode').title=enabled?'Ripristina Workspace e Inspector':'Mostra solo il pannello editor';
 editor.requestMeasure();
}
$('focus-mode').onclick=()=>setFocusMode(!document.body.classList.contains('ide-focus'));
const fontSizes=[12,14,16,18,20,22,24],fontSelect=$('code-font-size');
const fontStorageKey='mira-ide:font-size:v1';
fontSelect.replaceChildren(...fontSizes.map(size=>new Option(size+' px',String(size))));
function applyCodeFont(size){
 const value=fontSizes.includes(size)?size:compact.matches?16:14;
 fontSelect.value=String(value);
 document.documentElement.style.setProperty('--code-font-size',value+'px');
 editor.requestMeasure();
}
let savedFont=compact.matches?16:14;
try{const stored=localStorage.getItem(fontStorageKey);if(stored!==null)savedFont=Number(stored);}catch{}
applyCodeFont(savedFont);
fontSelect.onchange=()=>{
 applyCodeFont(Number(fontSelect.value));
 try{localStorage.setItem(fontStorageKey,fontSelect.value);}catch{}
};
let fixSerial=0,pendingFix=null,fixWorker=null,fixDeadline=null;
function stopFixWorker(){
 clearTimeout(fixDeadline);fixDeadline=null;
 if(fixWorker)fixWorker.terminate();
 fixWorker=null;
}
function resetDiagnosticFix(){
 stopFixWorker();pendingFix=null;
 $('diagnostic-fix-verify').disabled=false;
 $('diagnostic-fix-apply').hidden=true;$('diagnostic-fix-apply').onclick=null;
 $('diagnostic-fix-status').textContent='';
}
function clearDiagnosticReport(){
 resetDiagnosticFix();$('diagnostic-fix').hidden=true;$('diagnostic-fix-verify').onclick=null;
 const advice=$('diagnostic-advice');advice.textContent='';advice.hidden=true;
 const jump=$('diagnostic-jump');jump.hidden=true;jump.onclick=null;
 const details=$('diagnostic-details');details.hidden=true;details.open=false;
 $('diagnostic-json').textContent='';$('diagnostic-copy-status').textContent='';
 const locations=$('diagnostic-locations');locations.replaceChildren();locations.hidden=true;
}
// Bind every destination to the same revision and exact source snapshot.
function bindDiagnosticJump(button,location,revision,label){
 const path=diagnosticPath(location,workspace.active,workspace.files,logical);
 if(!path)return false;
 const source=get(workspace,path)?.source;
 if(typeof source!=='string')return false;
 const targetDoc=path===workspace.active?editor.state.doc:EditorState.create({doc:source}).doc;
 if(!diagnosticRange(targetDoc,location))return false;
 button.textContent=label+' '+path+':'+location.line+':'+location.column;
 button.onclick=()=>{
  if(revision!==session.revision||get(workspace,path)?.source!==source)return;
  if(path!==workspace.active)switchFile(path);
  const target=diagnosticRange(editor.state.doc,location);if(!target)return;
  editor.dispatch({selection:{anchor:target.from,head:target.to},scrollIntoView:true});editor.focus();
 };
 return true;
}
// A candidate is never applied on the basis of a stale checker result.
function currentFix(f){
 return pendingFix===f&&f.revision===session.revision&&f.path===workspace.active&&
  f.source===editor.state.doc.toString()&&f.host===hostJson()&&f.modules===moduleJson()&&f.target===session.target;
}
function offerDiagnosticFix(d,revision){
 if(d.kind!=='optional_field_access'||diagnosticPath(d,workspace.active,workspace.files,logical)!==workspace.active)return;
 const panel=$('diagnostic-fix'),verify=$('diagnostic-fix-verify'),apply=$('diagnostic-fix-apply'),status=$('diagnostic-fix-status');
 panel.hidden=false;
 verify.onclick=()=>{
  const f={request:++fixSerial,revision,path:workspace.active,source:editor.state.doc.toString(),host:hostJson(),modules:moduleJson(),target:session.target,d};
  if(revision!==session.revision)return;
  resetDiagnosticFix();pendingFix=f;verify.disabled=true;apply.hidden=true;status.textContent='Verifica della proposta…';
  // Isolate speculative work from the live diagnostic/completion worker.
  const failed=message=>{
   if(pendingFix!==f)return;
   resetDiagnosticFix();status.textContent=message;
  };
  try{
   const current=new Worker('./ide-analysis-worker.js');fixWorker=current;
   current.onmessage=({data})=>{if(fixWorker===current)receiveFix(data);};
   current.onerror=event=>{event.preventDefault();failed('Verifica non disponibile: errore del worker.');};
   current.onmessageerror=()=>failed('Verifica non disponibile: risposta del worker non leggibile.');
   fixDeadline=setTimeout(()=>failed('Verifica interrotta: tempo limite superato.'),10000);
   current.postMessage({kind:'fix-tokens',revision,request:f.request,source:f.source});
  }catch{failed('Verifica non disponibile: impossibile avviare il worker.');}
 };
}
function receiveFix(data){
 const f=pendingFix;
 if(!f||data.request!==f.request||data.revision!==f.revision)return;
 const verify=$('diagnostic-fix-verify'),apply=$('diagnostic-fix-apply'),status=$('diagnostic-fix-status');
 if(!currentFix(f)){resetDiagnosticFix();status.textContent='Proposta non più attuale.';return;}
 function rejected(){resetDiagnosticFix();status.textContent='Nessuna correzione verificata per questo sorgente.';}
 if(data.kind==='fix-tokens'){
  if(!data.tokens.ok)return rejected();
  try{f.edit=optionalAccessEdit(editor.state.doc,f.d,JSON.parse(data.tokens.output));}catch{return rejected();}
  if(!f.edit)return rejected();
  const {from,to,insert}=f.edit;
  const source=f.source.slice(0,from)+insert+f.source.slice(to);
  fixWorker.postMessage({kind:'fix-check',revision:f.revision,request:f.request,source,target:f.target,host:f.host,modules:f.modules});
  return;
 }
 if(data.kind!=='fix-check')return rejected();
 stopFixWorker();verify.disabled=false;
 if(!data.ok)return rejected();
 status.textContent='Proposta verificata dal compilatore ('+f.target+'): sostituisci ~ con ~?. Il risultato diventa un Option; verifica che sia quello desiderato.';
 apply.hidden=false;
 apply.onclick=()=>{
  if(!currentFix(f)){apply.hidden=true;status.textContent='Proposta non più attuale.';return;}
  editor.dispatch({changes:f.edit,annotations:isolateHistory.of('full')});editor.focus();
 };
}
function showDiagnosticReport(d,revision){
 if(!d)return;
 const details=$('diagnostic-details'),json=$('diagnostic-json');
 // Keep the compiler payload intact, without inferred metadata or source.
 json.textContent=JSON.stringify(d,null,2);details.hidden=false;
 const advice=$('diagnostic-advice');
 const hints=editor_diagnostic_advice__proof(typeof d.kind==='string'?d.kind:'',typeof d.proof==='string'?d.proof:'');
 advice.textContent=hints.join(' ');advice.hidden=!hints.length;
 offerDiagnosticFix(d,revision);
 const locations=$('diagnostic-locations');
 const destinations=[];
 if(d.expression)destinations.push({location:{...d.expression,file:d.file},label:'Seleziona espressione:'});
 for(const related of d.related||[])destinations.push({location:related,label:related.role==='value'?'Seleziona valore:':'Vai a '+(related.role||'riferimento')+':'});
 for(const {location,label} of destinations){
  const button=document.createElement('button');button.type='button';
  if(bindDiagnosticJump(button,location,revision,label))locations.append(button);
 }
 locations.hidden=!locations.childElementCount;
 $('diagnostic-copy').onclick=async()=>{
  if(revision!==session.revision||details.hidden)return;
  const value=json.textContent;
  try{
   await navigator.clipboard.writeText(value);
   if(revision===session.revision)$('diagnostic-copy-status').textContent='JSON copiato.';
  }catch{
   if(revision!==session.revision)return;
   const range=document.createRange();range.selectNodeContents(json);
   const selection=window.getSelection();selection.removeAllRanges();selection.addRange(range);
   $('diagnostic-copy-status').textContent='JSON selezionato: usa il comando Copia del dispositivo.';
  }
 };
}
function showDiagnostic(checked,revision){
 const d=checked.ok?null:checked.diagnostic,path=diagnosticPath(d,workspace.active,workspace.files,logical);
 const range=path===workspace.active?diagnosticRange(editor.state.doc,d):null;
 editor.dispatch(setDiagnostics(editor.state,range?[{...range,severity:'error',message:d.message||checked.message}]:[]));
 clearDiagnosticReport();showDiagnosticReport(d,revision);
 const jump=$('diagnostic-jump');
 jump.hidden=!d||!bindDiagnosticJump(jump,d,revision,'Vai a');
}
worker.onmessage=({data})=>{
 if(data.kind==='build'){receiveBuild(data);return;}
 if(data.kind==='tokens'){receiveTokens(data);return;}
 if(data.kind==='scope'){
   const done=pendingScopes.get(data.request);pendingScopes.delete(data.request);
   if(done)done(data.checked.ok?JSON.parse(data.checked.output):null);return;
 }
 if(data.kind==='fields'){
   const done=pendingFields.get(data.request);pendingFields.delete(data.request);
   if(done)done(data.checked.ok?fieldRows(JSON.parse(data.checked.output)):[]);return;
 }
 if(data.revision!==session.revision)return;
 $('version').textContent='Mira '+data.version;
 const checked=data.checked;
 latestAst=data.ast.ok?JSON.parse(data.ast.output):null;
 $('ide-ast').textContent=latestAst?'Apri per esplorare la struttura.':data.ast.message;
 if(latestAst&&$('ast-details').open)renderCurrentAst();
 if(!latestAst)astStatsView.dispatch(()=>emptyAstStats('AST non disponibile: '+data.ast.message));
 else requestAstStats();
 if(checked.ok){
  const defs=data.ast.ok?JSON.parse(data.ast.output).definitions:[];
  lastValid=JSON.parse(checked.output).filter(x=>!x.file).map(x=>{
   const def=defs.find(d=>d.name===x.name&&d.line===x.line&&d.column===x.column);
   const name=x.module&&x.name.startsWith(x.module+' / ')?x.name.slice(x.module.length+3):x.name;
   const localDef=def?{...def,labels:def.labels?.map((label,i)=>i===0&&x.module&&label.startsWith(x.module+' / ')?label.slice(x.module.length+3):label)}:undefined;
   return namedSignature(make(name,x.type,'Tipo verificato dal compilatore.',snippet(name,localDef?.parameters),'Documento verificato',name.endsWith(':')?'function':'variable'),localDef,x.schema);
  });
  if(data.interfaces?.ok){
   const info=JSON.parse(data.interfaces.output),owner=JSON.parse(checked.output).find(x=>!x.file&&x.module)?.module;
   const rows=JSON.parse(checked.output);
   for(const edge of info.dependencies.filter(e=>e.from===owner&&e.kind==='import'&&e.file==null)){
    const surface=info.interfaces.find(m=>m.module===edge.to)?.surface;if(!surface)continue;
    const entries=edge.wildcard?surface.symbols.map(s=>({name:s.name,alias:s.name})):edge.names||[];
    for(const imported of entries){const symbol=surface.symbols.find(s=>s.name===imported.name);if(!symbol)continue;
     const name=imported.alias||imported.name;if(lastValid.some(s=>s.label===name))continue;
     const original=rows.find(x=>x.name===edge.to+' / '+symbol.name);const ast=defs.find(d=>d.name===original?.name&&d.file===original?.file);
     const localDef=ast?{...ast,labels:name.endsWith(':')?name.slice(0,-1).split(':'):undefined}:undefined;
     lastValid.push(namedSignature(make(name,formatSchema(symbol.schema),'Importato da '+edge.to, snippet(name,localDef?.parameters),'Documento verificato',symbol.kind==='selector'?'function':'variable'),localDef,symbol.schema));
    }
   }
  }
  validRevision=session.revision;
  $('symbols').replaceChildren(...lastValid.map(item=>{
   const b=document.createElement('button');b.textContent=item.label;b.onclick=()=>inspect([item]);return b;
  }));
 }
 refreshInspector();
 showDiagnostic(checked,data.revision);
 $('status').className=checked.ok?'status':'status error';
 $('status').textContent=checked.ok?'✓ Verificato · '+data.elapsed.toFixed(1)+' ms':checked.message+' · '+provenance();
};
// A native capability adapter for commands, not a second toolbar model.
// The Mira component owns labels, order, styles and click callbacks.
const editorCommands=Object.freeze({
 undo:()=>{undo(editor);editor.focus()},
 redo:()=>{redo(editor);editor.focus()},
 indent:()=>{indentMore(editor);editor.focus()},
 dedent:()=>{indentLess(editor);editor.focus()},
 search:()=>{editor.focus();openSearchPanel(editor)},
 complete:()=>{editor.focus();startCompletion(editor)},
 signature:async()=>{const state=editor.state,items=await lookupAt(state,state.selection.main.head);if(editor.state.doc===state.doc)inspect(items)}
});
function dispatchEditorCommand(name){
 if(!Object.hasOwn(editorCommands,name))throw Error('Unknown editor command: '+name);
 Promise.resolve(editorCommands[name]()).catch(error=>{$('status').textContent=String(error.message??error)});
 return name;
}
globalThis.MiraUiHost.createUiHost(document,$('editor-commands'),console.error)
 .render(ide_editor_toolbar(dispatchEditorCommand));
globalThis.MiraUiHost.createUiHost(document,$('editing-commands'),console.error)
 .render(ide_editing_toolbar(dispatchEditorCommand));
function renderApi(){
 const prefix=$('api-search').value.trim();
 const items=editor_complete__from(prefix,api).slice(0,40);
 $('api-results').replaceChildren(...items.map(item=>{const b=document.createElement('button');b.textContent=item.label+' · '+item.origin;b.onclick=()=>inspect([item]);return b}));
}
$('api-search').addEventListener('input',renderApi);
fetch('./reference.json').then(r=>{if(!r.ok)throw Error('HTTP '+r.status);return r.json();}).then(data=>{
 setExampleCatalog(catalogExamplesFrom(data));
 api=data.nativeApi.flatMap(group=>[...group.symbols,...group.types].map(x=>namedSignature(make(x.name,signature(x.schema),group.description,'',group.name,x.kind==='type'?'type':'function'),x.kind==='selector'?x:undefined,x.schema)));
 renderApi();
}).catch(()=>{$('api-results').textContent='Catalogo non disponibile.';$('example-status').textContent='Catalogo non disponibile. Restano gli esempi di base.';});

 // Native adapters: deliver events to the Mira session and project its view.
 // Handles never enter the pure model.
 let execution=null,executionTimer=null,previewFrame=null,latestAst=null,astTree=null;
 function renderCurrentAst(){
  if(!astTree){
   $('ide-ast').replaceChildren();
   astTree=createTreeHost($('ide-ast'));
   astTree.render(tree_rows__selected(astTreeNodes(latestAst),''));
  }
 }
 $('ast-details').ontoggle=()=>{if($('ast-details').open&&latestAst)renderCurrentAst();};

 // A separate, bounded worker runs only the fixed checked AST reducer.
 // The cached resolved AST belongs to this revision, including imported definitions.
 const emptyAstStats=status=>({status,metrics:[],definitions:[]});
 const astStatsView=globalThis.MiraUiHost.createUiHost(document,$('ast-stats'),console.error)
  .renderState(ide_ast_stats,emptyAstStats('Apri per calcolare le statistiche.'));
 const astStatsDisclosure=$('ast-stats').querySelector('details');
 let statsWorker=null,statsDeadline=null,statsRevision=-1;
 function cancelAstStats(){
  clearTimeout(statsDeadline);statsDeadline=null;
  if(statsWorker)statsWorker.terminate();statsWorker=null;
 }
 function invalidateAstStats(){
  cancelAstStats();statsRevision=-1;
  astStatsView.dispatch(()=>emptyAstStats('Analisi da aggiornare.'));
 }
 function requestAstStats(){
  if(!latestAst||!astStatsDisclosure.open||!$('inspector-panel').open||statsRevision===session.revision)return;
  const revision=session.revision;statsRevision=revision;
  astStatsView.dispatch(()=>emptyAstStats('Calcolo in Mira…'));
  const current=new Worker('./inspector-worker.js',{type:'module'});statsWorker=current;
  function finish(data){
   if(statsWorker!==current||revision!==session.revision)return;
   cancelAstStats();
   if(!data.ok){astStatsView.dispatch(()=>emptyAstStats('Statistiche non disponibili: '+data.message));return;}
   const report=data.stats,metrics=[
    ['Nodi totali',report.total],['Funzioni',report.functions],['Valori',report.values],
    ['Chiamate',report.calls],['Chiamate host',report.hostCalls],['Operatori binari',report.binary],
    ['Sezioni',report.sections],['Sezioni host',report.hostSections],['Sezioni operatore',report.operatorSections],['Applicazioni',report.applies]
   ].map(([label,value])=>({label,value}));
   const definitions=report.definitions.slice(0,30);
   astStatsView.dispatch(()=>({status:'Statistiche calcolate da Mira · AST risolto (import inclusi) · '+definitions.length+' di '+report.definitions.length+' definizioni',metrics,definitions}));
  }
  current.onmessage=event=>finish(event.data);
  current.onerror=()=>finish({ok:false,message:'Errore del worker.'});
  statsDeadline=setTimeout(()=>finish({ok:false,message:'Tempo massimo di 2 secondi superato.'}),2000);
  current.postMessage({mode:'checked',ast:latestAst});
 }
 astStatsDisclosure.addEventListener('toggle',requestAstStats);
 $('inspector-panel').addEventListener('toggle',requestAstStats);

 // Token report belongs to the active editor revision. The GUI is a normal
 // Mira view; the host only requests, pages and normalizes compiler data.
 const tokenPageSize=50,emptyTokens=status=>({status,rows:[],previousEnabled:false,nextEnabled:false});
 let tokenReport=null,tokenRevision=-1,tokenPage=0;
 const tokenView=globalThis.MiraUiHost.createUiHost(document,$('token-inspector'),console.error)
  .renderState(model=>ide_token_inspector__command(model,tokenCommand),emptyTokens('Apri per analizzare il sorgente.'));
 const tokenDisclosure=$('token-inspector').querySelector('details');
 function invalidateTokens(){
  tokenReport=null;tokenRevision=-1;tokenPage=0;
  tokenView.dispatch(()=>emptyTokens('Analisi da aggiornare.'));
 }
 function requestTokens(){
  if(!tokenDisclosure.open||!$('inspector-panel').open||tokenRevision===session.revision)return;
  tokenRevision=session.revision;
  tokenView.dispatch(()=>emptyTokens('Analisi lessicale…'));
  worker.postMessage({kind:'tokens',revision:tokenRevision,source:editor.state.doc.toString()});
 }
 function receiveTokens(data){
  if(data.revision!==session.revision||data.revision!==tokenRevision)return;
  if(!data.tokens.ok){tokenView.dispatch(()=>emptyTokens('Errore lessicale: '+data.tokens.message));return;}
  try{tokenReport=JSON.parse(data.tokens.output);}
  catch{tokenView.dispatch(()=>emptyTokens('Report del lexer non leggibile.'));return;}
  tokenPage=0;renderTokenPage();
 }
 function renderTokenPage(){
  if(!tokenReport)return;
  const total=tokenReport.length,start=tokenPage*tokenPageSize,end=Math.min(start+tokenPageSize,total);
  const rows=tokenReport.slice(start,end).map(t=>{
   const value=JSON.stringify(t.value)??'';
   return t.line+':'+t.column+' · '+t.kind+' · '+(value.length>240?value.slice(0,240)+'… (anteprima)':value);
  });
  tokenView.dispatch(()=>({status:total?'Token '+(start+1)+'–'+end+' di '+total:'Nessun token.',rows,previousEnabled:tokenPage>0,nextEnabled:end<total}));
 }
 function tokenCommand(command){
  if(tokenReport){
   if(command==='previous'&&tokenPage>0)tokenPage--;
   if(command==='next'&&(tokenPage+1)*tokenPageSize<tokenReport.length)tokenPage++;
   renderTokenPage();
  }
  return command;
 }
 tokenDisclosure.addEventListener('toggle',requestTokens);
 $('inspector-panel').addEventListener('toggle',requestTokens);

 // A single authoritative session. The renderer receives a projection,
 // never a second mutable copy of the application state.
 const buildActions=Object.freeze({compile:()=>requestBuild('compile'),run:()=>requestBuild('run'),
  preview:()=>requestBuild('preview'),stop:()=>interrupt('Esecuzione interrotta.')});
 function dispatchBuildCommand(name){
  if(!Object.hasOwn(buildActions,name))throw Error('Unknown build command: '+name);
  buildActions[name]();return name;
 }
 const controlsOf=v=>({runEnabled:v.runEnabled,previewEnabled:v.previewEnabled,stopEnabled:v.stopEnabled});
 const buildToolbar=globalThis.MiraUiHost.createUiHost(document,$('build-commands'),console.error)
  .renderState(controls=>ide_build_toolbar__command(controls,dispatchBuildCommand),controlsOf(ide_build_view(session)));

 function detachExecution(){
  clearTimeout(executionTimer);executionTimer=null;
  if(execution)execution.terminate();execution=null;
  previewFrame=null;$('preview-mount').replaceChildren();
 }
 function renderBuild(){
  const v=ide_build_view(session);
  $('build-panel').hidden=!v.visible;
  $('generated-code').textContent=v.code;$('build-status').textContent=v.status;$('run-result').textContent=v.output;
  $('download-generated').disabled=!v.code;
  const primary=ide_primary_intent(session);
  $('build-commands').dataset.primary=primary;
  $('primary-shortcut').textContent='Ctrl/⌘+Invio · '+({run:'Esegui',preview:'Anteprima UI',compile:'Compila'}[primary]);
  buildToolbar.dispatch(()=>controlsOf(v));
  $('preview-mount').hidden=!v.previewVisible;
  return v;
 }
 function requestBuild(intent){
  if(desktopEnabled&&!desktopReady)return;
  const next=ide_request_build__in(intent,session);
  if(next.serial===session.serial)return;
  session=next;detachExecution();renderBuild();
  $('generated-details').open=intent==='compile';
  worker.postMessage({kind:'build',request:session.serial,revision:session.revision,source:editor.state.doc.toString(),modules:moduleJson(),host:hostJson(),target:session.target,run:session.intent});
 }
 function receiveBuild(data){
  if(!ide_accepts_build__revision__in(data.request,data.revision,session))return;
  const built=data.built;
  session=ide_compiled__ok__code__message__timing(session,built.ok,built.output??'',built.message??'',data.elapsed.toFixed(1)+' ms');
  const view=renderBuild();
  if(view.effect==='preview')mountPreview(built);
  if(view.effect==='run')executeProgram(built);
 }
 function mountPreview(built){
  const frame=document.createElement('iframe');previewFrame=frame;
  frame.title='Anteprima interattiva Mira';frame.setAttribute('sandbox','allow-scripts');frame.referrerPolicy='no-referrer';
  frame.src='./ui-preview.html';$('preview-mount').append(frame);
  frame.addEventListener('load',()=>{if(previewFrame===frame)frame.contentWindow.postMessage({type:'mira-ui:run',code:built.output,mode:'generic'},'*');},{once:true});
 }
 function interrupt(message){
  session=ide_interrupt__in(message,session);detachExecution();renderBuild();
 }
 function finishExecution(current,ok,output,timing){
  if(execution!==current)return;
  session=ide_executed__ok__output__timing(session,ok,output,timing);
  detachExecution();renderBuild();
 }
 function executeProgram(built){
  const current=new Worker('./worker.js');execution=current;
  executionTimer=setTimeout(()=>{if(execution===current)interrupt('Interrotto: limite 2 secondi.');},2000);
  current.onmessage=({data:result})=>{
   const location=result.location?' · riga '+result.location.line+(result.location.file?' · '+result.location.file:''):'';
   finishExecution(current,result.ok,result.ok?result.output:result.message+location,Number.isFinite(result.executionMs)?' · '+result.executionMs.toFixed(2)+' ms':'');
  };
  current.onerror=()=>finishExecution(current,false,'Errore durante l’esecuzione.','');
  current.postMessage({code:built.output,locations:built.locations,resultBinding:built.resultBinding??null});
 }
 $('build-target').onchange=()=>{session=ide_choose_target__in($('build-target').value,session);saveBuildOptions();resetDiagnosticFix();detachExecution();renderBuild();};
 $('gui-host').onchange=()=>{session=ide_choose_gui__in($('gui-host').checked,session);saveBuildOptions();fieldCache=null;scopeCache=null;lastValid=[];inspected=[];validRevision=-1;$('symbols').replaceChildren();analyze(editor);};
 window.addEventListener('message',event=>{
  if(!previewFrame||event.source!==previewFrame.contentWindow||typeof event.data?.type!=='string'||!event.data.type.startsWith('mira-ui:'))return;
  session=ide_preview_event__message__in(event.data.type.slice(8),String(event.data.message??''),session);renderBuild();
  // This is a response to an explicit Preview command, not to ordinary
  // editor updates. Bring the sandbox into view once its initial UI is ready.
  if(event.data.type==='mira-ui:ready')previewFrame?.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
 });
 let workbenchDraft=null;
 if(!desktopEnabled)try{workbenchDraft=localStorage.getItem('mira-studio:source:v1')}catch{}
 // Bind checked descriptors once; native capability facts remain in the host.
 let desktopReady=false;
 const workspaceCapabilities=()=>({desktop:desktopEnabled,desktopReady,folderOpen:folder!==null,
  directoryPicker:typeof window.showDirectoryPicker==='function',draftAvailable:workbenchDraft!==null});
 const workspaceButtons=new Map();
 function renderWorkspaceActions(){
  for(const action of studio_workspace_actions(workspaceCapabilities())){
   let button=workspaceButtons.get(action.id);
   if(!button){button=document.createElement('button');button.type='button';button.id=action.id;
    workspaceButtons.set(action.id,button);$('workspace-actions').append(button);}
   if(button.textContent!==action.label)button.textContent=action.label;
   button.disabled=!action.enabled||(diskBusy&&['save-disk','open-folder','import-project'].includes(action.id))||(action.id==='open-folder'&&selectedProject!=='');button.hidden=!action.visible;
  }
 }
 // The existing Mira GUI renderer owns the picker state. Browser project I/O
 // remains a native capability and is never part of a view descriptor.
 const exampleItems=new Map(),examplePlaceholder='Scegli un esempio…';
 const examplePicker=globalThis.MiraUiHost.createUiHost(document,$('ide-examples'),console.error)
  .renderState(model=>ide_example_picker__open_example(model,openExample),{selected:examplePlaceholder,options:[examplePlaceholder],available:false});
 function setExampleCatalog(catalog=[]){
  exampleItems.clear();
  for(const item of [...examples,...catalog]){
   if(!ideExampleSupported(item))continue;
   let label=item.name,n=2;
   while(exampleItems.has(label)||label===examplePlaceholder)label=item.name+' ('+(n++)+')';
   exampleItems.set(label,item);
  }
  examplePicker.dispatch(model=>({...model,options:[examplePlaceholder,...exampleItems.keys()],selected:exampleItems.has(model.selected)?model.selected:examplePlaceholder}));
  updateExampleActions();
 }
 function updateExampleActions(){
  examplePicker.dispatch(model=>({...model,available:!desktopEnabled&&!folder&&!diskBusy}));
 }
 function openExample(label){
  const item=exampleItems.get(label);if(!item)return label;
  try{
   requireSavedProject();
   activateProject(createBrowserProjectCopy(localStorage,item.name,item.source,{target:'js',gui:item.expect?.kind==='ui'}));
   $('example-status').textContent='Copia aperta: '+selectedProject;
   examplePicker.dispatch(model=>({...model,selected:examplePlaceholder}));
  }catch(error){$('example-status').textContent=error.message;}
  return label;
 }
 setExampleCatalog();
 // Native file picker only; no custom file widget or second workspace.
 let sourceImportOrigin=null,sourceImportBusy=false;
 const sourceImportControl=globalThis.MiraUiHost.createUiHost(document,$('source-import-command'),console.error)
  .renderState(available=>ide_source_import__command(available,openSourcePicker),false);
 function sourceImportAvailable(){return !desktopEnabled&&!folder&&!diskBusy&&!sourceImportBusy&&!!localSession;}
 function updateSourceImport(){sourceImportControl.dispatch(()=>sourceImportAvailable());}
 function openSourcePicker(command){
  if(!sourceImportAvailable())return command;
  try{
   requireSavedProject();
   sourceImportOrigin={session:localSession,workspace};
   $('source-import-input').click();
  }catch(error){$('persistence').textContent=error.message;}
  return command;
 }
 $('source-import-input').oncancel=()=>{sourceImportOrigin=null;};
 $('source-import-input').onchange=async()=>{
  const input=$('source-import-input'),file=input.files[0],origin=sourceImportOrigin;
  sourceImportOrigin=null;
  if(!file){input.value='';return;}
  sourceImportBusy=true;updateSourceImport();
  try{
   if(file.size>1000000)throw Error('File troppo grande (massimo 1 MB).');
   const bytes=await file.arrayBuffer();
   let source;
   try{source=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);}
   catch{throw Error('Il file non è codificato in UTF-8.');}
   if(!origin||origin.session!==localSession||origin.workspace!==workspace||desktopEnabled||folder||diskBusy)
    throw Error('Il workspace è cambiato durante l’importazione.');
   requireSavedProject();
   const next=importSource(workspace,file.name,source);
   // Persist first, so a failed lease or quota never replaces the open editor.
   localSession.save(next);
   workspace={...next,active:workspace.active};
   switchFile(next.active);
   $('persistence').textContent='Importato: '+next.active+' · salvato nel browser';
  }catch(error){$('persistence').textContent=error.message;}
  finally{input.value='';sourceImportBusy=false;updateSourceImport();}
 };
 function renderProjects(){
  $('project-shelf').hidden=desktopEnabled;
  updateExampleActions();
  updateSourceImport();
  if(desktopEnabled)return;
  const select=$('browser-project');
  let names=[];
  try{names=browserProjects(localStorage);}catch{names=[''];}
  if(!names.includes(selectedProject))names.push(selectedProject);
  select.replaceChildren(...names.map(name=>{const option=document.createElement('option');option.value=name;option.textContent=name||'Workspace iniziale';return option;}));
  select.value=selectedProject;
  select.disabled=Boolean(folder)||diskBusy;
  $('new-project').disabled=Boolean(folder)||diskBusy;
  $('close-folder').hidden=!folder;
  $('close-folder').disabled=diskBusy;
 }
 function requireSavedProject(){
  if(desktopEnabled||folder||diskBusy)throw Error('Chiudi la cartella su disco prima di cambiare progetto.');
  saveLocal();
  if(localError)throw Error('Esporta la copia non salvata prima di cambiare progetto.');
 }
 function activateProject(name){
  const next=openWorkspaceStorage(localStorage,initial,projectStorageKey(name));
  selectedProject=name;localSession=next;localError='';
  try{sessionStorage.setItem(projectSelectionKey,name);}catch{}
  replaceWorkspace(next.workspace);renderProjects();renderWorkspaceActions();
 }
 $('browser-project').onchange=()=>{
  const name=$('browser-project').value;
  if(name===selectedProject)return;
  try{requireSavedProject();activateProject(name);}catch(error){$('persistence').textContent=error.message;renderProjects();}
 };
 $('new-project').onclick=()=>{
  const name=prompt('Nome del nuovo progetto');
  if(name===null)return;
  try{requireSavedProject();activateProject(createBrowserProject(localStorage,name));}
  catch(error){$('persistence').textContent=error.message;renderProjects();}
 };
 $('close-folder').onclick=()=>{
  if(!folder||diskBusy)return;
  saveLocal();
  if(localError)return;
  if(hasUnsavedDisk()&&!confirm('Chiudere la cartella? Le modifiche non scritte su disco rimangono nella copia browser.'))return;
  folder=null;baseline=new Map();renderProjects();renderWorkspaceActions();saveLocal();
 };
 renderProjects();
 renderWorkspaceActions();
 $('recover-workbench').onclick=()=>{
  try{
   if(folder||desktopEnabled)throw Error('Recupera la bozza in un workspace browser, non nella cartella su disco.');
   const next=recoverWorkbench(workspace,workbenchDraft);
   const old=workspace.active;
   if(next.active===old){saveLocal();return;}
   workspace={...next,active:old};switchFile(next.active);
  }catch(error){$('persistence').textContent=error.message;}
 };

renderFiles();saveLocal();analyze(editor);
$('new-file').onclick=()=>{
 const path=prompt('Percorso del nuovo file .mira (es. Music/Intervals.mira)');
 if(!path)return;
 try{const next=newFile(workspace,path.trim());workspace={...next,active:workspace.active};switchFile(next.active)}catch(error){$('persistence').textContent=error.message;}
};
if(typeof window.showDirectoryPicker!=='function')$('open-folder').title='Richiede un browser con File System Access; usa Importa/Esporta progetto.';
$('open-folder').onclick=async()=>{
 try{if(selectedProject!=='')throw Error('Seleziona Workspace iniziale prima di aprire una cartella.');const handle=await window.showDirectoryPicker({mode:'readwrite'});
  const result=await readFolder(handle);
  if(diskBusy||selectedProject!=='')throw Error('Il workspace è cambiato durante l’apertura.');
  if(!confirm('Aprire '+handle.name+' e sostituire il workspace locale? Esporta prima eventuali modifiche da conservare.'))return;
  folder=handle;baseline=new Map(result.workspace.files.map(f=>[f.path,f.source]));renderProjects();renderWorkspaceActions();replaceWorkspace(result.workspace);
  if(result.skipped.length)$('persistence').textContent='File ignorati: '+result.skipped.join(', ');
 }catch(error){if(error.name!=='AbortError')$('persistence').textContent=error.message}
};
$('save-disk').onclick=async()=>{
 if(diskBusy||$('save-disk').disabled)return;
 const file=get(workspace,workspace.active);
 diskBusy=true;renderProjects();renderWorkspaceActions();renderSaveState();
 try{
  if(desktopEnabled){await saveDesktop(file,baseline.get(file.path)??null);baseline.set(file.path,file.source);}
  else await saveDisk(folder,file,baseline);
  $('persistence').textContent='Scritto su disco: '+file.path;
 }catch(error){$('persistence').textContent=error.message;}
 finally{diskBusy=false;renderProjects();renderWorkspaceActions();renderSaveState();}
};
window.addEventListener('keydown',event=>{
 if(!(event.ctrlKey||event.metaKey)||event.altKey||event.shiftKey||event.isComposing)return;
 // Capture before CodeMirror's Mod-Enter insert-blank-line binding. Only
 // handle the shortcut inside the source editor, not in dialogs or forms.
 if(event.key==='Enter'&&editor.contentDOM.contains(event.target)){
  event.preventDefault();event.stopPropagation();
  if(!event.repeat)requestBuild(ide_primary_intent(session));
 }
},true);
window.addEventListener('keydown',event=>{
 if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='s'){
  event.preventDefault();
  if(desktopEnabled||folder){if(!$('save-disk').disabled)$('save-disk').click();}
  else saveLocal();
 }
});
window.addEventListener('storage',event=>{
 if(desktopEnabled)return;
 if(event.key===projectStorageKey(selectedProject)||event.key===null)saveLocal();
 if(event.key?.startsWith(projectPrefix)||event.key===null)renderProjects();
});
window.addEventListener('beforeunload',event=>{if(localError||diskBusy||hasUnsavedDisk()){event.preventDefault();event.returnValue='';}});
$('save-recovery').onclick=()=>$('export-project').click();
function downloadText(name,source,type='text/plain'){
 const url=URL.createObjectURL(new Blob([source],{type:type+';charset=utf-8'}));
 const a=document.createElement('a');a.href=url;a.download=name;
 document.body.append(a);try{a.click();}finally{a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}
}
$('download-source').onclick=()=>{
 if(desktopEnabled&&!desktopReady)return;
 downloadText(workspace.active.split('/').pop(),editor.state.doc.toString());
};
$('download-generated').onclick=()=>{
 const view=ide_build_view(session);
 if(!view.code)return;
 const name=workspace.active.split('/').pop().replace(/\.mira$/,'')+'.'+session.target;
 downloadText(name,view.code);
};
$('export-project').onclick=()=>downloadText(selectedProject?selectedProject+'.json':'mira-workspace.json',JSON.stringify(workspace,null,2),'application/json');
$('import-project').onclick=()=>$('project-input').click();
if(desktopEnabled){
 $('editor').inert=true;
 openDesktop().then(data=>{desktopName=data.name;baseline=new Map(Object.entries(data.baseline));replaceWorkspace(data.workspace);desktopReady=true;renderWorkspaceActions();renderSaveState();$('editor').inert=false;$('persistence').textContent='Cartella desktop: '+data.name;}).catch(error=>{desktopError=error.message;$('persistence').textContent=error.message;renderSaveState();});
}
$('project-input').onchange=async()=>{
 try{const file=$('project-input').files[0];if(!file)return;const next=validate(JSON.parse(await file.text()));
 if(diskBusy)throw Error('Attendi la conclusione del salvataggio su disco.');
  if(!confirm('Sostituire il workspace locale con il progetto importato?'))return;
 folder=null;baseline=new Map();renderProjects();renderWorkspaceActions();replaceWorkspace(next);
 }catch(error){$('persistence').textContent=error.message}finally{$('project-input').value=''}
};


// Direct IDE visits must be offline-ready without first visiting Workbench.
// Desktop uses a session-bound loopback host, not the public PWA cache.
if(!desktopEnabled&&'serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js',{scope:'./'}).catch(()=>{});
