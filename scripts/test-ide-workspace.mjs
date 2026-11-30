import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {spawnSync} from 'node:child_process';
import {fileTreeNodes} from '../studio/tree-host.js';
import {astTreeNodes,astAnchorRange} from '../studio/ast-inspector.js';
import {load,persist,update,get,modulesFor,newFile,validate,saveDisk,readFolder,recoverWorkbench} from '../studio/ide/workspace-host.js';
const store=new Map(),storage={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)};
let w=load(storage,'result = 1;');w=newFile(w,'Music/Intervals.mira');
w=update(w,w.active,'module Music / Intervals;\ninterface\noctave;\nimplementation\noctave = 12;');
w={...w,active:'programma.mira'};w=update(w,w.active,'module App;\ninterface\nresult;\nimport Music / Intervals { octave; };\nimplementation\nresult = octave;');
persist(storage,w);assert.deepEqual(load(storage,''),w);
assert.throws(()=>newFile(w,'../Bad.mira'));assert.throws(()=>newFile(w,'music/intervals.mira'));
const c={};runInNewContext(readFileSync('dist/studio/compiler.js','utf8'),c);
const modules=JSON.stringify(modulesFor(w));
for(const target of ['js','php'])assert.equal(c.MiraStudioCompiler.compile(get(w,w.active).source,target,null,false,modules,true).ok,true);
const php=readFileSync('dist/ide/editor-services.php','utf8').replace(/^<\?php\s*/,'');
const result=spawnSync('php',['-r',php+'\necho json_encode(workspace_save__in(["path"=>"a.mira","source"=>"new"],[["path"=>"a.mira","source"=>"old"]]));'],{encoding:'utf8'});
assert.equal(result.status,0,result.stderr);assert.deepEqual(JSON.parse(result.stdout),[{path:'a.mira',source:'new'}]);
// In-memory File System Access double: verifies the host protocol, not OS permissions.
let bytes='old';
const handle={kind:'file',getFile:async()=>({size:bytes.length,text:async()=>bytes}),createWritable:async()=>({write:async v=>{bytes=v},close:async()=>{}})};
const root={entries:async function*(){yield ['App.mira',handle]},getFileHandle:async()=>handle};
const opened=await readFolder(root);const baseline=new Map(opened.workspace.files.map(f=>[f.path,f.source]));
await saveDisk(root,{path:'App.mira',source:'new'},baseline);assert.equal(bytes,'new');bytes='external';
await assert.rejects(()=>saveDisk(root,{path:'App.mira',source:'unsaved'},baseline),/Conflitto/);assert.equal(bytes,'external');
console.log('Verified multifile persistence, real compiler module map, JS/PHP model parity, disk adapter conflict handling.');

const original=JSON.stringify(w);
const recovered=recoverWorkbench(w,'result = 42;');assert.equal(recovered.active,'Workbench.mira');assert.equal(get(recovered,recovered.active).source,'result = 42;');assert.equal(JSON.stringify(w),original);
assert.deepEqual(recoverWorkbench(recovered,'result = 42;'),recovered);
const second=recoverWorkbench(recovered,'result = 43;');assert.equal(second.active,'Workbench_2.mira');assert.equal(get(second,'Workbench.mira').source,'result = 42;');
for(const target of ['js','php']){const built=c.MiraStudioCompiler.compile(get(w,w.active).source,target,null,true,modules,true);assert.equal(built.ok,true,built.message);assert.equal(built.resultBinding,'__miraModule_v_'+Buffer.from('App / result').toString('hex').toUpperCase());}

// Real checked Mira policy; no DOM and identical transitions on both targets.
const sessionFixture=`s0 = ide initial;
s1 = ide request build: "run", in: s0;
s2 = ide compiled: s1, ok: true, code: "code", message: "", timing: "1 ms";
s3 = ide executed: s2, ok: true, output: "42", timing: " · 2 ms";
s4 = ide document changed: s3;
s5 = ide choose target: "php", in: s4;
s6 = ide request build: "run", in: s5;
s7 = ide choose gui: true, in: s4;
s8 = ide request build: "preview", in: s7;
s9 = ide compiled: s8, ok: true, code: "gui", message: "", timing: "1 ms";
s10 = ide preview event: "error", message: "failure", in: s9;
s11 = ide preview event: "ready", message: "", in: s10;
s12 = ide interrupt: "stop", in: s11;
result = {running: (ide build view: s2), completed: (ide build view: s3), invalidated: (ide build view: s4),
  stale: (ide accepts build: (s1 ~ serial), revision: (s1 ~ revision), in: s4),
  denied: (ide build view: s6), preview: (ide build view: s9), error: (ide build view: s11),
  stopped: (ide build view: s12)};`;
