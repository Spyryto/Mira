// Test fixture only. Same compiled Mira program, ordinary renderer and HTTP adapter.
(function(){
  'use strict';
  const mount=document.getElementById('mount'),error=document.getElementById('effect-error');
  const report=e=>{error.textContent=String(e?.message??e);};
  const renderer=MiraUiHost.createUiHost(document,mount,report);
  const routes=Object.fromEntries(['slow','fast','failure'].map(name=>
    [name,MiraHttpHost.textService(new URL('/'+name,location.origin).href,{timeoutMs:15000})]));
  const settled=[];
  let app;
  const services={async greeting(payload,signal){
    if(typeof payload?.fail!=='boolean'||!Number.isSafeInteger(payload.request)||payload.request<1)
      throw Error('Invalid greeting payload');
    try{
      const route=payload.fail?'failure':payload.request%2?'slow':'fast';
      const reply=await routes[route](true,signal);
      if(reply.status<200||reply.status>=300)throw Error('HTTP '+reply.status);
      return {message:reply.body};
    }finally{settled.push({request:payload.request,aborted:signal.aborted});}
  }};
  MiraEffectsDemoProgram(Object.freeze({
    start(spec){app=MiraEffects.createApp(renderer,spec,services,report);return spec;},
    send(message){return app.dispatch(message);}
  }));
  // Observation and explicit lifecycle control for integration assertions.
  globalThis.networkSentinel=Object.freeze({
    state:()=>app.getState(),settled:()=>settled.slice(),stop:()=>app.stop()
  });
  window.addEventListener('pagehide',event=>{if(!event.persisted)app.stop();});
})();
