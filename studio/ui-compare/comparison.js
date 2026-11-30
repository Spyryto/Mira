import {compare_view,compareInitial} from './app-program.js';
import {kitchen_view,kitchenInitial} from './widget-program.js';
import {adapters} from './adapters.js';
const $=id=>document.getElementById(id);
const assets=await fetch('./assets.json').then(r=>{if(!r.ok)throw Error('Assets unavailable');return r.json();});
const requested=new URLSearchParams(location.search).get('theme');
const theme=Object.hasOwn(assets,requested)?requested:'minimal';
const asset=assets[theme];
await new Promise((ok,fail)=>{const link=$('material');link.onload=ok;link.onerror=()=>fail(Error('CSS unavailable: '+theme));link.href=asset.css;});
for(const a of document.querySelectorAll('.comparison-nav a'))if(new URL(a.href).searchParams.get('theme')===theme)a.setAttribute('aria-current','page');
$('asset-info').textContent=theme+' · '+asset.version+' · CSS '+asset.bytes+' byte, gzip '+asset.gzip+' byte';
if(theme==='bulma'){document.documentElement.dataset.theme='light';for(const panel of [$('app-panel'),$('widget-panel')])panel.classList.add('box');for(const b of document.querySelectorAll('header button,#open-dialog'))b.classList.add('button');}
if(theme==='cozy'){document.body.classList.add('mira-theme');globalThis.MiraCozyTheme.apply(document.body,globalThis.MiraCozyTheme.presets[0].slice(1),0);globalThis.MiraCozyTheme.typography(document.body,'cozy',16,5);for(const panel of [$('app-panel'),$('widget-panel')])panel.classList.add('panel');}
const report=error=>{$('status').textContent='Errore: '+String(error);};
const appHost=globalThis.MiraUiHost.createUiHost(document,$('app'),report);
const widgetHost=globalThis.MiraUiHost.createUiHost(document,$('widgets'),report);
const started=performance.now();
const app=appHost.renderState(compare_view,compareInitial);
const widgets=widgetHost.renderState(kitchen_view,kitchenInitial);
adapters[theme]($('app'));adapters[theme]($('widgets'));
const mountMs=performance.now()-started;
$('open-dialog').onclick=()=>widgetHost.alert('Dialogo Mira');
function sample(showApp){$('app-panel').hidden=!showApp;$('widget-panel').hidden=showApp;$('show-app').setAttribute('aria-pressed',String(showApp));$('show-widgets').setAttribute('aria-pressed',String(!showApp));}
$('show-app').onclick=()=>sample(true);$('show-widgets').onclick=()=>sample(false);
$('status').textContent='Pronto · '+theme;
window.measureComparison=()=>{
 const before=app.getState(),samples=[];
 for(let run=0;run<5;run++){
  const t=performance.now();
  for(let i=0;i<100;i++){app.dispatch(n=>({...n,minutes:n.minutes+1}));void $('app').offsetHeight;}
  samples.push(performance.now()-t);
 }
 app.dispatch(()=>before);
 return {theme,mountMs,update100Ms:samples,domNodes:$('app').querySelectorAll('*').length,asset};
};
