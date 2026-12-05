import {buildNativeApi} from './native-api-reference.mjs';
import {analyzeExampleCalls} from './reference-calls.mjs';
import {decorateStudioHtml} from './studio-presentation.mjs';
import {nativeCozyCss} from './cozy-native-css.mjs';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { runInNewContext } from 'node:vm';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {generateJsonDecoder} from './json-contract.mjs';
import {loadProject,buildProject} from './project.mjs';
import {buildKeyboardCorpus} from './keyboard-corpus.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const destination = resolve(root, 'dist/studio');
mkdirSync(destination, { recursive: true });

// The SDK owns the GUI capability manifest. Emit a JS module for both Studio
// entry points, so checked compilation never forks this contract.
const checkedGuiHostJson=JSON.stringify(JSON.parse(readFileSync(resolve(root,'sdk/gui-host.json'),'utf8')));
const checkedConsoleHostJson=JSON.stringify(JSON.parse(readFileSync(resolve(root,'sdk/console-host.json'),'utf8')));
writeFileSync(resolve(destination,'checked-host.js'),'// Generated from SDK manifests\nexport const checkedGuiHostJson = '+JSON.stringify(checkedGuiHostJson)+';\nexport const checkedConsoleHostJson = '+JSON.stringify(checkedConsoleHostJson)+';\n');

const assets = [
  'index.html',
  'guide.html',
  'labs.html',
  'guide.js',
  'projection-lab.html',
  'projection-lab.css',
  'projection-lab.js',
  'projection-core.js',
  'keyboard-core.js',
  'keyboard-edit.js',
  'keyboard-statistics.js',
  'keyboard-model.mira',
  'keyboard-view.js',
  'keyboard-lab.html',
  'keyboard-lab.js',
  'keyboard-lab.css',
  'projection-model.mira',
  'styles.css',
  'app.js',
  'project-storage.js',
  'workbench-fullscreen.js',
  'syntax-highlight.js',
  'lab-highlight.js',
  'lab-highlight.css',
  'cozy-labs.css',
  'reference-ui.js',
  'atlas-ui.js',
  'benchmark-ui.js',
  'benchmark-cases.js',
  'benchmark-worker.js',
  'gui-benchmark.js',
  'gui-specialize.js',
  'gui-benchmark.html',
  'ast-inspector.js',
  'inspector-host.js',
  'collection-host.js',
  'inspector-worker.js',
  'examples.js',
  'host.json',
  'worker.js',
  'ui-preview.html',
  'mira-theme.css',
  'cozy-palette.js',
  'atelier-lab.html',
  'atelier-tokens.css',
  'mira-atelier.css',
  'studio-ui-status.css',
  'studio-atelier.css',
  'atelier-feedback.js',
  'theme-lab.html',
  'theme-native-lab.html',
  'theme-lab.js',
  'ui-host.js',
  'persistent-state.js',
  'persistent-ledger.html',
  'persistent-ledger.css',
  'persistent-ledger.js',
  'persistent-ledger.mira',
  'effects.js',
  'type-lab.html',
  'grammar-lab.html',
  'grammar-lab.js',
  'type-lab.js',
  'host-module-lab.html',
  'host-module-fixtures.js',
  'host-module-lab.js',
  'host-module-worker.js',
  'text-module-lab.js',
  'storage-module-lab.js',
  'http-module-lab.js',
  'lesson-import.html',
  'lesson-import.js',
  'lesson-import.css',
  'http-example.txt',
  'module-explorer.html',
  'module-explorer.js',
  'interface-impact.js',
  'module-benchmark.js',
  'effects-demo.mira',
  'effects-demo.js',
  'effects-demo.html',
  'ui-preview.js',
  'manifest.webmanifest',
  'icon.svg',
  'icon-192.png',
  'icon-512.png'
];

copyFileSync(resolve(root, 'studio/dogfood/inspector.mira'),
  resolve(destination, 'inspector.mira'));
copyFileSync(resolve(root, 'studio/dogfood/host.json'),
  resolve(destination, 'inspector-host.json'));

for (const filename of assets) {
  copyFileSync(resolve(root, 'studio', filename), resolve(destination, filename));
}

// Corpus is built after the checked keyboard model below.

