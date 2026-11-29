// Measure generated Mira functions inside the target process.
// The harness supplies fixtures and clocks, not graph algorithms.
import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {library,compile,runProcess,outputDir} from './knowledge-runner.mjs';

const results=[];
const membershipStart=library.indexOf('has node id: ids');
const membershipEnd=library.indexOf('find nodes (T, R):',membershipStart);
assert.ok(membershipStart>=0&&membershipEnd>membershipStart,'missing membership selectors');
const oldMembership=readFileSync('test/fixtures/graph-membership-fold.mira','utf8');
const variants={
  any:library,
  fold:library.slice(0,membershipStart)+oldMembership+library.slice(membershipEnd)
};
for(const size of [16,64,256])for(const order of ['forward','reverse']){
  const nodes=Array.from({length:size},(_,i)=>'(make node: (node id: "n'+i+'"), value: '+i+')').join(',\n');
  const indexes=Array.from({length:size-1},(_,i)=>order==='forward'?i:size-2-i);
  const edges=indexes.map(i=>'(make edge: (edge id: "e'+i+'"), source: (node id: "n'+i+'"), target: (node id: "n'+(i+1)+'"), relation: "next")').join(',\n');
  const fixture='\nnodes = ['+nodes+'];\nedges = ['+edges+'];\nroot id = node id: "n0";\n';
  for(const target of ['js','php']){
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
    const cases={};
    for(const [variant,source] of Object.entries(variants)){
      const name='profile-'+size+'-'+order+'-'+target+'-'+variant;
      const c=compile(source+fixture,target,name);
      assert.equal(c.status,0,c.stderr);
      const file=resolve(outputDir,name+(target==='js'?'.mjs':'.php'));
      writeFileSync(file,c.stdout+'\n'+(target==='js'?js:php)+'\n');
      cases[variant]={file,compileMs:c.compileMs,samples:[]};
    }
    // Alternate execution order within each pair to reduce ordering bias.
    for(let i=0;i<3;i++)for(const variant of i%2===0?['fold','any']:['any','fold']){
      const entry=cases[variant];
      const r=runProcess(target==='js'?'node':'php',[entry.file]);
      assert.equal(r.status,0,r.stderr);
      const {value,...sample}=JSON.parse(r.stdout);
      assert.deepEqual(value,{valid:true,reachable:Array.from({length:size},(_,n)=>'n'+n)});
      assert.ok(Object.values(sample).every(n=>Number.isFinite(n)&&n>=0));
      entry.samples.push(sample);
    }
    for(const [variant,{compileMs,samples}] of Object.entries(cases))
      results.push({nodes:size,edges:size-1,order,target,variant,compileMs,samples});
  }
}
const report={schemaVersion:2,method:'Three paired fresh target processes per membership variant, size and edge ordering; same compiler, fixtures and algorithms except membership selectors; alternating order, using monotonic clocks around generated Mira function calls. Fixture literals and process startup excluded; build wraps existing lists, serialize includes audit valid and JSON encoding of validity and reached IDs. No memory or native algorithm comparison.',results};
writeFileSync(resolve(outputDir,'profile.json'),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify(report,null,2));
