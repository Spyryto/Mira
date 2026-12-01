import {studio_syntax_palette} from '../../dist/ide/editor-services.js';
export const ideThemeNames=()=>[...globalThis.MiraCozyTheme.presets.map(p=>p[0]),'Lichene'];
// A separate material, not another Cozy palette. Semantic tokens remain
// compatible with the controls and CodeMirror, without recreating nodes.
const lichen=Object.freeze({
 top:'#e8e9df',bottom:'#e0e5d9',panel:'#f5f6ef',accent:'#285e4c',neutral:'#e8ebe1',
 ink:'#263c32',pInk:'#263c32',bInk:'#263c32',aInk:'#ffffff',tabInk:'#214c3e',wellInk:'#263c32',
 aTop:'#285e4c',aBottom:'#285e4c',nTop:'#e8ebe1',nBottom:'#e8ebe1',pLight:'#fafbf5',pBottom:'#f5f6ef',
 well:'#edf0e7',track:'#d6e5d4',tabTop:'#d8e9d8',tabBottom:'#d8e9d8',edge:'#a9b5a7',
 light:'#ffffff',shadow:'#263c321c',contact:'#263c3210',knob:'#fafbf5',knobEdge:'#a9b5a7',textShadow:'none'
});
const atelierNames={'Atelier':'light','Atelier scuro':'dark','Atelier scuro incassato':'dark-inset'};
export function applyIdeTheme(root,name){
 {
  const atelier=Object.prototype.hasOwnProperty.call(atelierNames,name);
  const surface=root===document.documentElement?document.body:root;
  if(root===document.documentElement){surface.classList.toggle('ide-atelier',atelier);surface.classList.toggle('ide-cozy',!atelier);}
  else surface.classList.toggle('mira-theme',!atelier);
  surface.classList.toggle('mira-atelier',atelier);
  if(atelier){
   // Remove only palette/typography declarations; keep density and editor state.
   for(const key of Array.from(root.style))if(key.startsWith('--')&&!key.startsWith('--density-')&&key!=='--code-font-size')root.style.removeProperty(key);
   root.style.removeProperty('font-family');root.style.removeProperty('color-scheme');
   root.dataset.themeFamily='atelier';root.dataset.theme=atelierNames[name];
   for(const [key,value] of Object.entries(studio_syntax_palette(name!=='Atelier')))root.style.setProperty('--'+key,value);
   delete root.dataset.cozyPreset;return name;
  }
  delete root.dataset.theme;
 }

 const cozy=globalThis.MiraCozyTheme;
 const index=Math.max(0,cozy.presets.findIndex(p=>p[0]===name));
 const preset=cozy.presets[index];
 const organic=name==='Lichene';
 const {variables:v,dark}=organic?{variables:lichen,dark:false}:cozy.derive(preset.slice(1),index);
 for(const [key,value] of Object.entries(v))root.style.setProperty('--'+key,value);
 const syntax=studio_syntax_palette(dark);
 const tokens={...syntax,canvas:v.top,header:v.top,line:v.edge,muted:v.pInk,button:v.neutral,selected:v.tabTop,
  editor:dark?v.well:v.pLight,gutter:dark?v.pBottom:v.well,'editor-active':v.panel,
  'editor-ink':dark?v.wellInk:v.pInk,'accent-text':organic?v.accent:syntax.keyword,
  'control-edge':organic?'#748579':v.edge,'focus-ring':organic?v.accent:syntax.keyword};
 for(const [key,value] of Object.entries(tokens))root.style.setProperty('--'+key,value);
 root.style.colorScheme=dark?'dark':'light';
 cozy.typography(root,organic?'system':'cozy',16,organic?0:5);
 root.dataset.themeFamily=organic?'lichen':'cozy';
 root.dataset.cozyPreset=organic?'Lichene':preset[0];return root.dataset.cozyPreset;
}