// One static directory shared by the standalone page and the historical Workbench anchor.
const directory=readFileSync(resolve(root,'studio/lab-directory.html'),'utf8').trim();
const marker='<!-- STUDIO_LAB_DIRECTORY -->';
for(const filename of ['index.html','labs.html']){
 const path=resolve(destination,filename),html=readFileSync(path,'utf8');
 if(html.split(marker).length!==2)throw Error('Expected exactly one lab directory marker in '+filename);
 writeFileSync(path,html.replace(marker,()=>directory));
}

// The published Atelier lab retains its self-contained CSS; its source and
// Studio still share the same canonical tokens.
const atelierPath=resolve(destination,'atelier-lab.html');
const atelierLink='<link rel="stylesheet" href="./atelier-tokens.css">';
const atelierHtml=readFileSync(atelierPath,'utf8');
if(!atelierHtml.includes(atelierLink))throw Error('Missing Atelier token link');
writeFileSync(atelierPath,atelierHtml.replace(atelierLink,()=>'<style>'+readFileSync(resolve(destination,'atelier-tokens.css'),'utf8')+'</style>'));
copyFileSync(resolve(root,'runtime/js/typed-data.js'),resolve(destination,'typed-data.js'));

writeFileSync(resolve(destination,'mira-native-theme.css'),nativeCozyCss(readFileSync(resolve(destination,'mira-theme.css'),'utf8')));

// Bundle the actual reusable Text library, not a duplicate Studio fixture.
const textFile = path => readFileSync(resolve(root,'lib/text',path),'utf8');
const textData = {source:textFile('App.mira'),
  modules:JSON.stringify({'Services / Text':textFile('Services/Text.mira'),'Providers / Text Native':textFile('Providers/Text Native.mira')}),
  host:textFile('host.json'),bindings:textFile('bindings.json')};
writeFileSync(resolve(destination,'text-module-data.js'),'globalThis.MiraTextModuleData = '+JSON.stringify(textData)+';\n');
copyFileSync(resolve(root,'lib/text/text-host.js'),resolve(destination,'text-host.js'));

// Same source and native adapter for CLI and the offline Date lab.
const dateFile=path=>readFileSync(resolve(root,'lib/date',path),'utf8');
const dateData={source:dateFile('App.mira'),modules:JSON.stringify({'Services / Date':dateFile('Services/Date.mira'),'Providers / Date Native':dateFile('Providers/Date Native.mira')}),host:dateFile('host.json'),bindings:dateFile('bindings.json')};
writeFileSync(resolve(destination,'date-module-data.js'),'globalThis.MiraDateModuleData = '+JSON.stringify(dateData)+';\n');
copyFileSync(resolve(root,'lib/date/date-host.js'),resolve(destination,'date-host.js'));

