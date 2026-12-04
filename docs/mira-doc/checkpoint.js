// Native bridge: one ordinary Mira GUI host per document occurrence.
// No source evaluation, URL resolution from document data, or application state.
(() => {
 const islands=[...document.querySelectorAll('[data-doc-program]')];
 if(!islands.length)return;
 // Only the generated catalog can choose a local program asset.
 const base=document.currentScript.src;
 const build=document.querySelector('meta[name="mira-doc-build"]')?.content;
 const catalog=globalThis.MiraDocCatalog;
 const loads=new Map();
 function loadProgram(key){
  if(!catalog||!Object.hasOwn(catalog,key))return Promise.reject(Error('Programma non disponibile: '+key));
  if(!loads.has(key))loads.set(key,new Promise((resolve,reject)=>{
   const script=document.createElement('script');
   const asset=new URL(catalog[key],base);
   if(build)asset.searchParams.set('doc-build',build);
   script.src=asset.href;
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
 const suspended=new WeakMap();
 const distant=new WeakSet();
 const observers=typeof IntersectionObserver==='function';
 const near=observers?new IntersectionObserver(entries=>{
  for(const entry of entries)if(entry.isIntersecting){
   const controller=suspended.get(entry.target);
   if(controller)controller.resume();
  }
 },{rootMargin:'200px 0px'}):null;
 const far=observers?new IntersectionObserver(entries=>{
  for(const entry of entries){
   if(entry.isIntersecting)distant.delete(entry.target);
   else{
    distant.add(entry.target);
    suspended.get(entry.target)?.suspend();
   }
  }
 },{rootMargin:'1000px 0px'}):null;
 // Printing must not leave an empty reserved region.
 window.addEventListener('beforeprint',()=>{for(const island of islands)suspended.get(island)?.resume();});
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
   const suspendable=island.dataset.docSuspend==='true';
   if(suspendable&&!registered.stateSchema)throw Error('Sospensione richiede un componente con stato esplicito');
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
    let owner=host.renderState(view,persistent?persistent.initial:first);
    let snapshot;
    // The author promises that the root model is the complete restorable state.
    if(suspendable&&observers){
     const priorHeight=mount.style.minHeight;
     function resume(){
      if(owner)return;
      try{
       owner=host.renderState(view,snapshot);
       mount.style.minHeight=priorHeight;
       mount.removeAttribute('aria-hidden');
       delete island.dataset.docSuspended;
       snapshot=undefined;
      }catch(error){
       mount.style.minHeight=priorHeight;
       mount.removeAttribute('aria-hidden');
       delete island.dataset.docSuspended;
       mount.hidden=true;fallback.hidden=false;
       near.unobserve(island);far.unobserve(island);suspended.delete(island);
       report(error);
      }
     }
     function suspend(){
      if(!owner||mount.hidden||island.contains(document.activeElement)||document.querySelector('dialog[open]'))return;
      const height=mount.getBoundingClientRect().height;
      if(height<=0)return;
      snapshot=owner.getState();
      mount.style.minHeight=height+'px';
      host.unmount();
      owner=null;
      mount.setAttribute('aria-hidden','true');
      island.dataset.docSuspended='true';
     }
     suspended.set(island,{resume,suspend});
     // If the user leaves a focused control while far away, reconsider once.
     island.addEventListener('focusout',()=>queueMicrotask(()=>{
      if(distant.has(island))suspend();
     }));
     island.addEventListener('focusin',resume);
     near.observe(island);far.observe(island);
    }
    if(persistent){
     display();
     // Existing explicit reset convention; no implicit deletion of damaged data.
     const reset=document.createElement('button');
     reset.type='button';reset.textContent='Azzera stato salvato';
     reset.addEventListener('click',()=>{
      if(!window.confirm('Cancellare lo stato salvato di questo laboratorio?'))return;
      if(persistent.reset()){
       snapshot=undefined;
       owner=host.renderState(view,first);
      }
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
 // Non-opt-in islands stay mounted. Older browsers use eager mounting
 // without automatic suspension.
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
