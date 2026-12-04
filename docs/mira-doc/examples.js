// Native provisional editor adapter. Only activated examples allocate an editor.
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
function activate(block,open){
 const original=block.querySelector('[data-example-source]');
 const initial=original.textContent,gui=block.dataset.docExample==='gui';
 const caption=block.querySelector('h3,h4,h5,h6')?.textContent||'Esempio Mira';
 const prefix='doc-example-'+(++serial);
 let revision=0,job=0,execution=null,timer=null,frame=null;
 const shell=el('div',null,{class:'doc-example-shell'});
 const tabs=el('div',null,{role:'tablist','aria-label':'Vista esempio'});
 const editorTab=button('Editor'),generatedTab=button('Codice generato');
 const editorPanel=el('div',null,{role:'tabpanel',id:prefix+'-editor-panel','aria-labelledby':prefix+'-editor-tab'});
 const generatedPanel=el('div',null,{role:'tabpanel',id:prefix+'-generated-panel','aria-labelledby':prefix+'-generated-tab'});
 for(const [tab,id,panel] of [[editorTab,'editor',editorPanel],[generatedTab,'generated',generatedPanel]]){
  tab.id=prefix+'-'+id+'-tab';tab.setAttribute('role','tab');tab.setAttribute('aria-controls',panel.id);
  tabs.append(tab);
 }
 const input=el('textarea',null,{'aria-label':'Sorgente Mira: '+caption,rows:'8',spellcheck:'false',autocapitalize:'off',autocomplete:'off'});
 input.value=initial;
 const actions=el('div',null,{class:'controls'});
 const run=button(gui?'Apri anteprima':'Esegui'),reset=button('Ripristina'),collapse=button('Chiudi editor');
 actions.append(run,reset,collapse);
 const status=el('p','',{role:'status',class:'doc-example-status'});
 const output=el('pre','',{'aria-label':'Risultato','data-example-output':''});output.hidden=true;
 editorPanel.append(input,actions,output);
 const target=el('select',null,{'aria-label':'Target codice generato'});
 target.append(el('option','JavaScript',{value:'js'}),el('option','PHP',{value:'php'}));
 const generated=el('pre','',{'aria-label':'Codice generato','data-example-generated':''});
 const genActions=el('div',null,{class:'controls'});
 const build=button('Compila');genActions.append(target,build);
 generatedPanel.append(genActions,generated);
 const dialog=el('dialog',null,{class:'doc-example-dialog','aria-labelledby':prefix+'-preview-title'});
 const title=el('strong',caption,{id:prefix+'-preview-title'}),close=button('Chiudi');
 const bar=el('div',null,{class:'doc-example-titlebar'});bar.append(title,close);
 const mount=el('div',null,{class:'doc-example-preview'});
 dialog.append(bar,mount);
 document.body.append(dialog);
 let returnFocus=run;
 function stopRun(){
  if(execution){execution.terminate();execution=null;}
  clearTimeout(timer);
 }
 function closePreview(){
  frame=null;mount.replaceChildren();
  if(dialog.open)dialog.close();
 }
 close.onclick=closePreview;
 dialog.addEventListener('close',()=>{frame=null;mount.replaceChildren();if(!shell.hidden)returnFocus.focus();});
 function invalidate(){
  revision++;job++;stopRun();closePreview();
  generated.textContent='';output.textContent='';output.hidden=true;status.textContent='';
 }
 function selectTab(index){
  for(const [i,t,p] of [[0,editorTab,editorPanel],[1,generatedTab,generatedPanel]]){
   t.setAttribute('aria-selected',String(index===i));t.tabIndex=index===i?0:-1;p.hidden=index!==i;
  }
 }
 editorTab.onclick=()=>selectTab(0);
 generatedTab.onclick=()=>{selectTab(1);if(!generated.textContent)perform(false);};
 tabs.addEventListener('keydown',e=>{
  if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
  e.preventDefault();
  const next=e.key==='Home'?0:e.key==='End'?1:e.target===editorTab?1:0;
  [editorTab,generatedTab][next].click();[editorTab,generatedTab][next].focus();
 });
 input.addEventListener('input',invalidate);
 reset.onclick=()=>{input.value=initial;invalidate();input.focus();};
 collapse.onclick=()=>{invalidate();shell.hidden=true;original.querySelector('code').textContent=input.value;original.hidden=false;open.hidden=false;open.focus();};
 target.onchange=()=>{generated.textContent='';perform(false);};
 build.onclick=()=>perform(false);
 run.onclick=()=>perform(true);
 async function perform(execute){
  const current=++job,rev=revision,source=input.value,language=execute?'js':target.value;
  stopRun();closePreview();
  status.textContent='Compilazione checked…';
  if(execute){output.hidden=true;output.textContent='';}
  else generated.textContent='';
  try{
   const manifests=await hosts;
   const built=await compile(source,language,JSON.stringify(manifests[gui?'gui':'console']));
   if(current!==job||rev!==revision)return;
   if(!built?.ok)throw Error(built?.message||'Compilazione fallita');
   if(execute)target.value='js';
   generated.textContent=built.output;
   status.textContent='Compilazione riuscita.';
   if(!execute)return;
   if(gui){
    frame=el('iframe',null,{title:'Anteprima GUI: '+caption,sandbox:'allow-scripts',referrerpolicy:'no-referrer'});
    const active=frame;
    active.addEventListener('load',()=>{
     if(frame===active)active.contentWindow.postMessage({type:'mira-ui:run',code:built.output,mode:'generic'},'*');
    },{once:true});
    active.src=asset('example-preview.html');
    mount.append(active);returnFocus=run;dialog.showModal();close.focus();
   }else{
    const active=new Worker(asset('../../worker.js'));execution=active;
    timer=setTimeout(()=>{if(execution===active){stopRun();status.textContent='Esecuzione interrotta: limite 2 secondi.';}},2000);
    active.onmessage=({data})=>{
     if(execution!==active||current!==job||rev!==revision)return;
     stopRun();output.hidden=false;
     output.textContent=data.ok?data.output:data.message+(data.location?' · riga '+data.location.line:'');
     status.textContent=data.ok?'Esecuzione completata.':'Errore di esecuzione.';
    };
    active.onerror=()=>{if(execution===active){stopRun();status.textContent='Worker di esecuzione non disponibile.';}};
    active.postMessage({code:built.output,locations:built.locations});
   }
  }catch(error){if(current===job&&rev===revision){generated.textContent='';status.textContent='Errore: '+String(error?.message??error);}}
 }
 window.addEventListener('message',e=>{
  if(!frame||e.source!==frame.contentWindow||!['mira-ui:error','mira-ui:ready'].includes(e.data?.type))return;
  status.textContent=String(e.data.message??'');
 });
 shell.append(tabs,editorPanel,generatedPanel,status);
 block.append(shell);selectTab(0);
 function reopen(){open.hidden=true;original.hidden=true;shell.hidden=false;selectTab(0);input.focus();}
 open.onclick=reopen;reopen();
}
for(const block of document.querySelectorAll('[data-doc-example]')){
 const open=block.querySelector('[data-example-open]');
 if(!open)continue;
 open.hidden=false;open.onclick=()=>activate(block,open);
}
