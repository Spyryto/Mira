import {applyIdeTheme,ideThemeNames} from './ide-theme.js';
import {kitchen_view,kitchenInitial} from '../../dist/ide/kitchen-view.js';
import {studioDensities,studio_density} from '../../dist/ide/editor-services.js';
const $=id=>document.getElementById(id),root=document.documentElement;
const theme=$('lab-theme'),density=$('lab-density');
theme.replaceChildren(...['Atelier','Atelier scuro','Atelier scuro incassato',...ideThemeNames()].map(name=>new Option(name,name)));
const sink=globalThis.MiraUiHost.createUiHost(document,$('sink-view'),error=>{$('sink-status').textContent=String(error);});
sink.renderState(kitchen_view,kitchenInitial);
$('sink-dialog').onclick=()=>sink.alert('Una finestra modale Mira. La chiusura non modifica lo stato dei controlli.');
$('sink-status').textContent='Pronto · stato dimostrativo indipendente';
density.replaceChildren(...studioDensities.map(d=>new Option(d.name,d.name)));
function apply(){theme.value=applyIdeTheme(root,theme.value);applyIdeTheme($('sink-theme'),theme.value);const d=studio_density(density.value);for(const [key,value] of Object.entries(d))if(key!=='name')root.style.setProperty('--density-'+key,value+'px');root.dataset.density=d.name==='Compatta'?'compact':d.name==='Comoda'?'comfortable':'normal';}
theme.onchange=apply;density.onchange=apply;density.value=matchMedia('(max-width:850px)').matches?'Compatta':'Normale';apply();
$('lab-save-state').onchange=()=>{const state=$('lab-save-state').value;$('save-state').dataset.state=state;$('save-state').textContent={saved:'✓ Salvato nel browser',dirty:'● File da salvare',busy:'Salvataggio…',error:'⚠ Conflitto di salvataggio'}[state];};
function target(){const php=$('lab-target').value==='php',gui=$('gui-host').checked;const buttons=$('build-commands').querySelectorAll('button');buttons[1].disabled=php||gui;buttons[2].disabled=php||!gui;$('build-commands').dataset.primary=php?'compile':gui?'preview':'run';}
$('lab-target').onchange=target;$('gui-host').onchange=target;target();
$('files').addEventListener('click',event=>{const b=event.target.closest('button');if(!b)return;for(const item of $('files').querySelectorAll('button')){item.classList.toggle('selected',item===b);item.setAttribute('aria-pressed',String(item===b));}$('active-file').textContent=b.textContent;});
$('lab-status').textContent='Pronto · materiale condiviso con IDE';
