import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {execFileSync} from 'node:child_process';
import {seedSource,matchPrefix,matchSeed,compositionSeed,compositionPrefix,compositionHost,checkSource,fromAst,source,references,history,getNode,order,semanticContext,completions,revealDelta,nextHole,pathsTo} from '../dist/studio/projection-core.js';
import * as mira from '../dist/studio/projection-program.js';
const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
const context={};runInNewContext(read('../dist/studio/compiler.js'),context);
const compiler=context.MiraStudioCompiler;
function initial(){const ast=compiler.ast(seedSource);assert.equal(ast.ok,true,ast.message);return fromAst(JSON.parse(ast.output));}
test('Projection uses the real AST and checked export; stable identities, wrap, holes, undo/redo',()=>{
  const start=initial(),h=history(start,mira);
  assert.equal(source(start),'hours = 4;\nrate = 30;\nresult = (hours * rate);');
  assert.equal(compiler.check(source(start)).ok,true);
  const before=JSON.stringify(start),root=start.selected;
  h.apply({kind:'wrap',value:'+'});
  assert.equal(getNode(h.state).kind,'Hole');
  assert.throws(()=>source(h.state),/buchi/);
  assert.deepEqual(references(h.state),['hours','rate']);
  h.apply({kind:'literal',value:'2'});
  assert.equal(source(h.state),'hours = 4;\nrate = 30;\nresult = ((hours * rate) + 2);');
  assert.equal(compiler.check(source(h.state)).ok,true);
  assert.equal(getNode(h.state,root).text,'+');
  assert.equal(JSON.stringify(start),before);
  const complete=source(h.state);h.undo();assert.throws(()=>source(h.state),/buchi/);
  h.undo();assert.equal(source(h.state),source(start));h.redo();h.redo();assert.equal(source(h.state),complete);
  h.select(root);h.apply({kind:'remove'});assert.throws(()=>source(h.state),/buchi/);
  assert.equal(h.state.nodes.length,3);assert.equal(order(h.state).length,3);
  assert.throws(()=>h.apply({kind:'reference',value:'result'}),/non disponibile/);
  h.apply({kind:'reference',value:'hours'});assert.equal(compiler.check(source(h.state)).ok,true);
  assert.throws(()=>h.apply({kind:'literal',value:'1; log 2'}),/numero/);
});
test('Projection transitions execute identically in generated PHP and JS',()=>{
  const start=initial(),n=getNode(start),replacement={...n,kind:'Number',text:'8',left:0,right:0};
  const expected=mira.projection_replace__in(replacement,start.nodes);
  const payload=JSON.stringify({replacement,nodes:start.nodes});
  const php=read('../dist/projection-program.php').replace(/^\s*<\?php\s*/,'').replace(/\?>\s*$/,'');
  const call="\n$p=json_decode(stream_get_contents(STDIN),true); echo json_encode(projection_replace__in($p['replacement'],$p['nodes']));";
  assert.deepEqual(JSON.parse(execFileSync('php',['-r',php+call],{input:payload,encoding:'utf8'})),expected);
});
test('Projection lab is discoverable and offline-ready, with no global textarea',()=>{
  const html=read('../dist/studio/projection-lab.html');
  assert.match(html,/projection-code/);assert.doesNotMatch(html,/<textarea/i);
  assert.match(read('../dist/studio/index.html'),/href="\.\/projection-lab.html"/);
  const sw=read('../dist/studio/sw.js');
  for(const asset of ['projection-lab.html','projection-lab.css','projection-lab.js','projection-core.js','projection-model.mira','projection-program.js'])assert.ok(sw.includes("'./"+asset+"'"),asset);
  assert.match(sw,/endsWith\('\/projection-lab.html'\)/);
});

