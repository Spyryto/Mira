import {createRecorder} from './keyboard-core.js';
import {summarize} from './keyboard-statistics.js';
import {miraLayout,editText} from './keyboard-edit.js';
import {mountKeyboard,readTextControl,writeTextControl} from './keyboard-view.js';
const $=id=>document.getElementById(id),el=$('code'),recorder=createRecorder();
let last=readTextControl(el);
function stats(){const s=summarize(recorder.snapshot().events);$('stats').textContent=(recorder.active?'● Registrazione attiva':'Registrazione inattiva')+'\n'+JSON.stringify(s,null,2);$('record').textContent=recorder.active?'Ferma registrazione':'Inizia registrazione';}
function record(e){recorder.record(e);stats();}
const keyboard=mountKeyboard($('keyboard'),{layout:miraLayout,onEvent:record,dispatch(action){
 const before=readTextControl(el),next=editText(before,action);
 writeTextControl(el,next);last=next;
 // No synthetic keyboard event or forced focus: the editor adapter owns input.
 record({source:'custom',action:'edit.'+action.kind,
  inserted:Math.max(0,next.text.length-before.text.length+((action.kind==='insert'||action.kind==='enter')?before.end-before.start:0)),
  removed:action.kind==='backspace'?before.text.length-next.text.length:(action.kind==='insert'||action.kind==='enter')?before.end-before.start:0,
  distance:Math.abs(next.start-before.start)});
}});
keyboard.setSuggestions([]);
$('native').addEventListener('change',()=>{el.inputMode=$('native').checked?'text':'none';});
el.addEventListener('input',e=>{
 const next=readTextControl(el);record({source:'native',action:'input.'+(e.inputType||'unknown'),inserted:Math.max(0,next.text.length-last.text.length),removed:Math.max(0,last.text.length-next.text.length)});last=next;
});
el.addEventListener('click',()=>{const next=readTextControl(el);record({source:'native',action:'navigate.tap',distance:Math.abs(next.start-last.start)});last=next;});
el.addEventListener('keydown',e=>{if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key))record({source:'native',action:'navigate.arrow'});});
$('record').addEventListener('click',()=>{if(recorder.active)recorder.stop();else recorder.start(miraLayout.id);stats();});
$('clear').addEventListener('click',()=>{recorder.clear();stats();});
$('download').addEventListener('click',()=>{
 const url=URL.createObjectURL(new Blob([JSON.stringify(recorder.snapshot(),null,2)],{type:'application/json'}));
 const a=document.createElement('a');a.href=url;a.download='mira-keyboard-session.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
});stats();
const groups=$('group'),out=$('corpus');
fetch('./keyboard-corpus.json').then(r=>{if(!r.ok)throw Error('HTTP '+r.status);return r.json();}).then(data=>{
 for(const group of Object.keys(data)){const option=document.createElement('option');option.value=group;option.textContent=group;groups.append(option);}
 function render(){
  const g=data[groups.value];if(!g)return;
  out.replaceChildren();
  const info=document.createElement('p');info.textContent=g.files+' file · '+g.characters+' caratteri';out.append(info);
  g.grams.forEach((rows,i)=>{
   const h=document.createElement('h3');h.textContent=(i+1)+'-grammi';out.append(h);
   const table=document.createElement('table');table.className='keyboard-corpus';
   for(const [key,count] of rows){const tr=table.insertRow();tr.insertCell().textContent=JSON.stringify(key);tr.insertCell().textContent=count;}
   out.append(table);
  });
 }
 groups.addEventListener('change',render);render();
}).catch(e=>{out.textContent='Corpus non disponibile: '+e.message;});