const sessionHost=readFileSync("studio/ide/editor-host.json","utf8");
const sessionSource=readFileSync('studio/ide/ide-session.mira','utf8')+'\n'+sessionFixture;
const values=[];
for(const target of ['js','php']){
 const compiled=c.MiraStudioCompiler.compile(sessionSource,target,sessionHost,false,null,true);
 assert.equal(compiled.ok,true,compiled.message);
 if(target==='js')values.push(JSON.parse(runInNewContext(compiled.output+'\nJSON.stringify(result)',{__miraHost:{'join text:':parts=>parts.join('')}})));
 else{
  const run=spawnSync('php',['-r',compiled.output.replace(/^<\?php\s*declare\(strict_types=1\);\s*/, 'declare(strict_types=1);\n$__miraHost = ["join text:" => static fn($parts) => implode("", $parts)];\n')+'\necho json_encode($result);'],{encoding:'utf8'});
  assert.equal(run.status,0,run.stderr);values.push(JSON.parse(run.stdout));
 }
}
assert.deepEqual(values[0],values[1]);const v=values[0];
assert.equal(v.running.stopEnabled,true);assert.equal(v.running.effect,'run');
assert.equal(v.completed.output,'42');assert.equal(v.completed.stopEnabled,false);
assert.equal(v.invalidated.visible,false);assert.equal(v.stale,false);
assert.equal(v.denied.visible,false);assert.equal(v.denied.runEnabled,false);
assert.equal(v.preview.previewVisible,true);assert.equal(v.error.output,'Errore UI: failure');
assert.equal(v.stopped.previewVisible,false);assert.equal(v.stopped.output,'stop');
console.log('Verified checked Mira IDE session policy and JS/PHP parity.');

const chromeSource=readFileSync('studio/ide/ide-chrome.mira','utf8')+'\nresult = {links: studio navigation, palettes: studio palettes, selected: (studio palette: "Notturno"), fallback: (studio palette: "unknown"), browser: (studio workspace actions: {desktop: false, desktopReady: false, folderOpen: false, directoryPicker: true, draftAvailable: true}), folder: (studio workspace actions: {desktop: false, desktopReady: false, folderOpen: true, directoryPicker: true, draftAvailable: true}), offline: (studio workspace actions: {desktop: false, desktopReady: false, folderOpen: false, directoryPicker: false, draftAvailable: false}), loading: (studio workspace actions: {desktop: true, desktopReady: false, folderOpen: false, directoryPicker: false, draftAvailable: false}), desktop: (studio workspace actions: {desktop: true, desktopReady: true, folderOpen: false, directoryPicker: false, draftAvailable: false})};';
const chromeValues=[];
for(const target of ['js','php']){
 const compiled=c.MiraStudioCompiler.compile(chromeSource,target,null,false,null,true);
 assert.equal(compiled.ok,true,compiled.message);
 if(target==='js')chromeValues.push(JSON.parse(runInNewContext(compiled.output+'\nJSON.stringify(result)',{})));
 else{const run=spawnSync('php',['-r',compiled.output.replace(/^<\?php\s*/, '')+'\necho json_encode($result);'],{encoding:'utf8'});assert.equal(run.status,0,run.stderr);chromeValues.push(JSON.parse(run.stdout));}
}
assert.deepEqual(chromeValues[0],chromeValues[1]);const chrome=chromeValues[0];
assert.deepEqual(chrome.links.map(x=>x.label),['Sviluppa','Impara','Conoscenza','Laboratori']);
assert.equal(chrome.links.filter(x=>x.active).length,1);
assert.equal(chrome.selected.dark,true);assert.equal(chrome.fallback.name,'Prisma');
const actionIds=['new-file','open-folder','save-disk','recover-workbench','export-project','import-project'];
const enabled=actions=>actions.filter(a=>a.enabled).map(a=>a.id);
for(const mode of ['browser','folder','offline','loading','desktop'])assert.deepEqual(chrome[mode].map(a=>a.id),actionIds);
assert.deepEqual(enabled(chrome.browser),['new-file','open-folder','recover-workbench','export-project','import-project']);
assert.deepEqual(enabled(chrome.folder),['new-file','open-folder','save-disk','export-project','import-project']);
assert.deepEqual(enabled(chrome.offline),['new-file','export-project','import-project']);
assert.deepEqual(enabled(chrome.loading),['export-project']);
assert.deepEqual(enabled(chrome.desktop),['new-file','save-disk','export-project']);
assert.equal(chrome.offline.find(a=>a.id==='recover-workbench').visible,false);
assert.equal(chrome.folder.find(a=>a.id==='recover-workbench').visible,true);
console.log('Verified Mira workspace action descriptors and capability policy on JS/PHP.');

