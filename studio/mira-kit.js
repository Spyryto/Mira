// General application theme provider. No compiler, IDE, DOM tree or storage dependency.
const lichen=Object.freeze({
 top:'#e8e9df',bottom:'#e0e5d9',panel:'#f5f6ef',accent:'#285e4c',neutral:'#e8ebe1',
 ink:'#263c32',pInk:'#263c32',bInk:'#263c32',aInk:'#ffffff',tabInk:'#214c3e',wellInk:'#263c32',
 aTop:'#285e4c',aBottom:'#285e4c',nTop:'#e8ebe1',nBottom:'#e8ebe1',pLight:'#fafbf5',pBottom:'#f5f6ef',
 well:'#edf0e7',track:'#d6e5d4',tabTop:'#d8e9d8',tabBottom:'#d8e9d8',edge:'#a9b5a7',
 light:'#ffffff',shadow:'#263c321c',contact:'#263c3210',knob:'#fafbf5',knobEdge:'#a9b5a7',textShadow:'none'
});

export const kitThemeNames=()=>[...globalThis.MiraCozyTheme.presets.map(p=>p[0]),'Lichene'];
export function kitMaterial(name){
 const cozy=globalThis.MiraCozyTheme,index=Math.max(0,cozy.presets.findIndex(p=>p[0]===name));
 const preset=cozy.presets[index],organic=name==='Lichene';
 const {variables:v,dark}=organic?{variables:lichen,dark:false}:cozy.derive(preset.slice(1),index);
 return {name:organic?'Lichene':preset[0],organic,dark,variables:v};
}
export function applyMiraKit(root,name='Lichene',density='Normale'){
 const {name:chosen,organic,dark,variables:v}=kitMaterial(name);
 const sizes={Compatta:{control:36,gap:12,pad:16},Normale:{control:44,gap:16,pad:20},Comoda:{control:52,gap:24,pad:24}};
 const d=sizes[density]||sizes.Normale;
 const tokens={canvas:v.top,surface:v.panel,paper:v.pLight,well:v.well,ink:v.pInk,muted:v.pInk,
  accent:organic?v.accent:v.aBottom,'on-accent':v.aInk,selected:v.tabTop,'on-selected':v.tabInk,
  border:v.edge,'control-border':organic?'#748579':v.edge,neutral:v.neutral,'on-neutral':v.bInk,
  'on-well':v.wellInk,focus:organic?v.accent:dark?'#f5f7fa':'#39334e',
  danger:dark?'#ffb8b8':'#8b2638',shadow:v.shadow,track:v.track,knob:v.knob,
  control:d.control+'px',gap:d.gap+'px',pad:d.pad+'px',radius:organic?'8px':'10px',
  font:organic?'system-ui,sans-serif':cozy.fonts.cozy,
  'button-image':organic?'none':'linear-gradient('+v.nTop+','+v.neutral+' 20%,'+v.nBottom+')',
  'button-shadow':organic?'none':'inset 0 1px 1px '+v.light+',0 1px 2px '+v.contact};
 for(const [key,value] of Object.entries(tokens))root.style.setProperty('--mk-'+key,value);
 root.style.colorScheme=dark?'dark':'light';
 root.dataset.kitTheme=chosen;root.dataset.kitMaterial=organic?'lichen':'cozy';
 return chosen;
}
