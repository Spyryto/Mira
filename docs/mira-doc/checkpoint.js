// Native bridge: one ordinary Mira GUI host per document occurrence.
// No source evaluation, URL resolution from document data, or application state.
(() => {
 const islands=[...document.querySelectorAll('[data-doc-program]')];
 if(!islands.length)return;
 // Only the generated catalog can choose a local program asset.
 const base=document.currentScript.src;
 const catalog=globalThis.MiraDocCatalog;
 const loads=new Map();
 function loadProgram(key){
  if(!catalog||!Object.hasOwn(catalog,key))return Promise.reject(Error('Programma non disponibile: '+key));
  if(!loads.has(key))loads.set(key,new Promise((resolve,reject)=>{
   const script=document.createElement('script');
   script.src=new URL(catalog[key],base).href;
   script.onload=()=>{
    const registered=globalThis.MiraDocPrograms?.[key];
    if(typeof registered?.factory==='function')resolve(registered);
    else reject(Error('Programma non disponibile: '+key));
   };
   script.onerror=()=>reject(Error('Programma non disponibile: '+key));
   document.head.append(script);
  }));
  return loads.get(key);
 }
 // Explicit identity, scoped to this document and registered program.
 const identities=new Map();
 function identity(island){return island.dataset.docProgram+':'+island.dataset.docStorage;}
 for(const island of islands)if(island.dataset.docStorage){
  const key=identity(island);identities.set(key,(identities.get(key)||0)+1);
 }
 const started=new WeakSet();
 async function activate(island){
  if(started.has(island))return;
  const mount=island.querySelector(':scope > [data-doc-mount]');
  const fallback=island.querySelector(':scope > [data-doc-fallback]');
  const status=island.querySelector(':scope > [data-doc-status]');
  if(!mount||!fallback||!status||!mount.hidden)return;
  started.add(island);
  function report(error){status.hidden=false;status.textContent='Laboratorio Mira: '+String(error?.message??error);}
  try{
   const key=island.dataset.docProgram;
   const registered=await loadProgram(key);
   const program=registered.factory();
   const initial=globalThis.MiraTypedData.decodeJson(island.dataset.docInitial,registered.schema);
   if(!program.accepts(initial))throw Error('Parametro iniziale non valido: '+key);
   const storageKey=island.dataset.docStorage||'';
   if(storageKey&&(!registered.stateSchema||!/^[a-z][a-z0-9-]*$/.test(storageKey)||identities.get(identity(island))!==1))
    throw Error('Identità persistente non valida o duplicata');
   if(registered.stateSchema){
    const first=program.initial(initial);
    const valid=state=>globalThis.MiraTypedData.matchesType(state,registered.stateSchema)&&program.acceptsState(initial,state);
    if(!valid(first))throw Error('Stato iniziale non valido');
    let persistent;
    const display=()=>{status.hidden=false;status.textContent=persistent.status().message;};
    if(storageKey){
     let storage;
     try{storage=window.localStorage;}
     catch(error){storage={getItem(){throw error;},setItem(){throw error;},removeItem(){throw error;}};}
     const page=location.pathname.replace(/\/index\.html$/,'/').replace(/\/?$/,'/');
     persistent=globalThis.MiraPersistentState.open(storage,'mira:doc:'+page+':'+identity(island),registered.stateVersion,first,valid);
    }
    const host=globalThis.MiraUiHost.createUiHost(document,mount,report,undefined,next=>{
     if(persistent){persistent.save(next);display();}
    });
    const view=state=>{
     if(!valid(state))throw Error('Stato non valido');
     return program.view(initial,state);
    };
    host.renderState(view,persistent?persistent.initial:first);
    if(persistent){
     display();
     // Existing explicit reset convention; no implicit deletion of damaged data.
     const reset=document.createElement('button');
     reset.type='button';reset.textContent='Azzera stato salvato';
     reset.addEventListener('click',()=>{
      if(!window.confirm('Cancellare lo stato salvato di questo laboratorio?'))return;
      if(persistent.reset())host.renderState(view,first);
      display();
     });
     island.append(reset);
    }
   }else{
    const host=globalThis.MiraUiHost.createUiHost(document,mount,report);
    host.render(program.create(initial));
   }
   mount.hidden=false;
   fallback.hidden=true;
  }catch(error){
   mount.hidden=true;
   fallback.hidden=false;
   report(error);
  }
 }
 // Keep already mounted hosts alive when leaving the viewport: scrolling
 // cannot reset state. Older browsers use the same path without observation.
 if(typeof IntersectionObserver!=='function'){
  for(const island of islands)void activate(island);
  return;
 }
 const observer=new IntersectionObserver(entries=>{
  for(const entry of entries)if(entry.isIntersecting){
   observer.unobserve(entry.target);
   void activate(entry.target);
  }
 },{rootMargin:'200px 0px'});
 for(const island of islands)observer.observe(island);
})();