test('Match cases come from compiler sum schema and numeric holes stay incomplete until filled',()=>{
  const parsed=compiler.ast(matchSeed);assert.equal(parsed.ok,true,parsed.message);
  const h=history(fromAst(JSON.parse(parsed.output),matchPrefix),mira,compiler);
  const context=semanticContext(h.state,compiler);
  assert.equal(context.expected,'Number');assert.deepEqual(context.numeric,['hours']);
  const options=completions(h.state,compiler,'mat');
  const payment=options.find(option=>option.label==='match: payment');assert.ok(payment);
  h.apply(payment.action);
  const root=h.state.defs.at(-1).root,match=getNode(h.state,root);
  assert.deepEqual(match.cases.map(c=>c.tag),context.sums.find(row=>row.name==='payment').schema.alternatives.map(c=>c.tag));
  assert.equal(match.cases.length,3);assert.throws(()=>source(h.state),/buchi/);
  for(const c of match.cases){h.select(c.root);const numeric=semanticContext(h.state,compiler).numeric;
    if(c.type==='Number'){assert.ok(numeric.includes(c.param));h.apply({kind:'reference',value:c.param});}
    else {assert.ok(!numeric.includes(c.param));h.apply({kind:'literal',value:'0'});}
  }
  const text=source(h.state),checked=compiler.check(text);assert.equal(checked.ok,true,checked.message);
  for(const target of ['js','php']){const compiled=compiler.compile(text,target,null,false,null,true);assert.equal(compiled.ok,true,compiled.message);}
  h.undo();assert.throws(()=>source(h.state),/buchi/);
});
test('Inline editing replaces the selected expression; no detached textbox in markup',()=>{
  const html=read('../dist/studio/projection-lab.html'),js=read('../dist/studio/projection-lab.js');
  assert.doesNotMatch(html,/id="projection-input"/);
  assert.match(js,/original\.replaceWith\(slot\)/);assert.match(js,/editing\.slot\.replaceWith\(editing\.original\)/);
  assert.match(js,/input\.addEventListener\('input',refresh\)/);
});

test('Visual viewport reveal prioritizes the complete editor, then the input',()=>{
  const viewport={offsetTop:20,height:300};
  const delta=(editor,input)=>revealDelta(editor,input,viewport);
  assert.equal(delta({top:60,bottom:180},{top:60,bottom:104}),0);
  assert.equal(delta({top:240,bottom:370},{top:240,bottom:284}),62);
  assert.equal(delta({top:0,bottom:120},{top:0,bottom:44}),-32);
  assert.equal(delta({top:250,bottom:650},{top:250,bottom:294}),0);
  assert.equal(delta({top:300,bottom:700},{top:300,bottom:344}),36);
  assert.equal(revealDelta({top:450,bottom:560},{top:450,bottom:494},{offsetTop:0,height:300}),272);
});

test('Hole advancement is one reversible transaction and stops at completion',()=>{
  const parsed=compiler.ast(matchSeed);assert.equal(parsed.ok,true,parsed.message);
  const h=history(fromAst(JSON.parse(parsed.output),matchPrefix),mira,compiler);
  h.apply({kind:'match',value:'payment'});
  const roots=getNode(h.state,h.state.defs.at(-1).root).cases.map(c=>c.root);
  assert.equal(h.state.selected,roots[0]);assert.equal(nextHole(h.state),roots[1]);
  assert.equal(nextHole(h.state,roots[0],-1),roots[2]);
  h.apply({kind:'literal',value:'1'},true);assert.equal(h.state.selected,roots[1]);
  h.undo();assert.equal(h.state.selected,roots[0]);assert.equal(getNode(h.state).kind,'Hole');
  h.redo();assert.equal(h.state.selected,roots[1]);
  h.apply({kind:'literal',value:'2'},true);assert.equal(h.state.selected,roots[2]);
  h.apply({kind:'literal',value:'3'},true);assert.equal(h.state.selected,roots[2]);
  assert.equal(nextHole(h.state),undefined);assert.equal(compiler.check(source(h.state)).ok,true);
});

