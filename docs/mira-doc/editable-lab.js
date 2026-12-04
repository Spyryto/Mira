// Document-only adapter for the existing checked compiler and Studio hosts.
// Independent source, execution and preview lifecycles per document laboratory.
const checkedConsoleHostJson = /* MIRA_CONSOLE_HOST */ null;
const checkedGuiHostJson = /* MIRA_GUI_HOST */ null;
const guiModules = /* MIRA_GUI_MODULES */ null;
const build=document.querySelector('meta[name="mira-doc-build"]')?.content;
function asset(path){
 const url=new URL(path,import.meta.url);
 if(build)url.searchParams.set('doc-build',build);
 return url;
}
function attach(root){
 const gui=root.dataset.labKind==='gui';
 const input=root.querySelector('textarea'),run=root.querySelector('[data-run]'),
  stop=root.querySelector('[data-stop]'),reset=root.querySelector('[data-reset]'),
  output=root.querySelector('[data-output]'),status=root.querySelector('[data-status]'),
  preview=root.querySelector('[data-preview]');
 const initial=input.value;
 let task=null,serial=0,frame=null,frameTimer=null;
 let editor=null,analysis=null,analysisTimer=null,analysisDeadline=null,analysisRevision=0;
 function stopAnalysis(){
  clearTimeout(analysisTimer);clearTimeout(analysisDeadline);analysisTimer=null;analysisDeadline=null;
  if(analysis){analysis.terminate();analysis=null;}
  analysisRevision++;
 }
 function scheduleAnalysis(){
  if(!editor)return;
  clearTimeout(analysisTimer);clearTimeout(analysisDeadline);
  const rev=++analysisRevision,source=input.value;
  diagnostic.textContent='Analisi…';
  analysisTimer=setTimeout(()=>{
   if(!editor||rev!==analysisRevision)return;
   if(source.length>20000){diagnostic.textContent='Sorgente troppo lungo (max 20.000 caratteri)';return;}
   try{
    if(!analysis){
     analysis=new Worker(asset('../../ide-analysis-worker.js'));
     const current=analysis;
     analysis.onerror=()=>{if(analysis===current){stopAnalysis();diagnostic.textContent='Analisi non disponibile';}};
     analysis.onmessage=({data})=>{
      if(!editor||analysis!==current||data.kind!=='semantic'||data.revision!==analysisRevision)return;
      clearTimeout(analysisDeadline);
      let report=null;
      try{if(data.semantic?.ok)report=JSON.parse(data.semantic.output);}catch{}
      const d=data.checked?.diagnostic||report?.typeDiagnostic||report?.diagnostic||null;
      editor.analyze(report,d);
      diagnostic.textContent=d?(d.file?d.file+' · ':'')+(d.line?'Riga '+d.line+', colonna '+d.column+' · ':'')+(d.message||data.checked?.message||'Errore di compilazione'):
       report?.typing==='checked'?'Verificato':data.checked?.message||data.semantic?.message||'Analisi non disponibile';
     };
    }
    analysisDeadline=setTimeout(()=>{if(rev===analysisRevision){stopAnalysis();diagnostic.textContent='Analisi interrotta';}},10000);
    analysis.postMessage({kind:'semantic',revision:rev,source,modules:gui?guiModules:null,host:gui?checkedGuiHostJson:checkedConsoleHostJson});
   }catch(error){stopAnalysis();diagnostic.textContent='Analisi non disponibile';}
  },220);
 }
 const diagnostic=document.createElement('p');diagnostic.setAttribute('role','status');diagnostic.dataset.editorDiagnostic='';diagnostic.hidden=true;
 const mount=document.createElement('div');mount.dataset.editorMount='';mount.hidden=true;
 const toggle=document.createElement('button');toggle.type='button';toggle.textContent='Editor avanzato';toggle.dataset.editorToggle='';toggle.setAttribute('aria-pressed','false');
 if(document.querySelector('meta[name="mira-doc-editor"]')?.content==='available'){
  input.closest('label').after(mount,diagnostic,toggle);
  function closeEditor(){
   stopAnalysis();if(editor){editor.destroy();editor=null;}
   mount.hidden=true;diagnostic.hidden=true;input.style.removeProperty('display');
   toggle.textContent='Editor avanzato';toggle.setAttribute('aria-pressed','false');
  }
  toggle.addEventListener('click',async()=>{
   if(editor){closeEditor();return;}
   toggle.disabled=true;
   try{
    const module=await import(asset('editor-bundle.js').href);
    mount.hidden=false;
    editor=module.createMiraEditor(mount,{source:input.value,onChange:source=>{
     input.value=source;input.dispatchEvent(new Event('input',{bubbles:true}));
     queueMicrotask(()=>{if(editor){editor.clear();scheduleAnalysis();}});
    }});
    input.style.display='none';diagnostic.hidden=false;toggle.textContent='Editor semplice';toggle.setAttribute('aria-pressed','true');
    scheduleAnalysis();editor.focus();
   }catch(error){closeEditor();diagnostic.hidden=false;diagnostic.textContent='Editor avanzato non disponibile; usa quello semplice.';}
   finally{toggle.disabled=false;}
  });
  window.addEventListener('pagehide',closeEditor);
 }

 function cancel(){
  if(task){const previous=task;task=null;clearTimeout(previous.timer);previous.dispose();}
  clearTimeout(frameTimer);frameTimer=null;
  if(frame){frame.remove();frame=null;}
  if(preview)preview.hidden=true;
 }
 function finish(message,result=''){
  cancel();status.textContent=message;output.textContent=result;
  run.disabled=false;stop.disabled=true;
 }
 function startWorker(path,limit,onMessage){
  const worker=new Worker(asset(path));
  const current={dispose:()=>worker.terminate(),timer:null};
  task=current;
  current.timer=setTimeout(()=>{
   if(task===current)finish('Interrotto: limite '+(limit/1000)+' secondi.');
  },limit);
  worker.onerror=event=>{if(task===current)finish('Worker non disponibile',event.message||'Errore di caricamento');};
  worker.onmessage=({data})=>{
   if(task!==current)return;
   clearTimeout(current.timer);worker.terminate();task=null;
   try{onMessage(data);}catch(error){finish('Errore',String(error?.message??error));}
  };
  return worker;
 }
 function execute(built){
  status.textContent='Esecuzione…';
  startWorker('../../worker.js',2000,result=>{
   if(!result.ok){
    const where=result.location?' · riga '+result.location.line:'';
    finish('Errore di esecuzione',String(result.message)+where);return;
   }
   finish('Eseguito',String(result.output).slice(0,20000));
  }).postMessage({code:built.output,locations:built.locations,resultBinding:built.resultBinding??null});
 }
 async function mountPreview(built){
  status.textContent='Preparazione anteprima…';
  const abort=new AbortController();
  const current={dispose:()=>abort.abort(),timer:null};task=current;
  current.timer=setTimeout(()=>{if(task===current)finish('Anteprima non disponibile: limite di caricamento.');},10000);
  try{
   // Trusted, generated, self-contained Studio preview. No user source is
   // interpolated into srcdoc; compiled code travels via the existing protocol.
   const response=await fetch(asset('editable-preview.json'),{signal:abort.signal});
   if(!response.ok)throw Error('Anteprima non disponibile: HTTP '+response.status);
   const payload=await response.json();
   if(task!==current)return;
   if(payload.schemaVersion!==1||typeof payload.html!=='string')throw Error('Formato anteprima non valido');
   clearTimeout(current.timer);task=null;
   const next=document.createElement('iframe');frame=next;
   next.title='Anteprima interattiva Mira';
   next.setAttribute('sandbox','allow-scripts');
   next.referrerPolicy='no-referrer';
   next.addEventListener('load',()=>{
    if(frame===next)next.contentWindow.postMessage({type:'mira-ui:run',code:built.output,mode:'generic'},'*');
   },{once:true});
   next.srcdoc=payload.html;preview.hidden=false;preview.append(next);
   frameTimer=setTimeout(()=>{if(frame===next)finish('Anteprima non disponibile: limite di avvio.');},10000);
  }catch(error){if(task===current)finish('Anteprima non disponibile',String(error?.message??error));}
 }
 if(gui)window.addEventListener('message',event=>{
  if(!frame||event.source!==frame.contentWindow||event.origin!=='null')return;
  const message=event.data;
  if(!message||typeof message.message!=='string')return;
  if(message.type==='mira-ui:ready'){
   clearTimeout(frameTimer);frameTimer=null;
   if(status.textContent!=='Errore GUI')status.textContent='Anteprima attiva';
   run.disabled=false;stop.disabled=false;
  }else if(message.type==='mira-ui:error'){
   clearTimeout(frameTimer);frameTimer=null;
   status.textContent='Errore GUI';output.textContent=message.message.slice(0,20000);
   run.disabled=false;stop.disabled=false;
  }else if(message.type==='mira-ui:log'){
   output.textContent=(output.textContent+message.message+'\n').slice(-20000);
  }
 });
 run.addEventListener('click',()=>{
  if(task)return;
  if(input.value.length>20000){finish('Sorgente troppo lungo (max 20.000 caratteri)');return;}
  cancel();run.disabled=true;stop.disabled=false;output.textContent='';status.textContent='Compilazione checked…';
  const request=++serial;
  try{
   startWorker('../../ide-analysis-worker.js',10000,data=>{
    if(data.request!==request||data.kind!=='build'){finish('Risposta di compilazione non valida');return;}
    if(!data.built?.ok){finish('Errore di compilazione',String(data.built?.message||'Errore sconosciuto'));return;}
    if(gui)void mountPreview(data.built);else execute(data.built);
   }).postMessage({kind:'build',request,revision:request,source:input.value,modules:gui?guiModules:null,host:gui?checkedGuiHostJson:checkedConsoleHostJson,target:'js',run:true});
  }catch(error){finish('Worker non disponibile',String(error?.message??error));}
 });
 stop.addEventListener('click',()=>finish('Interrotto'));
 reset.addEventListener('click',()=>{if(editor)editor.replace(initial);else input.value=initial;finish('Sorgente originale ripristinato');});
 input.addEventListener('input',()=>{finish('Sorgente modificato');});
 window.addEventListener('pagehide',()=>{if(task||frame)finish('Interrotto');});
 root.querySelector('[data-lab-controls]').hidden=false;
 input.readOnly=false;
}
for(const root of document.querySelectorAll('[data-editable-lab]'))attach(root);
