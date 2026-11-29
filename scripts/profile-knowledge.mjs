// Measure generated Mira functions inside the target process.
// The harness supplies fixtures and clocks, not graph algorithms.
import {writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {library,compile,runProcess,outputDir} from './knowledge-runner.mjs';

const results=[];
for(const size of [16,64,256])for(const order of ['forward','reverse']){
  const nodes=Array.from({length:size},(_,i)=>'(make node: (node id: "n'+i+'"), value: '+i+')').join(',\n');
  const indexes=Array.from({length:size-1},(_,i)=>order==='forward'?i:size-2-i);
  const edges=indexes.map(i=>'(make edge: (edge id: "e'+i+'"), source: (node id: "n'+i+'"), target: (node id: "n'+(i+1)+'"), relation: "next")').join(',\n');
  const source=library+'\nnodes = ['+nodes+'];\nedges = ['+edges+'];\nroot id = node id: "n0";\n';
  for(const target of ['js','php']){
    const name='profile-'+size+'-'+order+'-'+target;
    const c=compile(source,target,name);
    assert.equal(c.status,0,c.stderr);
    const js=`
const profileClock = () => performance.now();
const profileStart = profileClock();
const profileGraph = make_graph__edges(nodes, edges);
const profileBuilt = profileClock();
const profileAudit = audit_graph(profileGraph);
const profileAudited = profileClock();
const profileReach = reachable__from(profileGraph, rootId);
const profileTraversed = profileClock();
const profileOutput = JSON.stringify({valid:audit_valid(profileAudit), reachable:profileReach});
const profileSerialized = profileClock();
console.log(JSON.stringify({buildMs:profileBuilt-profileStart,auditMs:profileAudited-profileBuilt,reachMs:profileTraversed-profileAudited,serializeMs:profileSerialized-profileTraversed,value:JSON.parse(profileOutput)}));`;
    const php=`
$profileStart = hrtime(true);
$profileGraph = make_graph__edges($nodes, $edges);
$profileBuilt = hrtime(true);
$profileAudit = audit_graph($profileGraph);
$profileAudited = hrtime(true);
$profileReach = reachable__from($profileGraph, $rootId);
$profileTraversed = hrtime(true);
$profileOutput = json_encode(["valid"=>audit_valid($profileAudit),"reachable"=>$profileReach], JSON_THROW_ON_ERROR);
$profileSerialized = hrtime(true);
echo json_encode(["buildMs"=>($profileBuilt-$profileStart)/1000000,"auditMs"=>($profileAudited-$profileBuilt)/1000000,"reachMs"=>($profileTraversed-$profileAudited)/1000000,"serializeMs"=>($profileSerialized-$profileTraversed)/1000000,"value"=>json_decode($profileOutput,true,512,JSON_THROW_ON_ERROR)], JSON_THROW_ON_ERROR);`;
    const file=resolve(outputDir,name+(target==='js'?'.mjs':'.php'));
    writeFileSync(file,c.stdout+'\n'+(target==='js'?js:php)+'\n');
    const samples=[];
    for(let i=0;i<3;i++){
      const r=runProcess(target==='js'?'node':'php',[file]);
      assert.equal(r.status,0,r.stderr);
      const {value,...sample}=JSON.parse(r.stdout);
      assert.deepEqual(value,{valid:true,reachable:Array.from({length:size},(_,n)=>'n'+n)});
      assert.ok(Object.values(sample).every(n=>Number.isFinite(n)&&n>=0));
      samples.push(sample);
    }
    results.push({nodes:size,edges:size-1,order,target,compileMs:c.compileMs,samples});
  }
}
const report={schemaVersion:1,method:'Three fresh target processes for each size and edge ordering, using monotonic clocks around generated Mira function calls. Fixture literals and process startup excluded; build wraps existing lists, serialize includes audit valid and JSON encoding of validity and reached IDs. No memory or native algorithm comparison.',results};
writeFileSync(resolve(outputDir,'profile.json'),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify(report,null,2));
