// Adapt the canonical Cozy CSS to the existing native DOM vocabulary.
// The canonical stylesheet uses one rule per line; fail on missing source rules.
export function nativeCozyCss(source) {
  const rule=(selector,target)=>{
    const prefix=selector+'{';
    const line=source.split('\n').find(line=>line.startsWith(prefix));
    if(!line || !line.endsWith('}')) throw Error('Missing Cozy rule: '+selector);
    // Explicit native view styles must retain their normal inline precedence.
    return target+'{'+line.slice(prefix.length,-1).replaceAll('!important','')+'}';
  };
  const pairs=[
    ['#cozy','.mira-theme'],
    ['#cozy *','.mira-theme *'],
    ['#cozy button,#cozy input,#cozy select,#cozy output','.mira-theme button,.mira-theme input,.mira-theme select,.mira-theme output'],
    ['#cozy button','.mira-theme button'],
    ['#cozy button:disabled','.mira-theme button:disabled'],
    ['#cozy :focus-visible','.mira-theme :focus-visible'],
    ['#cozy .stage','.mira-theme .stage'],
    ['#cozy .shell','.mira-theme .shell'],
    ['#cozy .panel','.mira-theme .panel'],
    ['#cozy .panel label,#cozy .panel output,#cozy .panel strong,#cozy .panel span:not(.switch),#cozy .panel pre,#cozy .panel .group','.mira-theme .panel .mira-ui-label,.mira-theme .panel .mira-ui-text,.mira-theme .panel .mira-ui-title'],
    ['#cozy .field label','.mira-theme .mira-ui-control:not(.mira-ui-check):not(.mira-ui-toggle) .mira-ui-label'],
    ['#cozy .btn','.mira-theme .mira-ui-button'],
    ['#cozy .btn.primary','.mira-theme .mira-ui-button.mira-primary'],
    ['#cozy .btn:active:not(:disabled)','.mira-theme .mira-ui-button:active:not(:disabled)'],
    ['#cozy input[type=text],#cozy select','.mira-theme input.mira-ui-input[type=text],.mira-theme select.mira-ui-input'],
    ['#cozy input[type=text]','.mira-theme input.mira-ui-input[type=text]'],
    ['#cozy select','.mira-theme select.mira-ui-input'],
    ['#cozy select option','.mira-theme select.mira-ui-input option'],
    ['#cozy .check','.mira-theme input.mira-ui-input[type=checkbox]'],
    ['#cozy .check:checked','.mira-theme input.mira-ui-input[type=checkbox]:checked'],
    ['#cozy .check:checked:after','.mira-theme input.mira-ui-input[type=checkbox]:checked:after'],
    ['#cozy .rangebox','.mira-theme .mira-ui-rangebox'],
    ['#cozy .range','.mira-theme .mira-ui-slider-input'],
    ['#cozy .range::-webkit-slider-thumb','.mira-theme .mira-ui-slider-input::-webkit-slider-thumb'],
    ['#cozy .range::-moz-range-thumb','.mira-theme .mira-ui-slider-input::-moz-range-thumb'],
    ['#cozy output','.mira-theme .mira-ui-slider-value'],
    ['#cozy .switch','.mira-theme .mira-ui-switch'],
    ['#cozy .switch input','.mira-theme .mira-ui-switch input'],
    ['#cozy .switch i','.mira-theme .mira-ui-switch i'],
    ['#cozy .switch input:checked+i','.mira-theme .mira-ui-switch input:checked+i'],
    ['#cozy .switch i:before','.mira-theme .mira-ui-switch i:before'],
    ['#cozy .switch input:checked+i:before','.mira-theme .mira-ui-switch input:checked+i:before'],
    ['#cozy .switch input:focus-visible+i','.mira-theme .mira-ui-switch input:focus-visible+i'],
    ['#cozy .tabs','.mira-theme .mira-ui-tabs'],
    ['#cozy .tabs button','.mira-theme .mira-ui-tabs button'],
    ['#cozy .tabs button[aria-selected=true]','.mira-theme .mira-ui-tabs button[aria-pressed=true]'],
    ['#cozy .btn','.mira-theme .mira-ui-step-button'],
    ['#cozy .btn:active:not(:disabled)','.mira-theme .mira-ui-step-button:active:not(:disabled)'],
    ['#cozy .stepper','.mira-theme .mira-ui-stepper'],
    ['#cozy .stepper .btn','.mira-theme .mira-ui-stepper .mira-ui-step-button'],
    ['#cozy .stepper strong','.mira-theme .mira-ui-stepper strong'],
    ['#cozy .status','.mira-theme .mira-ui-led'],
    ['#cozy .led','.mira-theme .mira-ui-led::before']
  ];
  const internal=rule('#cozy .stepper .btn','.unused').match(/box-shadow:[^;}]+/)[0];
  return '/* Generated from mira-theme.css; do not edit. */\n'+pairs.map(([a,b])=>rule(a,b)).join('\n')+
    '\n.mira-theme .panel .mira-ui-button:not(:active){'+internal+'}'+
    '\n.mira-theme{font-size:var(--size);letter-spacing:var(--spacing);color:var(--pInk)}'+
    '\n.mira-theme .mira-ui-led::before{content:"";flex:none;box-sizing:border-box}'+
    '\n.mira-theme .mira-ui-toggle{display:flex;align-items:center;gap:7px}'+
    '\n.mira-theme .mira-ui-rangebox output{color:var(--pInk)}'+
    '\n.mira-theme .mira-ui-stepper{width:max-content;max-width:100%}'+
    '\n.mira-theme .mira-ui-state{display:block}'+
    '\n.mira-theme .mira-ui-column,.mira-theme .mira-ui-grid{display:grid;gap:17px}'+
    '\n.mira-theme .mira-ui-row{display:flex;flex-wrap:wrap;align-items:center;gap:7px}'+
    '\n.mira-theme .mira-ui-control{display:grid;gap:6px;min-width:0}'+
    '\n.mira-theme .mira-ui-check{display:flex;align-items:center;gap:7px}'+
    '\n.mira-theme .mira-ui-check input{order:-1}'+
    '\n.mira-theme .mira-ui-title,.mira-theme .mira-ui-text{margin:0;overflow-wrap:anywhere}'+
    '\n.mira-theme .mira-ui-dialog{background:var(--panel);color:var(--pInk);border:1px solid var(--edge);border-radius:13px;padding:15px;max-width:calc(100% - 24px)}'+
    '\n.mira-theme .mira-ui-dialog::backdrop{background:#0008}'+
    '\n@media(max-width:520px){.mira-theme .panel{padding:15px 12px}}\n';
}