const layoutSource=readFileSync('lib/gui-components.mira','utf8')+'\n'+readFileSync('studio/ide/ide-layout.mira','utf8');
const layoutHost=readFileSync('studio/ide/ide-layout-host.json','utf8');
const layoutValues=[];
for(const target of ['js','php']){
 const built=c.MiraStudioCompiler.compile(layoutSource,target,layoutHost,false,null,true);
 assert.equal(built.ok,true,built.message);
 if(target==='js')layoutValues.push(JSON.parse(runInNewContext(built.output+'\nJSON.stringify(ideLayout)',{__miraHost:{'native slot:':slot=>({type:'native',slot})}})));
 else {
  const php=built.output.replace(/^<\?php\s*declare\(strict_types=1\);\s*/, 'declare(strict_types=1);\n$__miraHost = ["native slot:" => static fn($slot) => ["type"=>"native", "slot"=>$slot]];\n');
  const run=spawnSync('php',['-r',php+'\necho json_encode($ideLayout);'],{encoding:'utf8'});
  assert.equal(run.status,0,run.stderr);layoutValues.push(JSON.parse(run.stdout));
 }
}
assert.deepEqual(layoutValues[0],layoutValues[1]);assert.deepEqual(layoutValues[0],{type:'row',children:[{type:'collapsible',label:'Workspace',initial:true,content:{type:'native',slot:'workspace'}},{type:'native',slot:'editor'},{type:'collapsible',label:'Inspector',initial:true,content:{type:'native',slot:'inspector'}}]});
assert.equal(c.MiraStudioCompiler.compile(layoutSource,'js',null,false,null,true).ok,false);
assert.equal(c.MiraStudioCompiler.compile(layoutSource.replace('"workspace"','42'),'js',layoutHost,false,null,true).ok,false);
console.log('Verified checked native-slot GUI composition on JS and PHP.');

// The actual toolbar is pure Mira. Test its callback dispatch, not just the
// serialized descriptor (JSON does not preserve a function).
const toolbarFixture=layoutSource+'\ntest toolbar = ide editor toolbar: {name (Text) | name};';
const toolbarValues=[];
for(const target of ['js','php']){
 const built=c.MiraStudioCompiler.compile(toolbarFixture,target,layoutHost,false,null,true);
 assert.equal(built.ok,true,built.message);
 if(target==='js')toolbarValues.push(JSON.parse(runInNewContext(built.output+'\nJSON.stringify({type:testToolbar.type,styles:testToolbar.styles,labels:testToolbar.view.children.map(b=>b.label),commands:testToolbar.view.children.map(b=>b.onClick(null))})',{__miraHost:{'native slot:':slot=>({type:'native',slot})}})));
 else {
  const php=built.output.replace(/^<\?php\s*declare\(strict_types=1\);\s*/, 'declare(strict_types=1);\n$__miraHost = ["native slot:" => static fn($slot) => ["type"=>"native","slot"=>$slot]];\n');
  const run=spawnSync('php',['-r',php+'\n$buttons = $testToolbar["view"]["children"]; echo json_encode(["type"=>$testToolbar["type"],"styles"=>$testToolbar["styles"],"labels"=>array_column($buttons,"label"),"commands"=>array_map(static fn($button)=>$button["onClick"](null),$buttons)]);'],{encoding:'utf8'});
  assert.equal(run.status,0,run.stderr);toolbarValues.push(JSON.parse(run.stdout));
 }
}
assert.deepEqual(toolbarValues[0],toolbarValues[1]);
assert.deepEqual(toolbarValues[0],{type:'styled',styles:[{gap:6,wrap:'wrap',align:'center'}],labels:['Suggerimenti','Firma'],commands:['complete','signature']});
console.log('Verified Mira generic toolbar, injected callbacks and JS/PHP parity.');

