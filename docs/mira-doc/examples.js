// Lightweight native editor. No compiler or execution worker until explicitly requested.
// Reuse the checked Studio compiler worker, console worker and generic GUI preview.
const edition=document.querySelector('meta[name="mira-doc-build"]')?.content;
function asset(path){
 const url=new URL(path,location.href);
 if(edition)url.searchParams.set('doc-build',edition);
 return url.href;
}
const el=(tag,text,attrs={})=>{
 const node=document.createElement(tag);
 if(text!==null)node.textContent=text;
 for(const [k,v] of Object.entries(attrs))node.setAttribute(k,v);
 return node;
};
const button=text=>el('button',text,{type:'button'});
const hosts=fetch(asset('example-hosts.json')).then(r=>{
 if(!r.ok)throw Error('Manifest degli esempi non disponibile');
 return r.json();
});
 // Handle offline/failed manifest even before an editor is opened.
hosts.catch(()=>{});
let compiler,serial=0;
const pending=new Map();
function stopCompiler(reason){
 compiler?.terminate();compiler=null;
 for(const p of pending.values()){clearTimeout(p.timer);p.reject(Error(reason));}
 pending.clear();
}
function compile(source,target,host){
 if(source.length>200000)return Promise.reject(Error('Sorgente troppo grande (200000 caratteri)'));
 if(!compiler){
  const current=new Worker(asset('example-compile-worker.js'));compiler=current;
  current.onmessage=({data})=>{
   const p=pending.get(data.request);if(!p)return;
   pending.delete(data.request);clearTimeout(p.timer);p.resolve(data.built);
  };
  current.onerror=()=>{if(compiler===current)stopCompiler('Compilatore non disponibile');};
 }
 const request=++serial;
 return new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>stopCompiler('Tempo di compilazione esaurito'),15000);
  pending.set(request,{resolve,reject,timer});
  compiler.postMessage({kind:'build',request,revision:request,source,target,host,modules:null});
 });
}

