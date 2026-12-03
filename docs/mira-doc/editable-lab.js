// Document-only adapter for the existing checked compiler and console worker.
// User-edited Mira, not arbitrary JavaScript. No GUI or custom host capabilities.
const checkedConsoleHostJson = /* MIRA_CONSOLE_HOST */ null;
const root=document.getElementById('editable-lab');
const input=root.querySelector('textarea'),run=root.querySelector('[data-run]'),
 stop=root.querySelector('[data-stop]'),reset=root.querySelector('[data-reset]'),
 output=root.querySelector('[data-output]'),status=root.querySelector('[data-status]');
const initial=input.value;
const build=document.querySelector('meta[name="mira-doc-build"]')?.content;
function asset(path){
 const url=new URL(path,import.meta.url);
 if(build)url.searchParams.set('doc-build',build);
 return url;
}
let task=null,serial=0;
function finish(message,result=''){
 if(task){clearTimeout(task.timer);task.worker.terminate();task=null;}
 status.textContent=message;
 output.textContent=result;
 run.disabled=false;stop.disabled=true;
}
function startWorker(path,limit,onMessage){
 const worker=new Worker(asset(path));
 const current={worker,timer:null};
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
 }).postMessage({code:built.output,locations:built.locations});
}
run.addEventListener('click',()=>{
 if(task)return;
 if(input.value.length>20000){finish('Sorgente troppo lungo (max 20.000 caratteri)');return;}
 run.disabled=true;stop.disabled=false;output.textContent='';status.textContent='Compilazione checked…';
 const request=++serial;
 try{
  startWorker('../../ide-analysis-worker.js',10000,data=>{
   if(data.request!==request||data.kind!=='build'){finish('Risposta di compilazione non valida');return;}
   if(!data.built?.ok){finish('Errore di compilazione',String(data.built?.message||'Errore sconosciuto'));return;}
   execute(data.built);
  }).postMessage({kind:'build',request,revision:request,source:input.value,modules:null,host:checkedConsoleHostJson,target:'js',run:true});
 }catch(error){finish('Worker non disponibile',String(error?.message??error));}
});
stop.addEventListener('click',()=>finish('Interrotto'));
reset.addEventListener('click',()=>{finish('Sorgente originale ripristinato');input.value=initial;});
input.addEventListener('input',()=>{finish('Sorgente modificato');});
window.addEventListener('pagehide',()=>{if(task)finish('Interrotto');});
root.querySelector('[data-lab-controls]').hidden=false;
input.readOnly=false;
