import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {spawnSync} from 'node:child_process';
import {editor_diagnostic_advice__proof} from '../dist/ide/editor-services.js';
import {fileTreeNodes} from '../studio/tree-host.js';
import {astTreeNodes} from '../studio/ast-inspector.js';
import {load,persist,openWorkspaceStorage,key as workspaceKey,projectStorageKey,browserProjects,createBrowserProject,update,get,modulesFor,newFile,importSource,validate,saveDisk,readFolder,recoverWorkbench} from '../studio/ide/workspace-host.js';
const store=new Map(),storage={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)};
let w=load(storage,'result = 1;');w=newFile(w,'Music/Intervals.mira');
w=update(w,w.active,'module Music / Intervals;\ninterface\noctave;\nimplementation\noctave = 12;');
w={...w,active:'programma.mira'};w=update(w,w.active,'module App;\ninterface\nresult;\nimport Music / Intervals { octave; };\nimplementation\nresult = octave;');
persist(storage,w);assert.deepEqual(load(storage,''),w);
const sessionA=openWorkspaceStorage(storage,''),sessionB=openWorkspaceStorage(storage,'');
const newer=update(w,w.active,'result = 123;');sessionA.save(newer);
assert.throws(()=>sessionB.save(w),/altra scheda/);
assert.deepEqual(load(storage,''),newer);
const failedStore=new Map(store);let failWrite=true;
const flaky={getItem:k=>failedStore.get(k)??null,setItem:(k,v)=>{if(failWrite)throw Error('quota');failedStore.set(k,v);}};
const sessionC=openWorkspaceStorage(flaky,'');assert.throws(()=>sessionC.save(w),/quota/);
assert.deepEqual(load(flaky,''),newer);failWrite=false;sessionC.save(w);assert.deepEqual(load(flaky,''),w);
failedStore.set(workspaceKey,'{broken');assert.throws(()=>openWorkspaceStorage(flaky,''),/non leggibile/);assert.equal(failedStore.get(workspaceKey),'{broken');
persist(storage,w);
console.log('Verified optimistic browser save lease, quota failure and retry, corrupt snapshot preservation.');
assert.throws(()=>newFile(w,'../Bad.mira'));assert.throws(()=>newFile(w,'music/intervals.mira'));
const originalWorkspace=JSON.stringify(w);
const imported=importSource(w,'Imported.mira','result = 42;');
assert.equal(imported.active,'Imported.mira');
assert.equal(get(imported,'Imported.mira').source,'result = 42;');
assert.deepEqual(imported.files.filter(file=>file.path!=='Imported.mira'),w.files);
assert.equal(JSON.stringify(w),originalWorkspace);
for(const [path,source] of [['../Escape.mira',''],['file.txt',''],['music/intervals.mira',''],['Huge.mira','x'.repeat(1000001)],['Invalid.mira',null]])
 assert.throws(()=>importSource(w,path,source));
