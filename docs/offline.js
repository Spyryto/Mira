// Same versioned worker as Studio; direct document visits can install it too.
(() => {
 if(!('serviceWorker' in navigator))return;
 const src=document.currentScript.src;
 const scope=new URL('../',src);
 const worker=new URL('sw.js',scope);
 navigator.serviceWorker.register(worker.href,{scope:scope.href}).catch(()=>{});
 // Do not force updates/reload: existing Studio update controls own activation.
})();
