import {studio_syntax_palette} from '../../dist/ide/editor-services.js';
import {kitMaterial,kitThemeNames} from '../mira-kit.js';
export const ideThemeNames=kitThemeNames;
export function applyIdeTheme(root,name){
 const cozy=globalThis.MiraCozyTheme;
 const {name:chosen,organic,dark,variables:v}=kitMaterial(name);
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
 root.dataset.cozyPreset=chosen;return root.dataset.cozyPreset;
}
