import test from 'node:test';
import assert from 'node:assert/strict';
import {library,knowledgeModel,pilot,compile,execute} from '../scripts/knowledge-runner.mjs';
const run=(source,name)=>{const js=execute(source,'js',name+'-js').value;const php=execute(source,'php',name+'-php').value;assert.deepEqual(php,js);return js};
const ns='a = node id: "a"; b = node id: "b"; c = node id: "c"; z = node id: "z"; n1 = make node: a, value: 1; n2 = make node: b, value: 2; n3 = make node: c, value: 3; n4 = make node: z, value: 4; ';
const es='e1 = make edge: (edge id: "ab"), source: a, target: b, relation: "r"; e2 = make edge: (edge id: "bc"), source: b, target: c, relation: "r"; e3 = make edge: (edge id: "ca"), source: c, target: a, relation: "r"; ';
test('generic graph: reverse edge order, cycle, isolated and missing vertices, both targets',()=>{
  const result=run(library+ns+es+'g = make graph: [n1,n2,n3,n4], edges: [e2,e3,e1]; audit = audit graph: g; result = {valid: (audit valid: audit), reachable: (reachable: g, from: a), isolated: (reachable: g, from: z), missing: (reachable: g, from: (node id: "absent")), incoming: (incoming: g, to: a), outgoing: (outgoing: g, from: b)};', 'graph-cycle');
  assert.equal(result.valid,true);
  assert.deepEqual(result.reachable,['a','b','c']);
  assert.deepEqual(result.isolated,['z']);assert.deepEqual(result.missing,[]);
  assert.deepEqual(result.incoming.map(e=>e.id),['ca']);assert.deepEqual(result.outgoing.map(e=>e.id),['bc']);
});
test('generic graph: duplicate IDs and dangling edges are reported, including missing source',()=>{
  const result=run(library+ns+es+'bad = make edge: (edge id: "missing"), source: (node id: "absent"), target: a, relation: "r"; bad2 = make edge: (edge id: "missing2"), source: a, target: (node id: "absent"), relation: "r"; g = make graph: [n1,n1,n2], edges: [e1,e1,bad,bad2]; audit = audit graph: g; result = {audit: audit, valid: (audit valid: audit)};', 'graph-invalid');
  assert.deepEqual(result,{audit:{duplicateNodes:['a'],duplicateEdges:['ab'],danglingEdges:['missing','missing2']},valid:false});
});
test('type system rejects mistaken identities, payloads and endpoint types before emission',()=>{
  for(const target of ['js','php']){
    const positive=compile(library+knowledgeModel+'result = 1;',target,'positive-'+target);
    assert.equal(positive.status,0,positive.stderr);
  }
  for(const target of ['js','php'])for(const [name,source] of [
    ['wrong-id','bad = make node: (edge id: "e"), value: 2;'],
    ['wrong-endpoint','bad = make edge: (edge id: "e"), source: (edge id: "e2"), target: (node id: "n"), relation: "r";'],
    ['wrong-value','bad (Graph Node (Number)) = {id: (node id: "n"), value: "not a number"};']
  ]){
    const r=compile(library+knowledgeModel+source,target,name+'-'+target);
    assert.notEqual(r.status,0,name+' must be rejected');
    assert.match(r.stderr,/Type check:/,name+' must fail during type checking');
  }
  for(const target of ['js','php']){
    const r=compile(library+knowledgeModel+'p (Proposal Info) = {code:"p",title:"P",description:"d",source:"s"}; bad = Merged: p;',target,'proposal-as-pr-'+target);
    assert.notEqual(r.status,0,r.stderr);
    assert.match(r.stderr,/Type check:/);
  }
});
test('real knowledge excerpt: same graph and narrative on JS/PHP, undated proposals and later implementation',()=>{
  const r=run(library+knowledgeModel+pilot,'knowledge-pilot');
  assert.equal(r.valid,true);
  assert.deepEqual(r.narrative.map(n=>n.id),["pr-126","pr-127","pr-128","pr-129","pr-130","pr-131","pr-132","pr-133","pr-134","proposal-HOST-02","proposal-TOOL-01","pr-135","pr-136","pr-173"]);
  const props=r.graph.nodes.filter(n=>n.id.startsWith('proposal-'));
  assert.equal(props.length,2);
  assert.equal(r.graph.nodes.length,24);
  assert.equal(r.graph.edges.length,34);
  assert.deepEqual(r.graph.nodes.filter(n=>n.id.startsWith('pr-')).map(n=>n.value.value.number),[126,127,128,129,130,131,132,133,134,135,136,173]);
  for(const p of props)assert.ok(!Object.hasOwn(p.value.value,'mergedAt'));
  assert.ok(r.graph.edges.some(e=>e.source==='pr-173'&&e.target==='proposal-TOOL-01'));
});


