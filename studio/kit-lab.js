import {applyMiraKit,kitThemeNames} from './mira-kit.js';
import {kit_demo_view,kitDemoInitial} from './kit-demo-program.js';
import {kitchen_view,kitchenInitial} from './kit-widget-program.js';
const $=id=>document.getElementById(id);
const theme=$('kit-theme'),density=$('kit-density');
theme.replaceChildren(...kitThemeNames().map(name=>new Option(name,name)));
theme.value='Lichene';
function apply(){theme.value=applyMiraKit(document.body,theme.value,density.value);}
theme.onchange=apply;density.onchange=apply;apply();
const host=globalThis.MiraUiHost.createUiHost(document,$('kit-app'),error=>{$('kit-status').textContent=String(error);});
host.renderState(kit_demo_view,kitDemoInitial);
const widgets=globalThis.MiraUiHost.createUiHost(document,$('kit-widgets'),error=>{$('kit-status').textContent=String(error);});
widgets.renderState(kitchen_view,kitchenInitial);
$('kit-dialog').onclick=()=>widgets.alert('Dialogo del kit applicativo.');
function switchSample(app){$('kit-app-panel').hidden=!app;$('kit-widgets-panel').hidden=app;$('kit-show-app').setAttribute('aria-pressed',String(app));$('kit-show-widgets').setAttribute('aria-pressed',String(!app));}
$('kit-show-app').onclick=()=>switchSample(true);$('kit-show-widgets').onclick=()=>switchSample(false);
$('kit-status').textContent='Pronto · dati locali dimostrativi';
