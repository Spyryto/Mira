// Same versioned worker as Studio; direct document visits can install it too.
// Offer explicit activation here too, without discarding edited examples silently.
(() => {
 if(!('serviceWorker' in navigator))return;
 const service=navigator.serviceWorker;
 const src=document.currentScript.src;
 const scope=new URL('../',src);
 const worker=new URL('sw.js',scope);
 let hadController=!!service.controller,requested=false,changed=false,registration,notice;
 function offer(){
  if(!hadController||(!registration?.waiting&&!changed))return;
  if(notice)return;
  notice=document.createElement('p');
  notice.className='controls';
  notice.setAttribute('role','status');
  notice.append('Nuova versione di Mira Doc disponibile. ');
  const action=document.createElement('button');
  action.type='button';action.textContent='Aggiorna documento';
  action.onclick=()=>{
   if(!window.confirm('Aggiornare il documento? Le modifiche non salvate agli esempi saranno perse.'))return;
   if(changed){location.reload();return;}
   if(registration.waiting){
    requested=true;action.disabled=true;
    registration.waiting.postMessage({type:'SKIP_WAITING'});
   }
  };
  notice.append(action);
  (document.querySelector('main')||document.body).prepend(notice);
 }
 service.addEventListener('controllerchange',()=>{
  if(requested){location.reload();return;}
  if(hadController){changed=true;offer();}
  hadController=!!service.controller;
 });
 service.register(worker.href,{scope:scope.href}).then(reg=>{
  registration=reg;
  const observe=()=>{
   const candidate=reg.installing;
   if(candidate)candidate.addEventListener('statechange',()=>{if(candidate.state==='installed')offer();});
  };
  reg.addEventListener('updatefound',observe);observe();offer();
  if(navigator.onLine)return reg.update();
 }).catch(()=>{});
})();