// Publish the design notebook from the canonical Markdown documents. It uses a
// deliberately small, escaped subset: headings, paragraphs and fenced code.
const notebookPaths = ['docs/knowledge/trajectory.md', 'docs/core-library.md', 'docs/knowledge/README.md', 'docs/usage-index.md', 'docs/type-checker.md', 'docs/design-notes.md', 'docs/module-design.md', 'docs/decisions.md', 'docs/consolidation-089.md', 'docs/open-questions.md', 'docs/theme.md', 'docs/projection-editor.md', 'docs/ci.md'];
const notebook = notebookPaths.map((path,i) => '# NOTEBOOK_SECTION_'+i+'\n'+readFileSync(resolve(root,path),'utf8')).join('\n\n');
const escape = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const sections = [];
let paragraph = [];
let code = null;
let codeLanguage='text';
function flushParagraph() {
  if (paragraph.length) sections.push('<p>' + escape(paragraph.join(' ')) + '</p>');
  paragraph = [];
}
for (const line of notebook.split('\n')) {
  if (line.startsWith('```')) {
    if (code === null) { flushParagraph(); code = []; codeLanguage=line.slice(3).trim().toLowerCase(); }
    else { const lang=/^(mira|js|javascript|php|haxe|json|html|css)$/.test(codeLanguage)?codeLanguage:'text'; sections.push('<pre><code data-code-language="'+lang+'">' + escape(code.join('\n')) + '</code></pre>'); code = null; }
  } else if (code !== null) code.push(line);
  else if (line.startsWith('# NOTEBOOK_SECTION_')) {
    flushParagraph();
    const index=Number(line.slice('# NOTEBOOK_SECTION_'.length));
    sections.push('<div id="notebook-'+index+'"></div>');
  } else if (line.startsWith('# ') || line.startsWith('## ')) {
    flushParagraph();
    const tag = line.startsWith('## ') ? 'h2' : 'h1';
    sections.push('<' + tag + '>' + escape(line.replace(/^#+ /, '')) + '</' + tag + '>');
  } else if (!line.trim()) flushParagraph();
  else paragraph.push(line);
}
if (code !== null) throw Error('Unclosed code fence in design notebook');
flushParagraph();
writeFileSync(resolve(destination, 'design-notes.html'), '<!doctype html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Mira · Quaderno di progettazione</title><link rel="stylesheet" href="styles.css"><style>.notebook{max-width:800px;margin:auto;padding:1rem;line-height:1.65}.notebook h2{margin-top:2rem;border-top:1px solid #718096;padding-top:1rem}.notebook pre{white-space:pre-wrap;overflow-wrap:anywhere;padding:1rem;border:1px solid #718096;border-radius:.6rem}</style></head><body><main class="notebook"><a href="./index.html">← Mira Studio</a>' + '<nav aria-label="Indice del quaderno">'+notebookPaths.map((path,i)=>'<a href="#notebook-'+i+'">'+escape(path.slice(5))+'</a>').join(' · ')+'</nav>' + sections.join('\n') + '</main></body></html>');

// Bundle the canonical GUI library in the benchmark source generator.
// No separate fetch: the lab works offline and from a local file URL.
const guiBenchmark = resolve(destination, 'gui-benchmark.js');
writeFileSync(guiBenchmark, readFileSync(guiBenchmark, 'utf8').replace(
  "'__MIRA_GUI_LIBRARY__'", () => JSON.stringify(readFileSync(resolve(root, 'lib/gui.mira'), 'utf8'))
));

// Load the same executable example in Studio, not a copied fixture.
const functionalExplorer=resolve(destination,'module-explorer.js');
writeFileSync(functionalExplorer,readFileSync(functionalExplorer,'utf8').replace(
  "'__MIRA_FUNCTIONAL_EXAMPLE__'",()=>JSON.stringify(readFileSync(resolve(root,'examples/functional-types/App.mira'),'utf8'))
));

// The unique build marker invalidates the service-worker cache on deployments.
let buildId = process.env.GITHUB_SHA?.slice(0, 12);
if (!buildId) {
  const git = spawnSync('git', ['rev-parse', '--short=12', 'HEAD'], {
    cwd: root, encoding: 'utf8'
  });
  buildId = git.status === 0 ? git.stdout.trim() : 'local-dev';
}
const worker = readFileSync(resolve(root, 'studio/sw.js'), 'utf8');
writeFileSync(resolve(destination, 'sw.js'),
  worker.replaceAll('__CACHE_VERSION__', buildId));

const started = performance.now();
const result = spawnSync('haxe', ['studio.hxml'], {
  cwd: root, stdio: 'inherit'
});
if (result.error) {
  console.error(result.error.message);
  process.exit(1);
}
if (result.status !== 0) {
  process.exit(result.status ?? 1);
}
console.log(`Mira Studio Haxe browser bundle built in ${(performance.now() - started).toFixed(1)} ms`);
// Compile the fixed, repository-owned pilot; no evaluation of editor code here.
const context={};
runInNewContext(readFileSync(resolve(destination,'compiler.js'),'utf8'),context);
// Compile the real structural editor transitions in Checked mode on both targets.
const projectionSource=readFileSync(resolve(root,'studio/projection-model.mira'),'utf8');
const projectionJS=context.MiraStudioCompiler.compile(projectionSource,'js',null,false,null,true);
const projectionPHP=context.MiraStudioCompiler.compile(projectionSource,'php',null,false,null,true);
if(!projectionJS.ok||!projectionPHP.ok)throw Error('Projection model: '+(projectionJS.message||projectionPHP.message));
writeFileSync(resolve(destination,'projection-program.js'),projectionJS.output+'\nexport {projection_replace__in, projection_wrap__left__right__in, projection_enclose__child__in, projection_rank__expected};\n');
writeFileSync(resolve(root,'dist/projection-program.php'),projectionPHP.output);
// Checked keyboard policy, shared between native editors and offline tools.
const keyboardSource=readFileSync(resolve(root,'studio/keyboard-model.mira'),'utf8');
const keyboardJS=context.MiraStudioCompiler.compile(keyboardSource,'js',null,false,null,true);
const keyboardPHP=context.MiraStudioCompiler.compile(keyboardSource,'php',null,false,null,true);
if(!keyboardJS.ok||!keyboardPHP.ok)throw Error('Keyboard model: '+(keyboardJS.message||keyboardPHP.message));
writeFileSync(resolve(destination,'keyboard-program.js'),keyboardJS.output+'\nexport {keyboardLayout, keyboard_plan__input, keyboard_frequencies__keys, keyboard_totals, keyboard_action_frequencies__keys};\n');
writeFileSync(resolve(root,'dist/keyboard-program.php'),keyboardPHP.output);
await buildKeyboardCorpus(root,destination);
// Generate the decoder schema and host signature from the unbound Mira contract.
const jsonFile=path=>readFileSync(resolve(root,'lib/json',path),'utf8');
const commonFile=path=>readFileSync(resolve(root,'lib/common',path),'utf8');
const commonJsonModules={'Data / Outcome':commonFile('Data/Outcome.mira'),'Data / Decoder Outcome':commonFile('Data/Decoder Outcome.mira')};
const jsonSource=jsonFile('App.mira'),jsonModules=JSON.stringify({...commonJsonModules,'Services / Json':jsonFile('Services/Json.mira'),'Providers / Json Native':jsonFile('Providers/Json Native.mira')});
const jsonReport=context.MiraStudioCompiler.interfaces(jsonSource,null,jsonModules);
if(!jsonReport.ok)throw Error(jsonReport.message);
const jsonGenerated=generateJsonDecoder(JSON.parse(jsonReport.output),JSON.parse(jsonFile('decoder.json')));
const jsonData={source:jsonSource,fallibleSource:jsonFile('Fallible.mira'),modules:jsonModules,host:JSON.stringify(jsonGenerated.host,null,2),bindings:JSON.stringify(jsonGenerated.bindings,null,2),decoder:jsonGenerated.decoder};
writeFileSync(resolve(destination,'json-module-data.js'),'globalThis.MiraJsonModuleData = '+JSON.stringify(jsonData)+';\n');
copyFileSync(resolve(root,'lib/json/json-host.js'),resolve(destination,'json-host.js'));
// Compile only the repository-owned Storage program for the main-thread
// localStorage adapter. No evaluation of editable source in this lab.
const storageFile=path=>readFileSync(resolve(root,'lib/storage',path),'utf8');
const storageData={source:storageFile('App.mira'),modules:JSON.stringify({'Services / Storage':storageFile('Services/Storage.mira'),'Providers / Storage Browser':storageFile('Providers/Storage Browser.mira'),'Providers / Storage Files':storageFile('Providers/Storage Files.mira')}),host:storageFile('host.json'),browser:storageFile('bindings-browser.json'),files:storageFile('bindings-files.json')};
const storageJS=context.MiraStudioCompiler.compile(storageData.source,'js',storageData.host,false,storageData.modules,true,true,storageData.browser);
const storagePHP=context.MiraStudioCompiler.compile(storageData.source,'php',storageData.host,false,storageData.modules,true,true,storageData.files);
if(!storageJS.ok||!storagePHP.ok)throw Error(storageJS.message||storagePHP.message);
storageData.js=storageJS.output;storageData.php=storagePHP.output;
writeFileSync(resolve(destination,'storage-module-data.js'),'globalThis.MiraStorageModuleData = '+JSON.stringify(storageData)+';\n');
writeFileSync(resolve(destination,'storage-module-program.js'),'globalThis.MiraStorageProgram = function(__miraHost){\n'+storageJS.output+'\nreturn __miraModule_v_417070202F20726573756C74;\n};\n');
copyFileSync(resolve(root,'lib/storage/storage-host.js'),resolve(destination,'storage-host.js'));
const httpFile=path=>readFileSync(resolve(root,'lib/http',path),'utf8');
const httpData={source:httpFile('App.mira'),modules:JSON.stringify({'Services / Http':httpFile('Services/Http.mira')})};
const httpJS=context.MiraStudioCompiler.compile(httpData.source,'js',null,false,httpData.modules,true,true);
const httpPHP=context.MiraStudioCompiler.compile(httpData.source,'php',null,false,httpData.modules,true,true);
if(!httpJS.ok||!httpPHP.ok)throw Error(httpJS.message||httpPHP.message);
httpData.js=httpJS.output;httpData.php=httpPHP.output;
writeFileSync(resolve(destination,'http-module-data.js'),'globalThis.MiraHttpModuleData = '+JSON.stringify(httpData)+';\n');
writeFileSync(resolve(destination,'http-module-program.js'),'globalThis.MiraHttpProgram = function(){\n'+httpJS.output+'\nreturn __miraModule_v_417070202F20726573756C74;\n};\n');
copyFileSync(resolve(root,'lib/http/http-host.js'),resolve(destination,'http-host.js'));
const lessonProject=loadProject(resolve(root,'examples/lesson-import/mira.project.json'));
const lessonData=buildProject(context.MiraStudioCompiler,lessonProject);
// Same source, compiler, host declarations and tree shaking; vary only Safe Storage binding.
const lessonStorageComparison={schemaVersion:1,scope:'Lesson Import, checked + tree shaking, emitted program UTF-8 bytes only',targets:{}};
for(const [target,provider] of [['js','Providers / Storage Safe Browser'],['php','Providers / Storage Safe Files']]){
  const bindings=JSON.parse(lessonData[target+'Bindings']);
  bindings['Services / Storage Safe']={provider};
  const baseline=context.MiraStudioCompiler.compile(lessonData.source,target,lessonData.host,false,lessonData.modules,true,lessonProject.treeShake,JSON.stringify(bindings));
  if(!baseline.ok)throw Error('Legacy lesson storage comparison: '+baseline.message);
  lessonStorageComparison.targets[target]={legacyBytes:Buffer.byteLength(baseline.output,'utf8'),soilBytes:Buffer.byteLength(lessonData[target],'utf8')};
}
writeFileSync(resolve(root,'dist/lesson-storage-comparison.json'),JSON.stringify(lessonStorageComparison,null,2)+'\n');
copyFileSync(resolve(root,'lib/storage/soil-storage-host.js'),resolve(destination,'soil-storage-host.js'));
writeFileSync(resolve(destination,'lesson-import-data.js'),'globalThis.MiraLessonImportData = '+JSON.stringify(lessonData)+';\n');
writeFileSync(resolve(destination,'lesson-import-program.js'),'globalThis.MiraLessonImportProgram = function(__miraHost){\n'+lessonData.js+'\nreturn __miraModule_v_417070202F20726573756C74;\n};\n');
copyFileSync(resolve(root,'examples/lesson-import/sample.json'),resolve(destination,'lesson-import-sample.json'));
const ledger=context.MiraStudioCompiler.compile(
  readFileSync(resolve(root,'studio/persistent-ledger.mira'),'utf8'),'js',
  JSON.stringify({callables:['render']}));
if(!ledger.ok)throw Error('Persistent ledger compilation: '+ledger.message);
writeFileSync(resolve(destination,'persistent-ledger-program.js'),
  'globalThis.MiraLessonLedgerProgram = function(__miraHost) {\n'+ledger.output+'\n};\n');
const effectsSource = readFileSync(resolve(root,'studio/effects-demo.mira'),'utf8');
const effectsManifest = JSON.stringify({callables:['start','send']});
const effects = context.MiraStudioCompiler.compile(effectsSource,'js',effectsManifest);
const effectsPhp = context.MiraStudioCompiler.compile(effectsSource,'php',effectsManifest);
if(!effects.ok || !effectsPhp.ok)throw Error('Effects pilot compilation: '+(effects.message || effectsPhp.message));
writeFileSync(resolve(destination,'effects-demo-program.js'),
  'globalThis.MiraEffectsDemoProgram = function(__miraHost) {\n'+effects.output+'\n};\n');
// Compile Mira Atlas to JS and extract real source import dependencies.
const atlas = spawnSync('node', ['scripts/generate-atlas.mjs'], {
  cwd: root, stdio: 'inherit'
});
if (atlas.error || atlas.status !== 0) {
  console.error(atlas.error?.message ?? 'Mira Atlas generation failed');
  process.exit(atlas.status ?? 1);
}
// Generate the offline reference from feature fixtures and Haxe signatures.
const documentation = spawnSync('npm', ['run', 'docs'], {
  cwd: root, stdio: 'inherit'
});
if (documentation.error || documentation.status !== 0) {
  console.error(documentation.error?.message ?? 'Documentation provenance/reference generation failed');
  process.exit(documentation.status ?? 1);
}
// Enrich the PWA catalog at build time using the already compiled browser bridge.
const referencePath=resolve(destination,'reference.json');
const reference=JSON.parse(readFileSync(referencePath,'utf8'));
for(const example of reference.examples){
  const host=example.host?readFileSync(resolve(root,example.host),'utf8'):undefined;
  const libraryLines=example.library?(readFileSync(resolve(root,example.library),'utf8')+'\n').split('\n').length-1:0;
  example.index.ast=analyzeExampleCalls(context.MiraStudioCompiler,example,host,libraryLines);
  // Capability compatibility is compiler evidence, not a guess based on a
  // legacy manifest's filename. Invocation fixtures still need a runner.
  const kind=example.expect?.kind;
  example.ideChecked=['result','ui'].includes(kind)&&
    context.MiraStudioCompiler.compile(example.source,'js',kind==='ui'?checkedGuiHostJson:checkedConsoleHostJson,false,null,true).ok===true;
}
reference.nativeApi=buildNativeApi(root,context.MiraStudioCompiler);
 // Read actual SDK fixtures so the tutorial never forks the executable examples.
 // Historical editions do not contain this code path.
 reference.quickstart = {
   version: JSON.parse(readFileSync(resolve(root,'package.json'),'utf8')).version,
   hello: readFileSync(resolve(root,'sdk/quickstart/hello.mira'),'utf8'),
   counter: readFileSync(resolve(root,'sdk/quickstart/counter.mira'),'utf8'),
   gui: readFileSync(resolve(root,'lib/gui.mira'),'utf8')
 };
reference.quickstart.helloChecked=context.MiraStudioCompiler.compile(reference.quickstart.hello,'js',checkedConsoleHostJson,false,null,true).ok===true;
reference.quickstart.counterChecked=context.MiraStudioCompiler.compile(reference.quickstart.counter,'js',checkedGuiHostJson,false,null,true).ok===true;
console.log('Native API groups: '+reference.nativeApi.length);
reference.callIndex={compilerVersion:reference.version,parsed:reference.examples.filter(e=>e.index.ast.status==='parsed').length,unavailable:reference.examples.filter(e=>e.index.ast.status==='unavailable').map(e=>e.id)};
console.log('Example call index: '+JSON.stringify(reference.callIndex));
writeFileSync(referencePath,JSON.stringify(reference,null,2)+'\n');

const lab = spawnSync('node', ['scripts/generate-laboratory.mjs'], { cwd: root, stdio: 'inherit' });
if (lab.error || lab.status !== 0) {
  console.error(lab.error?.message ?? 'Laboratory generation failed');
  process.exit(lab.status ?? 1);
}
for(const filename of readdirSync(destination).filter(name=>name.endsWith('.html'))){
  const path=resolve(destination,filename);
  let html=decorateStudioHtml(filename,readFileSync(path,'utf8'));
  // An older controlling service worker must never serve an older runtime
  // to a newly downloaded Theme Lab document. Version all local dependencies.
  if(['theme-lab.html','theme-native-lab.html'].includes(filename)){
    html=html.replace(/((?:src|href)="\.\/[a-zA-Z0-9-]+\.(?:js|css))"/g,
      (_,url)=>url+'?v='+encodeURIComponent(buildId)+'"');
  }
  writeFileSync(path,html);
}
console.log('Mira Studio static assets ready in dist/studio (cache ' + buildId + ')');

// Central documentation is a separate static subtree of the Pages bundle.
const {docOfflineAssets}=await import('./build-docs.mjs');
const serviceWorkerPath=resolve(destination,'sw.js');
const serviceWorker=readFileSync(serviceWorkerPath,'utf8');
const docMarker='/* MIRA_DOC_ASSETS */ []';
if(serviceWorker.split(docMarker).length!==2)throw Error('Missing or duplicated offline document manifest marker');
for(const asset of docOfflineAssets)readFileSync(resolve(destination,asset));
writeFileSync(serviceWorkerPath,serviceWorker.replace(docMarker,()=>JSON.stringify(docOfflineAssets,null,2)));
// Stamp document dependencies. A lazy old page must not run a newer bundle
// after Studio explicitly activates another worker revision.
for(const asset of docOfflineAssets.filter(path=>path.endsWith('.html'))){
 const path=resolve(destination,asset);
 const page=readFileSync(path,'utf8');
 const stamped=page.replace('</head>','<meta name="mira-doc-build" content="'+buildId+'"></head>')
  .replace(/(<(?:script|link)\b[^>]*?\b(?:src|href)=")([^"]+)(")/g,(all,start,url,end)=>{
   if(/^(?:[a-z]+:|\/\/|#)/i.test(url))return all;
   return start+url+(url.includes('?')?'&amp;':'?')+'doc-build='+encodeURIComponent(buildId)+end;
  });
 writeFileSync(path,stamped);
}
