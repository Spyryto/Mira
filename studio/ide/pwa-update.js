// Browser lifecycle adapter. The editor owns the persistence/idle decision;
// the service worker owns installation and edition-addressed assets.
export async function installIdeUpdates({build,prepare,notice}){
 const workers=navigator.serviceWorker;
 if(!workers||!build)return;
 let registration,requested=null,reloadPending=false,reloading=false,checking=false;
 function blockedReason(){
  try{return prepare();}catch(error){return error.message||'Salvataggio non disponibile';}
 }
 function advance(){
  if(reloading)return;
  const waiting=registration?.waiting;
  if(!reloadPending&&(!waiting||waiting===requested))return;
  const reason=blockedReason();
  if(reason){notice('Aggiornamento in attesa · '+reason);return;}
  if(reloadPending){
   reloading=true;notice('Aggiornamento di Studio…');location.reload();return;
  }
  requested=waiting;notice('Aggiornamento di Studio…');
  waiting.postMessage({type:'SKIP_WAITING'});
 }
 function inspectController(){
  const controller=workers.controller;
  if(!controller)return;
  const channel=new MessageChannel();
  const timeout=setTimeout(()=>channel.port1.close(),2000);
  channel.port1.onmessage=({data})=>{
   clearTimeout(timeout);channel.port1.close();
   if(controller!==workers.controller||typeof data!=='string')return;
   reloadPending=data!==build;
   if(reloadPending)advance();
   else if(!registration?.waiting)notice('');
  };
  controller.postMessage({type:'GET_IDE_BUILD'},[channel.port2]);
 }
 function check(){
  advance();
  if(!registration||checking||navigator.onLine===false)return;
  checking=true;
  registration.update().catch(()=>{}).finally(()=>{checking=false;advance();});
 }
 function watchInstalling(){
  registration.installing?.addEventListener('statechange',advance);
 }
 workers.addEventListener('controllerchange',inspectController);
 try{
  registration=await workers.register('./sw.js',{scope:'./',updateViaCache:'none'});
  registration.addEventListener('updatefound',watchInstalling);
  watchInstalling();inspectController();check();
  window.addEventListener('online',check);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)check();});
  // Throttled browsers resume checks on visibility/online. Retry a deferred
  // activation or reload without a network request or storage write otherwise.
  setInterval(()=>{if(!document.hidden)check();},60000);
  setInterval(advance,1000);
 }catch{
  // Registration can be blocked by browser policy; keep the version-addressed
  // online IDE usable, without forcing a refresh or touching storage.
 }
}
