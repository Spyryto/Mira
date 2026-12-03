// Native bridge: one ordinary Mira GUI host per document occurrence.
// No source evaluation, URL resolution, or application state here.
(() => {
 const programs=globalThis.MiraDocPrograms;
 for(const island of document.querySelectorAll('[data-doc-program]')){
  const mount=island.querySelector(':scope > [data-doc-mount]');
  const fallback=island.querySelector(':scope > [data-doc-fallback]');
  const status=island.querySelector(':scope > [data-doc-status]');
  if(!mount||!fallback||!status||!mount.hidden)continue;
  function report(error){status.hidden=false;status.textContent='Laboratorio Mira: '+String(error?.message??error);}
  try{
   const key=island.dataset.docProgram;
   if(!programs||!Object.hasOwn(programs,key)||typeof programs[key]!=='function')throw Error('Programma non disponibile: '+key);
   const host=globalThis.MiraUiHost.createUiHost(document,mount,report);
   host.render(programs[key]());
   mount.hidden=false;
   fallback.hidden=true;
  }catch(error){
   mount.hidden=true;
   fallback.hidden=false;
   report(error);
  }
 }
})();
