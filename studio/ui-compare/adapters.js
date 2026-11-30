// One-time adapters for these fixed-shape specimens. No observer, no
// per-update DOM scan; Mira continues to own values, callbacks and identity.
const all=(root,selector)=>[...root.querySelectorAll(selector)];
const add=(root,selector,...classes)=>all(root,selector).forEach(n=>n.classList.add(...classes));
export const adapters={
 minimal(){}, // Native renderer markup; no DOM transformation.
 pico(root){
  add(root,'.mira-ui-row > button:not(:first-child)','secondary');
  add(root,'.mira-ui-step-button,.mira-ui-tabs button','secondary');
  all(root,'.mira-ui-toggle input').forEach(n=>n.setAttribute('role','switch'));
 },
 beer(root){
  add(root,'.mira-ui-row','row');
  add(root,'.mira-ui-row > button:not(:first-child),.mira-ui-step-button,.mira-ui-tabs button','border');
  all(root,'.mira-ui-control').forEach(n=>{
   if(n.querySelector('input[type=text],select'))n.classList.add('field','border');
  });
  // Beer CSS expects a following span inside its selection label.
  all(root,'.mira-ui-check').forEach(n=>{
   n.classList.add('checkbox');const input=n.querySelector('input'),label=n.querySelector('.mira-ui-label');
   n.append(input,label);
  });
  all(root,'.mira-ui-toggle').forEach(n=>{
   const input=n.querySelector('input'),label=n.querySelector('.mira-ui-label'),track=n.querySelector('i');
   n.classList.add('switch');track?.remove();n.append(input,label);
  });
  all(root,'.mira-ui-rangebox').forEach(n=>n.classList.add('slider'));
 },
 bulma(root){
  add(root,'.mira-ui-button,.mira-ui-step-button,.mira-ui-tabs button','button');
  add(root,'.mira-ui-row > .mira-ui-button:first-child','is-primary');
  add(root,'.mira-ui-title','title','is-4');
  add(root,'.mira-ui-control','field');
  add(root,'.mira-ui-label','label');
  add(root,'input[type=text]','input');
  add(root,'.mira-ui-check,.mira-ui-toggle','checkbox');
  all(root,'select').forEach(n=>{const wrapper=document.createElement('span');wrapper.className='select is-fullwidth';n.before(wrapper);wrapper.append(n);});
 },
 cozy(root){
  // Use the canonical native adapter, not a reconstruction of Cozy.
  root.classList.add('mira-theme');
  add(root,'.mira-ui-row > .mira-ui-button:first-child','primary');
  globalThis.MiraCozyTheme.apply(root,globalThis.MiraCozyTheme.presets[0].slice(1),0);
  globalThis.MiraCozyTheme.typography(root,'cozy',16,5);
 }
};
