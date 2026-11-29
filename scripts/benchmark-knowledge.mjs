import {mkdirSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {library,execute,outputDir,knowledgeModel,pilot} from './knowledge-runner.mjs';
const results=[];
for(const size of [16,64,256]){
  const nodes=Array.from({length:size},(_,i)=>'(make node: (node id: "n'+i+'"), value: '+i+')').join(',\n');
  // Reverse edges exercise multiple reachability passes, not just a forward scan.
  const edges=Array.from({length:size-1},(_,i)=>size-2-i).map(i=>'(make edge: (edge id: "e'+i+'"), source: (node id: "n'+i+'"), target: (node id: "n'+(i+1)+'"), relation: "next")').join(',\n');
  const source=library+'\nnodes = ['+nodes+'];\nedges = ['+edges+'];\ng = make graph: nodes, edges: edges;\nreport = audit graph: g;\nresult = {valid: (audit valid: report), reachable: (graph count: (reachable: g, from: (node id: "n0")))};\n';
  for(const target of ['js','php']){
    const samples=[];
    for(let i=0;i<3;i++){
      const r=execute(source,target,'bench-'+size+'-'+target);
      assert.deepEqual(r.value,{valid:true,reachable:size});
      samples.push({compileMs:r.compileMs,processMs:r.processMs,bytes:r.bytes});
    }
    results.push({nodes:size,edges:size-1,target,samples});
  }
}
const js=execute(library+knowledgeModel+pilot,'js','pilot-report');
const php=execute(library+knowledgeModel+pilot,'php','pilot-report-php');
assert.deepEqual(js.value,php.value);assert.equal(js.value.valid,true);
mkdirSync(outputDir,{recursive:true});
writeFileSync(outputDir+'/pilot.json',JSON.stringify(js.value,null,2)+'\n');
const report={schemaVersion:1,method:'Three separate checked compilation + whole process samples per size; processMs includes process startup, graph construction, validation, traversal and JSON serialization. No isolated runtime, memory or native baseline claim.',results,pilot:{nodes:js.value.graph.nodes.length,edges:js.value.graph.edges.length,js:{compileMs:js.compileMs,processMs:js.processMs,bytes:js.bytes},php:{compileMs:php.compileMs,processMs:php.processMs,bytes:php.bytes}}};
writeFileSync(outputDir+'/benchmark.json',JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify(report,null,2));