function activate(block,highlight){
 const original=block.querySelector('[data-example-source]');
 const initial=original.textContent,gui=block.dataset.docExample==='gui';
 const caption=block.querySelector('h3,h4,h5,h6')?.textContent||'Esempio Mira';
 const prefix='doc-example-'+(++serial);
 let revision=0,runSerial=0,diagnosticSerial=0,execution=null,timer=null,frame=null;
 const builds=new Map();
 const shell=el('div',null,{class:'doc-example-shell'});
 // One viewport for all four panes, independent of generated source length.
 const viewport=el('div',null,{class:'doc-example-viewport'});
 viewport.style.setProperty('--example-rows',String(Math.min(14,Math.max(3,initial.split('\n').length))));
 const heading=block.querySelector('h3,h4,h5,h6');
 const header=el('div',null,{class:'doc-example-heading'});
 const expand=button('⛶');
 expand.className='doc-example-expand';
 expand.setAttribute('aria-label','Espandi esempio');
 expand.setAttribute('title','Espandi esempio');
 expand.setAttribute('aria-expanded','false');
 heading.before(header);header.append(heading,expand);
 const expanded=el('dialog',null,{class:'doc-example-expanded','aria-labelledby':prefix+'-heading'});
 heading.id=prefix+'-heading';
 document.body.append(expanded);
 const anchor=document.createComment('example position');
 function moveExample(destination,before=null){
  const scrolls=[...block.querySelectorAll('textarea,pre')].map(node=>[node,node.scrollTop,node.scrollLeft]);
  destination.insertBefore(block,before);
  for(const [node,top,left] of scrolls){node.scrollTop=top;node.scrollLeft=left;}
  highlighter.syncScroll();gutter.scrollTop=input.scrollTop;
 }
 function restore(){
  if(!anchor.parentNode)return;
  moveExample(anchor.parentNode,anchor);anchor.remove();
  expand.textContent='⛶';expand.setAttribute('aria-expanded','false');
  expand.setAttribute('aria-label','Espandi esempio');expand.title='Espandi esempio';
  expand.focus({preventScroll:true});
 }
 expand.onclick=()=>{
  if(expanded.open){expanded.close();restore();return;}
  if(document.activeElement===input)input.blur();
  block.before(anchor);moveExample(expanded);
  expand.textContent='↙';expand.setAttribute('aria-expanded','true');
  expand.setAttribute('aria-label','Riduci esempio');expand.title='Riduci esempio';
  expanded.showModal();expand.focus({preventScroll:true});
 };
 expanded.addEventListener('close',restore);
 const tabs=el('div',null,{class:'mira-atelier doc-example-tabs'});
 const actions=el('div',null,{class:'mira-atelier doc-example-toolbar'});
 const names=['Mira','JavaScript','PHP','Output'];
 const panels=Object.fromEntries(names.map(name=>[name,el('div',null,{id:prefix+'-'+name.toLowerCase(),role:'region','aria-label':name})]));
 const input=el('textarea',null,{'aria-label':'Sorgente Mira: '+caption,rows:String(Math.min(14,Math.max(3,initial.split('\n').length))),wrap:'off',spellcheck:'false',autocapitalize:'off',autocomplete:'off'});
 input.value=initial;
 const editor=el('div',null,{class:'doc-example-editor'});
 const gutter=el('pre','',{'aria-hidden':'true',class:'doc-example-gutter'});
 const layer=el('div',null,{class:'doc-example-source-layer'});
 const mirror=el('pre','',{'aria-hidden':'true',class:'doc-example-highlight'});
 layer.append(mirror,input);editor.append(gutter,layer);
 panels.Mira.append(editor);
 const highlighter=highlight.mountMiraHighlight(input,mirror);
 function updateEditor(){
  highlighter.update();
  gutter.textContent=input.value.split('\n').map((_,i)=>i+1).join('\n');
  gutter.scrollTop=input.scrollTop;
 }
 updateEditor();input.addEventListener('scroll',()=>{gutter.scrollTop=input.scrollTop;});
 const generated={};
 for(const [language,name] of [['js','JavaScript'],['php','PHP']]){
  generated[language]=el('pre','',{'aria-label':name+' generato','data-example-generated':language});
  panels[name].append(generated[language]);
 }
 const output=el('pre','',{'aria-label':'Risultato','data-example-output':'',role:'log','aria-live':'polite'});
 panels.Output.append(output);
 const diagnostic=el('div',null,{class:'doc-example-diagnostic','data-compile-state':'idle'});
 const status=el('p','',{role:'status','aria-live':'polite',class:'doc-example-status'});
 diagnostic.append(el('div',null,{class:'doc-example-compile-line','aria-hidden':'true'}),status);
 function compileState(state,message=''){
  diagnostic.dataset.compileState=state;
  status.textContent=message;
  input.setAttribute('aria-invalid',String(state==='error'));
 }
 const dialog=el('dialog',null,{class:'doc-example-dialog','aria-labelledby':prefix+'-preview-title'});
 const title=el('strong',caption,{id:prefix+'-preview-title'}),close=button('Chiudi');
 const bar=el('div',null,{class:'doc-example-titlebar'});bar.append(title,close);
 const mount=el('div',null,{class:'doc-example-preview'});
 dialog.append(bar,mount);document.body.append(dialog);
 function stopRun(){
  if(execution){execution.terminate();execution=null;}
  clearTimeout(timer);
 }
 function closePreview(){
  frame=null;mount.replaceChildren();
  if(dialog.open)dialog.close();
 }
 close.onclick=closePreview;
 dialog.addEventListener('close',()=>{frame=null;mount.replaceChildren();actions.querySelector('button')?.focus({preventScroll:true});});
 function appendOutput(message){
  output.textContent+=(output.textContent?'\n':'')+String(message);
 }
 function invalidate(){
  revision++;runSerial++;diagnosticSerial++;stopRun();closePreview();builds.clear();
  for(const node of Object.values(generated))node.textContent='';
  output.textContent='';compileState('idle');
 }
 function selectPanel(name){
  for(const [key,panel] of Object.entries(panels))panel.hidden=key!==name;
  if(name!=='Mira'&&document.activeElement===input)input.blur();
  if(name==='JavaScript'||name==='PHP')void showGenerated(name==='PHP'?'php':'js');
 }
 const tabsHost=MiraUiHost.createUiHost(document,tabs,message=>{compileState('error',message);},undefined,selectPanel);
 const tabState=tabsHost.renderState(MiraDocExampleChrome.tabs,'Mira');
 const toolbarHost=MiraUiHost.createUiHost(document,actions,message=>{compileState('error',message);});
 toolbarHost.render(MiraDocExampleChrome.toolbar(command=>{
  if(command==='run'){if(document.activeElement===input)input.blur();void perform();}
  if(command==='reset'){
   if(document.activeElement===input)input.blur();
   input.value=initial;input.scrollTop=0;input.scrollLeft=0;invalidate();updateEditor();tabState.dispatch(()=> 'Mira');
  }
  return command;
 }));
 input.addEventListener('input',()=>{invalidate();updateEditor();});
 input.addEventListener('keydown',event=>{
  if(event.key==='Tab'&&!event.shiftKey&&!event.ctrlKey&&!event.metaKey&&!event.altKey){
   event.preventDefault();input.setRangeText('  ',input.selectionStart,input.selectionEnd,'end');
   invalidate();updateEditor();
  }
  if((event.ctrlKey||event.metaKey)&&event.key==='Enter'){
   event.preventDefault();input.blur();void perform();
  }
 });
 async function getBuild(language){
  if(builds.has(language))return builds.get(language);
  const source=input.value;
  const promise=hosts.then(manifests=>compile(source,language,JSON.stringify(manifests[gui?'gui':'console']))).then(built=>{
   if(!built?.ok)throw Error(built?.message||'Compilazione fallita');
   return built;
  });
  builds.set(language,promise);return promise;
 }
 async function showGenerated(language){
  const rev=revision,node=generated[language],check=++diagnosticSerial;
  compileState('pending','Compilazione '+(language==='js'?'JavaScript':'PHP')+'…');
  try{
   const built=await getBuild(language);
   if(rev!==revision)return;
   if(!node.textContent)highlight.highlightCode(node,built.output,language);
   if(check===diagnosticSerial)compileState('success','Compilazione riuscita.');
  }catch(error){
   if(rev!==revision)return;
   node.textContent='';
   if(check===diagnosticSerial)compileState('error','Errore: '+String(error?.message??error));
  }
 }
 async function perform(){
  const current=++runSerial,rev=revision,check=++diagnosticSerial;
  stopRun();closePreview();output.textContent='';compileState('pending','Compilazione JavaScript…');
  try{
   const built=await getBuild('js');
   if(current!==runSerial||rev!==revision)return;
   if(!generated.js.textContent)highlight.highlightCode(generated.js,built.output,'js');
   if(check===diagnosticSerial)compileState('success','Compilazione riuscita.');
   if(gui){
    frame=el('iframe',null,{title:'Anteprima GUI: '+caption,sandbox:'allow-scripts',referrerpolicy:'no-referrer'});
    const active=frame;
    active.addEventListener('load',()=>{
     if(frame===active)active.contentWindow.postMessage({type:'mira-ui:run',code:built.output,mode:'generic'},'*');
    },{once:true});
    active.src=asset('example-preview.html');
    mount.append(active);dialog.showModal();close.focus();
   }else{
    tabState.dispatch(()=> 'Output');
    const active=new Worker(asset('../../worker.js'));execution=active;
    timer=setTimeout(()=>{if(execution===active){stopRun();appendOutput('Errore: limite di 2 secondi.');}},2000);
    active.onmessage=({data})=>{
     if(execution!==active||current!==runSerial||rev!==revision)return;
     stopRun();
     appendOutput(data.ok?data.output:'Errore: '+data.message+(data.location?' · riga '+data.location.line:''));

    };
    active.onerror=()=>{if(execution===active){stopRun();appendOutput('Errore: worker di esecuzione non disponibile.');}};
    active.postMessage({code:built.output,locations:built.locations});
   }
  }catch(error){
   if(current!==runSerial||rev!==revision)return;
   generated.js.textContent='';
   diagnosticSerial++;compileState('error','Errore: '+String(error?.message??error));
   tabState.dispatch(()=> 'Mira');
  }
 }
 window.addEventListener('message',e=>{
  if(!frame||e.source!==frame.contentWindow||!['mira-ui:error','mira-ui:ready','mira-ui:log'].includes(e.data?.type))return;
  const message=String(e.data.message??'');
  if(e.data.type==='mira-ui:log')appendOutput(message);
  if(e.data.type==='mira-ui:error')appendOutput('Errore: '+message);
 });
 viewport.append(...Object.values(panels));
 shell.append(tabs,viewport,diagnostic,actions);
 block.append(shell);selectPanel('Mira');original.hidden=true;
}
import(asset('../../syntax-highlight.js')).then(highlight=>{
 for(const block of document.querySelectorAll('[data-doc-example]'))activate(block,highlight);
}).catch(error=>console.error('Mira Doc example:',error));
