import {applyMiraKit,kitThemeNames} from './mira-kit.js';
import {kit_demo_view,kitDemoInitial} from './kit-demo-program.js';
const $=id=>document.getElementById(id);
const theme=$('kit-theme'),density=$('kit-density');
theme.replaceChildren(...kitThemeNames().map(name=>new Option(name,name)));
theme.value='Lichene';
function apply(){theme.value=applyMiraKit(document.body,theme.value,density.value);}
theme.onchange=apply;density.onchange=apply;apply();
const host=globalThis.MiraUiHost.createUiHost(document,$('kit-app'),error=>{$('kit-status').textContent=String(error);});
host.renderState(kit_demo_view,kitDemoInitial);
$('kit-status').textContent='Pronto · dati locali dimostrativi';
