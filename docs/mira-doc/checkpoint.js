// Native adapter only. State, transitions and projection are compiled Mira.
(() => {
 const mount=document.getElementById('checkpoint-view');
 const fallback=document.getElementById('checkpoint-fallback');
 const status=document.getElementById('checkpoint-status');
 if(!mount||!fallback||!status)return;
 function report(error){status.hidden=false;status.textContent='Laboratorio Mira: '+String(error?.message??error);}
 try{
  const host=globalThis.MiraUiHost.createUiHost(document,mount,report);
  host.render(globalThis.MiraDocCheckpoint());
  mount.hidden=false;
  fallback.hidden=true;
 }catch(error){report(error);}
})();