test('Non-restrictive completion supports top-down, bottom-up and checked export',()=>{
  const parsed=compiler.ast(compositionSeed);assert.equal(parsed.ok,true,parsed.message);
  const initial=fromAst(JSON.parse(parsed.output),compositionPrefix,'Integer',compositionHost);
  const h=history(initial,mira,compiler);
  const c=semanticContext(h.state,compiler);
  assert.equal(c.expected,'Integer');assert.equal(c.verified,true,checkSource(initial,compiler,compositionPrefix).message);
  assert.ok(c.functions.some(fn=>fn.name==='text length of:'&&fn.input==='Text'&&fn.output==='Integer'));
  const options=completions(h.state,compiler,'',mira);
  assert.ok(options.find(x=>x.label==='count').rank<options.find(x=>x.label==='name').rank);
  const direct=options.find(x=>x.label==='text length of: name');assert.ok(direct);
  h.apply({kind:'reference',value:'name'});
  assert.equal(checkSource(h.state,compiler).ok,false);
  const adapt=completions(h.state,compiler,'avvolgi',mira).find(x=>x.action.kind==='adapt');assert.ok(adapt);
  h.apply(adapt.action);assert.equal(checkSource(h.state,compiler).ok,true,checkSource(h.state,compiler).message);
  assert.match(source(h.state),/result \(Integer\) = \(text length of: name\)/);
  h.undo();assert.equal(checkSource(h.state,compiler).ok,false);
  h.undo();h.apply(direct.action);assert.equal(checkSource(h.state,compiler).ok,true);
  h.undo();const top=completions(h.state,compiler,'text length of:',mira).find(x=>x.action.kind==='call');assert.ok(top);
  h.apply(top.action);assert.equal(getNode(h.state).kind,'Hole');assert.equal(semanticContext(h.state,compiler).expected,'Text');
  assert.throws(()=>source(h.state),/buchi/);
  h.apply({kind:'reference',value:'name'},true);const text=source(h.state);
  assert.equal(checkSource(h.state,compiler).ok,true,checkSource(h.state,compiler).message);
  for(const target of ['js','php']){const r=compiler.compile(text,target,compositionHost,false,null,true);assert.equal(r.ok,true,r.message);}
  const graph=[{name:'a:',input:'Text',output:'Boolean'},{name:'b:',input:'Boolean',output:'Integer'},{name:'loop:',input:'Boolean',output:'Text'}];
  assert.deepEqual(pathsTo(graph,'Text','Integer').map(p=>p.map(x=>x.name)),[['a:','b:']]);
});


