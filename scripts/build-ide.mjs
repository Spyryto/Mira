import {readFileSync,writeFileSync,copyFileSync,mkdirSync,statSync,readdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {runInNewContext} from 'node:vm';
import {build} from 'esbuild';
import {ideCozyCss} from './cozy-native-css.mjs';
const site=resolve('dist/studio'), source=resolve('studio/ide');
const read=name=>readFileSync(resolve(source,name),'utf8');
const context={};runInNewContext(readFileSync(resolve(site,'compiler.js'),'utf8'),context);
const code=read('editor-services.mira')+'\n'+read('snippets.mira')+'\n'+read('workspace.mira')+'\n'+read('ide-session.mira')+'\n'+read('ide-chrome.mira')+'\n'+readFileSync('lib/tree.mira','utf8');
const host=read('editor-host.json');
const js=context.MiraStudioCompiler.compile(code,'js',host,false,null,true);
const php=context.MiraStudioCompiler.compile(code,'php',host,false,null,true);
if(!js.ok||!php.ok)throw Error(js.message||php.message);
mkdirSync('dist/ide',{recursive:true});
writeFileSync('dist/ide/editor-services.php',php.output);
writeFileSync('dist/ide/editor-services.js', 'const __miraHost=Object.freeze({"starts with:in:":(a,b)=>b.startsWith(a),"join text:":parts=>parts.join("")});\n'+js.output+'\nexport {editor_complete__from,editor_lookup__from,editor_tooltip,editor_fields__prefix__from,editor_field_lookup__name__from,editor_field_tooltip,editor_signature__returning,editor_visible__globals,workspace_save__in,workspace_find__in,workspace_dependencies__in,editorTemplates as editor_templates,ideInitial,ide_invalidate,ide_document_changed,ide_choose_target__in,ide_choose_gui__in,ide_primary_intent,ide_request_build__in,ide_accepts_build__revision__in,ide_compiled__ok__code__message__timing,ide_executed__ok__output__timing,ide_preview_event__message__in,ide_interrupt__in,ide_build_view,studioNavigation,studio_syntax_palette,studioDensities,studio_density,studio_workspace_actions,tree_rows__selected};\n');
const layout=readFileSync('lib/gui-components.mira','utf8')+'\n'+read('ide-layout.mira'),layoutHost=read('ide-layout-host.json');
const layoutJs=context.MiraStudioCompiler.compile(layout,'js',layoutHost,false,null,true);
const layoutPhp=context.MiraStudioCompiler.compile(layout,'php',layoutHost,false,null,true);
if(!layoutJs.ok||!layoutPhp.ok)throw Error(layoutJs.message||layoutPhp.message);
writeFileSync('dist/ide/ide-layout.js','const __miraHost=Object.freeze({"native slot:":slot=>({type:"native",slot})});\n'+layoutJs.output+'\nexport {ideLayout,ide_panel_layout,ide_editor_toolbar,ide_editing_toolbar,ide_build_toolbar__command};\n');
writeFileSync('dist/ide/ide-layout.php',layoutPhp.output);
const bundled=await build({metafile:true,entryPoints:[resolve(source,'editor-host.js')],outfile:resolve(site,'ide-bundle.js'),bundle:true,minify:true,format:'esm',target:'es2020',legalComments:'linked'});
// A CodeMirror extension must share the same package instances as the editor.
// In particular duplicate state/commands packages can invalidate StateField identity.
const cmRoots=new Map();
for(const path of Object.keys(bundled.metafile.inputs)){
 const match=path.replaceAll('\\','/').match(/^(.*node_modules\/(@codemirror\/[^/]+))\//);
 if(!match)continue;
 const [,root,name]=match;
 if(!cmRoots.has(name))cmRoots.set(name,new Set());
 cmRoots.get(name).add(root);
}
for(const [name,roots] of cmRoots)if(roots.size!==1)throw Error('Multiple CodeMirror instances: '+name+' '+[...roots].join(', '));
console.log('Verified single bundled instance of '+cmRoots.size+' CodeMirror packages.');
// Redistribute the actual license files of every bundled dependency.
const packages=new Set(Object.keys(bundled.metafile.inputs).map(path=>path.replaceAll('\\','/').match(/(?:^|\/)node_modules\/(@[^/]+\/[^/]+|[^/]+)/)?.[1]).filter(Boolean));
const licenses=[];
for(const name of [...packages].sort()){
 const dir=resolve('node_modules',name),manifest=JSON.parse(readFileSync(resolve(dir,'package.json'),'utf8'));
 const files=readdirSync(dir).filter(file=>/^(licen[cs]e|copying)([.-].*)?$/i.test(file));
 if(!files.length)throw Error('Missing bundled dependency license: '+name);
 licenses.push(name+' '+manifest.version+'\n'+files.map(file=>readFileSync(resolve(dir,file),'utf8')).join('\n'));
}
writeFileSync(resolve(site,'ide-third-party-licenses.txt'),licenses.join('\n\n----------------\n\n')+'\n');
const kitchen=read('kitchen-view.mira');
const kitchenJs=context.MiraStudioCompiler.compile(kitchen,'js');
const kitchenPhp=context.MiraStudioCompiler.compile(kitchen,'php');
if(!kitchenJs.ok||!kitchenPhp.ok)throw Error(kitchenJs.message||kitchenPhp.message);
writeFileSync('dist/ide/kitchen-view.js',kitchenJs.output+'\nexport {kitchen_view,kitchenInitial};\n');
writeFileSync('dist/ide/kitchen-view.php',kitchenPhp.output);
await build({entryPoints:[resolve(source,'ide-theme-lab.js')],outfile:resolve(site,'ide-theme-lab.js'),bundle:true,minify:true,format:'esm',target:'es2020'});
for(const name of ['ide.html','ide-analysis-worker.js','ide-theme-lab.html'])copyFileSync(resolve(source,name),resolve(site,name));
writeFileSync(resolve(site,'ide.css'),read('ide.css')+'\n'+ideCozyCss(readFileSync(resolve('studio/mira-theme.css'),'utf8'))+'\n'+read('ide-cozy.css')+'\n'+read('ide-lichen.css'));
let index=readFileSync(resolve(site,'index.html'),'utf8');
index=index.replace('<div class="editor-toolbar">', '<div class="editor-toolbar"><a class="icon-button" href="./ide.html">IDE</a>');
index=index.replace('<a class="lab-entry" href="./theme-lab.html">','<a class="lab-entry" href="./ide-theme-lab.html"><span><strong>IDE · Kitchen sink</strong><small>Editor, toolbar, alberi e pannelli interattivi</small></span><span aria-hidden="true">↗</span></a><a class="lab-entry" href="./theme-lab.html">');
writeFileSync(resolve(site,'index.html'),index);
let lab=readFileSync(resolve(site,'theme-lab.html'),'utf8');
lab=lab.replace('Renderer nativo (sperimentale)</a>','Renderer nativo (sperimentale)</a> · <a href="./ide-theme-lab.html">IDE · Kitchen sink</a>');
writeFileSync(resolve(site,'theme-lab.html'),lab);
let sw=readFileSync(resolve(site,'sw.js'),'utf8');
// Version the independent kitchen sink just like Theme Lab; old PWA caches
// must not mix a newly downloaded document with an old editor bundle.
const buildVersion=sw.match(/const CACHE = 'mira-studio-([^']+)'/)[1];
const kitchenPath=resolve(site,'ide-theme-lab.html');
const kitchenHtml=readFileSync(kitchenPath,'utf8').replace(/((?:src|href)="\.\/[a-zA-Z0-9-]+\.(?:js|css))"/g,(_,url)=>url+'?v='+encodeURIComponent(buildVersion)+'"');
writeFileSync(kitchenPath,kitchenHtml);
const kitchenAssets=[...kitchenHtml.matchAll(/(?:src|href)="(\.\/[^" ]+\.(?:js|css)\?[^" ]+)"/g)].map(m=>m[1]);
kitchenAssets.push('./worker.js?v='+encodeURIComponent(buildVersion));
sw=sw.replace('const ASSETS = [','const ASSETS = [\n  '+kitchenAssets.map(path=>JSON.stringify(path)).join(', ')+',');
sw=sw.replace('const ASSETS = [','const ASSETS = [\n  "./ide.html", "./ide.css", "./ide-bundle.js", "./ide-analysis-worker.js", "./ide-theme-lab.html", "./ide-theme-lab.js",');
sw=sw.replace("const page = url.pathname.endsWith('/projection-lab.html')", "const page = url.pathname.endsWith('/ide-theme-lab.html') ? './ide-theme-lab.html' : url.pathname.endsWith('/ide.html') ? './ide.html' : url.pathname.endsWith('/projection-lab.html')");
writeFileSync(resolve(site,'sw.js'),sw);
console.log('IDE bundle bytes: '+statSync(resolve(site,'ide-bundle.js')).size);