// Real checked build toolbar; compare the view and callback identities on both targets.
const buildToolbarFixture=layoutSource+'\nbuild toolbar demo = ide build toolbar: {runEnabled: true, previewEnabled: false, stopEnabled: false}, command: {name (Text) | name};';
const buildToolbarValues=[];
for(const target of ['js','php']){
 const built=c.MiraStudioCompiler.compile(buildToolbarFixture,target,layoutHost,false,null,true);
 assert.equal(built.ok,true,built.message);
 if(target==='js')buildToolbarValues.push(JSON.parse(runInNewContext(built.output+'\nJSON.stringify(buildToolbarDemo.view.children.map(b=>({label:b.label,enabled:b.enabled??true,command:b.onClick(null)})))',{__miraHost:{'native slot:':slot=>({type:'native',slot})}})));
 else {
  const php=built.output.replace(/^<\?php\s*declare\(strict_types=1\);\s*/, 'declare(strict_types=1);\n$__miraHost = ["native slot:" => static fn($slot) => ["type"=>"native","slot"=>$slot]];\n');
  const run=spawnSync('php',['-r',php+'\necho json_encode(array_map(static fn($b)=>["label"=>$b["label"],"enabled"=>$b["enabled"]??true,"command"=>$b["onClick"](null)],$buildToolbarDemo["view"]["children"]));'],{encoding:'utf8'});
  assert.equal(run.status,0,run.stderr);buildToolbarValues.push(JSON.parse(run.stdout));
 }
}
assert.deepEqual(buildToolbarValues[0],buildToolbarValues[1]);
assert.deepEqual(buildToolbarValues[0],[
 {label:'Compila',enabled:true,command:'compile'},{label:'Esegui',enabled:true,command:'run'},
 {label:'Anteprima UI',enabled:false,command:'preview'},{label:'Interrompi',enabled:false,command:'stop'}]);
assert.equal(c.MiraStudioCompiler.compile('import "lib/gui.mira"; bad = button: "x", enabled: 1, on click: {| 0};','js',null,false,null,true).ok,false);
console.log('Verified checked build toolbar callbacks and JS/PHP parity.');

// Responsive initial disclosure policy is Mira, not browser-specific code.
const compactSource=layoutSource+'\ncompact layout = ide panel layout: true;';
const compactLayouts=[];
for(const target of ['js','php']){
 const built=c.MiraStudioCompiler.compile(compactSource,target,layoutHost,false,null,true);
 assert.equal(built.ok,true,built.message);
 if(target==='js')compactLayouts.push(JSON.parse(runInNewContext(built.output+'\nJSON.stringify(compactLayout)',{__miraHost:{'native slot:':slot=>({type:'native',slot})}})));
 else {
  const php=built.output.replace(/^<\?php\s*declare\(strict_types=1\);\s*/, 'declare(strict_types=1);\n$__miraHost = ["native slot:" => static fn($slot) => ["type"=>"native","slot"=>$slot]];\n');
  const run=spawnSync('php',['-r',php+'\necho json_encode($compactLayout);'],{encoding:'utf8'});
  assert.equal(run.status,0,run.stderr);compactLayouts.push(JSON.parse(run.stdout));
 }
}
assert.deepEqual(compactLayouts[0],compactLayouts[1]);
assert.deepEqual(compactLayouts[0].children.map(x=>x.initial??null),[false,null,false]);
console.log('Verified responsive Mira disclosure layout on both targets.');

