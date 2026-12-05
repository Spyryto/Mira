// Generic DOM renderer: callbacks are supplied by an editor adapter.
export function mountKeyboard(root,{layout,dispatch,onEvent=()=>{}}){
 const doc=root.ownerDocument;
 let numeric=false,upper=false;
 const section=(name,label)=>{
  const el=doc.createElement('section');el.className='mk-section';el.setAttribute('aria-label',label);
  const title=doc.createElement('div');title.className='mk-label';title.textContent=label;
  const keys=doc.createElement('div');keys.className='mk-keys mk-'+name;el.append(title,keys);root.append(el);return keys;
 };
 root.classList.add('mira-keyboard');
 const suggestions=section('suggestions','Suggerimenti');
 const symbols=section('symbols','Operatori e costrutti');
 const letters=section('letters','Tastiera');
 const controls=section('controls','Navigazione');
 const button=(container,label,fn,description)=>{
  const b=doc.createElement('button');b.type='button';b.textContent=label;if(description)b.setAttribute('aria-label',description);
  // Retain the native editing selection on mouse interaction. Keyboard
  // navigation remains available; pointer/touch behavior must be tested on iOS.
  b.addEventListener('mousedown',e=>e.preventDefault());
  b.addEventListener('click',fn);container.append(b);return b;
 };
 const send=(action,section,keyIndex,e)=>{
  onEvent({source:'touch-or-click',action:action.kind,section,keyIndex,
   ...(e.detail?{x:e.clientX,y:e.clientY}:{})});
  dispatch(action);
 };
 const fixed=(container,items,section)=>items.forEach((item,i)=>button(container,item.label,e=>send(item.action,section,i,e)));
 fixed(symbols,layout.symbols,'symbols');
 const renderLetters=()=>{
  letters.replaceChildren();
  const rows=numeric?['1234567890','!@#$%^&*','+-/\\=[]']:layout.letters.map(row=>row.map(k=>k.label).join(''));
  let i=0;
  for(const row of rows){
   const el=doc.createElement('div');el.className='mk-row';letters.append(el);
   for(const c of Array.from(row)){
    const char=upper&&!numeric?c.toUpperCase():c,index=i++;
    button(el,char,e=>send({kind:'insert',text:char},numeric?'numbers':'letters',index,e));
   }
  }
 };
 button(controls,'ABC/123',()=>{numeric=!numeric;onEvent({source:'touch-or-click',action:'mode',section:numeric?'numbers':'letters'});renderLetters();});
 button(controls,'⇧',()=>{upper=!upper;onEvent({source:'touch-or-click',action:'shift'});renderLetters();},'Maiuscole');
 fixed(controls,layout.controls,'controls');renderLetters();
 return {setSuggestions(items){
  suggestions.replaceChildren();
  if(!items.length){const empty=doc.createElement('span');empty.className='mk-empty';empty.textContent='Nessun suggerimento';suggestions.append(empty);return;}
  items.slice(0,3).forEach((item,i)=>button(suggestions,item.label,e=>{
   onEvent({source:'touch-or-click',action:'suggestion.select',section:'suggestions',rank:i+1,prefixLength:item.prefixLength});
   dispatch(item.action);
  },item.detail?item.label+' · '+item.detail:item.label));
 }};
}
// An adapter for native text controls, not tied to the renderer or language.
export function readTextControl(el){return {text:el.value,start:el.selectionStart,end:el.selectionEnd};}
export function writeTextControl(el,state){
 if(el.value!==state.text)el.value=state.text;
 el.setSelectionRange(state.start,state.end);
}