/* IDE-specific projection: copy the actual material declarations, not the
   lab's fixed dimensions. The IDE's density and layout remain independent. */
export function ideCozyCss(source){
 const pick=(selector,target,exclude=[])=>{
  const prefix=selector+'{',line=source.split('\n').find(line=>line.startsWith(prefix));
  if(!line||!line.endsWith('}'))throw Error('Missing Cozy IDE rule: '+selector);
  const declarations=line.slice(prefix.length,-1).replaceAll('!important','').split(';')
   .filter(part=>part&&!exclude.includes(part.split(':')[0]));
  return target+'{'+declarations.join(';')+'}';
 };
 return '/* Generated Cozy material for Studio IDE; canonical source: mira-theme.css */\n'+[
  pick('#cozy .stage','body.ide-cozy',['padding','border-radius']),
  pick('#cozy .panel','body.ide-cozy .editor-panel,body.ide-cozy #ide-layout #workspace-tree,body.ide-cozy #ide-layout #inspector-panel',['padding','min-height']),
  pick('#cozy .btn','body.ide-cozy button',['height','padding']),
  pick('#cozy .btn.primary','body.ide-cozy #build-commands[data-primary="compile"] .mira-ui-button:nth-child(1),body.ide-cozy #build-commands[data-primary="run"] .mira-ui-button:nth-child(2),body.ide-cozy #build-commands[data-primary="preview"] .mira-ui-button:nth-child(3)'),
  pick('#cozy .btn:active:not(:disabled)','body.ide-cozy button:active:not(:disabled)'),
  pick('#cozy select','body.ide-cozy select,body.ide-cozy #studio-theme,body.ide-cozy #studio-density,body.ide-cozy #code-font-size,body.ide-cozy #build-target,body.ide-cozy #browser-project'),
  pick('#cozy select option','body.ide-cozy select option'),
  pick('#cozy input[type=text]','body.ide-cozy #api-search,body.ide-cozy input.cm-textfield'),
  pick('#cozy .check','body.ide-cozy #gui-host'),
  pick('#cozy .check:checked','body.ide-cozy #gui-host:checked'),
  pick('#cozy .check:checked:after','body.ide-cozy #gui-host:checked::after'),
  pick('#cozy .tabs button[aria-selected=true]','body.ide-cozy #studio-navigation a[aria-current=page],body.ide-cozy #focus-mode[aria-pressed=true],body.ide-cozy #files button.selected')
 ].join('\n')+'\n';
}