const densitySource=readFileSync('studio/ide/ide-chrome.mira','utf8')+'\nresult = {densities: studio densities, selected: (studio density: "Compatta"), fallback: (studio density: "unknown")};';
const densityValues=[];
for(const target of ['js','php']){
 const compiled=c.MiraStudioCompiler.compile(densitySource,target,null,false,null,true);
 assert.equal(compiled.ok,true,compiled.message);
 if(target==='js')densityValues.push(JSON.parse(runInNewContext(compiled.output+'\nJSON.stringify(result)',{})));
 else{const run=spawnSync('php',['-r',compiled.output.replace(/^<\?php\s*/, '')+'\necho json_encode($result);'],{encoding:'utf8'});assert.equal(run.status,0,run.stderr);densityValues.push(JSON.parse(run.stdout));}
}
assert.deepEqual(densityValues[0],densityValues[1]);
assert.deepEqual(densityValues[0].densities.map(d=>d.name),['Compatta','Normale','Comoda']);
assert.equal(densityValues[0].selected.shellGap,4);assert.equal(densityValues[0].fallback.name,'Normale');

 
// Same checked row projection for filesystem and AST-shaped input.
const treeSource=readFileSync('lib/tree.mira','utf8')+`\n
test nodes ([GUI Tree Node]) = [
 {id: "folder", parent: "", label: "Music", branch: true, initiallyOpen: true, selectable: false},
 {id: "file", parent: "folder", label: "Intervals.mira", branch: false, initiallyOpen: false, selectable: true}
];
result = {file: (tree rows: test nodes, selected: "file"), branch: (tree rows: test nodes, selected: "folder")};`;
const treeValues=[];
for(const target of ['js','php']){
 const built=c.MiraStudioCompiler.compile(treeSource,target,null,false,null,true);
 assert.equal(built.ok,true,built.message);
 if(target==='js')treeValues.push(JSON.parse(runInNewContext(built.output+'\nJSON.stringify(result)',{})));
 else{const run=spawnSync('php',['-r',built.output.replace(/^<\?php\s*/,'')+'\necho json_encode($result);'],{encoding:'utf8'});assert.equal(run.status,0,run.stderr);treeValues.push(JSON.parse(run.stdout));}
}
assert.deepEqual(treeValues[0],treeValues[1]);
assert.deepEqual(treeValues[0].file.map(x=>x.selected),[false,true]);
assert.deepEqual(treeValues[0].branch.map(x=>x.selected),[false,false]);
assert.equal(treeValues[0].file[1].parent,'folder');
const normalized=fileTreeNodes([{path:'Music/Intervals.mira'},{path:'Music/Scales.mira'},{path:'App.mira'}]);
assert.equal(normalized.filter(x=>x.id==='folder:Music').length,1);
assert.equal(normalized.find(x=>x.id==='file:Music/Scales.mira').parent,'folder:Music');
const sampleAst={kind:'Program',definitions:[{kind:'Value',name:'answer',body:{kind:'Number',value:42}}]};
const normalizedAst=astTreeNodes(sampleAst);
assert.deepEqual(normalizedAst.map(x=>[x.id,x.parent,x.branch]),[['ast:0','',true],['ast:0/0','ast:0',true],['ast:0/0/0','ast:0/0',false]]);
assert.equal(normalizedAst[2].label,'Number · 42');
assert.equal(normalizedAst.every(x=>!x.selectable),true);
console.log('Verified checked reusable tree projection on JS/PHP and both domain adapters.');

const locatedAst=c.MiraStudioCompiler.ast('result = 12 + 3;',null,null,true);
assert.equal(locatedAst.ok,true,locatedAst.message);
const located=JSON.parse(locatedAst.output).definitions[0];
assert.deepEqual(located.body.anchor,{file:null,line:1,column:13,endLine:1,endColumn:14});
assert.equal(located.body.left.anchor.column,10);
assert.equal(located.body.left.anchor.endColumn,12);
assert.equal(JSON.parse(c.MiraStudioCompiler.ast('result = 12 + 3;').output).definitions[0].body.anchor,undefined);
const mockDoc={lines:1,line:()=>({from:0,to:16})};
assert.deepEqual(astAnchorRange(mockDoc,located.body.left.anchor),{start:9,end:11});
assert.equal(astAnchorRange(mockDoc,{...located.body.left.anchor,file:'Other.mira'}),null);
assert.equal(astAnchorRange(mockDoc,{...located.body.left.anchor,endColumn:100}),null);
const anchorFixture=readFileSync('lib/tree.mira','utf8')+`\n
anchors ([Tree Source Anchor]) = [
 {id: "outer", start: 0, end: 10, depth: 0},
 {id: "inner", start: 2, end: 5, depth: 1},
 {id: "deep", start: 2, end: 5, depth: 2}
];
result = [(tree anchor at: 2, in: anchors), (tree anchor at: 5, in: anchors), (tree anchor at: 10, in: anchors)];`;
for(const target of ['js','php']){
 const built=c.MiraStudioCompiler.compile(anchorFixture,target,null,false,null,true);
 assert.equal(built.ok,true,built.message);
 const json=target==='js'?runInNewContext(built.output+'\nJSON.stringify(result)',{}):spawnSync('php',['-r',built.output.replace(/^<\?php\s*/,'')+'\necho json_encode($result);'],{encoding:'utf8'}).stdout;
 assert.deepEqual(JSON.parse(json),['deep','outer','']);
}
console.log('Verified opt-in compiler AST anchors and checked cursor-to-node policy.');