test('graph membership: typed identities, empty, absent and repeated ids',()=>{
  const result=run(library+'a = node id: "a"; b = node id: "b"; e = edge id: "e"; f = edge id: "f"; result = [(has node id: [a,b,a], value: a), (has node id: [a], value: b), (has node id: [], value: a), (has edge id: [e,e], value: e), (has edge id: [e], value: f), (has edge id: [], value: e)];','graph-membership');
  assert.deepEqual(result,[true,false,false,true,false,false]);
});


test('indexed reachability: deterministic breadth-first, parallel edges, self-loop, cycle and missing root',()=>{
  const source=library+ns+es+'e4 = make edge: (edge id: "az"), source: a, target: z, relation: "r"; e5 = make edge: (edge id: "aa"), source: a, target: a, relation: "r"; e6 = make edge: (edge id: "ab2"), source: a, target: b, relation: "r"; g = make graph: [n1,n2,n3,n4], edges: [e2,e3,e1,e4,e5,e6]; result = {indexed: (reachable indexed: g, from: a), scan: (reachable: g, from: a), leaf: (reachable indexed: g, from: z), missing: (reachable indexed: g, from: (node id: "absent"))};';
  const r=run(source,'graph-indexed-bfs');
  assert.deepEqual(r.indexed,['a','b','z','c']);
  assert.deepEqual([...r.indexed].sort(),[...r.scan].sort());
  assert.deepEqual(r.leaf,['z']);assert.deepEqual(r.missing,[]);
});

test('indexed reachability: isolated graph and nominal root type',()=>{
  const source=library+ns+'edges ([Graph Edge (Text)]) = []; g = make graph: [n1,n2,n3,n4], edges: edges; ';
  assert.deepEqual(run(source+'result = reachable indexed: g, from: b;','graph-indexed-isolated'),['b']);
  for(const target of ['js','php']){
    const bad=compile(source+'result = reachable indexed: g, from: (edge id: "b");',target,'graph-indexed-wrong-id-'+target);
    assert.notEqual(bad.status,0);assert.match(bad.stderr,/Type check:/);
  }
});


test('indexed audit preserves duplicate order and missing endpoints',()=>{
 const source=library+ns+es+'bad = make edge: (edge id: "missing"), source: (node id: "absent"), target: a, relation: "r"; g = make graph: [n2,n1,n2,n1], edges: [e1,bad,e1]; result = {scan: (audit graph: g), indexed: (audit graph indexed: g)};';
 const r=run(source,'graph-indexed-audit');assert.deepEqual(r.indexed,r.scan);
 assert.deepEqual(r.indexed.duplicateNodes,['b','a']);assert.deepEqual(r.indexed.duplicateEdges,['ab']);
});


