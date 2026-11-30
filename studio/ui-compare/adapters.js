// One-time adapters for these fixed-shape specimens. No observer, no
// per-update DOM scan; Mira continues to own values, callbacks and identity.
const all=(root,selector)=>[...root.querySelectorAll(selector)];
const add=(root,selector,...classes)=>all(root,selector).forEach(n=>n.classList.add(...classes));
export const adapters={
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
 daisy(root){
  add(root,'.mira-ui-button,.mira-ui-step-button,.mira-ui-tabs button','btn');
  add(root,'.mira-ui-row > .mira-ui-button:first-child','btn-primary');
  add(root,'input[type=text]','input');
  add(root,'select','select');
  add(root,'.mira-ui-check input','checkbox');
  add(root,'.mira-ui-toggle input','toggle');
  add(root,'input[type=range]','range');
  add(root,'.mira-ui-title','card-title');
  add(root,'.mira-ui-tabs','join');
  add(root,'.mira-ui-tabs button','join-item');
 },
 tabler(root){
  add(root,'.mira-ui-button,.mira-ui-step-button,.mira-ui-tabs button','btn','btn-outline-secondary');
  all(root,'.mira-ui-row > .mira-ui-button:first-child').forEach(n=>{n.classList.remove('btn-outline-secondary');n.classList.add('btn-primary');});
  add(root,'input[type=text]','form-control');
  add(root,'select','form-select');
  add(root,'.mira-ui-label','form-label');
  add(root,'.mira-ui-check,.mira-ui-toggle','form-check');
  add(root,'.mira-ui-toggle','form-switch');
  add(root,'.mira-ui-check input,.mira-ui-toggle input','form-check-input');
  add(root,'input[type=range]','form-range');
 },
 spectrum(root){
  add(root,'.mira-ui-button,.mira-ui-step-button,.mira-ui-tabs button','spectrum-Button','spectrum-Button--secondary');
  all(root,'.mira-ui-row > .mira-ui-button:first-child').forEach(n=>{n.classList.remove('spectrum-Button--secondary');n.classList.add('spectrum-Button--cta');});
  add(root,'input[type=text]','spectrum-Textfield');
  add(root,'.mira-ui-label','spectrum-FieldLabel');
  add(root,'.mira-ui-title','spectrum-Heading','spectrum-Heading--sizeM');
  add(root,'.mira-ui-text','spectrum-Body','spectrum-Body--sizeM');
  // Select, checkbox, slider and switch keep native behavior in this
  // specimen; Spectrum's full custom structures require a dedicated backend.
 },
 fundamental(root){
  add(root,'.mira-ui-button,.mira-ui-step-button,.mira-ui-tabs button','fd-button');
  add(root,'.mira-ui-row > .mira-ui-button:first-child','fd-button--emphasized');
  add(root,'input[type=text]','fd-input');
  add(root,'.mira-ui-label','fd-form-label');
  add(root,'.mira-ui-title','fd-title','fd-title--h3');
  // Keep native select and range rather than imitate SAP's custom composite
  // widget without the necessary keyboard and accessibility behavior.
 },
 cozy(root){
  // Use the canonical native adapter, not a reconstruction of Cozy.
  root.classList.add('mira-theme');
  add(root,'.mira-ui-row > .mira-ui-button:first-child','primary');
  globalThis.MiraCozyTheme.apply(root,globalThis.MiraCozyTheme.presets[0].slice(1),0);
  globalThis.MiraCozyTheme.typography(root,'cozy',16,5);
 }
};
