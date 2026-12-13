import test from 'node:test';
import assert from 'node:assert/strict';
import {classify,needsKnowledgeProfiling,needsWindowsPackage} from '../scripts/ci-scope.mjs';
import {validateMeasurementIdentity,docMeasurementBuildId} from '../scripts/doc-measurements.mjs';
import {readFileSync} from 'node:fs';
const full={sdk:true,ui_comparison:true,screenshots:true};

test('IDE-only change does not rebuild SDK or measure independent comparison',()=>{
 assert.deepEqual(classify(['studio/ide/ide.html','studio/app.js','studio/examples.js','docs/studio-ide.md','scripts/studio-ide-check.mjs','scripts/test-ide-workspace.mjs']),{sdk:false,ui_comparison:false,screenshots:true});
});
test('shared host, unknown paths and CI changes run full checks',()=>{
 for(const path of ['studio/ui-host.js','package.json','runtime/js/typed-data.js','new-component.js','.github/workflows/ci.yml','scripts/ci-scope.mjs']){
  assert.deepEqual(classify([path]),full,path);
 }
 assert.deepEqual(classify(['studio/ide/ide.html','runtime/js/typed-data.js']),full);
});
test('compiler changes keep correctness checks but omit routine screenshots',()=>{
 assert.deepEqual(classify(['src/mira/Main.hx']),{sdk:true,ui_comparison:true,screenshots:false});
});
test('comparison fixture remains covered; docs changes preserve screenshots',()=>{
 assert.deepEqual(classify(['studio/ide/kitchen-view.mira']),{sdk:false,ui_comparison:true,screenshots:true});
 assert.deepEqual(classify(['docs/studio-ide.md']),{sdk:false,ui_comparison:false,screenshots:true});
});
test('non-PR events and unavailable or empty diffs fail open',()=>{
 for(const event of ['push','workflow_dispatch','schedule'])assert.deepEqual(classify(['studio/ide/ide.html'],event),full);
 for(const paths of [null,undefined,[]])assert.deepEqual(classify(paths),full);
});

test('graph profiling stays full for graph inputs, mixed or unknown paths and non-PR runs',()=>{
 for(const paths of [['lib/graph/graph.mira'],['docs/knowledge/model.mira'],['src/mira/Main.hx','lib/graph/graph.mira'],['unknown'],null,[]])
  assert.equal(needsKnowledgeProfiling(paths),true);
 assert.equal(needsKnowledgeProfiling(['src/mira/Main.hx']),false);
 assert.equal(needsKnowledgeProfiling(['src/mira/Main.hx','scripts/benchmark.mjs']),false);
 for(const event of ['push','schedule','workflow_dispatch'])assert.equal(needsKnowledgeProfiling(['src/mira/Main.hx'],event),true);
});

test('additive self-hosting changes avoid graph and Windows distribution work',()=>{
 const paths=['lib/compiler/Compiler/Block Body.mira','examples/compiler-module-path/App.mira','docs/self-hosting.md','test/dogfood.test.mjs'];
 assert.equal(needsKnowledgeProfiling(paths),false);
 assert.equal(needsWindowsPackage(paths),false);
 for(const extra of ['desktop/windows/launcher.mjs','scripts/package-studio-windows.ps1','runtime/php/TypedData.php','lib/storage/Providers/Soil Storage Files.mira','unknown'])assert.equal(needsWindowsPackage([...paths,extra]),true);
 assert.equal(needsKnowledgeProfiling([...paths,'lib/graph/graph.mira']),true);
 assert.equal(needsWindowsPackage(null),true);
 assert.equal(needsWindowsPackage(paths,'push'),true);
});

test('PR #384 collection and frontend sources are not graph benchmark inputs',()=>{
 const paths=['src/mira/syntax/DefinitionParser.hx','lib/compiler/Compiler/Match Expression.mira','lib/collections/Data/Lists.mira','examples/soil-lists/App.mira','test/extern.test.mjs','test/native-api-reference.test.mjs','docs/mira-doc/soil.mira'];
 assert.equal(needsKnowledgeProfiling(paths),false);
 assert.equal(needsWindowsPackage(paths),false);
 assert.equal(classify(paths.filter(p=>!p.startsWith('src/'))).ui_comparison,false);
 assert.equal(classify(paths).ui_comparison,true); // shared bootstrap change
 assert.equal(needsKnowledgeProfiling([...paths,'test/fixtures/graph-membership-fold.mira']),true);
});

test('measured documentation rejects missing, stale or mismatched evidence',()=>{
 const identity={revision:'actual',inputsSha256:'input',compilerSha256:'compiler'};
 const report={status:'measured',revision:'actual'};
 const bundle={schemaVersion:1,...identity,storage:report,json:report,text:report};
 assert.equal(validateMeasurementIdentity(bundle,identity),bundle);
 for(const key of Object.keys(identity))assert.throws(()=>validateMeasurementIdentity({...bundle,[key]:'old'},identity),/Stale documentation measurements/);
 assert.throws(()=>validateMeasurementIdentity({...bundle,json:{status:'not-measured'}},identity),/Missing measured/);
 assert.throws(()=>validateMeasurementIdentity({...bundle,text:{...report,revision:'old'}},identity),/Report revision mismatch/);
});

test('graph profiling trigger includes the actual membership fixture on PR and main',()=>{
 const workflow=readFileSync(new URL('../.github/workflows/performance.yml',import.meta.url),'utf8');
 const harness=readFileSync(new URL('../scripts/profile-knowledge.mjs',import.meta.url),'utf8');
 const fixture='test/fixtures/graph-membership-fold.mira';
 assert.ok(harness.includes(fixture));
 assert.equal(workflow.split("- '"+fixture+"'").length,3);
 assert.equal(needsKnowledgeProfiling([fixture]),true);
});
test('offline edition distinguishes measured evidence from ordinary and other measured editions',()=>{
 assert.equal(docMeasurementBuildId('revision',null),'revision');
 const first=docMeasurementBuildId('revision',Buffer.from('first report'));
 assert.match(first,/^revision-measured-[a-f0-9]{16}$/);
 assert.equal(first,docMeasurementBuildId('revision',Buffer.from('first report')));
 assert.notEqual(first,docMeasurementBuildId('revision',Buffer.from('second report')));
});
test('measured data cannot relabel a different environment revision',()=>{
 const identity={revision:'actual',inputsSha256:'input',compilerSha256:'compiler'};
 const report={status:'measured',revision:'actual'};
 const bundle={schemaVersion:1,...identity,storage:report,json:report,text:{...report,environment:{revision:'old'}}};
 assert.throws(()=>validateMeasurementIdentity(bundle,identity),/Environment revision mismatch/);
});