// Keyboard is a pure editing action layer and is shared by the structural and
// native editor surfaces. Existing Projection tests exercise its real hints.
import {createRecorder} from '../dist/studio/keyboard-core.js';
import {analyzeCorpus,summarize,frequencies} from '../dist/studio/keyboard-statistics.js';
import {editText,miraLayout} from '../dist/studio/keyboard-edit.js';
import {keyboardLayout,keyboard_plan__input,keyboard_frequencies__keys,keyboard_totals,keyboard_action_frequencies__keys} from '../dist/studio/keyboard-program.js';
test('Keyboard actions preserve selection and Unicode code points',()=>{
 assert.deepEqual(editText({text:'abc',start:1,end:2},{kind:'insert',text:'>>'}),{text:'a>>c',start:3,end:3});
 assert.deepEqual(editText({text:'a😀b',start:3,end:3},{kind:'backspace'}),{text:'ab',start:1,end:1});
 assert.deepEqual(editText({text:'a😀b',start:1,end:1},{kind:'right'}),{text:'a😀b',start:3,end:3});
 assert.deepEqual(editText({text:'ab',start:0,end:0},{kind:'left'}),{text:'ab',start:0,end:0});
 assert.deepEqual(editText({text:'ab',start:1,end:1},{kind:'enter'},{singleLine:true}),{text:'ab',start:1,end:1});
 assert.equal(miraLayout.id,'mira-v1');
});
test('Keyboard recording is opt-in and excludes raw content',()=>{
 let now=100;const r=createRecorder(()=>now);
 r.record({source:'custom',action:'insert',text:'secret'});
 assert.equal(r.snapshot().events.length,0);
 r.start('test');now+=20;r.record({source:'custom',action:'insert',inserted:1,text:'secret'});
 r.stop();r.record({source:'custom',action:'insert'});
 assert.deepEqual(r.snapshot(),{version:1,layout:'test',events:[{ms:20,source:'custom',action:'insert',inserted:1}]});
 assert.equal(summarize(r.snapshot().events).inserted,1);
 r.clear();assert.equal(r.snapshot().events.length,0);
});
test('Corpus counts code points, separates groups and never crosses file boundaries',()=>{
 const report=analyzeCorpus([{group:'lib',text:'aa😀'},{group:'lib',text:'b'},{group:'docs',text:'aa'}]);
 assert.equal(report.lib.characters,4);assert.equal(report.lib.files,2);
 assert.deepEqual(Object.fromEntries(report.lib.grams[1]),{'aa':1,'a😀':1});
 assert.equal(report.docs.grams[0][0][1],2);
 const built=JSON.parse(read('../dist/studio/keyboard-corpus.json'));
 assert.ok(built.lib.files>0);assert.ok(built.catalog.files>0);
});
test('Keyboard Lab is discoverable, packaged offline and uses existing Projection hints',()=>{
 const sw=read('../dist/studio/sw.js');
 for(const asset of ['keyboard-core.js','keyboard-edit.js','keyboard-statistics.js','keyboard-model.mira','keyboard-program.js','keyboard-view.js','keyboard-lab.js','keyboard-lab.css','keyboard-lab.html','keyboard-corpus.json'])assert.ok(sw.includes("'./"+asset+"'"),asset);
 assert.match(read('../dist/studio/labs.html'),/href="\.\/keyboard-lab.html"/);
 assert.match(read('../dist/studio/keyboard-lab.html'),/inputmode="none"/);
 const projection=read('../dist/studio/projection-lab.js');
 assert.match(projection,/mountKeyboard/);assert.match(projection,/all=completions\(s,compiler/);assert.match(projection,/value:c\.action/);
});

test('Checked keyboard plans and layout have JS/PHP parity',()=>{
 const input={start:1,end:3,previous:0,next:4,added:'>>',length:2,allowed:true};
 const cases=['left','right','backspace','insert','enter','unknown'].flatMap(kind=>[true,false].map(allowed=>({kind,input:{...input,allowed}})));
 const expected={layout:keyboardLayout,plans:cases.map(c=>keyboard_plan__input(c.kind,c.input))};
 const php=read('../dist/keyboard-program.php').replace(/^\s*<\?php\s*/,'').replace(/\?>\s*$/,'');
 const call="\n$p=json_decode(stream_get_contents(STDIN),true); echo json_encode(['layout'=>$keyboardLayout,'plans'=>array_map(fn($c)=>keyboard_plan__input($c['kind'],$c['input']),$p)]);";
 assert.deepEqual(JSON.parse(execFileSync('php',['-r',php+call],{input:JSON.stringify(cases),encoding:'utf8'})),expected);
});

test('Checked keyboard statistics preserve counts, order, empty inputs and JS/PHP parity',()=>{
 const items=['a','😀','a','0','__proto__','😀','a'];
 const keys=[...new Set(items)];
 const events=[{action:'edit.insert',inserted:3,removed:0},{action:'edit.backspace',inserted:0,removed:1},{action:'edit.insert',inserted:1,removed:0}];
 const actions=['edit.insert','edit.backspace','missing'];
 assert.deepEqual(frequencies(items),[{key:'a',count:3},{key:'😀',count:2},{key:'0',count:1},{key:'__proto__',count:1}]);
 assert.deepEqual(summarize(events),{events:3,counts:{'edit.insert':2,'edit.backspace':1},inserted:4,removed:1});
 assert.deepEqual(summarize([]),{events:0,counts:{},inserted:0,removed:0});
 assert.deepEqual(frequencies([]),[]);
 const expected={frequencies:keyboard_frequencies__keys(items,keys),totals:keyboard_totals(events),actions:keyboard_action_frequencies__keys(events,actions)};
 const php=read('../dist/keyboard-program.php').replace(/^\s*<\?php\s*/,'').replace(/\?>\s*$/,'');
 const call="\n$p=json_decode(stream_get_contents(STDIN),true); echo json_encode(['frequencies'=>keyboard_frequencies__keys($p['items'],$p['keys']),'totals'=>keyboard_totals($p['events']),'actions'=>keyboard_action_frequencies__keys($p['events'],$p['actions'])]);";
 assert.deepEqual(JSON.parse(execFileSync('php',['-r',php+call],{input:JSON.stringify({items,keys,events,actions}),encoding:'utf8'})),expected);
});