assert.equal(JSON.stringify(w),originalWorkspace);
assert.deepEqual(importSource({...w,options:{target:'php',gui:true}},'Empty.mira','').options,{target:'php',gui:true});
const c={};runInNewContext(readFileSync('dist/studio/compiler.js','utf8'),c);
const modules=JSON.stringify(modulesFor(w));
for(const target of ['js','php'])assert.equal(c.MiraStudioCompiler.compile(get(w,w.active).source,target,null,false,modules,true).ok,true);
const php=readFileSync('dist/ide/editor-services.php','utf8').replace(/^<\?php\s*/,'');
// The same checked Mira advisory policy runs on both targets.
const adviceCases=[['type_mismatch',''],['optional_field_access',''],['constraint_proof_failure','violated'],['constraint_proof_failure','unknown'],['constraint_proof_failure',''],['future_kind',''],['','']];
const adviceResults=adviceCases.map(([kind,proof])=>editor_diagnostic_advice__proof(kind,proof));
assert.match(adviceResults[0][0],/contratto/);
assert.match(adviceResults[1][0],/~\?/);
assert.match(adviceResults[2][0],/violazione/);
assert.match(adviceResults[3][0],/non è dimostrato/);
assert.deepEqual(adviceResults.slice(4),[[],[],[]]);
const advicePhp=spawnSync('php',['-r',php+'\necho json_encode(array_map(function($pair){return editor_diagnostic_advice__proof($pair[0],$pair[1]);},json_decode($argv[1],true)));',JSON.stringify(adviceCases)],{encoding:'utf8'});
assert.equal(advicePhp.status,0,advicePhp.stderr);
assert.deepEqual(JSON.parse(advicePhp.stdout),adviceResults);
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
  stopped: (ide build view: s12), primary: [(ide primary intent: s0), (ide primary intent: s5), (ide primary intent: s7)]};`;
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
assert.deepEqual(v.primary,['run','compile','preview']);
console.log('Verified checked Mira IDE session policy and JS/PHP parity.');

const chromeSource=readFileSync('studio/ide/ide-chrome.mira','utf8')+'\nresult = {links: studio navigation, lightSyntax: (studio syntax palette: false), darkSyntax: (studio syntax palette: true), browser: (studio workspace actions: {desktop: false, desktopReady: false, folderOpen: false, directoryPicker: true, draftAvailable: true}), folder: (studio workspace actions: {desktop: false, desktopReady: false, folderOpen: true, directoryPicker: true, draftAvailable: true}), offline: (studio workspace actions: {desktop: false, desktopReady: false, folderOpen: false, directoryPicker: false, draftAvailable: false}), loading: (studio workspace actions: {desktop: true, desktopReady: false, folderOpen: false, directoryPicker: false, draftAvailable: false}), desktop: (studio workspace actions: {desktop: true, desktopReady: true, folderOpen: false, directoryPicker: false, draftAvailable: false})};';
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
assert.equal(chrome.darkSyntax.keyword,'#dcc3ff');assert.equal(chrome.lightSyntax.keyword,'#59327a');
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

const editingFixture=layoutSource+'\ntest toolbar = ide editing toolbar: {name (Text) | name};';
const editingValues=[];
for(const target of ['js','php']){
 const built=c.MiraStudioCompiler.compile(editingFixture,target,layoutHost,false,null,true);
 assert.equal(built.ok,true,built.message);
 if(target==='js')editingValues.push(JSON.parse(runInNewContext(built.output+'\nJSON.stringify({type:testToolbar.type,styles:testToolbar.styles,labels:testToolbar.view.children.map(b=>b.label),commands:testToolbar.view.children.map(b=>b.onClick(null))})',{__miraHost:{'native slot:':slot=>({type:'native',slot})}})));
 else {
  const php=built.output.replace(/^<\?php\s*declare\(strict_types=1\);\s*/, 'declare(strict_types=1);\n$__miraHost = ["native slot:" => static fn($slot) => ["type"=>"native","slot"=>$slot]];\n');
  const run=spawnSync('php',['-r',php+'\n$buttons = $testToolbar["view"]["children"]; echo json_encode(["type"=>$testToolbar["type"],"styles"=>$testToolbar["styles"],"labels"=>array_column($buttons,"label"),"commands"=>array_map(static fn($button)=>$button["onClick"](null),$buttons)]);'],{encoding:'utf8'});
  assert.equal(run.status,0,run.stderr);editingValues.push(JSON.parse(run.stdout));
 }
}
assert.deepEqual(editingValues[0],editingValues[1]);
assert.deepEqual(editingValues[0],{type:'styled',styles:[{gap:6,wrap:'wrap',align:'center'}],labels:['Annulla','Ripeti','Indenta','Disindenta','Cerca'],commands:['undo','redo','indent','dedent','search']});
console.log('Verified Mira editing toolbar, injected callbacks and JS/PHP parity.');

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

// Independent browser project snapshots; the original workspace is untouched.
const shelfMap=new Map([[workspaceKey,JSON.stringify(w)]]);
const shelf={get length(){return shelfMap.size},key:i=>[...shelfMap.keys()][i]??null,getItem:k=>shelfMap.get(k)??null,setItem:(k,v)=>shelfMap.set(k,v)};
const originalBytes=shelf.getItem(workspaceKey);
assert.equal(createBrowserProject(shelf,' Armonia '),'Armonia');
assert.equal(createBrowserProject(shelf,'Metrònomo'),'Metrònomo');
assert.deepEqual(browserProjects(shelf),['','Armonia','Metrònomo']);
assert.throws(()=>createBrowserProject(shelf,'armonia'),/esiste già/);
assert.throws(()=>createBrowserProject(shelf,''),/nome/);
assert.throws(()=>createBrowserProject(shelf,'Workspace iniziale'),/esiste già/);
const pa=openWorkspaceStorage(shelf,'',projectStorageKey('Armonia'));
const pb=openWorkspaceStorage(shelf,'',projectStorageKey('Metrònomo'));
pa.save(update(pa.workspace,'App.mira','result = 88;'));
assert.equal(get(openWorkspaceStorage(shelf,'',projectStorageKey('Armonia')).workspace,'App.mira').source,'result = 88;');
assert.equal(get(pb.workspace,'App.mira').source,'result = 42;');
assert.equal(shelf.getItem(workspaceKey),originalBytes);
assert.throws(()=>openWorkspaceStorage(shelf,'',projectStorageKey('Non esiste')),/non trovato/);
console.log('Verified independent local projects, duplicate names, Unicode names and legacy snapshot preservation.');

// The Workbench and IDE now share exactly the same project storage contract.
const projectModule=await import('../studio/project-storage.js');
const copy1=projectModule.createBrowserProjectCopy(shelf,'Armonia','result = 91;');
const copy2=projectModule.createBrowserProjectCopy(shelf,'Armonia','result = 92;');
assert.equal(copy1,'Copia · Armonia');assert.equal(copy2,'Copia · Armonia (2)');
assert.equal(get(openWorkspaceStorage(shelf,'',projectStorageKey(copy1)).workspace,'App.mira').source,'result = 91;');
assert.equal(get(openWorkspaceStorage(shelf,'',projectStorageKey(copy2)).workspace,'App.mira').source,'result = 92;');
assert.equal(get(openWorkspaceStorage(shelf,'',projectStorageKey('Armonia')).workspace,'App.mira').source,'result = 88;');
assert.equal(shelf.getItem(workspaceKey),originalBytes);
assert.throws(()=>projectModule.createBrowserProjectCopy(shelf,'Bad',null),/Sorgente/);
console.log('Verified Workbench project copies use shared storage without replacement.');

const guiCopy=projectModule.createBrowserProjectCopy(shelf,'GUI','result = 1;',{target:'js',gui:true});
const guiSession=openWorkspaceStorage(shelf,'',projectStorageKey(guiCopy));
assert.deepEqual(guiSession.workspace.options,{target:'js',gui:true});
guiSession.save(projectModule.withBuildOptions(guiSession.workspace,{target:'php',gui:true}));
assert.deepEqual(openWorkspaceStorage(shelf,'',projectStorageKey(guiCopy)).workspace.options,{target:'php',gui:true});
assert.equal(openWorkspaceStorage(shelf,'',projectStorageKey(copy1)).workspace.options,undefined);
assert.equal(projectModule.withBuildOptions(guiSession.workspace,{target:'js',gui:false}).options,undefined);
assert.throws(()=>validate({...guiSession.workspace,options:{target:'python',gui:false}}),/Configurazione/);
assert.throws(()=>validate({...guiSession.workspace,options:{target:'js',gui:'yes'}}),/Configurazione/);
assert.equal(shelf.getItem(workspaceKey),originalBytes);
console.log('Verified per-project build options, default format-1 compatibility and strict capability validation.');

const {catalogExamplesFrom,ideExampleSupported}=await import('../studio/examples.js');
const examplesFixture=catalogExamplesFrom({examples:[{id:'a',title:'Value',source:'result = 42;',expect:{kind:'result'}},{id:'b',title:'Invocation',source:'f: x = x;',expect:{kind:'invoke'}},{id:'c',title:'Legacy host',source:'log 1;',host:'studio/host.json',expect:{kind:'result'}},{id:'d',title:'Legacy GUI',source:'alert "x";',host:'studio/host.json',expect:{kind:'ui'}}],quickstart:{hello:'result = 150; log result;',counter:'render demo;'}});
assert.deepEqual(examplesFixture.filter(ideExampleSupported).map(x=>x.id),['a','sdk-counter']);
assert.equal(ideExampleSupported({id:'host-log',source:'log 1;'}),true);
assert.equal(ideExampleSupported({source:null}),false);


// The checked GUI contract is emitted from the SDK, not reproduced in either editor.
const {checkedGuiHostJson,checkedConsoleHostJson}=await import('../dist/studio/checked-host.js');
assert.deepEqual(JSON.parse(checkedGuiHostJson),JSON.parse(readFileSync('sdk/gui-host.json','utf8')));
assert.deepEqual(JSON.parse(checkedConsoleHostJson),JSON.parse(readFileSync('sdk/console-host.json','utf8')));
const alertSource='import "lib/gui.mira";\nrender (text: "Ready");\nalert "Hello";';
for(const target of ['js','php']){
 const compiled=c.MiraStudioCompiler.compile(alertSource,target,checkedGuiHostJson,false,null,true);
 assert.equal(compiled.ok,true,compiled.message);
 assert.equal(c.MiraStudioCompiler.compile(alertSource.replace('alert "Hello"','alert 42'),target,checkedGuiHostJson,false,null,true).ok,false);
 for(const host of [checkedGuiHostJson,checkedConsoleHostJson]){
  const valid=c.MiraStudioCompiler.compile('n = log 42; s = log "ok"; result = n + 1;',target,host,false,null,true);
  assert.equal(valid.ok,true,valid.message);
  assert.equal(c.MiraStudioCompiler.compile('result = (log "ok") + 1;',target,host,false,null,true).ok,false);
 }
}
const publishedCatalog=JSON.parse(readFileSync('dist/studio/reference.json','utf8'));
const checkedExamples=catalogExamplesFrom(publishedCatalog);
assert.ok(checkedExamples.some(e=>e.host==='studio/host.json'&&ideExampleSupported(e)),'checked host-dependent examples are eligible');
for(const item of checkedExamples.filter(e=>typeof e.ideChecked==='boolean')){
 assert.equal(ideExampleSupported(item),item.ideChecked);
 if(item.ideChecked)assert.equal(c.MiraStudioCompiler.compile(item.source,'js',item.expect.kind==='ui'?checkedGuiHostJson:checkedConsoleHostJson,false,null,true).ok,true,item.id);
}
assert.equal(ideExampleSupported({source:'x',host:'studio/host.json',expect:{kind:'ui'},ideChecked:true}),true);
assert.equal(ideExampleSupported({source:'x',expect:{kind:'result'},ideChecked:false}),false);
console.log('Verified shared SDK GUI contract, typed alert, and compiler-gated IDE catalog.');


// The token panel is an ordinary checked Mira composition, independent of the browser.
const tokenFixture=layoutSource+'\ntoken demo = ide token inspector: {status: "Token 1–1 di 1", rows: ["1:1 · Identifier · example"], previousEnabled: false, nextEnabled: true}, command: {name (Text) | name};';
for(const target of ['js','php']){
 const compiled=c.MiraStudioCompiler.compile(tokenFixture,target,layoutHost,false,null,true);
 assert.equal(compiled.ok,true,compiled.message);
}
const lexed=c.MiraStudioCompiler.tokens('result = 1 + "text";');
assert.equal(lexed.ok,true);
const lexRows=JSON.parse(lexed.output);
assert.ok(lexRows.some(t=>t.value==='result'&&t.line===1&&t.column===1));
assert.ok(lexRows.some(t=>t.value==='text'));
assert.equal(c.MiraStudioCompiler.tokens('result = "unterminated').ok,false);
assert.equal(c.MiraStudioCompiler.compile('result = 1 + "text";','js',checkedConsoleHostJson,false,null,true).ok,false);


// Real AST, closed snapshot, and pure checked reducer on both targets.
const {astSnapshot,childrenOf}=await import('../studio/inspector-host.js');
const {ast_report}=await import('../dist/studio/ast-stats.js');
const astFixture=c.MiraStudioCompiler.ast('result = 1 + 2;');
assert.equal(astFixture.ok,true,astFixture.message);
const snapshot=astSnapshot(JSON.parse(astFixture.output));
const report=ast_report(snapshot);
assert.deepEqual(report,{total:5,functions:0,values:1,calls:0,hostCalls:0,binary:1,sections:0,hostSections:0,operatorSections:0,applies:0,definitions:[{name:'result',kind:'Value',nodes:4,calls:0,hostCalls:0}]});
const phpAst=readFileSync('dist/ide/ast-stats.php','utf8').replace(/^<\?php\s*/,'');
const phpReport=spawnSync('php',['-r',phpAst+'\necho json_encode(ast_report(json_decode(base64_decode("'+Buffer.from(JSON.stringify(snapshot)).toString('base64')+'"), true)));'],{encoding:'utf8'});
assert.equal(phpReport.status,0,phpReport.stderr);
assert.deepEqual(JSON.parse(phpReport.stdout),report);
const leaf={kind:'Number',value:1};
for(const [node,expected] of [
 [{kind:'OptionalFieldGet',record:leaf},[leaf]],
 [{kind:'OperatorSection',left:leaf,right:{kind:'Placeholder'}},[leaf,{kind:'Placeholder'}]],
 [{kind:'Match',input:leaf,alternatives:[{tag:'Some',handler:leaf}]},[leaf,leaf]],
 [{kind:'Variant',payload:leaf},[leaf]],
 [{kind:'Variant',payload:null},[]],
 [{kind:'ValidateResult',input:leaf},[leaf]],
 [{kind:'Validate',input:leaf,success:leaf,failure:leaf},[leaf,leaf,leaf]]
])assert.deepEqual(childrenOf(node),expected);
const extraAst={kind:'Program',definitions:[{kind:'Value',name:'test',body:{kind:'Match',input:{kind:'Variant',payload:leaf},alternatives:[{tag:'Some',handler:{kind:'HostCall',arguments:[leaf]}}]}}]};
const extraReport=ast_report(astSnapshot(extraAst));
assert.equal(extraReport.total,7);assert.equal(extraReport.hostCalls,1);assert.equal(extraReport.definitions[0].hostCalls,1);
assert.throws(()=>astSnapshot({kind:'Program',definitions:[{kind:'Value',name:'bad',body:{kind:'FutureNode'}}]}),/Unsupported AST node/);
assert.throws(()=>astSnapshot({kind:'Program',definitions:[{kind:'Value',name:'big',body:{kind:'Sequence',items:Array(10000).fill(leaf)}}]}),/node limit/);
const statsSource=layoutSource+'\nstat demo = ide ast stats: {status: "Report", metrics: [{label: "Nodi", value: (length of: [1, 2, 3, 4, 5])}], definitions: [{name: "result", kind: "Value", nodes: (length of: [1, 2, 3, 4]), calls: (length of: []), hostCalls: (length of: [])}]};';
for(const target of ['js','php']){
 const compiled=c.MiraStudioCompiler.compile(statsSource,target,layoutHost,false,null,true);
 assert.equal(compiled.ok,true,compiled.message);
}
console.log('Verified checked AST reducer parity, canonical traversal, bounds and Mira view.');


// Standalone guide requires positive compiler evidence, not legacy heuristics.
const {guideExampleAction}=await import('../studio/examples.js');
assert.equal(chrome.links.find(x=>x.label==='Impara').href,'./guide.html#/guide/quickstart');
const guideItems=catalogExamplesFrom(publishedCatalog);
for(const id of ['sdk-hello','sdk-counter']){
 const item=guideItems.find(e=>e.id===id);
 assert.equal(item.ideChecked,true,id);
 assert.deepEqual(guideExampleAction(item),{label:'Apri copia nell’IDE'});
}
for(const item of guideItems){
 const action=guideExampleAction(item);
 if(item.ideChecked===true&&ideExampleSupported(item))assert.equal(action.href,undefined,item.id);
 else assert.match(action.href,/^\.\/index\.html#\//,item.id);
}
assert.ok(guideExampleAction({id:'old',source:'result = 1;'}).href);
assert.ok(guideExampleAction({id:'invoke',source:'result = 1;',ideChecked:true,expect:{kind:'invoke'}}).href);
console.log('Verified guide routes and evidence-gated examples.');

assert.equal(chrome.links.find(x=>x.label==='Laboratori').href,'./labs.html');
