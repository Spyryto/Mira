// Native text encoding adapter; the generated checked Mira module owns policy.
import {createLayout} from './keyboard-core.js';
import {keyboard_layout,keyboard_plan__input} from './keyboard-program.js';
export const miraLayout=createLayout({
 id:keyboard_layout.id,letters:keyboard_layout.letters,
 symbols:keyboard_layout.symbols.map(text=>({label:text,action:{kind:'insert',text}})),
 controls:keyboard_layout.controls.map(({label,kind,text})=>({label,action:kind==='insert'?{kind,text}:{kind}}))
});
const previous=(text,pos)=>pos-(Array.from(text.slice(0,pos)).at(-1)?.length||0);
const following=(text,pos)=>pos+(Array.from(text.slice(pos))[0]?.length||0);
export function editText(state,action,{singleLine=false}={}){
 const {text,start,end}=state;
 const added=action.kind==='enter'?'\n':action.kind==='insert'?action.text:'';
 const plan=keyboard_plan__input(action.kind,{start,end,previous:previous(text,start),next:following(text,end),
  added,length:added.length,allowed:!(singleLine&&/[\r\n]/.test(added))});
 return {text:plan.replace?text.slice(0,plan.from)+plan.text+text.slice(plan.to):text,start:plan.start,end:plan.end};
}