test('knowledge semantic audit: rejects reversed, incompatible, missing and ambiguous endpoints on both targets',()=>{
 const source=library+knowledgeModel+`
   file info (Source Info) = {file:"a.mira",sha256:"hash",revision:"rev"};
   sym info (Symbol Info) = {identity:"native:x:",selector:"x:",category:"native"};
   occ info (Occurrence Info) = {identity:"o",file:"a.mira",symbolId:"native:x:",kind:"call",caller:"f",line:1,column:1};
   feat info (Feature Info) = {identity:"f",title:"Feature"};
   f = make node: (node id: "f"), value: (Source: file info);
   s = make node: (node id: "s"), value: (Symbol: sym info);
   o = make node: (node id: "o"), value: (Occurrence: occ info);
   k = make node: (node id: "k"), value: (Feature: feat info);
   edges ([Graph Edge (Knowledge Relation)]) = [
     (make edge: (edge id: "contains"), source: (node id: "f"), target: (node id: "o"), relation: Contains),
     (make edge: (edge id: "references"), source: (node id: "o"), target: (node id: "s"), relation: References),
     (make edge: (edge id: "exposes"), source: (node id: "k"), target: (node id: "s"), relation: Exposes),
     (make edge: (edge id: "illustrates"), source: (node id: "o"), target: (node id: "k"), relation: Illustrates),
     (make edge: (edge id: "reverse"), source: (node id: "o"), target: (node id: "f"), relation: Contains),
     (make edge: (edge id: "wrong"), source: (node id: "f"), target: (node id: "s"), relation: Exposes),
     (make edge: (edge id: "missing"), source: (node id: "absent"), target: (node id: "s"), relation: References)
   ];
   g = make graph: [f,s,o,k], edges: edges;
   ambiguous = make graph: [f,f,s,o,k], edges: edges;
   result = {semantic: (invalid knowledge relations: g), ambiguous: (invalid knowledge relations: ambiguous), structural: (audit graph indexed: g)};
 `;
 const r=run(source,'knowledge-semantic-audit');
 assert.deepEqual(r.semantic,['reverse','wrong','missing']);
 assert.deepEqual(r.ambiguous,['contains','reverse','wrong','missing']);
 assert.deepEqual(r.structural.danglingEdges,['missing']);
});

test('typed graph lookup factories preserve bucket order, duplicates and missing keys on JS/PHP',()=>{
 const source=library+ns+es+'g = make graph: [n1,n2,n1,n3], edges: [e3,e1,e2,e1]; nodes = index nodes: g; ins = index incoming: g; outs = index outgoing: g; missing = node id: "missing"; text node = make node: a, value: "text"; number edge = make edge: (edge id: "number"), source: a, target: b, relation: 7; other graph = make graph: [text node], edges: [number edge]; other nodes = index nodes: other graph; other outs = index outgoing: other graph; result = {nodes: (a >> nodes), scanNodes: (find nodes: g, by: a), incoming: (a >> ins), scanIncoming: (incoming: g, to: a), outgoing: (a >> outs), scanOutgoing: (outgoing: g, from: a), missing: [(missing >> nodes)], missingEdges: (missing >> outs), otherNodes: (a >> other nodes), otherEdges: (a >> other outs)};';
 const r=run(source,'graph-typed-lookups');
 assert.deepEqual(r.nodes,r.scanNodes);assert.deepEqual(r.nodes.map(n=>n.value),[1,1]);
 assert.deepEqual(r.incoming,r.scanIncoming);assert.deepEqual(r.outgoing,r.scanOutgoing);
 assert.deepEqual(r.outgoing.map(e=>e.id),['ab','ab']);
 assert.deepEqual(r.missing,[[]]);assert.deepEqual(r.missingEdges,[]);
 assert.deepEqual(r.otherNodes.map(n=>n.value),['text']);
 assert.deepEqual(r.otherEdges.map(e=>e.relation),[7]);
});

test('typed graph lookup factories reject sibling identity and incompatible payload contracts',()=>{
 const source=library+ns+es+'g = make graph: [n1,n2], edges: [e1]; test lookup (Node Lookup (Integer)) = index nodes: g; ';
 for(const target of ['js','php']){
  const ok=compile(source+'result = a >> test lookup;',target,'graph-lookup-positive-'+target);
  assert.equal(ok.status,0,ok.stderr);
  for(const [name,bad] of [
   ['wrong-key','result = (edge id: "a") >> test lookup;'],
   ['wrong-node-type','wrong (Node Lookup (Text)) = test lookup;'],
   ['wrong-numeric-node-type','wrong (Node Lookup (Number)) = test lookup;'],
   ['wrong-edge-type','wrong (Edge Lookup (Number)) = index outgoing: g;']
  ]){
   const r=compile(source+bad,target,'graph-lookup-'+name+'-'+target);
   assert.notEqual(r.status,0,name);assert.match(r.stderr,/Type check:/);
  }
 }
});
