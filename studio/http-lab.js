(function(){
  'use strict';
  const mount=document.getElementById('mount'),errorNode=document.getElementById('effect-error');
  const report=error=>{errorNode.textContent=String(error?.message??error);};
  const renderer=MiraUiHost.createUiHost(document,mount,report);
  const url=new URL('./http-example.txt',window.location.href).href;
  const policy=MiraSoilHttpProgram();
  // Native lifecycle only: the latest request owns its AbortController.
  let active=null,app;
  function latest(service){
    return async(payload,signal)=>{
      active?.abort();
      const controller=new AbortController();active=controller;
      const abort=()=>controller.abort();
      if(signal.aborted)abort();else signal.addEventListener('abort',abort,{once:true});
      try{return await service(payload,controller.signal);}
      finally{signal.removeEventListener('abort',abort);if(active===controller)active=null;}
    };
  }
  // These fixtures exercise the real adapter with injected fetch, not the network.
  function delayed(ms){
    return (_url,{signal})=>new Promise((resolve,reject)=>{
      if(signal.aborted){reject(Error('aborted'));return;}
      const abort=()=>{clearTimeout(timer);reject(Error('aborted'));};
      const timer=setTimeout(()=>{signal.removeEventListener('abort',abort);resolve(new Response('Risposta simulata',{status:200}));},ms);
      signal.addEventListener('abort',abort,{once:true});
    });
  }
  const service=options=>latest(MiraHttpHost.textOutcomeService(url,options));
  const services={
    'http real':service({}),
    'http 404':service({fetcher:async()=>new Response('Not found',{status:404})}),
    'http timeout':service({fetcher:delayed(800),timeoutMs:80}),
    'http slow':service({fetcher:delayed(1500)}),
    'http cancel':()=>{active?.abort();return true;}
  };
  // Only protocol/ABI adaptation: the checked Mira reducer owns all policy.
  const commands=Object.freeze({
    'http real':'LoadReal','http 404':'LoadMissing',
    'http timeout':'LoadTimeout','http slow':'LoadSlow'
  });
  function messageOf(message){
    if(message.type==='load'&&Object.hasOwn(commands,message.service))return {tag:commands[message.service]};
    if(message.type==='cancel')return {tag:'CancelLab'};
    if(message.type==='cancel acknowledged')return {tag:'IgnoreLab'};
    if(message.type==='http loaded'&&Number.isSafeInteger(message.id)&&message.id>0){
      if(message.ok===false&&typeof message.error==='string')
        return {tag:'FailedLab',value:{id:message.id,error:message.error}};
      const reply=message.value;
      if(message.ok===true&&reply&&(
        (reply.tag==='Ok'&&Number.isInteger(reply.value?.status)&&reply.value.status>=200&&reply.value.status<=599&&typeof reply.value.body==='string')||
        (reply.tag==='Err'&&typeof reply.value==='string')))
        return {tag:'LoadedLab',value:{id:message.id,reply}};
    }
    throw Error('invalid_http_lab_message');
  }
  try{MiraHttpLabProgram({
    start(spec){if(app)throw Error('Only one effect app per page');app=MiraEffects.createApp(renderer,{initial:policy.initial,view:spec.view,update:(model,message)=>policy.advance(model,messageOf(message))},services,report);return spec;},
    send(message){return app.dispatch(message);}
  });}catch(error){report(error);}
  window.addEventListener('pagehide',event=>{if(!event.persisted){active?.abort();app?.stop();}});
})();
