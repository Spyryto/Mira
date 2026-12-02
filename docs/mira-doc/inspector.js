// Progressive enhancement: consume compiler-owned metadata already in HTML.
// No parsing, name resolution, inference, network requests or editor runtime.
export function mountSemanticInspector(root, code, button, mount, render){
 const tokens=[...code.querySelectorAll('[data-semantic-key]')];
 if(!tokens.length)return;
 let active=false,selected=[];
 const clear=()=>{for(const node of selected)node.classList.remove('mira-semantic-selected');selected=[];mount.hidden=true;};
 const saved=new Map(tokens.map(node=>[node,{tabindex:node.getAttribute('tabindex'),role:node.getAttribute('role')}]));
 const groups=new Map();
 for(const node of tokens){
  const key=node.dataset.semanticKey;
  if(!groups.has(key))groups.set(key,[]);
  groups.get(key).push(node);
 }
 const setMode=value=>{
  active=value;button.setAttribute('aria-pressed',String(value));
  root.classList.toggle('mira-inspect-mode',value);
  for(const node of tokens){
   if(node.tagName==='A')continue;
   const prev=saved.get(node);
   for(const [name,old] of Object.entries(prev)){
    if(value)node.setAttribute(name,name==='tabindex'?'0':'button');
    else if(old===null)node.removeAttribute(name);
    else node.setAttribute(name,old);
   }
  }
  if(!value)clear();
 };
 function inspect(node){
  const data=node.dataset;
  const matches=groups.get(data.semanticKey);
  if(!matches)return;
  render({symbol:data.semanticSymbol,role:data.semanticRole,
   inferred:data.semanticType||'Tipo non disponibile per questo token',
   declaration:data.semanticDeclaration||'Dichiarazione non disponibile',
   count:matches.length});
  clear();selected=matches;
  for(const token of matches)token.classList.add('mira-semantic-selected');
  mount.hidden=false;
 }
 button.addEventListener('click',()=>setMode(!active));
 function handle(event){
  if(!active||event.defaultPrevented||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
  const node=event.target.closest?.('[data-semantic-key]');
  if(!node||!code.contains(node))return;
  if(event.type==='keydown'&&(!['Enter',' '].includes(event.key)||(node.tagName==='A'&&event.key==='Enter')))return;
  event.preventDefault();
  try{inspect(node);}catch(error){setMode(false);console.warn('Semantic inspector:',error);}
 }
 code.addEventListener('click',handle);
 code.addEventListener('keydown',handle);
 button.hidden=false;
}
const root=document.getElementById('semantic-source');
const code=document.getElementById('checkpoint-source');
const button=document.getElementById('semantic-inspect-mode');
const mount=document.getElementById('semantic-inspector');
if(root&&code&&button&&mount&&globalThis.MiraDocInspector&&globalThis.MiraUiHost){
 const host=globalThis.MiraUiHost.createUiHost(document,mount,console.warn);
 mountSemanticInspector(root,code,button,mount,selection=>host.render(globalThis.MiraDocInspector(selection)));
}
