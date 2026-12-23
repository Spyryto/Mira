import test from 'node:test';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,rmSync, mkdirSync, readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
function check(source,host){
  const dir=mkdtempSync(join(tmpdir(),'mira-types-'));
  try {
    const input=join(dir,'program.mira');
    writeFileSync(input,source);
    const args=['dist/mira.cjs',input,'--check'];
    if(host){const path=join(dir,'host.json');writeFileSync(path,JSON.stringify(host));args.push('--host',path);}
    const r=spawnSync('node',args,{encoding:'utf8'});
    if(r.status!==0)throw Error(r.stderr);
    return Object.fromEntries(JSON.parse(r.stdout).map(x=>[x.name,x.type]));
  } finally {rmSync(dir,{recursive:true,force:true});}
}
test('types: literals, records, homogeneous lists, conditionals',()=>{
  assert.deepEqual(check('n = 42; s = "hello"; b = true; xs = [1, 2]; r = {name: s, age: n}; result = if (b) then n else 0;'),
    {n:'Integer',s:'Text',b:'Boolean',xs:'[Integer]',r:'{age: Integer, name: Text}',result:'Integer'});
});
test('types: top-level polymorphism and open structural field access',()=>{
  const result=check('identity: x = x; name of: x = x ~ name; a = identity: 42; b = identity: "ok"; c = name of: {name: "Ada", age: 2}; d = name of: {name: 9};');
  assert.equal(result['identity:'],"('a) -> 'a");
  assert.equal(result['name of:'],"({name: 'a | 'b}) -> 'a");
  assert.equal(result.a,'Integer');assert.equal(result.b,'Text');assert.equal(result.c,'Text');assert.equal(result.d,'Integer');
});
test('types: multiple fields on the same structural row and closure capture',()=>{
  const result=check('sum fields: x = x ~ a + x ~ b; r = sum fields: {a: 2, b: 3, extra: true}; make: x = {y | x + y}; f = make: 3; y = 2 >> f;');
  assert.equal(result['sum fields:'],"({a: Number, b: Number | 'a}) -> Number");
  assert.equal(result.r,'Number');assert.equal(result.y,'Number');
});
test('types: sections, collection map and fold, immutable closed update',()=>{
  const result=check('xs = [1, 2]; ys = collect: xs, with: {x | x + 1}; sum = fold: ys, with: {acc, x | acc + x}, from: 0; inc = (_ + 1); n = 2 >> inc; r = update: {a: 1}, with: {a: "x", b: true};');
  assert.equal(result.ys,'[Number]');assert.equal(result.sum,'Number');assert.equal(result.n,'Number');assert.equal(result.r,'{a: Text, b: Boolean}');
});
test('types: invalid programs are rejected, not coerced',()=>{
  for(const [source,pattern] of [
    ['n = 1 + "x";',/expected Number, got Text/],
    ['x = if (1) then 2 else 3;',/expected Boolean, got Integer/],
    ['x = if (true) then 2 else "no";',/expected Integer, got Text/],
    ['xs = [1, "x"];',/expected Integer, got Text/],
    ['f: x = x ~ name; result = f: {age: 2};',/missing record field name/],
    ['xs = select: [1, 2], with: {x | x + 1};',/expected Boolean, got Number/],
    ['x = x;',/recursive value dependency not supported/],
    ['f: x = x >> x;',/infinite type/],
    ['x = 2;\ny = x + "a";',/at 2:7/]
  ])assert.throws(()=>check(source),pattern,source);
  assert.throws(()=>check('log 1;',{callables:['log']}),/host type signature required/);
});

test('types: direct and mutual recursion are inferred before generalization',()=>{
  const result=check('factorial: n = if (n <= 1) then 1 else (n * (factorial: (n - 1))); even: n = if (n <= 0) then true else (odd: (n - 1)); odd: n = if (n <= 0) then false else (even: (n - 1)); x = factorial: 5; y = even: 6;');
  assert.equal(result['factorial:'],'(Number) -> Number');
  assert.equal(result['even:'],'(Number) -> Boolean');
  assert.equal(result['odd:'],'(Number) -> Boolean');
  assert.equal(result.x,'Number');assert.equal(result.y,'Boolean');
  assert.throws(()=>check('bad: x = if (true) then (bad: 1) else (bad: "x");'),/expected Integer, got Text|expected Text, got Integer/);
  assert.throws(()=>check('a = b; b = a;'),/recursive value dependency not supported/);
});
test('types: dependencies respect lexical shadowing and source order',()=>{
  const result=check('a = identity: "hello"; identity: x = x; f: a = a; n = f: 42;');
  assert.equal(result.a,'Text');assert.equal(result.n,'Integer');
  assert.equal(result['f:'],"('a) -> 'a");
});
test('types: structural projections are stable under deterministic field permutations',()=>{
  const pairs=['a: 1','b: 2','extra: true'];
  const orders=[[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]];
  for(const order of orders){
    const record=order.map(i=>pairs[i]).join(', ');
    const result=check('sum fields: r = r ~ a + r ~ b; result = sum fields: {'+record+'};');
    assert.equal(result['sum fields:'],"({a: Number, b: Number | 'a}) -> Number");
    assert.equal(result.result,'Number');
  }
  assert.throws(()=>check('sum fields: r = r ~ a + r ~ b; result = sum fields: {a: 1, extra: true};'),/missing record field b/);
  assert.throws(()=>check('sum fields: r = r ~ a + r ~ b; result = sum fields: {a: 1, b: "x"};'),/expected Number, got Text|expected Text, got Number/);
});

test('types: immutable local identity and projection can be polymorphic',()=>{
  const result=check('result = () >> {| id = {x | x}; get = {x | x ~ name}; {a: (1 >> id), b: ("x" >> id), c: ({name: true, age: 2} >> get), d: ({name: 7} >> get)}};');
  assert.equal(result.result,'{a: Integer, b: Text, c: Boolean, d: Integer}');
});
test('types: local generalization never quantifies captured variables',()=>{
  const result=check('make: x = () >> {| get = {y | x}; {a: (1 >> get), b: ("x" >> get)}}; result = make: true;');
  assert.equal(result['make:'],"('a) -> {a: 'a, b: 'a}");
  assert.equal(result.result,'{a: Boolean, b: Boolean}');
  assert.throws(()=>check('bad: f = () >> {| alias = f; a = 1 >> alias; "x" >> alias};'),/expected Integer, got Text|expected Text, got Integer/);
  assert.throws(()=>check('bad: x = () >> {| get = {y | x}; a = (1 >> get) + 2; if ("x" >> get) then a else 0};'),/expected Boolean, got Number|expected Number, got Boolean/);
});
test('types: computed locals remain monomorphic under the value restriction',()=>{
  assert.throws(()=>check('result = () >> {| id = () >> {| {x | x}}; a = 1 >> id; "x" >> id};'),/expected Integer, got Text|expected Text, got Integer/);
});
test('types: open record updates replace fields without losing the remaining row',()=>{
  const result=check('rename: r = update: r, with: {name: "Ada"}; a = rename: {name: 1, age: 20}; b = rename: {name: true, active: false}; bump: r = update: r, with: {hours: (r ~ hours + 1)}; c = bump: {hours: 2, paid: false};');
  assert.equal(result['rename:'],"({name: 'a | 'b}) -> {name: Text | 'b}");
  assert.equal(result.a,'{age: Integer, name: Text}');
  assert.equal(result.b,'{active: Boolean, name: Text}');
  assert.equal(result['bump:'],"({hours: Number | 'a}) -> {hours: Number | 'a}");
  assert.equal(result.c,'{hours: Number, paid: Boolean}');
  assert.throws(()=>check('rename: r = update: r, with: {name: "Ada"}; a = rename: {age: 20};'),/missing record field name/);
  assert.throws(()=>check('bump: r = update: r, with: {hours: (r ~ hours + 1)}; a = bump: {hours: "x"};'),/expected Number, got Text|expected Text, got Number/);
});
test('types: multi-field open updates retain the untouched fields',()=>{
  const result=check('change: r = update: r, with: {a: "x", b: false}; result = change: {a: 1, b: 2, c: true};');
  assert.equal(result.result,'{a: Text, b: Boolean, c: Boolean}');
  assert.throws(()=>check('change: r = update: r, with: {a: "x", b: false}; result = change: {a: 1, c: true};'),/missing record field b/);
});

test('types: scalar equality is inferred and instantiated independently',()=>{
  const result=check('same: a, as: b = a == b; different: a, from: b = a != b; n = same: 2, as: 2; t = same: "a", as: "b"; b = different: true, from: false;');
  assert.equal(result['same:as:'],"('a, 'a) -> Boolean where 'a: ScalarEq");
  assert.equal(result['different:from:'],"('a, 'a) -> Boolean where 'a: ScalarEq");
  for(const name of ['n','t','b'])assert.equal(result[name],'Boolean');
});
test('types: equality constraints survive local and higher-order instantiation',()=>{
  const result=check('same: a, as: b = a == b; compare: f = {x | f x}; lifted = compare: {x | same: x, as: x}; local = () >> {| eq = {x | x == x}; {number: (1 >> eq), text: ("a" >> eq), flag: (true >> eq)}};');
  assert.equal(result.lifted,"('a) -> Boolean where 'a: ScalarEq");
  assert.equal(result.local,'{flag: Boolean, number: Boolean, text: Boolean}');
  assert.throws(()=>check('same: a, as: b = a == b; compare: f = {x | f x}; lifted = compare: {x | same: x, as: x}; bad = [1] >> lifted;'),/ScalarEq requires/);
  assert.throws(()=>check('bad = () >> {| eq = {x | x == x}; [1] >> eq};'),/ScalarEq requires/);
});
test('types: constrained record fields and captured variables retain their restrictions',()=>{
  const result=check('same field: r, as: s = r ~ value == s ~ value; n = same field: {value: 1, extra: true}, as: {value: 2}; s = same field: {value: "x"}, as: {value: "y"}; capture: x = {y | x == y};');
  assert.equal(result['same field:as:'],"({value: 'a | 'b}, {value: 'a | 'c}) -> Boolean where 'a: ScalarEq");
  assert.equal(result['capture:'],"('a) -> ('a) -> Boolean where 'a: ScalarEq");
  assert.throws(()=>check('same field: r, as: s = r ~ value == s ~ value; bad = same field: {value: [1]}, as: {value: [2]};'),/ScalarEq requires/);
  assert.throws(()=>check('bad: x = () >> {| eq = {y | x == y}; first = 1 >> eq; "a" >> eq};'),/expected Integer, got Text|expected Text, got Integer/);
});
test('types: scalar predicates reject incompatible types regardless of alias direction',()=>{
  for(const source of [
    'same: a, as: b = a == b; x = same: 1, as: "a";',
    'same: a, as: b = a == b; x = same: [1], as: [2];',
    'same: a, as: b = a == b; x = same: {a: 1}, as: {a: 2};',
    'same: a, as: b = a == b; x = same: {x | x}, as: {y | y};',
    'bad: x = () >> {| a = x == x; x ~ name};',
    'bad: x = () >> {| a = x ~ name; x == x};'
  ])assert.throws(()=>check(source),/ScalarEq requires|expected Integer, got Text|expected Text, got Integer/);
});
test('types: scalar constraints resolve through arithmetic and recursive groups',()=>{
  const result=check('positive: x = if (x == x) then (x + 1) else 0; first: x, with: y = if (x == y) then true else (second: y, with: x); second: x, with: y = first: y, with: x; n = first: 1, with: 1;');
  assert.equal(result['positive:'],'(Number) -> Number');
  assert.equal(result['first:with:'],"('a, 'a) -> Boolean where 'a: ScalarEq");
  assert.equal(result['second:with:'],"('a, 'a) -> Boolean where 'a: ScalarEq");
  assert.equal(result.n,'Boolean');
});

test('types: CLI reports expression anchors with machine-readable token ranges',()=>{
  const dir=mkdtempSync(join(tmpdir(),'mira-diagnostics-'));
  try {
    const input=join(dir,'program.mira');
    const cases=[
      ['x = 1;\ny = x + "a";',2,7,8],
      ['x = [1, "a"];',1,9,12],
      ['x = if (1) then 2 else 3;',1,9,10],
      ['x = if (true) then 1 else "a";',1,27,30],
      ['x = {a: 1} ~ missing;',1,14,21],
      ['x = () >> {|\n  a = 2;\n  a + "x"\n};',3,5,6],
      ['f: x = x;\ny = f: (1 + "a");',2,11,12],
      ['f = (_ + "a");',1,8,9],
      ['a = 1 + 2;\nb = 1 + "x";',2,7,8]
    ];
    for(const [source,line,column,endColumn] of cases){
      writeFileSync(input,source);
      const r=spawnSync('node',['dist/mira.cjs',input,'--check-json'],{encoding:'utf8'});
      assert.equal(r.status,1,source+' '+r.stderr);
      const report=JSON.parse(r.stdout);
      assert.equal(report.ok,false);
      const d=report.diagnostics[0];
      assert.equal(d.code,'type_error');
      assert.deepEqual([d.line,d.column,d.endLine,d.endColumn],[line,column,line,endColumn],source);
    }
    writeFileSync(input,'import "bad.mira";\nx = 1;');
    writeFileSync(join(dir,'bad.mira'),'f: x = x + "a";');
    let r=spawnSync('node',['dist/mira.cjs',input,'--check-json'],{encoding:'utf8'});
    assert.equal(r.status,1);
    const imported=JSON.parse(r.stdout).diagnostics[0];
    assert.equal(imported.file,'bad.mira');assert.equal(imported.column,10);
    writeFileSync(input,'x = 1;');
    r=spawnSync('node',['dist/mira.cjs',input,'--check-json'],{encoding:'utf8'});
    assert.equal(r.status,0);
    assert.equal(JSON.parse(r.stdout).types[0].type,'Integer');
    assert.deepEqual(JSON.parse(r.stdout).diagnostics,[]);
  } finally {rmSync(dir,{recursive:true,force:true});}
});

const typedHost={
  values:['rate','lesson'],
  callables:['format','apply callback','zero'],
  selectors:['multiply:by:'],
  types:{
    rate:'Number',lesson:{record:{hours:'Number',name:'Text'}},
    format:{parameters:['Number'],result:'Text'},
    'apply callback':{parameters:[{parameters:['Number'],result:'Number'}],result:'Number'},
    zero:{parameters:[],result:'Number'},
    'multiply:by:':{parameters:['Number','Number'],result:'Number'}
  }
};
test('types: host values, callables, selectors, sections and callbacks reuse normal inference',()=>{
  const result=check('quote: x = multiply: x, by: rate; amount = quote: (lesson ~ hours); label = format amount; triple = (multiply: _, by: 3); n = 2 >> triple; callback = apply callback {x | x + 1}; z = () >> zero;',typedHost);
  assert.equal(result['quote:'],'(Number) -> Number');
  assert.equal(result.amount,'Number');assert.equal(result.label,'Text');
  assert.equal(result.triple,'(Number) -> Number');assert.equal(result.n,'Number');
  assert.equal(result.callback,'Number');assert.equal(result.z,'Number');
});
test('types: typed host errors are rejected at call sites; untyped hosts remain explicit',()=>{
  for(const [source,pattern] of [
    ['x = format "x";',/expected Number, got Text/],
    ['x = multiply: 2, by: "x";',/expected Number, got Text/],
    ['x = apply callback {x | "x"};',/expected Number, got Text/],
    ['x = lesson ~ missing;',/missing record field missing/],
    ['x = zero 1;',/function arity mismatch/],
    ['x = format rate; y = format true;',/expected Number, got Boolean/]
  ])assert.throws(()=>check(source,typedHost),pattern,source);
  assert.throws(()=>check('x = log 1;',{callables:['log']}),/host type signature required/);
  assert.throws(()=>check('x = hidden 1;',{types:{hidden:{parameters:['Number'],result:'Number'}}}),/name is not registered/);
});
test('types: explicitly quantified host signatures instantiate independently',()=>{
  const a={var:'a'},b={var:'b'};
  const host={callables:['log'],selectors:['transform:with:'],types:{
    log:{forall:['a'],parameters:[a],result:a},
    'transform:with:':{forall:['a','b'],parameters:[{list:a},{parameters:[a],result:b}],result:{list:b}}
  }};
  const result=check('n = log 42; s = log "hello"; flag = log true; rec = log {name: "Ada"}; xs = transform: [1, 2], with: {x | "text"};',host);
  assert.equal(result.n,'Integer');assert.equal(result.s,'Text');assert.equal(result.flag,'Boolean');
  assert.equal(result.rec,'{name: Text}');assert.equal(result.xs,'[Text]');
  assert.throws(()=>check('result = (log "text") + 1;',host),/Number/);
  assert.throws(()=>check('result = transform: [1, 2], with: {x | x AND true};',host),/Number|Boolean/);
});
test('types: malformed host manifests are rejected before inference',()=>{
  const invalid=[
    {values:['x'],types:{x:'Dynamic'}},
    {values:['x'],types:{x:{list:'Number',extra:true}}},
    {values:['x'],types:{x:{record:[]}}},
    {values:['x'],types:{x:{parameters:'Number',result:'Text'}}},
    {callables:['x'],types:{x:'Number'}},
    {selectors:['f:with:'],types:{'f:with:':{parameters:['Number'],result:'Number'}}},
    {values:['x'],types:{x:{var:'a'}}},
    {values:['x'],types:{x:{forall:['a'],parameters:[],result:{var:'a'}}}},
    {callables:['x'],types:{x:{forall:['a','a'],parameters:[{var:'a'}],result:'Text'}}},
    {callables:['x'],types:{x:{forall:['a'],parameters:[{var:'b'}],result:'Text'}}},
    {callables:['x'],types:{x:{forall:[],parameters:[],result:'Text'}}},
    {callables:['x'],types:{x:{parameters:[{var:'a'}],result:'Text'}}},
    {types:[]}
  ];
  for(const manifest of invalid)assert.throws(()=>check('x1 = 1;',manifest),/Host type/);
});
test('types: same host contract checks and executes with actual JavaScript and PHP hosts',()=>{
  const source='quote: x = multiply: x, by: rate; result = format (quote: (lesson ~ hours));';
  assert.equal(check(source,typedHost).result,'Text');
  const dir=mkdtempSync(join(tmpdir(),'mira-typed-host-'));
  try{
    const input=join(dir,'program.mira'),manifest=join(dir,'host.json');
    writeFileSync(input,source);writeFileSync(manifest,JSON.stringify(typedHost));
    for(const target of ['js','php']){
      const r=spawnSync('node',['dist/mira.cjs',input,target,'--host',manifest],{encoding:'utf8'});
      assert.equal(r.status,0,r.stderr);
      const program=join(dir,target==='js'?'program.mjs':'program.php');
      const entry=target==='js'?
        'const __miraHost = {rate:30,lesson:{hours:2,name:"Ada"}, "multiply:by:":(x,y)=>x*y, format:x=>String(x)};\n'+r.stdout+'\nconsole.log(result);':
        r.stdout.replace('declare(strict_types=1);','declare(strict_types=1);\n$GLOBALS["__miraHost"] = ["rate"=>30,"lesson"=>["hours"=>2,"name"=>"Ada"],"multiply:by:"=>fn($x,$y)=>$x*$y,"format"=>fn($x)=>(string)$x];')+'\necho $result, "\\n";';
      writeFileSync(program,entry);
      const executed=spawnSync(target==='js'?'node':'php',[program],{encoding:'utf8'});
      assert.equal(executed.status,0,executed.stderr);assert.equal(executed.stdout.trim(),'60');
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('types: structured schemas preserve variables, constraints and open rows',()=>{
  const dir=mkdtempSync(join(tmpdir(),'mira-schema-'));
  try{
    const input=join(dir,'program.mira');
    const source='same: a, as: b = a == b; name of: r = r ~ name; a = {z: true, a: [1]};';
    writeFileSync(input,source);
    const read=()=>JSON.parse(spawnSync('node',['dist/mira.cjs',input,'--check'],{encoding:'utf8'}).stdout);
    const report=read();
    assert.deepEqual(read(),report);
    const v=(id,scalarEq=false,row=false,lacks=[])=>({kind:'Variable',id,scalarEq,row,lacks});
    assert.deepEqual(report[0].schema,{kind:'Function',parameters:[v(0,true),v(0,true)],result:{kind:'Boolean'}});
    assert.deepEqual(report[1].schema,{kind:'Function',parameters:[{kind:'Record',fields:[{name:'name',type:v(0)}],tail:v(1,false,true,['name'])}],result:v(0)});
    assert.deepEqual(report[2].schema,{kind:'Record',fields:[{name:'a',type:{kind:'List',item:{kind:'Integer'}}},{name:'z',type:{kind:'Boolean'}}],tail:null});
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('types: optional annotations constrain parameters, values and results before generalization',()=>{
  const source='rate (Number) = 30; quote: p ({hours: Number, student: Text}) -> {total: Number, student: Text} = {total: (p ~ hours * rate), student: (p ~ student)}; result = quote: {student: "Ada", hours: 2}; same: a (Number), as: b = a == b; empty ([Text]) = [];';
  const result=check(source);
  assert.equal(result.rate,'Number');
  assert.equal(result['quote:'],'({hours: Number, student: Text}) -> {student: Text, total: Number}');
  assert.equal(result.result,'{student: Text, total: Number}');
  assert.equal(result['same:as:'],'(Number, Number) -> Boolean');
  assert.equal(result.empty,'[Text]');
});
test('types: annotations remain structural, exact and checked in recursive groups',()=>{
  const result=check('even: n (Number) -> Boolean = if (n <= 0) then true else (odd: (n - 1)); odd: n = if (n <= 0) then false else (even: (n - 1)); x = even: 2;');
  assert.equal(result['odd:'],'(Number) -> Boolean');
  for(const [source,pattern] of [
    ['x (Text) = 1;',/expected Text, got Integer/],
    ['f: x (Text) = x + 1;',/expected Number, got Text/],
    ['f: x (Number) -> Boolean = x + 1;',/expected Boolean, got Number/],
    ['f: r ({name: Text}) = r ~ age;',/missing record field age/],
    ['f: r ({name: Text}) = r ~ name; a = f: {name: "Ada", age: 1};',/missing record field age/],
    ['even: n (Number) -> Boolean = odd: n; odd: n = 1;',/expected Boolean, got Integer/],
    ['xs ([Text]) = [1];',/expected Text, got Integer/],
    ['x (Dynamic) = 1;',/Unknown annotation type Dynamic/],
    ['f: x ({a: Number, a: Text}) = x;',/Duplicate type field a/],
    ['f: x (Number, y: Text) = x;',/Unexpected token in type annotation/]
  ])assert.throws(()=>check(source),pattern,source);
});
test('types: annotations erase identically for JS and PHP emission',()=>{
  const dir=mkdtempSync(join(tmpdir(),'mira-annotations-'));
  try{
    const input=join(dir,'program.mira');
    const annotated='rate (Number) = 30; quote: p ({hours: Number}) -> Number = p ~ hours * rate; result = quote: {hours: 2};';
    assert.equal(check(annotated).result,'Number');
    const bare='rate = 30; quote: p = p ~ hours * rate; result = quote: {hours: 2};';
    for(const target of ['js','php']){
      const compile=source=>{writeFileSync(input,source);const r=spawnSync('node',['dist/mira.cjs',input,target],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);return r.stdout;};
      const output=compile(annotated);
      assert.equal(output,compile(bare));
      const file=join(dir,target==='js'?'program.mjs':'program.php');
      writeFileSync(file,output+(target==='js'?'\nconsole.log(result);':'\necho $result;'));
      const r=spawnSync(target==='js'?'node':'php',[file],{encoding:'utf8'});
      assert.equal(r.status,0,r.stderr);assert.equal(r.stdout.trim(),'60');
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('types: shared postfix annotations support multiword names and nested data types',()=>{
  const result=check('first rate (Number) = 30; multiply: first number (Number), by: second number (Number) -> Number = first number * second number; lesson list ([{student name: Text, hours: Number}]) = [{student name: "Ada", hours: 2}]; r = multiply: first rate, by: 2;');
  assert.equal(result['first rate'],'Number');
  assert.equal(result['multiply:by:'],'(Number, Number) -> Number');
  assert.equal(result['lesson list'],'[{hours: Number, student name: Text}]');
  assert.equal(result.r,'Number');
});
test('types: obsolete and malformed annotations are rejected, not interpreted as names',()=>{
  for(const [source,pattern] of [
    ['f: (x: Number) = x;',/Expected name before type annotation/],
    ['x -> Number = 1;',/Use name \(Type\) for a value annotation/],
    ['f: x () = x;',/Expected a type annotation/],
    ['x (Number) (Text) = 1;',/Unexpected token in type annotation/],
    ['x (Number) extra = 1;',/Expected closing \)/],
    ['(Number) = 1;',/Expected name before type annotation/]
  ])assert.throws(()=>check(source),pattern,source);
});

test('types: postfix annotations on block parameters and immutable locals',()=>{
  const result=check('f = {first number (Number), second number | first number * second number}; names = () >> {| students ([Text]) = []; students}; nested = {x (Number) | {y (Number) | x + y}}; r = collect: [{hours: 2}], with: {lesson ({hours: Number}) | fee (Number) = lesson ~ hours * 30; fee};');
  assert.equal(result.f,'(Number, Number) -> Number');
  assert.equal(result.names,'[Text]');
  assert.equal(result.nested,'(Number) -> (Number) -> Number');
  assert.equal(result.r,'[Number]');
  const mixed=check('f = {x (Number), y | {n: x, value: y}};');
  assert.equal(mixed.f,"(Number, 'a) -> {n: Number, value: 'a}");
});
test('types: local annotations check initializers, preserve scope and reject invalid syntax',()=>{
  for(const [source,pattern] of [
    ['f = {x (Text) | x + 1};',/expected Number, got Text/],
    ['f = {x (Number) | x}; r = "a" >> f;',/expected Number, got Text/],
    ['r = () >> {| values ([Text]) = [1]; values};',/expected Text, got Integer/],
    ['r = () >> {| first = later; later (Number) = 1; first};',/used before its declaration/],
    ['f = {x (Number) | x (Text) = "a"; x};',/Duplicate or shadowed local name/],
    ['f = {x (Number), x (Text) | x};',/Duplicate or conflicting block parameter/],
    ['f = {x (Dynamic) | x};',/Unknown annotation type Dynamic/],
    ['r = () >> {| x () = 1; x};',/Expected a type annotation/],
    ['r = () >> {| x (Number) = 1;};',/end with a value expression/]
  ])assert.throws(()=>check(source),pattern,source);
  assert.equal(check('f = {x | x}; r = () >> {| f (1 + 2)};').r,'Integer');
  assert.equal(check('r = () >> {| id = {x | x}; {a: (1 >> id), b: ("a" >> id)}};').r,'{a: Integer, b: Text}');
});
test('types: typed blocks and locals erase identically in JS and PHP',()=>{
  const dir=mkdtempSync(join(tmpdir(),'mira-local-annotations-'));
  try{
    const input=join(dir,'program.mira');
    const typed='result = 2 >> {hours (Number) | rate (Number) = 30; hours * rate};';
    const bare='result = 2 >> {hours | rate = 30; hours * rate};';
    assert.equal(check(typed).result,'Number');
    for(const target of ['js','php']){
      const compile=source=>{writeFileSync(input,source);const r=spawnSync('node',['dist/mira.cjs',input,target],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);return r.stdout;};
      const output=compile(typed);assert.equal(output,compile(bare));
      const file=join(dir,target==='js'?'program.mjs':'program.php');
      writeFileSync(file,output+(target==='js'?'\nconsole.log(result);':'\necho $result;'));
      const r=spawnSync(target==='js'?'node':'php',[file],{encoding:'utf8'});
      assert.equal(r.status,0,r.stderr);assert.equal(r.stdout.trim(),'60');
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('types: distinct nominal identities and transitive parent compatibility',()=>{
  const source='Identifier :: Number; Student Id :: Identifier; Request Id :: Identifier; student (Student Id) = 42; request (Request Id) = 7; id of: x (Identifier) -> Identifier = x; number of: x (Number) = x + 1; s = id of: student; n = number of: student; read student: x (Student Id) = x; r = read student: student;';
  const result=check(source);
  assert.equal(result.student,'Student Id');assert.equal(result.request,'Request Id');
  assert.equal(result.s,'Identifier');assert.equal(result.n,'Number');assert.equal(result.r,'Student Id');
  for(const extra of ['bad = read student: request;','bad = read student: 42;','bad (Student Id) = request;','bad = student == request;'])
    assert.throws(()=>check(source+extra),/expected/,extra);
});
test('types: named record families support projection and closed structural consumers',()=>{
  const result=check('Pixels :: Number; Size :: {width: Pixels, height: Pixels}; Window Size :: Size; Image Size :: Size; w (Pixels) = 12; h (Pixels) = 10; window size (Window Size) = {width: w, height: h}; image size (Image Size) = {width: w, height: h}; area of: size (Size) = size ~ width * size ~ height; a = area of: window size; b = area of: image size; width of: size = size ~ width; c = width of: window size;');
  assert.equal(result['window size'],'Window Size');assert.equal(result['image size'],'Image Size');
  assert.equal(result['area of:'],'(Size) -> Number');
  assert.equal(result.a,'Number');assert.equal(result.b,'Number');assert.equal(result.c,'Pixels');
});
test('types: nominal declarations are available in locals and blocks, including multiword names',()=>{
  const result=check('Student Id :: Number; f = {id (Student Id) | id}; result = () >> {| id (Student Id) = 42; id >> f};');
  assert.equal(result.f,'(Student Id) -> Student Id');assert.equal(result.result,'Student Id');
  for(const [source,pattern] of [
    ['A :: A;',/Unknown annotation type A/],
    ['A :: Number; A :: Text;',/Duplicate or reserved type A/],
    ['Number :: Text;',/Duplicate or reserved type Number/],
    ['A :: Number; x (A) = "a";',/expected Number, got Text/],
    ['A :: Number; B :: A; a (A) = 1; f: x (B) = x; r = f: a;',/expected B/]
  ])assert.throws(()=>check(source),pattern,source);
});
test('types: nominal declarations erase identically in JS and PHP',()=>{
  const dir=mkdtempSync(join(tmpdir(),'mira-nominal-'));
  try{
    const input=join(dir,'program.mira');
    const typed='Student Id :: Number; id (Student Id) = 42; f: x (Student Id) -> Number = x + 1; result = f: id;';
    const bare='id = 42; f: x = x + 1; result = f: id;';
    assert.equal(check(typed).result,'Number');
    for(const target of ['js','php']){
      const compile=source=>{writeFileSync(input,source);const r=spawnSync('node',['dist/mira.cjs',input,target],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);return r.stdout;};
      const output=compile(typed);assert.equal(output,compile(bare));
      const file=join(dir,target==='js'?'program.mjs':'program.php');
      writeFileSync(file,output+(target==='js'?'\nconsole.log(result);':'\necho $result;'));
      const r=spawnSync(target==='js'?'node':'php',[file],{encoding:'utf8'});
      assert.equal(r.status,0,r.stderr);assert.equal(r.stdout.trim(),'43');
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('types: explicit structural projection accepts unrelated nominal records and additional fields',()=>{
  const source='Pixels :: Number; Size :: {width: Pixels, height: Pixels}; Window Size :: Size; Window :: {width: Pixels, height: Pixels, title: Text}; w (Pixels) = 12; h (Pixels) = 10; window (Window) = {width: w, height: h, title: "Mira"}; small (Window Size) = {width: w, height: h}; area of: size (~ Size) = size ~ width * size ~ height; a = area of: window; b = area of: small; c = area of: {width: w, height: h, visible: true};';
  const result=check(source);
  assert.equal(result['area of:'],'(~ Size) -> Number');
  for(const key of ['a','b','c'])assert.equal(result[key],'Number');
  assert.equal(check(source+'view (~ Window Size) = window; d = area of: view;').d,'Number');
  for(const [extra,pattern] of [
    ['bad = area of: {width: w};',/missing record field height/],
    ['bad = area of: {width: 12, height: h};',/expected Pixels/],
    ['bad = area of: 1;',/structural projection requires a record/],
    ['bad: s (~ Size) = s ~ title;',/missing record field title/],
    ['nominal: s (Size) = s; bad = nominal: window;',/expected Size/],
    ['view (~ Size) = window; bad (Size) = view;',/expected/]
  ])assert.throws(()=>check(source+extra),pattern,extra);
});
test('types: structural projection preserves nested nominal identities and field compatibility direction',()=>{
  const source='Student Id :: Number; Request Id :: Number; Special Student Id :: Student Id; Student :: {id: Student Id, name: Text}; Request :: {id: Request Id, name: Text}; sid (Special Student Id) = 1; rid (Request Id) = 2; request (Request) = {id: rid, name: "a"}; read student: s (~ Student) = s ~ id; a = read student: {id: sid, name: "a", active: true};';
  assert.equal(check(source).a,'Student Id');
  assert.throws(()=>check(source+'bad = read student: request;'),/expected Student Id/);
  assert.throws(()=>check(source+'bad = read student: {id: 1, name: "a"};'),/expected Student Id/);
});
test('types: projected annotations work in local bindings, blocks and return types without exposing extra fields',()=>{
  const source='Size :: {width: Number}; f = {s (~ Size) | s ~ width}; view of: s (~ Size) -> ~ Size = s; result = () >> {| v (~ Size) = {width: 12, title: "a"}; v >> f};';
  const result=check(source);
  assert.equal(result.f,'(~ Size) -> Number');assert.equal(result['view of:'],'(~ Size) -> ~ Size');assert.equal(result.result,'Number');
  assert.throws(()=>check(source+'projected view = view of: {width: 1, title: "a"}; bad = projected view ~ title;'),/missing record field title/);
  for(const [src,pattern] of [
    ['x (~ Number) = 1;',/requires a named record type/],
    ['A :: Number; x (~ A) = 1;',/requires a named record type/],
    ['A :: {width: Number}; B :: ~ A;',/projection is an annotation/],
    ['A :: {width: Number}; x ([~ A]) = [];',/Expected a type annotation/]
  ])assert.throws(()=>check(src),pattern,src);
});
test('types: structural views erase identically and retain extra runtime fields',()=>{
  const dir=mkdtempSync(join(tmpdir(),'mira-structural-'));
  try{
    const input=join(dir,'program.mira');
    const typed='Size :: {width: Number}; view of: s (~ Size) -> ~ Size = s; result = view of: {width: 12, title: "Mira"};';
    const bare='view of: s = s; result = view of: {width: 12, title: "Mira"};';
    assert.equal(check(typed).result,'~ Size');
    for(const target of ['js','php']){
      const compile=source=>{writeFileSync(input,source);const r=spawnSync('node',['dist/mira.cjs',input,target],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);return r.stdout;};
      const output=compile(typed);assert.equal(output,compile(bare));
      const file=join(dir,target==='js'?'program.mjs':'program.php');
      writeFileSync(file,output+(target==='js'?'\nconsole.log(result.title);':'\necho $result["title"];'));
      const r=spawnSync(target==='js'?'node':'php',[file],{encoding:'utf8'});
      assert.equal(r.status,0,r.stderr);assert.equal(r.stdout.trim(),'Mira');
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('types: numeric refinement literals, composed bounds and distinct identities',()=>{
  const source='Percentage :: Number where _ >= 0 AND _ <= 100; Small Percentage :: Percentage where _ <= 10; p (Percentage) = 80; small (Small Percentage) = 10; copy (Percentage) = small; read: x (Percentage) = x; result = read: small;';
  const result=check(source);
  assert.equal(result.p,'Percentage');assert.equal(result.small,'Small Percentage');
  assert.equal(result.copy,'Percentage');assert.equal(result.result,'Percentage');
  assert.equal(check(source+'local = () >> {| v (Percentage) = 42; v};').local,'Percentage');
  for(const [extra,pattern] of [
    ['bad (Percentage) = 120;',/refinement violated/],
    ['bad (Small Percentage) = 11;',/refinement violated/],
    ['bad (Small Percentage) = p;',/refinement not statically proven/],
    ['bad = read: 80;',/expected Percentage/],
    ['bad (Percentage) = 100 + 10;',/refinement violated/],
    ['Sibling :: Number where _ >= 0 AND _ <= 100; sibling (Sibling) = 10; bad (Percentage) = sibling;',/expected Percentage/]
  ])assert.throws(()=>check(source+extra),pattern,extra);
});
test('types: anonymous numeric refinements accept only proven input and reject invalid declarations',()=>{
  const source='Percentage :: Number where _ >= 0 AND _ <= 100; p (Percentage) = 20; read: x (Number where _ >= 0) = x + 1; result = read: p; value (Number where _ > 1 AND _ < 5) = 3;';
  const result=check(source);assert.equal(result.result,'Number');
  assert.equal(result.value,'Number where _ > 1 AND _ < 5');
  for(const [src,pattern] of [
    ['Bad :: Number where _ > 10 AND _ <= 10;',/Empty numeric refinement/],
    ['Positive :: Number where _ > 0; Bad :: Positive where _ <= 0;',/Empty numeric refinement/],
    ['Bad :: Text where _ > 0;',/Expected == in type annotation/],
    ['Bad :: Number where _ > 0 && _ < 10;',/Unexpected token/],
    ['Bad :: Number where _ > 0 AND;',/Expected _/],
    ['p (Number where _ > 0) = 0;',/refinement violated/],
    ['read: x (Number where _ > 0) = x; bad = read: 0;',/refinement not statically proven/],
    ['p (Number where _ > 0) = 1; q (Number where _ >= 1) = p;',/refinement not statically proven/]
  ])assert.throws(()=>check(src),pattern,src);
});
test('types: word operators support boolean conjunction with comparison precedence and short circuit',()=>{
  assert.deepEqual(check('a = 1 < 2 AND 3 <= 4; both: x, and: y = x AND y; b = both: true, and: false;'),{a:'Boolean','both:and:':'(Boolean, Boolean) -> Boolean',b:'Boolean'});
  assert.throws(()=>check('x = 1 AND true;'),/expected Boolean, got Integer/);
  const dir=mkdtempSync(join(tmpdir(),'mira-logic-'));
  try{
    const input=join(dir,'program.mira');
    const source='Percentage :: Number where _ >= 0 AND _ <= 100; p (Percentage) = 42; result = p > 0 AND p <= 100; lazy = false AND ({a: true} ~ missing);';
    for(const target of ['js','php']){
      writeFileSync(input,source);
      const r=spawnSync('node',['dist/mira.cjs',input,target],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);
      assert.ok(r.stdout.includes('&&'));
      const file=join(dir,target==='js'?'program.mjs':'program.php');
      writeFileSync(file,r.stdout+(target==='js'?'\nconsole.log(JSON.stringify([result,lazy]));':'\necho json_encode([$result,$lazy]);'));
      const executed=spawnSync(target==='js'?'node':'php',[file],{encoding:'utf8'});
      assert.equal(executed.status,0,executed.stderr);assert.deepEqual(JSON.parse(executed.stdout),[true,false]);
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('types: logical precedence, NOT, and operators as first-class functions',()=>{
  const src='a = NOT 1 < 2 OR true AND false; b = true OR false AND false; sum = fold: [1, 2, 3], with: (+), from: 0; invert = (NOT); c = false >> invert; both = (AND); d = fold: [true, false], with: (OR), from: false; plus = (+);';
  const types=check(src);
  assert.equal(types.a,'Boolean');assert.equal(types.b,'Boolean');
  assert.equal(types.sum,'Number');assert.equal(types.invert,'(Boolean) -> Boolean');
  assert.equal(types.c,'Boolean');assert.equal(types.both,'(Boolean, Boolean) -> Boolean');
  assert.equal(types.d,'Boolean');assert.equal(types.plus,'(Number, Number) -> Number');
  assert.throws(()=>check('bad = NOT 1;'),/expected Boolean/);
  assert.throws(()=>check('bad = false OR 1;'),/expected Boolean/);
  assert.throws(()=>check('AND = 1;'),/identifier/);
  const dir=mkdtempSync(join(tmpdir(),'mira-operators-'));
  try{
    const input=join(dir,'program.mira');
    writeFileSync(input,src+' lazy = true OR ({a: false} ~ missing);');
    for(const target of ['js','php']){
      const r=spawnSync('node',['dist/mira.cjs',input,target],{encoding:'utf8'});
      assert.equal(r.status,0,r.stderr);
      const file=join(dir,target==='js'?'program.mjs':'program.php');
      writeFileSync(file,r.stdout+(target==='js'?'\nconsole.log(JSON.stringify([a,b,sum,c,d,lazy]));':'\necho json_encode([$a,$b,$sum,$c,$d,$lazy]);'));
      const executed=spawnSync(target==='js'?'node':'php',[file],{encoding:'utf8'});
      assert.equal(executed.status,0,executed.stderr);
      assert.deepEqual(JSON.parse(executed.stdout),[false,true,6,true,true,true]);
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});
test('types: refinements accept decimal bounds and reject out-of-range decimal literals',()=>{
  assert.equal(check('Ratio :: Number where _ >= 0.25 AND _ <= 0.75; r (Ratio) = 0.5;').r,'Ratio');
  assert.throws(()=>check('Ratio :: Number where _ >= 0.25 AND _ <= 0.75; r (Ratio) = 0.8;'),/refinement violated/);
});

test('types: static interval proofs for bounded arithmetic and typed function results',()=>{
  const source='Percentage :: Number where _ >= 0 AND _ <= 100; half of: p (Percentage) -> Percentage = p / 2; complement of: p (Percentage) -> Percentage = 100 - p; average of: a (Percentage), and: b (Percentage) -> Percentage = (a + b) / 2; volume (Percentage) = 50 + 10; result = half of: volume; nested (Percentage) = (2 * 15) + 0.5; local = () >> {| p (Percentage) = 60 + 20; p};';
  const result=check(source);
  assert.equal(result['half of:'],'(Percentage) -> Percentage');
  assert.equal(result['complement of:'],'(Percentage) -> Percentage');
  assert.equal(result['average of:and:'],'(Percentage, Percentage) -> Percentage');
  for(const name of ['volume','result','nested','local'])assert.equal(result[name],'Percentage');
  for(const [extra,pattern] of [
    ['bad (Percentage) = 50 * 3;',/refinement violated/],
    ['bad (Percentage) = 10 - 20;',/refinement violated/],
    ['bad: p (Percentage) -> Percentage = p * 2;',/refinement not statically proven/],
    ['bad: p (Percentage) -> Percentage = 1 / p;',/refinement not statically proven/],
    ['bad: p (Number) -> Percentage = p / 2;',/refinement not statically proven/],
    ['bad (Percentage) = 9007199254740991 + 1;',/refinement violated/],
    ['bad (Percentage) = 150 % 200;',/refinement violated/],
    ['bad: p (Number where _ > 0 AND _ <= 100) -> Number where _ > 0 = p / 2;',/refinement not statically proven/]
  ])assert.throws(()=>check(source+extra),pattern,extra);
});
test('types: proven arithmetic emits exactly the ordinary JS/PHP and runs at interval boundaries',()=>{
  const dir=mkdtempSync(join(tmpdir(),'mira-range-proof-'));
  try{
    const input=join(dir,'program.mira');
    const typed='Percentage :: Number where _ >= 0 AND _ <= 100; half of: p (Percentage) -> Percentage = p / 2; low (Percentage) = 0; high (Percentage) = 100; a = half of: low; b = half of: high; result = [a, b];';
    const bare='half of: p = p / 2; low = 0; high = 100; a = half of: low; b = half of: high; result = [a, b];';
    assert.equal(check(typed).result,'[Percentage]');
    for(const target of ['js','php']){
      const compile=source=>{writeFileSync(input,source);const r=spawnSync('node',['dist/mira.cjs',input,target],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);return r.stdout;};
      const output=compile(typed);assert.equal(output,compile(bare));
      const file=join(dir,target==='js'?'program.mjs':'program.php');
      writeFileSync(file,output+(target==='js'?'\nconsole.log(JSON.stringify(result));':'\necho json_encode($result);'));
      const r=spawnSync(target==='js'?'node':'php',[file],{encoding:'utf8'});
      assert.equal(r.status,0,r.stderr);assert.deepEqual(JSON.parse(r.stdout),[0,50]);
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('types: Integer construction, nominal refinements and portable arithmetic',()=>{
  const src='Request Id :: Integer where _ > 0; Retry Count :: Integer where _ >= 0 AND _ <= 3; Timeout :: Integer where _ >= 100 AND _ <= 60000; Request :: {id: Request Id, timeout: Timeout, retries: Retry Count}; id (Request Id) = 7; timeout (Timeout) = 1000; retry (Retry Count) = 1; request (Request) = {id: id, timeout: timeout, retries: retry}; n (Integer) = 2 * 3; quotient (Integer) = 8 / 2; next retry: r (Retry Count) -> Integer = r + 1; consume: x (Number) = x; result = consume: n;';
  const t=check(src);
  assert.equal(t.id,'Request Id');assert.equal(t.timeout,'Timeout');assert.equal(t.retry,'Retry Count');assert.equal(t.request,'Request');assert.equal(t.n,'Integer');assert.equal(t.quotient,'Integer');assert.equal(t['next retry:'],'(Retry Count) -> Integer');assert.equal(t.result,'Number');
  assert.equal(check(src+'copy (Integer) = id;').copy,'Integer');
  assert.equal(check(src+'r (Integer) = 3.0;').r,'Integer');
  for(const [extra,pattern] of [
    ['bad (Integer) = 3.5;',/Integer violated/],
    ['bad (Integer) = 9 / 2;',/Integer violated/],
    ['bad (Integer) = 9007199254740992;',/Integer overflow/],
    ['bad: x (Integer) -> Integer = x + 1;',/Integer not statically proven/],
    ['bad: x (Number) -> Integer = x;',/Integer not statically proven/],
    ['bad (Request Id) = 0;',/refinement violated/],
    ['bad (Retry Count) = 4;',/refinement violated/],
    ['bad (Timeout) = 1000.5;',/Integer violated/],
    ['Other Id :: Integer; other (Other Id) = 7; bad (Request Id) = other;',/expected Request Id/],
    ['Empty :: Integer where _ > 0 AND _ < 1;',/Empty numeric refinement/],
    ['Empty :: Integer where _ == 2.5;',/Empty numeric refinement/],
    ['Integer :: Number;',/Duplicate or reserved type/]
  ])assert.throws(()=>check(src+extra),pattern,extra);
});
test('types: discrete Integer intervals tighten open and fractional bounds',()=>{
  const src='Small :: Integer where _ > 0 AND _ < 4; Larger :: Integer where _ > 0.5 AND _ < 4.5; one (Small) = 1; up: p (Small) -> Integer where _ >= 2 AND _ <= 4 = p + 1; down: q (Larger) -> Integer where _ >= 0 AND _ <= 3 = q - 1; result = up: one;';
  const t=check(src);
  assert.equal(t.result,'Integer where _ >= 2 AND _ <= 4');
  assert.throws(()=>check(src+'bad (Small) = 4;'),/refinement violated/);
  assert.throws(()=>check(src+'Empty :: Small where _ > 3;',),/Empty numeric refinement/);
});
test('types: proven Integer operations erase without overhead on JS/PHP',()=>{
  const dir=mkdtempSync(join(tmpdir(),'mira-integer-'));
  try{
    const input=join(dir,'program.mira');
    const typed='Retry Count :: Integer where _ >= 0 AND _ <= 3; increment retry: r (Retry Count) -> Integer = r + 1; retry (Retry Count) = 3; result = increment retry: retry;';
    const bare='increment retry: r = r + 1; retry = 3; result = increment retry: retry;';
    assert.equal(check(typed).result,'Integer');
    for(const target of ['js','php']){
      const compile=src=>{writeFileSync(input,src);const r=spawnSync('node',['dist/mira.cjs',input,target],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);return r.stdout;};
      const output=compile(typed);assert.equal(output,compile(bare));
      const file=join(dir,target==='js'?'program.mjs':'program.php');
      writeFileSync(file,output+(target==='js'?'\nconsole.log(result);':'\necho $result;'));
      const r=spawnSync(target==='js'?'node':'php',[file],{encoding:'utf8'});
      assert.equal(r.status,0,r.stderr);assert.equal(r.stdout.trim(),'4');
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('types: numeric narrowing proves conditional results without changing their ordinary type',()=>{
  const src='Percentage :: Number where _ >= 0 AND _ <= 100; Wide :: Number where _ >= 0 AND _ <= 200; normalize percentage: x (Number) -> Percentage = if (x >= 0 AND x <= 100) then x else 0; reversed bounds: x (Number) -> Percentage = if (0 <= x AND 100 >= x) then x else 0; cap percentage: x (Wide) -> Percentage = if (x > 100) then 100 else (x + 0); outside range: x (Wide) -> Percentage = if (x < 0 OR x > 100) then 0 else (x + 0); inverted condition: x (Wide) -> Percentage = if (NOT x > 100) then (x + 0) else 100; nested bounds: x (Number) -> Percentage = if (x >= 0) then (if (x <= 100) then x else 0) else 0; Count :: Integer where _ >= 0 AND _ <= 10; Small :: Integer where _ >= 0 AND _ <= 3; cap count: x (Count) -> Small = if (x > 3) then 3 else (x + 0);';
  const t=check(src);
  for(const name of ['normalize percentage:','reversed bounds:','nested bounds:'])assert.equal(t[name],'(Number) -> Percentage');
  for(const name of ['cap percentage:','outside range:','inverted condition:'])assert.equal(t[name],'(Wide) -> Percentage');
  assert.equal(t['cap count:'],'(Count) -> Small');
});
test('types: narrowing remains lexical and conservative for incomplete or disjunctive facts',()=>{
  const prefix='Percentage :: Number where _ >= 0 AND _ <= 100; ';
  for(const program of [
    'bad: x (Number) -> Percentage = if (x >= 0 AND x <= 100) then x else x;',
    'bad: x (Number) -> Percentage = if (x >= 0 OR x <= 100) then x else 0;',
    'bad: x (Number) -> Percentage = if (x >= 0 AND x <= 100) then (x + 1) else 0;',
    'bad: x (Number) -> Number where _ >= 0 = if (x < 0) then 0 else x;',
    'bad: x (Number) -> Number where _ >= 0 = if (x >= 0) then x else 0;',
    'bad: x (Number) -> Percentage = if (x >= 0 AND x <= 100) then (150 >> {x (Number) | v (Percentage) = x; 0}) else 0;'
  ])assert.throws(()=>check(prefix+program),/refinement not statically proven/,program);
});
test('types: branch proofs erase, and native conditional behavior is identical on JS/PHP',()=>{
  const dir=mkdtempSync(join(tmpdir(),'mira-narrowing-'));
  try{
    const input=join(dir,'program.mira');
    const typed='Percentage :: Number where _ >= 0 AND _ <= 100; normalize percentage: x (Number) -> Percentage = if (x >= 0 AND x <= 100) then x else 0; a = normalize percentage: 42; b = normalize percentage: 101; c = normalize percentage: 100; result = [a, b, c];';
    const bare='normalize percentage: x = if (x >= 0 AND x <= 100) then x else 0; a = normalize percentage: 42; b = normalize percentage: 101; c = normalize percentage: 100; result = [a, b, c];';
    assert.equal(check(typed).result,'[Percentage]');
    for(const target of ['js','php']){
      const compile=src=>{writeFileSync(input,src);const r=spawnSync('node',['dist/mira.cjs',input,target],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);return r.stdout;};
      const output=compile(typed);assert.equal(output,compile(bare));
      const file=join(dir,target==='js'?'program.mjs':'program.php');
      writeFileSync(file,output+(target==='js'?'\nconsole.log(JSON.stringify(result));':'\necho json_encode($result);'));
      const r=spawnSync(target==='js'?'node':'php',[file],{encoding:'utf8'});
      assert.equal(r.status,0,r.stderr);assert.deepEqual(JSON.parse(r.stdout),[42,0,100]);
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('types: numeric obligations distinguish certain overflow, fractional values and unknown proofs',()=>{
  for(const src of [
    'bad (Integer) = 9007199254740991 + 1;',
    'bad (Integer) = (0 - 9007199254740991) - 1;',
    'bad (Integer) = 9007199254740991 * 2;',
    'Top :: Integer where _ >= 9007199254740990; bad: x (Top) -> Integer = x + 2;'
  ])assert.throws(()=>check(src),/Integer overflow/,src);
  for(const src of [
    'bad (Integer) = 0.5;',
    'bad (Integer) = 3 / 2;',
    'Fraction :: Number where _ > 0 AND _ < 1; bad: x (Fraction) -> Integer = x;'
  ])assert.throws(()=>check(src),/Integer violated/,src);
  for(const src of [
    'increment: x (Integer) -> Integer = x + 1;',
    'bad: x (Number) -> Integer = x;',
    'bad (Integer) = (9007199254740991 + 1) - 1;',
    'bad (Integer) = 1 / 0;'
  ])assert.throws(()=>check(src),/Integer not statically proven/,src);
  assert.equal(check('good (Integer) = 9007199254740990 + 1;').good,'Integer');
  assert.equal(check('n = 9007199254740991 + 1;').n,'Number');
  const bounded='Safe :: Integer where _ >= 0 AND _ <= 10; cap increment: x (Safe) -> Integer = if (x < 10) then (x + 1) else 10;';
  assert.equal(check(bounded)['cap increment:'],'(Safe) -> Integer');
  assert.throws(()=>check('Low :: Number where _ >= 0 AND _ <= 1; High :: Low where _ > 1;'),/Empty numeric refinement/);
  assert.throws(()=>check('Low :: Number where _ >= 0 AND _ <= 1; f: x (Number where _ >= 2 AND _ <= 3) = x; low (Low) = 0; bad = f: low;'),/refinement violated/);
});

test('types: checked compilation emits only unresolved numerical guards and rejects certain violations',()=>{
  const dir=mkdtempSync(join(tmpdir(),'mira-checked-'));
  try{
    const input=join(dir,'program.mira');
    const compile=(src,target,checked=true)=>{
      writeFileSync(input,src);
      return spawnSync('node',['dist/mira.cjs',input,target,...(checked?['--checked']:[])],{encoding:'utf8'});
    };
    const proven='Percentage :: Number where _ >= 0 AND _ <= 100; half of: p (Percentage) -> Percentage = p / 2; p (Percentage) = 42; result = half of: p;';
    const guarded='Percentage :: Number where _ >= 0 AND _ <= 100; Retry Count :: Integer where _ >= 0 AND _ <= 3; bounded value: x (Number) -> Percentage = x; retry value: x (Number) -> Retry Count = x; increment checked: x (Integer) -> Integer = x + 1; local checked: x (Number) -> Percentage = () >> {| p (Percentage) = x; p};';
    for(const target of ['js','php']){
      const p=compile(proven,target);
      assert.equal(p.status,0,p.stderr);
      assert.equal(p.stdout,compile(proven,target,false).stdout);
      assert.ok(!p.stdout.includes('__miraNumericValue'));
      const g=compile(guarded,target);
      assert.equal(g.status,0,g.stderr);
      assert.match(g.stdout,/__miraNumericValue/);
      assert.ok(!compile(guarded,target,false).stdout.includes('__miraNumericValue'));
      const file=join(dir,target==='js'?'program.mjs':'program.php');
      const execute=(js,php)=>{
        writeFileSync(file,g.stdout+'\n'+(target==='js'?js:php));
        return spawnSync(target==='js'?'node':'php',[file],{encoding:'utf8'});
      };
      const ok=execute('console.log(JSON.stringify([bounded_value(42),retry_value(3),increment_checked(9007199254740990),local_checked(5)]));','echo json_encode([bounded_value(42),retry_value(3),increment_checked(9007199254740990),local_checked(5)]);');
      assert.equal(ok.status,0,ok.stderr);
      assert.deepEqual(JSON.parse(ok.stdout),[42,3,9007199254740991,5]);
      for(const [js,php] of [
        ['bounded_value(101);','bounded_value(101);'],
        ['bounded_value(NaN);','bounded_value(NAN);'],
        ['bounded_value(Infinity);','bounded_value(INF);'],
        ['bounded_value("42");','bounded_value("42");'],
        ['retry_value(2.5);','retry_value(2.5);'],
        ['retry_value(4);','retry_value(4);'],
        ['increment_checked(9007199254740991);','increment_checked(9007199254740991);'],
        ['local_checked(-1);','local_checked(-1);']
      ]){
        const bad=execute(js,php);
        assert.notEqual(bad.status,0,js);assert.match(bad.stderr,/Mira (Integer constraint|numeric refinement) violated/);
      }
      for(const src of [
        'x (Integer) = 9007199254740991 + 1;',
        'x (Integer) = 3 / 2;',
        'x (Integer) = (9007199254740991 + 2) - 2;',
        'x (Integer) = 1 / 0;',
        'bad: x (Integer) -> Integer = x / 2;',
        'f: x (Integer) = x; bad = f: 3.0;'
      ])assert.notEqual(compile(src,target).status,0,src);
    }
    assert.throws(()=>check(guarded),/refinement not statically proven/);
  }finally{rmSync(dir,{recursive:true,force:true});}
});
test('types: checked refinement evaluates a host expression once',()=>{
  const dir=mkdtempSync(join(tmpdir(),'mira-checked-host-'));
  try{
    const input=join(dir,'program.mira'),host=join(dir,'host.json');
    writeFileSync(input,'Percentage :: Number where _ >= 0 AND _ <= 100; probe once: x (Number) -> Percentage = probe x;');
    writeFileSync(host,JSON.stringify({callables:['probe'],types:{probe:{parameters:['Number'],result:'Number'}}}));
    for(const target of ['js','php']){
      const r=spawnSync('node',['dist/mira.cjs',input,target,'--checked','--host',host],{encoding:'utf8'});
      assert.equal(r.status,0,r.stderr);
      const file=join(dir,target==='js'?'program.mjs':'program.php');
      writeFileSync(file,r.stdout+(target==='js'?'\nlet calls=0; const __miraHost={probe:x=>{calls++;return x;}}; console.log(JSON.stringify([probe_once(42),calls]));':'\n$calls=0; $GLOBALS["__miraHost"]=["probe"=>function($x) use (&$calls){$calls++;return $x;}]; echo json_encode([probe_once(42),$calls]);'));
      const executed=spawnSync(target==='js'?'node':'php',[file],{encoding:'utf8'});
      assert.equal(executed.status,0,executed.stderr);
      assert.deepEqual(JSON.parse(executed.stdout),[42,1]);
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('types: fallible validation gives the success handler the nominal type',()=>{
  const src='Percentage :: Number where _ >= 0 AND _ <= 100; display percent: p (Percentage) = p + 0; read percent: x = validate: (x), as: (Percentage), then: {p | display percent: p}, else: {error | 0}; result = read percent: 120;';
  const t=check(src);
  assert.equal(t['read percent:'],"('a) -> Number");assert.equal(t.result,'Number');
  assert.equal(check(src+'message = validate: ("oops"), as: (Percentage), then: {p | "valid"}, else: {error | error};').message,'Text');
  for(const [extra,pattern] of [
    ['bad = validate: (42), as: (Percentage), then: {p | p + 0}, else: {error | error};',/expected Number, got Text/],
    ['bad = validate: (42), as: (Text), then: {p | 1}, else: {error | 0};',/requires a numeric type/],
    ['bad = validate: (42), as: (Percentage), then: {| 1}, else: {error | 0};',/unary handler/],
    ['Other :: Number; o (Other) = 42; bad = validate: (o), as: (Percentage), then: {p | 1}, else: {error | 0};',/unrelated nominal types/],
    ['validate: x = x;',/Reserved validation selector/]
  ])assert.throws(()=>check(src+extra),pattern,extra);
});
test('types: fallible numeric validation runs only the selected handler on JS and PHP',()=>{
  const dir=mkdtempSync(join(tmpdir(),'mira-validation-'));
  try{
    const input=join(dir,'program.mira'),host=join(dir,'host.json');
    const src='Percentage :: Number where _ >= 0 AND _ <= 100; Retry Count :: Integer where _ >= 0 AND _ <= 3; show percent: p (Percentage) = p + 0; validate percent: x = validate: (probe x), as: (Percentage), then: {p | on valid (show percent: p)}, else: {error | on invalid error}; validate retry: x = validate: (x), as: (Retry Count), then: {r | "valid"}, else: {error | error};';
    writeFileSync(input,src);
    writeFileSync(host,JSON.stringify({callables:['probe','on valid','on invalid'],types:{probe:{parameters:['Number'],result:'Number'},'on valid':{parameters:['Number'],result:'Text'},'on invalid':{parameters:['Text'],result:'Text'}}}));
    for(const target of ['js','php']){
      const r=spawnSync('node',['dist/mira.cjs',input,target,'--checked','--host',host],{encoding:'utf8'});
      assert.equal(r.status,0,r.stderr);
      const file=join(dir,target==='js'?'program.mjs':'program.php');
      const js='let probes=0,yes=0,no=0; const __miraHost={probe:x=>{probes++;return x;}, "on valid":x=>{yes++;return "ok";}, "on invalid":x=>{no++;return x;}}; console.log(JSON.stringify([validate_percent(42),validate_percent(120),validate_percent(NaN),validate_retry(3),validate_retry(2.5),validate_retry("3"),probes,yes,no]));';
      const php='$probes=0;$yes=0;$no=0;$GLOBALS["__miraHost"]=["probe"=>function($x) use (&$probes){$probes++;return $x;}, "on valid"=>function($x) use (&$yes){$yes++;return "ok";}, "on invalid"=>function($x) use (&$no){$no++;return $x;}]; echo json_encode([validate_percent(42),validate_percent(120),validate_percent(NAN),validate_retry(3),validate_retry(2.5),validate_retry("3"),$probes,$yes,$no]);';
      writeFileSync(file,r.stdout+'\n'+(target==='js'?js:php));
      const run=spawnSync(target==='js'?'node':'php',[file],{encoding:'utf8'});
      assert.equal(run.status,0,run.stderr);
      assert.deepEqual(JSON.parse(run.stdout),['ok','Invalid numeric value','Invalid numeric value','valid','Invalid Integer value','Invalid Integer value',3,1,2]);
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('types: closed nominal sums synthesize typed constructors',()=>{
  const src='Session :: {user: Text}; Connection :: Disconnected | Connecting | Connected (Session) | Failed (Text); session (Session) = {user: "Ada"}; initial = Disconnected; active connection = Connected: session; failure = Failed: "timeout"; states = [initial, active connection, failure]; identity connection: c (Connection) -> Connection = c; result = identity connection: active connection;';
  const t=check(src);
  assert.equal(t.Disconnected,'Connection');
  assert.equal(t['Connected:'],'(Session) -> Connection');
  assert.equal(t['Failed:'],'(Text) -> Connection');
  assert.equal(t.states,'[Connection]');
  assert.equal(t.result,'Connection');
  assert.equal(check('Only :: | Single; value = Single;').value,'Only');
  assert.equal(check('Tree :: Leaf (Tree) | Empty; value = Leaf: Empty;').value,'Tree');
  for(const [extra,pattern] of [
    ['bad = Connected: "wrong";',/expected Session/],
    ['bad (Connection) = {tag: "Connected", value: session};',/expected Connection/],
    ['Other :: Unrelated | Unknown; bad (Connection) = Unrelated;',/expected Connection/],
    ['bad = active connection ~ tag;',/expected Connection, got \{tag:/],
    ['Duplicate :: Same | Same;',/Duplicate sum alternative/],
    ['Empty :: A |;',/Empty sum alternative/],
    ['Lower :: a | B;',/uppercase/],
    ['Duplicate Value :: Disconnected | Something;',/Duplicate or conflicting value/],
    ['Connected: x = x;',/Duplicate or conflicting selector/],
    ['Tree :: Leaf (Missing Tree) | Empty;',/Unknown annotation type Missing Tree/]
  ])assert.throws(()=>check(src+extra),pattern,extra);
});
test('types: native tagged sum representations agree on JS and PHP',()=>{
  const dir=mkdtempSync(join(tmpdir(),'mira-sum-'));
  try{
    const input=join(dir,'program.mira');
    const src='Session :: {user: Text}; Connection :: Disconnected | Connected (Session) | Failed (Text); session (Session) = {user: "Ada"}; active connection = Connected: session; failure = Failed: "timeout"; result = [Disconnected, active connection, failure];';
    writeFileSync(input,src);
    for(const target of ['js','php']){
      const r=spawnSync('node',['dist/mira.cjs',input,target,'--checked'],{encoding:'utf8'});
      assert.equal(r.status,0,r.stderr);
      const file=join(dir,target==='js'?'program.mjs':'program.php');
      writeFileSync(file,r.stdout+(target==='js'?'\nconsole.log(JSON.stringify(result));':'\necho json_encode($result);'));
      const executed=spawnSync(target==='js'?'node':'php',[file],{encoding:'utf8'});
      assert.equal(executed.status,0,executed.stderr);
      assert.deepEqual(JSON.parse(executed.stdout),[{tag:'Disconnected'},{tag:'Connected',value:{user:'Ada'}},{tag:'Failed',value:'timeout'}]);
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('types: exhaustive contextual match types payloads and preserves user selectors',()=>{
  const src='Session :: {user: Text}; Connection :: Disconnected | Connecting | Connected (Session) | Failed (Text); session (Session) = {user: "Ada"}; connection = Connected: session; describe connection: c (Connection) = match: c {disconnected: {| "offline"}, connecting: {| "waiting"}, connected: {s | s ~ user}, failed: {error | error}}; match: x = x; match: x, with: y = y; process = {handlers | handlers}; ordinary = match: 42; ordinary with = match: connection, with: 7; ordinary record = match: (process {connected: {| 1}, disconnected: {| 0}}); result = describe connection: connection; direct = match: (Connected: session) {disconnected: {| 0}, connecting: {| 1}, connected: {s | 2}, failed: {e | 3}};';
  const t=check(src);
  assert.equal(t['describe connection:'],'(Connection) -> Text');assert.equal(t.result,'Text');
  assert.equal(t.ordinary,'Integer');assert.equal(t['ordinary with'],'Integer');assert.equal(t.direct,'Integer');
  assert.equal(t['ordinary record'],'{connected: () -> Integer, disconnected: () -> Integer}');
  for(const [extra,pattern] of [
    ['bad = match: connection {disconnected: {| 0}};',/Non-exhaustive match/],
    ['bad = match: connection {disconnected: {| 0}, disconnected: {| 1}};',/Duplicate match alternative/],
    ['bad = match: connection {missing: {| 0}};',/Unknown match alternative/],
    ['bad = match: connection {disconnected: {| 0}, connecting: {| 1}, connected: {| 2}, failed: {e | 3}};',/Wrong match handler arity/],
    ['bad = match: connection {disconnected: {| 0}, connecting: {| 1}, connected: {s | 2}, failed: {e | e}};',/expected Integer, got Text/],
    ['bad = match: 42 {disconnected: {| 0}};',/requires a known sum type/],
    ['bad = match: connection {disconnected: {| 0}, connecting: {| 1}, connected: {s (Text) | 2}, failed: {e | 3}};',/Match handler parameters are typed/]
  ])assert.throws(()=>check(src+extra),pattern,extra);
});
test('types: match dispatch evaluates the scrutinee once and only the selected body',()=>{
  const dir=mkdtempSync(join(tmpdir(),'mira-match-'));
  try{
    const input=join(dir,'program.mira'),host=join(dir,'host.json');
    const src='Connection :: Disconnected | Connected (Text) | Failed (Text); get connection: value (Text) = Connected: (probe value); describe connection: c (Connection) = match: c {disconnected: {| on branch "offline"}, connected: {s | on branch s}, failed: {e | on branch e}}; run match: name (Text) = match: (get connection: name) {disconnected: {| on branch "offline"}, connected: {s | on branch s}, failed: {e | on branch e}}; capture match: c (Connection), prefix: p (Text) = match: c {disconnected: {| p}, connected: {s | p}, failed: {e | p}};';
    writeFileSync(input,src);
    writeFileSync(host,JSON.stringify({callables:['probe','on branch'],types:{probe:{parameters:['Text'],result:'Text'},'on branch':{parameters:['Text'],result:'Text'}}}));
    for(const target of ['js','php']){
      const r=spawnSync('node',['dist/mira.cjs',input,target,'--checked','--host',host],{encoding:'utf8'});
      assert.equal(r.status,0,r.stderr);
      const file=join(dir,target==='js'?'program.mjs':'program.php');
      const js='let probes=0; const branches=[]; const __miraHost={probe:x=>{probes++;return x;}, "on branch":x=>{branches.push(x);return x;}}; console.log(JSON.stringify([run_match("Ada"),describe_connection(Disconnected),describe_connection(Failed("timeout")),capture_match__prefix(Disconnected,"captured"),probes,branches]));';
      const php='$probes=0;$branches=[];$GLOBALS["__miraHost"]=["probe"=>function($x) use (&$probes){$probes++;return $x;}, "on branch"=>function($x) use (&$branches){$branches[]=$x;return $x;}]; echo json_encode([run_match("Ada"),describe_connection($Disconnected),describe_connection(Failed("timeout")),capture_match__prefix($Disconnected,"captured"),$probes,$branches]);';
      writeFileSync(file,r.stdout+'\n'+(target==='js'?js:php));
      const executed=spawnSync(target==='js'?'node':'php',[file],{encoding:'utf8'});
      assert.equal(executed.status,0,executed.stderr);
      assert.deepEqual(JSON.parse(executed.stdout),['Ada','offline','timeout','captured',1,['Ada','offline','timeout']]);
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('types: ordinary match selectors coexist with the special form in JS and PHP',()=>{
  const dir=mkdtempSync(join(tmpdir(),'mira-match-selectors-'));
  try{
    const input=join(dir,'program.mira');
    writeFileSync(input,'State :: Idle | Running (Number); match: x = x; match: x, with: y = y; process = {handlers | handlers}; ordinary = match: 42; ordinary with = match: 1, with: 7; ordinary record = match: (process {idle: {| 1}}); selected = match: (Running: 2) {idle: {| 0}, running: {n | n}}; result = [ordinary, ordinary with, selected];');
    for(const target of ['js','php']){
      const compiled=spawnSync('node',['dist/mira.cjs',input,target,'--checked'],{encoding:'utf8'});
      assert.equal(compiled.status,0,compiled.stderr);
      const file=join(dir,target==='js'?'program.mjs':'program.php');
      writeFileSync(file,compiled.stdout+(target==='js'?'\nconsole.log(JSON.stringify(result));':'\necho json_encode($result);'));
      const executed=spawnSync(target==='js'?'node':'php',[file],{encoding:'utf8'});
      assert.equal(executed.status,0,executed.stderr);
      assert.deepEqual(JSON.parse(executed.stdout),[42,7,2]);
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('types: parametric nominal sums instantiate independently and infer constructor arguments',()=>{
  const src='Result (T, E) :: Ok (T) | Err (E); Option (T) :: Some (T) | None; Envelope (T) :: Wrapped (Option (T)) | Missing; Percentage :: Number where _ >= 0 AND _ <= 100; p (Percentage) = 42; a (Result (Number, Text)) = Ok: 42; b (Result (Text, Number)) = Ok: "Ada"; failure (Result (Number, Text)) = Err: "timeout"; values = [a, failure]; some number = Some: 7; some text = Some: "Mira"; none text (Option (Text)) = None; none number (Option (Number)) = None; percent (Option (Percentage)) = Some: p; wrapped (Envelope (Number)) = Wrapped: (Some: 3); inferred = Ok: 1; read result: r (Result (Number, Text)) -> Number = match: r {ok: {n | n}, err: {e | 0}}; result = read result: a;';
  const t=check(src);
  assert.equal(t['Ok:'],"('a) -> Result ('a, 'b)");
  assert.equal(t['Err:'],"('a) -> Result ('b, 'a)");
  assert.equal(t.None,"Option ('a)");
  assert.equal(t.a,'Result (Number, Text)');
  assert.equal(t.b,'Result (Text, Number)');
  assert.equal(t.values,'[Result (Number, Text)]');
  assert.equal(t['some number'],'Option (Integer)');
  assert.equal(t['some text'],'Option (Text)');
  assert.equal(t['none text'],'Option (Text)');
  assert.equal(t['none number'],'Option (Number)');
  assert.equal(t.percent,'Option (Percentage)');
  assert.equal(t.wrapped,'Envelope (Number)');
  assert.equal(t.inferred,"Result (Integer, 'a)");
  assert.equal(t.result,'Number');
  for(const [extra,pattern] of [
    ['bad (Result (Number, Text)) = Ok: "wrong";',/expected Number, got Text/],
    ['bad = [a,b];',/expected Number, got Text|expected Text, got Number/],
    ['bad (Result) = Ok: 42;',/requires 2 type arguments/],
    ['bad (Result (Number)) = Ok: 42;',/Expected ,/],
    ['bad (Option (Number, Text)) = None;',/Expected \)/],
    ['bad (T) = 42;',/Unknown annotation type T/],
    ['Duplicate (T, T) :: One (T) | Other;',/Invalid or duplicate type parameter/],
    ['Box (T) :: T;',/require a record or list base/],
    ['bad = match: a {ok: {n | n}, err: {e | e}};',/expected Number, got Text/],
    ['Wrong :: Wrong One | Wrong Two; bad (Result (Number, Text)) = Wrong One;',/expected Result/]
  ])assert.throws(()=>check(src+extra),pattern,extra);
  const pair='Pair (T) :: Both ({left: T, right: T}) | Neither; good = Both: {left: 1, right: 2};';
  assert.equal(check(pair).good,'Pair (Integer)');
  assert.throws(()=>check(pair+'bad = Both: {left: 1, right: "x"};'),/expected Integer, got Text|expected Text, got Integer/);
});
test('types: generic sums preserve native representation and typed match on both targets',()=>{
  const dir=mkdtempSync(join(tmpdir(),'mira-parametric-sum-'));
  try{
    const input=join(dir,'program.mira');
    const src='Result (Success Type, Failure Type) :: Ok (Success Type) | Err (Failure Type); Option (element type) :: Some (element type) | None; a (Result (Number, Text)) = Ok: 42; b (Result (Number, Text)) = Err: "bad"; empty (Option (Number)) = None; present (Option (Number)) = Some: 7; read result: r (Result (Number, Text)) = match: r {ok: {n | n}, err: {e | 0}}; read option: o (Option (Number)) = match: o {some: {n | n}, none: {| 0}}; result = [(read result: a), (read result: b), (read option: empty), (read option: present)];';
    writeFileSync(input,src);
    for(const target of ['js','php']){
      const r=spawnSync('node',['dist/mira.cjs',input,target,'--checked'],{encoding:'utf8'});
      assert.equal(r.status,0,r.stderr);
      const file=join(dir,target==='js'?'program.mjs':'program.php');
      writeFileSync(file,r.stdout+(target==='js'?'\nconsole.log(JSON.stringify([a,b,empty,present,result]));':'\necho json_encode([$a,$b,$empty,$present,$result]);'));
      const executed=spawnSync(target==='js'?'node':'php',[file],{encoding:'utf8'});
      assert.equal(executed.status,0,executed.stderr);
      assert.deepEqual(JSON.parse(executed.stdout),[{tag:'Ok',value:42},{tag:'Err',value:'bad'},{tag:'None'},{tag:'Some',value:7},[42,0,0,7]]);
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('types: discursive type parameters use ordinary names and declaration-local slots',()=>{
  const src='Result (Success Type, failure type) :: Ok (Success Type) | Err (failure type); Option (element type) :: Some (element type) | None; Envelope (element type) :: Wrapped (Option (element type)) | Missing; Pair (item type) :: Both ({left: item type, right: item type}) | Neither; a (Result (Number, Text)) = Ok: 42; b (Result (Number, Text)) = Err: "bad"; wrapped = Wrapped: (Some: 3); pair = Both: {left: 1, right: 2}; result = match: a {ok: {n | n}, err: {e | 0}};';
  const t=check(src);
  assert.equal(t.a,'Result (Number, Text)');
  assert.equal(t.b,'Result (Number, Text)');
  assert.equal(t.wrapped,'Envelope (Integer)');
  assert.equal(t.pair,'Pair (Integer)');
  assert.equal(t.result,'Number');
  for(const [extra,pattern] of [
    ['Duplicate (item type, item type) :: One (item type) | Other;',/Invalid or duplicate type parameter/],
    ['Invalid (item where type) :: One (Number) | Other;',/Invalid or duplicate type parameter/],
    ['Invalid (Result) :: One (Number) | Other;',/Invalid or duplicate type parameter/],
    ['Invalid (item type,) :: One (Number) | Other;',/Empty final selector segment/],
    ['bad (item type) = 1;',/Unknown annotation type item type/],
    ['bad (Result (Number, Text)) = Err: 1;',/expected Text, got Integer/]
  ])assert.throws(()=>check(src+extra),pattern,extra);
});

test('types: host name hygiene keeps Error constructors and native guards independent',()=>{
  const dir=mkdtempSync(join(tmpdir(),'mira-host-names-'));
  try{
    const input=join(dir,'program.mira');
    const src='Result (T, E) :: Ok (T) | Error (E); failure (Result (Number, Text)) = Error: "timeout"; Array = 7; Object = {n: 9}; __miraEsc_Array = 4; count: x (Number) = x + 1; array map: x (Number) = x * 2; result = [(match: failure {ok: {n | n}, error: {e | 0}}), Array, Object ~ n, __miraEsc_Array, (count: 2), (array map: 3)];';
    const checked=src+' mapped = collect: [1, 2], with: {Array | Array + 1};';
    writeFileSync(input,checked);
    for(const target of ['js','php']){
      const compiled=spawnSync('node',['dist/mira.cjs',input,target,'--checked'],{encoding:'utf8'});
      assert.equal(compiled.status,0,compiled.stderr);
      const file=join(dir,target==='js'?'program.mjs':'program.php');
      const suffix=target==='js'
        ? '\nconsole.log(JSON.stringify([result,mapped]));'
        : '\necho json_encode([$result,$mapped]);';
      writeFileSync(file,compiled.stdout+suffix);
      const run=spawnSync(target==='js'?'node':'php',[file],{encoding:'utf8'});
      assert.equal(run.status,0,run.stderr);
      assert.deepEqual(JSON.parse(run.stdout),[[0,7,9,4,3,6],[2,3]]);
      // An unchecked missing field must still raise the native exception.
      writeFileSync(input,'Result (T, E) :: Ok (T) | Error (E); failure = Error: "timeout"; Object = {n: 9}; bad = Object ~ missing;');
      const bad=spawnSync('node',['dist/mira.cjs',input,target],{encoding:'utf8'});
      assert.equal(bad.status,0,bad.stderr);
      writeFileSync(file,bad.stdout);
      const failed=spawnSync(target==='js'?'node':'php',[file],{encoding:'utf8'});
      assert.notEqual(failed.status,0);
      assert.match(failed.stderr,/Missing record field: missing/);
      writeFileSync(input,checked);
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('types: explicitly generic functions are universally checked and independently instantiated',()=>{
  const src='Option (Element Type) :: Some (Element Type) | None; identity (Value Type): x (Value Type) -> Value Type = x; singleton (element type): value (element type) -> [element type] = [value]; choose (Item Type): option (Option (Item Type)), fallback: value (Item Type) -> Item Type = match: option {some: {x | x}, none: {| value}}; pair (Left Type, Right Type): x (Left Type), with: y (Right Type) -> {left: Left Type, right: Right Type} = {left: x, right: y}; a = identity: 42; b = identity: "Ada"; c = singleton: "Mira"; d = choose: (Some: 7), fallback: 0; e = choose: None, fallback: "empty"; f = pair: 1, with: "x";';
  const t=check(src);
  assert.equal(t['identity:'],"('a) -> 'a");
  assert.equal(t.a,'Integer');
  assert.equal(t.b,'Text');
  assert.equal(t.c,'[Text]');
  assert.equal(t.d,'Integer');
  assert.equal(t.e,'Text');
  for(const [extra,pattern] of [
    ['bad (T): x (T) -> T = 1;',/Cannot specialize explicit type parameter/],
    ['bad (T): x (T) -> Number = x + 1;',/Cannot specialize explicit type parameter/],
    ['bad (T): x (T) -> Boolean = x == x;',/does not guarantee scalar equality/],
    ['bad (T, U): x (T) -> U = x;',/Cannot specialize explicit type parameter/],
    ['bad (T): x (T) -> Number = x ~ field;',/Cannot specialize explicit type parameter/],
    ['bad (T): x -> T = x;',/require all parameter and result annotations/],
    ['bad (T): x (T) = x;',/require all parameter and result annotations/],
    ['bad (T, T): x (T) -> T = x;',/Invalid or duplicate type parameter/],
    ['bad (Value Type) = 1;',/Unknown annotation type Value Type/],
    ['bad (T): x (T) -> T = bad: x;',/Recursive explicitly generic/],
    ['bad = choose: (Some: 1), fallback: "wrong";',/expected Integer, got Text|expected Text, got Integer/]
  ]) assert.throws(()=>check(src+extra),pattern,extra);
});
test('types: explicit generic function signatures are erased on JS and PHP',()=>{
  const dir=mkdtempSync(join(tmpdir(),'mira-generic-functions-'));
  try{
    const input=join(dir,'program.mira');
    const source='identity (Value Type): x (Value Type) -> Value Type = x; a = identity: 42; b = identity: "Ada"; result = {a: a, b: b};';
    const plain='identity: x = x; a = identity: 42; b = identity: "Ada"; result = {a: a, b: b};';
    for(const target of ['js','php']){
      writeFileSync(input,source);
      const r=spawnSync('node',['dist/mira.cjs',input,target,'--checked'],{encoding:'utf8'});
      assert.equal(r.status,0,r.stderr);
      writeFileSync(input,plain);
      const baseline=spawnSync('node',['dist/mira.cjs',input,target,'--checked'],{encoding:'utf8'});
      assert.equal(baseline.status,0,baseline.stderr);
      assert.equal(r.stdout,baseline.stdout);
      const file=join(dir,target==='js'?'program.mjs':'program.php');
      writeFileSync(file,r.stdout+(target==='js'?'\nconsole.log(JSON.stringify(result));':'\necho json_encode($result);'));
      const run=spawnSync(target==='js'?'node':'php',[file],{encoding:'utf8'});
      assert.equal(run.status,0,run.stderr);
      assert.deepEqual(JSON.parse(run.stdout),{a:42,b:'Ada'});
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('types: validation results retain the requested nominal identity',()=>{
  const src='Result (Value Type, Failure Type) :: Ok (Value Type) | Err (Failure Type); Percentage :: Number where _ >= 0 AND _ <= 100; display percent: p (Percentage) = p + 0; read percent: x = validate: (x), as: (Percentage); a = read percent: 42; b = read percent: "bad"; result = match: a {ok: {p | display percent: p}, err: {e | 0}};';
  const t=check(src);
  assert.equal(t.a,'Result (Percentage, Text)');
  assert.equal(t.b,'Result (Percentage, Text)');
  assert.equal(t.result,'Number');
  for(const [extra,pattern] of [
    ['bad = validate: (42), as: (Text);',/requires a numeric type/],
    ['Other :: Number; o (Other) = 42; bad = validate: (o), as: (Percentage);',/unrelated nominal types/],
    ['bad (Result (Number, Text)) = a;',/expected Number, got Percentage|expected Percentage, got Number/],
    ['bad = match: a {ok: {p | p}};',/Non-exhaustive match/]
  ]) assert.throws(()=>check(src+extra),pattern,extra);
  for(const template of ['', 'Result (T, E) :: Ok (E) | Err (T);','Result (T, E) :: Ok (T) | Err (E) | Pending;','Result :: Ok (Number) | Err (Text);'])
    assert.throws(()=>check(template+' bad = validate: (42), as: (Number);'),/Short validation requires Result/);
  assert.equal(check('result = validate: (42), as: (Number), then: {n | n}, else: {e | 0};').result,'Number');
});
test('types: first-class validation results evaluate the input once on JS and PHP',()=>{
  const dir=mkdtempSync(join(tmpdir(),'mira-validation-result-'));
  try{
    const input=join(dir,'program.mira'),host=join(dir,'host.json');
    const src='Result (T, E) :: Ok (T) | Err (E); Percentage :: Number where _ >= 0 AND _ <= 100; Retry Count :: Integer where _ >= 0 AND _ <= 3; read percent: x = validate: (probe x), as: (Percentage); read retry: x = validate: (x), as: (Retry Count); read closure: x = () >> {| validate: (x), as: (Percentage)}; result = read percent: 42;';
    writeFileSync(input,src);
    writeFileSync(host,JSON.stringify({callables:['probe'],types:{probe:{parameters:['Number'],result:'Number'}}}));
    for(const target of ['js','php']){
      const r=spawnSync('node',['dist/mira.cjs',input,target,'--checked','--host',host],{encoding:'utf8'});
      assert.equal(r.status,0,r.stderr);
      const file=join(dir,target==='js'?'program.mjs':'program.php');
      const setup=target==='js'?'let calls=0; const __miraHost={probe:x=>{calls++;return x;}};':'$calls=0; $GLOBALS["__miraHost"]=["probe"=>function($x) use (&$calls){$calls++;return $x;}];';
      const suffix=target==='js'?'\nconsole.log(JSON.stringify([result,read_percent(120),read_percent(NaN),read_retry(3),read_retry(2.5),read_retry("3"),read_closure(7),calls]));':'\necho json_encode([$result,read_percent(120),read_percent(NAN),read_retry(3),read_retry(2.5),read_retry("3"),read_closure(7),$calls]);';
      writeFileSync(file,(target==='js'?setup+'\n'+r.stdout:r.stdout.replace('declare(strict_types=1);','declare(strict_types=1);\n'+setup))+suffix);
      const run=spawnSync(target==='js'?'node':'php',[file],{encoding:'utf8'});
      assert.equal(run.status,0,run.stderr);
      assert.deepEqual(JSON.parse(run.stdout),[{tag:'Ok',value:42},{tag:'Err',value:'Invalid numeric value'},{tag:'Err',value:'Invalid numeric value'},{tag:'Ok',value:3},{tag:'Err',value:'Invalid Integer value'},{tag:'Err',value:'Invalid Integer value'},{tag:'Ok',value:7},3]);
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('types: parametric nominal records and lists preserve their identity and arguments',()=>{
  const src='Pair (First Type, Second Type) :: {first: First Type, second: Second Type}; Bag (Element Type) :: [Element Type]; Envelope (T) :: {pair: Pair (T, Text), items: Bag (T)}; make pair (A, B): x (A), with: y (B) -> Pair (A, B) = {first: x, second: y}; first of (T, U): p (Pair (T, U)) -> T = p ~ first; a (Pair (Number, Text)) = make pair: 42, with: "Ada"; b = make pair: "Mira", with: true; c (Bag (Number)) = [1, 2]; wrapped (Envelope (Number)) = {pair: a, items: c}; result = first of: a; other = first of: b;';
  const t=check(src);
  assert.equal(t.a,'Pair (Number, Text)');
  assert.equal(t.b,'Pair (Text, Boolean)');
  assert.equal(t.c,'Bag (Number)');
  assert.equal(t.wrapped,'Envelope (Number)');
  assert.equal(t.result,'Number');
  assert.equal(t.other,'Text');
  for(const [extra,pattern] of [
    ['bad (Pair (Text, Number)) = a;',/expected Text, got Number/],
    ['bad (Pair (Number, Text)) = {first: "wrong", second: "x"};',/expected Number, got Text/],
    ['bad (Pair) = a;',/requires 2 type arguments/],
    ['bad (Pair (Number)) = a;',/Expected , in type annotation/],
    ['bad (Bag (Text)) = c;',/expected Text, got Number/],
    ['Sibling (T, U) :: {first: T, second: U}; bad (Sibling (Number, Text)) = a;',/expected Sibling/],
    ['bad = first of: {first: 1, second: "x"};',/expected Pair/],
    ['bad (T) = 1;',/Unknown annotation type T/],
    ['Loop (T) :: {next: Loop (T)};',/Unknown annotation type Loop/]
  ]) assert.throws(()=>check(src+extra),pattern,extra);
});
test('types: nominal parametric data erase to ordinary records and lists on both targets',()=>{
  const dir=mkdtempSync(join(tmpdir(),'mira-parametric-data-'));
  try{
    const input=join(dir,'program.mira');
    const typed='Pair (T, U) :: {first: T, second: U}; Bag (T) :: [T]; a (Pair (Number, Text)) = {first: 42, second: "Ada"}; b (Bag (Number)) = [1, 2]; result = {a: a, b: b};';
    const plain='a = {first: 42, second: "Ada"}; b = [1, 2]; result = {a: a, b: b};';
    for(const target of ['js','php']){
      writeFileSync(input,typed);
      const r=spawnSync('node',['dist/mira.cjs',input,target,'--checked'],{encoding:'utf8'});
      assert.equal(r.status,0,r.stderr);
      writeFileSync(input,plain);
      const baseline=spawnSync('node',['dist/mira.cjs',input,target,'--checked'],{encoding:'utf8'});
      assert.equal(baseline.status,0,baseline.stderr);
      assert.equal(r.stdout,baseline.stdout);
      const file=join(dir,target==='js'?'program.mjs':'program.php');
      writeFileSync(file,r.stdout+(target==='js'?'\nconsole.log(JSON.stringify(result));':'\necho json_encode($result);'));
      const run=spawnSync(target==='js'?'node':'php',[file],{encoding:'utf8'});
      assert.equal(run.status,0,run.stderr);
      assert.deepEqual(JSON.parse(run.stdout),{a:{first:42,second:'Ada'},b:[1,2]});
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('types: recursive sum references preserve arguments and allow nested exhaustive match',()=>{
  const src='Tree (Element Type) :: Leaf (Element Type) | Branch ([Tree (Element Type)]); Chain :: End | Link ({value: Number, next: Chain}); sum tree: tree (Tree (Number)) -> Number = match: tree {leaf: {n | n}, branch: {children | fold: children, with: {acc, child | acc + (sum tree: child)}, from: 0}}; head: chain (Chain) -> Number = match: chain {end: {| 0}, link: {node | match: (node ~ next) {end: {| node ~ value}, link: {next | next ~ value}}}}; a (Tree (Number)) = Leaf: 42; b (Tree (Number)) = Branch: [a, (Branch: [(Leaf: 7)])]; c = Leaf: "Mira"; chain = Link: {value: 1, next: (Link: {value: 2, next: End})}; result = sum tree: b; other = head: chain;';
  const t=check(src);
  assert.equal(t.a,'Tree (Number)');
  assert.equal(t.b,'Tree (Number)');
  assert.equal(t.c,'Tree (Text)');
  assert.equal(t.chain,'Chain');
  assert.equal(t.result,'Number');
  assert.equal(t.other,'Number');
  for(const [extra,pattern] of [
    ['bad = Branch: [a, c];',/expected Number, got Text|expected Text, got Number/],
    ['bad = sum tree: c;',/expected Number, got Text/],
    ['bad = match: b {leaf: {n | n}};',/Non-exhaustive match/],
    ['Wrong (T) :: Stop | Again (Wrong ([T]));',/Recursive sum must preserve its type parameters/],
    ['Wrong (T, U) :: Stop | Again (Wrong (U, T));',/Recursive sum must preserve its type parameters/],
    ['Wrong (T) :: Stop | Again (Wrong);',/requires 1 type arguments/],
    ['Wrong :: Stop | Again (Unknown);',/Unknown annotation type Unknown/]
  ]) assert.throws(()=>check(src+extra),pattern,extra);
});
test('types: recursive trees and chains use ordinary native sum records on JS and PHP',()=>{
  const dir=mkdtempSync(join(tmpdir(),'mira-recursive-sums-'));
  try{
    const input=join(dir,'program.mira');
    const src='Tree (T) :: Leaf (T) | Branch ([Tree (T)]); sum tree: tree (Tree (Number)) -> Number = match: tree {leaf: {n | n}, branch: {children | fold: children, with: {acc, child | acc + (sum tree: child)}, from: 0}}; a (Tree (Number)) = Branch: [(Leaf: 2), (Branch: [(Leaf: 3), (Leaf: 4)])]; result = sum tree: a;';
    writeFileSync(input,src);
    for(const target of ['js','php']){
      const r=spawnSync('node',['dist/mira.cjs',input,target,'--checked'],{encoding:'utf8'});
      assert.equal(r.status,0,r.stderr);
      const plain=spawnSync('node',['dist/mira.cjs',input,target],{encoding:'utf8'});
      assert.equal(plain.status,0,plain.stderr);
      // Checked may specialize match dispatch; native sum ABI and behavior must
      // still agree exactly with unchecked, including recursive payloads.
      assert.doesNotMatch(r.stdout,/__miraMatchHandler/);
      assert.match(plain.stdout,/__miraMatchHandler/);
      const file=join(dir,target==='js'?'program.mjs':'program.php');
      for(const compiled of [r,plain]){
        writeFileSync(file,compiled.stdout+(target==='js'?'\nconsole.log(JSON.stringify([a,result]));':'\necho json_encode([$a,$result]);'));
        const run=spawnSync(target==='js'?'node':'php',[file],{encoding:'utf8'});
        assert.equal(run.status,0,run.stderr);
        assert.deepEqual(JSON.parse(run.stdout),[{tag:'Branch',value:[{tag:'Leaf',value:2},{tag:'Branch',value:[{tag:'Leaf',value:3},{tag:'Leaf',value:4}]}]},9]);
      }
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});


test('0.65 module identities preserve local names, constructors, sections and recursive types',()=>{
  const src='module Music / Jazz Harmony; Note :: Number; Tree (T) :: Leaf (T) | Branch ([Tree (T)]); Result (T, E) :: Ok (T) | Err (E); Pitch :: Number where _ >= 0 AND _ <= 127; rate = 2; scale: x = x * rate; local: rate = rate; a (Note) = 42; tree = Branch: [(Leaf: 3)]; f = scale: _; result = 3 >> f; shadow = local: 9; valid = validate: (42), as: (Pitch);';
  const t=check(src);
  const prefix='Music / Jazz Harmony / ';
  assert.equal(t[prefix+'a'],prefix+'Note');
  assert.equal(t[prefix+'tree'],prefix+'Tree (Integer)');
  assert.equal(t[prefix+'result'],'Number');
  assert.equal(t[prefix+'shadow'],'Integer');
  assert.equal(t[prefix+'valid'],prefix+'Result ('+prefix+'Pitch, Text)');
  assert.equal(check('module name = "legacy"; result = module name;').result,'Text');
});
test('0.65 isolated modules sharing local names compile and execute on both targets',()=>{
  const dir=mkdtempSync(join(tmpdir(),'mira-isolated-modules-'));
  const m=(path,name,kind='v')=>'__miraModule_'+kind+'_'+Buffer.from(path+' / '+name).toString('hex').toUpperCase();
  try{
    const input=join(dir,'program.mira');
    writeFileSync(join(dir,'parent.mira'),'module Music; Note :: Number; rate = 2; scale: x = x * rate; Scale: x = x + rate; result = scale: 4; other = Scale: 4;');
    writeFileSync(join(dir,'sibling.mira'),'module Music / Rhythm; Note :: Text; rate = 3; scale: x = x * rate; result = scale: 4;');
    const src='module Music / Jazz Harmony; import "parent.mira"; import "sibling.mira"; Note :: Number; Option (T) :: Some (T) | None; rate = 5; scale: x = x * rate; a = Some: 4; result = match: a {some: {x | scale: x}, none: {| 0}};';
    writeFileSync(input,src);
    for(const target of ['js','php']){
      const r=spawnSync('node',['dist/mira.cjs',input,target,'--checked'],{encoding:'utf8'});
      assert.equal(r.status,0,r.stderr);
      const names=[m('Music','result'),m('Music','other'),m('Music / Rhythm','result'),m('Music / Jazz Harmony','result')];
      const file=join(dir,target==='js'?'program.mjs':'program.php');
      const code=target==='js'?'\nconsole.log(JSON.stringify(['+names.join(',')+']));':'\necho json_encode(['+names.map(x=>'$'+x).join(',')+']);';
      writeFileSync(file,r.stdout+code);
      const run=spawnSync(target==='js'?'node':'php',[file],{encoding:'utf8'});
      assert.equal(run.status,0,run.stderr);
      assert.deepEqual(JSON.parse(run.stdout),[8,6,12,20]);
      if(target==='php') assert.ok(!r.stdout.split('\n').filter(l=>l.trim().startsWith('global ')).some(l=>l.includes(m('Music','rate'))&&l.includes(m('Music / Rhythm','rate'))));
    }
    for(const [source,pattern] of [
      ['module Music / Jazz Harmony; import "parent.mira"; bad = rate;',/Unknown identifier/],
      ['module Music / Jazz Harmony; import "parent.mira"; bad = scale: 1;',/Unknown identifier/],
      ['module Music / Jazz Harmony; import "parent.mira"; bad (Note) = 1;',/Unknown annotation type Note/],
      ['import "parent.mira"; bad = rate;',/Unknown identifier/],
      ['module Music; import "parent.mira";',/Duplicate module Music/],
      ['module Music / ; x = 1;',/Expected module path/]
    ]){
      writeFileSync(input,source);
      const result=spawnSync('node',['dist/mira.cjs',input,'--check'],{encoding:'utf8'});
      assert.notEqual(result.status,0,source);
      assert.match(result.stderr,pattern,source);
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});


test('0.66 flat interfaces accept inferred selectors, values and public nominal types',()=>{
  const src='module Math / Integer Math;\ninterface\nPair (T, U) :: {first: T, second: U}; Option (T) :: Some (T) | None; rate; square:; add: by: ;\nimplementation\nrate = 2; square: x = x * x; add: x, by: y = x + y; private constant = 42; a (Pair (Number, Text)) = {first: 1, second: "x"}; b = Some: 7; result = add: (square: rate), by: private constant;';
  const t=check(src), p='Math / Integer Math / ';
  assert.equal(t[p+'square:'],'(Number) -> Number');
  assert.equal(t[p+'add:by:'],'(Number, Number) -> Number');
  assert.equal(t[p+'a'],p+'Pair (Number, Text)');
  assert.equal(t[p+'b'],p+'Option (Integer)');
  assert.equal(t[p+'result'],'Number');
  assert.equal(check('module M; interface implementation x = 1;')['M / x'],'Integer');
  for(const [source,pattern] of [
    ['interface missing:; implementation x = 1;',/Unknown interface export missing:/],
    ['interface add:by:; add: by: ; implementation add: a, by: b = a + b;',/Duplicate interface export add:by:/],
    ['interface add: by; implementation x = 1;',/Expected complete export selector/],
    ['interface x; x; implementation x = 1;',/Duplicate interface export x/],
    ['interface x: ;',/requires explicit selector signature/],
    ['interface interface implementation x = 1;',/Duplicate interface section/],
    ['interface x; implementation x = 1; implementation y = 2;',/Unexpected module section marker/],
    ['interface T; implementation T :: Number; T = 1;',/Ambiguous value or type export/],
    ['interface T :: Number; implementation T :: Text;',/Duplicate or reserved type T/],
    ['interface import "unused.mira"; x; implementation x = 1;',/Interface exports must precede imports/],
    ['interface import Data / Math {f:;}; implementation x = 1;',/Module not found: Data \/ Math/]
  ]) assert.throws(()=>check('module M; '+source),pattern,source);
});
test('0.66 adding an interface does not change emitted JS or PHP',()=>{
  const dir=mkdtempSync(join(tmpdir(),'mira-flat-interface-'));
  try {
    const input=join(dir,'program.mira');
    const types='Option (T) :: Some (T) | None;';
    const body='rate = 2; square: x = x * x; add: x, by: y = x + y; a = Some: (square: rate); result = match: a {some: {x | add: x, by: 1}, none: {| 0}};';
    const plain='module Math / Integer Math; '+types+body;
    const exposed='module Math / Integer Math; interface '+types+'rate; square:; add: by:; implementation '+body;
    for(const target of ['js','php']){
      const compile=src=>{writeFileSync(input,src);return spawnSync('node',['dist/mira.cjs',input,target,'--checked'],{encoding:'utf8'});};
      const a=compile(plain),b=compile(exposed);
      assert.equal(a.status,0,a.stderr);assert.equal(b.status,0,b.stderr);
      assert.equal(a.stdout,b.stdout);
      const name='__miraModule_v_'+Buffer.from('Math / Integer Math / result').toString('hex').toUpperCase();
      const file=join(dir,target==='js'?'program.mjs':'program.php');
      writeFileSync(file,b.stdout+(target==='js'?'\nconsole.log('+name+');':'\necho $'+name+';'));
      const run=spawnSync(target==='js'?'node':'php',[file],{encoding:'utf8'});
      assert.equal(run.status,0,run.stderr);assert.equal(run.stdout.trim(),'5');
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});


test('0.67 logical imports resolve aliases and types to their original canonical identities',()=>{
  const dir=mkdtempSync(join(tmpdir(),'mira-selective-imports-'));
  try{
    const input=join(dir,'program.mira');
    mkdirSync(join(dir,'Math'),{recursive:true});
    writeFileSync(join(dir,'Math','Integer Math.mira'),'module Math / Integer Math; interface Amount :: Number; Option (T) :: Some (T) | None; rate; square: ; add: by: ; implementation rate = 2; square: x = x * x; add: x, by: y = x + y; secret = 42;');
    const pre='module App; interface Pair :: {amount: Quantity}; result; import Math / Integer Math {Amount => Quantity; rate => unit rate; square: ; add: by: => somma: a: ; Option; Some: => Just: ; None;}; implementation ';
    const body='amount (Quantity) = 3; pair (Pair) = {amount: amount}; calc: x = somma: (square: x), a: unit rate; section = somma: _, a: 1; wrapped (Option (Number)) = Just: (calc: 3); result = match: wrapped {some: {x | x >> section}, none: {| 0}};';
    const src=pre+body;
    writeFileSync(input,src);
    const checked=spawnSync('node',['dist/mira.cjs',input,'--check'],{encoding:'utf8'});
    assert.equal(checked.status,0,checked.stderr);
    const report=JSON.parse(checked.stdout);
    assert.equal(report.find(x=>x.name==='App / amount').type,'Math / Integer Math / Amount');
    assert.equal(report.find(x=>x.name==='App / result').type,'Number');
    for(const target of ['js','php']){
      const compile=source=>{writeFileSync(input,source);return spawnSync('node',['dist/mira.cjs',input,target,'--checked'],{encoding:'utf8'});};
      const a=compile(src), b=compile(src.replace('somma: a: ;','plus: with: ;').replaceAll('somma:','plus:').replaceAll(', a:',', with:'));
      assert.equal(a.status,0,a.stderr);assert.equal(b.status,0,b.stderr);
      assert.equal(a.stdout,b.stdout);
      const name='__miraModule_v_'+Buffer.from('App / result').toString('hex').toUpperCase();
      const file=join(dir,target==='js'?'program.mjs':'program.php');
      writeFileSync(file,a.stdout+(target==='js'?'\nconsole.log('+name+');':'\necho $'+name+';'));
      const run=spawnSync(target==='js'?'node':'php',[file],{encoding:'utf8'});
      assert.equal(run.status,0,run.stderr);assert.equal(run.stdout.trim(),'12');
    }
    const valid=['module App; import Math / Integer Math { * }; result = add: (square: 3), by: rate;','module App; import Math / Integer Math / square: ; result = square: 3;'];
    for(const source of valid){writeFileSync(input,source);const a=spawnSync('node',['dist/mira.cjs',input,'--check'],{encoding:'utf8'});assert.equal(a.status,0,a.stderr);}
    for(const [source,pattern] of [
      ['module App; import Math / Integer Math {secret;}; result = secret;',/Symbol not exported/],
      ['module App; import Math / Integer Math {square: ;}; result = add: 1, by: 2;',/Unknown identifier/],
      ['module App; import Math / Integer Math {add: by: => add: ;};',/preserve selector arity/],
      ['module App; import Math / Integer Math {rate; rate;};',/Duplicate imported name/],
      ['module App; import Math / Integer Math {rate;}; rate = 1;',/Imported name conflicts/],
      ['module App; interface Pair :: {amount: Amount}; implementation import Math / Integer Math {Amount;}; x = 1;',/Unknown annotation type Amount/],
      ['module App; import App {x;}; x = 1;',/Import cycle/]
    ]){
      writeFileSync(input,source);const a=spawnSync('node',['dist/mira.cjs',input,'--check'],{encoding:'utf8'});
      assert.notEqual(a.status,0,source);assert.match(a.stderr,pattern,source);
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});


test('0.68 public contracts supply parameter and result annotations without repetition',()=>{
  const src='module Math / Example; interface Amount :: Number; rate (Number); square: :: (Number) -> Number; add: by: :: (Number, Number) -> Number; identity (Value Type): :: (Value Type) -> Value Type; pair (A, B): with: :: (A, B) -> {first: A, second: B}; make amount: :: (Number) -> Amount; double: ; implementation rate = 2; square: x = x * x; add: x, by: y = x + y; identity: x = x; pair: x, with: y = {first: x, second: y}; make amount: x = x; double: x = x + x; a = identity: 42; b = identity: "Mira"; c = pair: 1, with: "Mira"; result = make amount: 7;';
  const t=check(src), p='Math / Example / ';
  assert.equal(t[p+'rate'],'Number');
  assert.equal(t[p+'square:'],'(Number) -> Number');
  assert.equal(t[p+'add:by:'],'(Number, Number) -> Number');
  assert.equal(t[p+'identity:'],"('a) -> 'a");
  assert.equal(t[p+'a'],'Integer');assert.equal(t[p+'b'],'Text');
  assert.equal(t[p+'c'],'{first: Integer, second: Text}');
  assert.equal(t[p+'result'],p+'Amount');
  assert.equal(t[p+'double:'],'(Number) -> Number');
  assert.equal(check('module M; interface f: :: (Number) -> Number; implementation f: x (Number) -> Number = x;')['M / f:'],'(Number) -> Number');
  assert.equal(check('module M; interface id (T): :: (T) -> T; implementation id (U): x (U) -> U = x;')['M / id:'],"('a) -> 'a");
  for(const [src,pattern] of [
    ['interface f: :: (Number) -> Number; implementation f: x = "bad";',/Type check/],
    ['interface f: :: (Text) -> Text; implementation f: x = x * 2;',/Type check/],
    ['interface id (T): :: (T) -> T; implementation id: x = 42;',/Type check/],
    ['interface f: :: (Number) -> Number; implementation f: x (Text) = x;',/Implementation parameter annotation conflicts/],
    ['interface f: :: (Number) -> Number; implementation f: x -> Text = "x";',/Implementation result annotation conflicts/],
    ['interface rate (Number); implementation rate (Text) = "x";',/Implementation result annotation conflicts/],
    ['interface rate (Number); implementation rate = "x";',/Type check/],
    ['interface f: by: :: (Number) -> Number; implementation f: x, by: y = x;',/Public signature arity mismatch/],
    ['interface f: :: (Number) -> Number; implementation x = 1;',/Unknown interface export/],
    ['interface f: ; f: :: (Number) -> Number; implementation f: x = x;',/Duplicate interface export/],
    ['interface f: :: (Hidden) -> Number; implementation Hidden :: Number; f: x = x;',/Unknown annotation type Hidden/]
  ]) assert.throws(()=>check('module M; '+src),pattern,src);
});

test('0.68 a public contract is equivalent to implementation annotations in checked JS/PHP',()=>{
  const dir=mkdtempSync(join(tmpdir(),'mira-public-contract-'));
  try{
    const input=join(dir,'program.mira');
    const a='module Library; interface rate (Number); square: :: (Number) -> Number; identity (T): :: (T) -> T; implementation rate = 2; square: x = x * x; identity: x = x; result = square: (identity: rate);';
    const b='module Library; interface rate; square: ; identity: ; implementation rate (Number) = 2; square: x (Number) -> Number = x * x; identity (T): x (T) -> T = x; result = square: (identity: rate);';
    for(const target of ['js','php']){
      const compile=src=>{writeFileSync(input,src);return spawnSync('node',['dist/mira.cjs',input,target,'--checked'],{encoding:'utf8'});};
      const x=compile(a),y=compile(b);
      assert.equal(x.status,0,x.stderr);assert.equal(y.status,0,y.stderr);assert.equal(x.stdout,y.stdout);
      const name='__miraModule_v_'+Buffer.from('Library / result').toString('hex').toUpperCase();
      const file=join(dir,target==='js'?'program.mjs':'program.php');
      writeFileSync(file,x.stdout+(target==='js'?'\nconsole.log('+name+');':'\necho $'+name+';'));
      const run=spawnSync(target==='js'?'node':'php',[file],{encoding:'utf8'});
      assert.equal(run.status,0,run.stderr);assert.equal(run.stdout.trim(),'4');
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});


test('0.69 rejects private type escape from inferred public contracts',()=>{
  for(const src of [
    'interface exported; implementation Hidden :: Number; exported (Hidden) = 1;',
    'interface exposed: ; implementation Hidden :: Number; exposed: x (Hidden) = x;',
    'interface exposed; implementation Hidden :: Number; value (Hidden) = 1; exposed = {items: [value]};',
    'interface exposed; implementation Hidden :: Number; value (Hidden) = 1; exposed = {| value};',
    'interface exposed; implementation Hidden (T) :: [T]; exposed (Hidden (Number)) = [1];'
  ]) assert.throws(()=>check('module M; '+src),/Public signature exposes private type M \/ Hidden/,src);
  const types=check('module M; interface Token; make: :: (Number) -> Token; implementation Hidden :: Number; Token :: {secret: Hidden}; make: n = () >> {| value (Hidden) = n; {secret: value}};');
  assert.equal(types['M / make:'],'(Number) -> M / Token');
});

test('0.69 opaque types retain nominal identity while hiding native representation',()=>{
  const dir=mkdtempSync(join(tmpdir(),'mira-opaque-types-'));
  try{
    const input=join(dir,'program.mira'), lib=join(dir,'Vault.mira');
    const body='Secret :: {value: Number}; Score :: Number; State :: Ready | Busy (Number); make: n = {value: n}; reveal: s = s ~ value; score: n = n; points: n = n + 0; ready = Ready; state value: s = match: s {ready: {| 1}, busy: {n | n}};';
    const library='module Vault; interface Secret; Score; State; make: :: (Number) -> Secret; reveal: :: (Secret) -> Number; score: :: (Number) -> Score; points: :: (Score) -> Number; ready (State); state value: :: (State) -> Number; implementation '+body;
    writeFileSync(lib,library);
    const src='module App; import Vault {Secret => Token; make: ; reveal: ; Score; score: ; points: ; State; ready; state value: ;}; token (Token) = make: 7; number (Score) = score: 5; result = (reveal: token) + (points: number) + (state value: ready);';
    writeFileSync(input,src);
    const report=spawnSync('node',['dist/mira.cjs',input,'--check'],{encoding:'utf8'});
    assert.equal(report.status,0,report.stderr);
    const rows=JSON.parse(report.stdout);
    assert.equal(rows.find(x=>x.name==='App / token').type,'Vault / Secret');
    assert.deepEqual(rows.find(x=>x.name==='App / token').schema,{kind:'Opaque',name:'Vault / Secret'});
    assert.deepEqual(rows.find(x=>x.name==='Vault / make:').schema.result,{kind:'Opaque',name:'Vault / Secret'});
    for(const target of ['js','php']){
      const compile=()=>spawnSync('node',['dist/mira.cjs',input,target,'--checked'],{encoding:'utf8'});
      const a=compile();assert.equal(a.status,0,a.stderr);
      const transparent=library.replace('Secret; Score; State;','Secret :: {value: Number}; Score :: Number; State :: Ready | Busy (Number);').replace('implementation Secret :: {value: Number}; Score :: Number; State :: Ready | Busy (Number);','implementation');
      writeFileSync(lib,transparent);
      const b=compile();assert.equal(b.status,0,b.stderr);assert.equal(a.stdout,b.stdout);
      writeFileSync(lib,library);
      const name='__miraModule_v_'+Buffer.from('App / result').toString('hex').toUpperCase();
      const file=join(dir,target==='js'?'program.mjs':'program.php');
      writeFileSync(file,a.stdout+(target==='js'?'\nconsole.log('+name+');':'\necho $'+name+';'));
      const run=spawnSync(target==='js'?'node':'php',[file],{encoding:'utf8'});
      assert.equal(run.status,0,run.stderr);assert.equal(run.stdout.trim(),'13');
    }
    for(const [code,pattern] of [
      ['import Vault {Secret;}; token (Secret) = {value: 7};',/Type check/],
      ['import Vault {make: ;}; token = make: 7; bad = token ~ value;',/Type check/],
      ['import Vault {Secret;}; bad: s (~ Secret) = s;',/Structural projection requires/],
      ['import Vault {Score;}; score (Score) = 5;',/Type check/],
      ['import Vault {score: ;}; n = score: 5; bad = n + 1;',/Type check/],
      ['import Vault {score: ;}; n = score: 5; bad = n == n;',/Type check/],
      ['import Vault {score: ;}; n = score: 5; bad (Integer) = n;',/Type check/],
      ['import Vault {score: ;}; n = score: 5; bad = validate: (n), as: (Integer), then: {x | x}, else: {e | 0};',/Cannot validate opaque representation/],
      ['import Vault {State; ready;}; bad = match: ready {ready: {| 1}, busy: {n | n}};',/Match requires a known sum type/],
      ['import Vault {Ready;}; bad = Ready;',/Symbol not exported/],
      ['import Vault {Secret;}; bad: s (Secret) = s ~ value;',/Type check/]
    ]){
      writeFileSync(input,'module App; '+code);
      const x=spawnSync('node',['dist/mira.cjs',input,'--check'],{encoding:'utf8'});
      assert.notEqual(x.status,0,code);assert.match(x.stderr,pattern,code);
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});


test('0.69.1 opaque type templates and public nested references preserve type arguments',()=>{
  const dir=mkdtempSync(join(tmpdir(),'mira-parametric-opaque-'));
  try{
    const input=join(dir,'program.mira'),lib=join(dir,'Boxes.mira');
    const header='module Boxes; interface Box (Element Type); Envelope (T) :: {box: Box (T)}; Choice (T); box (T): :: (T) -> Box (T); item (T): :: (Box (T)) -> T; envelope (T): :: (Box (T)) -> Envelope (T); item in (T): :: (Envelope (T)) -> T; choose (T): :: (T) -> Choice (T); get (T): fallback: :: (Choice (T), T) -> T; implementation ';
    const body='Box (U) :: {item: U}; Choice (U) :: Empty | Full (U); box: x = {item: x}; item: b = b ~ item; envelope: b = {box: b}; item in: e = (e ~ box) ~ item; choose: x = Full: x; get: c, fallback: x = match: c {empty: {| x}, full: {v | v}};';
    writeFileSync(lib,header+body);
    const src='module App; import Boxes {Box => Container; Envelope; Choice; box: ; item: ; envelope: ; item in: ; choose: ; get: fallback: ;}; n (Container (Number)) = box: 7; s (Container (Text)) = box: "Mira"; e (Envelope (Number)) = envelope: n; nested = e ~ box; a = item: nested; b = item: s; result = (item in: e) + (get: (choose: 3), fallback: 0);';
    writeFileSync(input,src);
    const check=()=>spawnSync('node',['dist/mira.cjs',input,'--check'],{encoding:'utf8'});
    const report=check();assert.equal(report.status,0,report.stderr);
    const rows=JSON.parse(report.stdout);
    assert.deepEqual(rows.find(x=>x.name==='App / n').schema,{kind:'Opaque',name:'Boxes / Box',arguments:[{kind:'Number'}]});
    assert.equal(rows.find(x=>x.name==='App / nested').type,'Boxes / Box (Number)');
    assert.equal(rows.find(x=>x.name==='App / b').type,'Text');
    for(const target of ['js','php']){
      const r=spawnSync('node',['dist/mira.cjs',input,target,'--checked'],{encoding:'utf8'});
      assert.equal(r.status,0,r.stderr);
      const name='__miraModule_v_'+Buffer.from('App / result').toString('hex').toUpperCase();
      const file=join(dir,target==='js'?'program.mjs':'program.php');
      writeFileSync(file,r.stdout+(target==='js'?'\nconsole.log('+name+');':'\necho $'+name+';'));
      const run=spawnSync(target==='js'?'node':'php',[file],{encoding:'utf8'});
      assert.equal(run.status,0,run.stderr);assert.equal(run.stdout.trim(),'10');
    }
    for(const [code,pattern] of [
      ['import Boxes {Box; box: ;}; n (Box (Text)) = box: 7;',/Type check/],
      ['import Boxes {Box;}; n (Box (Number)) = {item: 7};',/Type check/],
      ['import Boxes {Box;}; n (Box) = 7;',/requires 1 type arguments/],
      ['import Boxes {box: ;}; n = box: 7; bad = n ~ item;',/Type check/],
      ['import Boxes {box: ; envelope: ;}; e = envelope: (box: 7); bad = (e ~ box) ~ item;',/Type check/],
      ['import Boxes {choose: ;}; c = choose: 7; bad = match: c {empty: {| 0}, full: {x | x}};',/Match requires a known sum type/],
      ['import Boxes {Full: ;}; bad = Full: 7;',/Symbol not exported/],
      ['interface leaked; import Boxes {box: ;}; implementation Hidden :: Number; h (Hidden) = 7; leaked = box: h;',/Public signature exposes private type App \/ Hidden/]
    ]){
      writeFileSync(input,'module App; '+code);const x=check();assert.notEqual(x.status,0,code);assert.match(x.stderr,pattern,code);
    }
    writeFileSync(input,'module App; interface Box (A, B); implementation Box (T) :: [T];');
    assert.match(check().stderr,/Opaque type parameter count mismatch/);
  }finally{rmSync(dir,{recursive:true,force:true});}
});


test('0.70 re-exports preserve original canonical declarations, aliases and opaque types',()=>{
  const dir=mkdtempSync(join(tmpdir(),'mira-reexports-'));
  try{
    const input=join(dir,'program.mira');
    writeFileSync(join(dir,'Core.mira'),'module Core; interface Box (T); box (T): :: (T) -> Box (T); item (T): :: (Box (T)) -> T; add: by: ; rate; implementation Box (T) :: {item: T}; box: x = {item: x}; item: b = b ~ item; rate = 2; add: x, by: y = x + y; hidden = 42;');
    writeFileSync(join(dir,'Facade.mira'),'module Facade; interface export Core {Box => Container; box: ; item: ; add: by: => plus: with: ; rate => unit rate;}; implementation');
    writeFileSync(join(dir,'API.mira'),'module API; interface export Facade { * }; implementation');
    const direct='module App; import Core {Box => Container; box: ; item: ; add: by: => plus: with: ; rate => unit rate;}; n (Container (Number)) = box: 7; result = plus: (item: n), with: unit rate;';
    const forwarded=direct.replace('import Core {Box => Container; box: ; item: ; add: by: => plus: with: ; rate => unit rate;};','import API {Container; box: ; item: ; plus: with: ; unit rate;};');
    writeFileSync(input,forwarded);
    const check=()=>spawnSync('node',['dist/mira.cjs',input,'--check'],{encoding:'utf8'});
    const report=check();assert.equal(report.status,0,report.stderr);
    const rows=JSON.parse(report.stdout);
    assert.deepEqual(rows.find(x=>x.name==='App / n').schema,{kind:'Opaque',name:'Core / Box',arguments:[{kind:'Number'}]});
    assert.equal(rows.filter(x=>x.name==='Core / add:by:').length,1);
    assert.equal(rows.some(x=>x.name==='API / plus:with:'),false);
    for(const target of ['js','php']){
      const compile=src=>{writeFileSync(input,src);return spawnSync('node',['dist/mira.cjs',input,target,'--checked'],{encoding:'utf8'});};
      const a=compile(direct),b=compile(forwarded);
      assert.equal(a.status,0,a.stderr);assert.equal(b.status,0,b.stderr);assert.equal(a.stdout,b.stdout);
      const name='__miraModule_v_'+Buffer.from('App / result').toString('hex').toUpperCase();
      const file=join(dir,target==='js'?'program.mjs':'program.php');
      writeFileSync(file,b.stdout+(target==='js'?'\nconsole.log('+name+');':'\necho $'+name+';'));
      const run=spawnSync(target==='js'?'node':'php',[file],{encoding:'utf8'});
      assert.equal(run.status,0,run.stderr);assert.equal(run.stdout.trim(),'9');
    }
    const local='module App; interface result; export Core {rate => unit rate;}; implementation result = unit rate + 1;';
    writeFileSync(input,local);assert.equal(check().status,0,check().stderr);
    for(const [src,pattern] of [
      ['module App; interface export Core {hidden;}; implementation',/Symbol not exported/],
      ['module App; interface export Core {add: by: => sum: ;}; implementation',/preserve selector arity/],
      ['module App; interface export Core {rate;}; import Core {rate;}; implementation',/Duplicate imported name/],
      ['module App; interface export Core {rate;}; implementation rate = 3;',/Imported name conflicts/],
      ['module App; interface import Core {rate;}; export Core {box: ;}; implementation',/Interface exports must precede imports/],
      ['module App; export Core {rate;};',/Re-exports belong in the interface/],
      ['module App; import API {box: ;}; n = box: 1; bad = n ~ item;',/Type check/],
      ['module App; import API {hidden;};',/Symbol not exported/],
      ['module App; import API {Box;};',/Symbol not exported/],
      ['module App; interface export App {rate;}; implementation',/Import cycle/]
    ]) {
      writeFileSync(input,src);const x=check();assert.notEqual(x.status,0,src);assert.match(x.stderr,pattern,src);
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});


test('0.70.1 checked tree shaking retains entry roots, sections, recursive dependencies and effects on JS/PHP',()=>{
  const dir=mkdtempSync(join(tmpdir(),'mira-tree-shaking-'));
  try{
    const input=join(dir,'program.mira'),host=join(dir,'host.json');
    writeFileSync(host,JSON.stringify({selectors:['tick:'],types:{'tick:':{parameters:['Number'],result:'Number'}}}));
    writeFileSync(join(dir,'Core.mira'),'module Core; interface inc: ; unused: ; even: ; implementation rate = 2; dead data = {label: "unused", items: [1,2,3]}; inc: x = x + rate; unused: x = x * 12345; even: n = if (n <= 0) then true else (odd: (n - 1)); odd: n = if (n <= 0) then false else (even: (n - 1)); effect = tick: 3;');
    writeFileSync(join(dir,'API.mira'),'module API; interface export Core {inc: ; unused: ; even: ;}; implementation');
    writeFileSync(join(dir,'legacy.mira'),'legacy value = 42;');
    writeFileSync(input,'module App; import "legacy.mira"; import API {inc: ; even: ; unused: ;}; f = inc: _; result = 5 >> f; parity = even: 4;');
    for(const target of ['js','php']){
      const compile=(opt,loc=false)=>spawnSync('node',['dist/mira.cjs',input,target,'--checked','--host',host,...(opt?['--tree-shake']:[]),...(loc?['--locations']:[])],{encoding:'utf8'});
      const a=compile(false),b=compile(true);
      assert.equal(a.status,0,a.stderr);assert.equal(b.status,0,b.stderr);
      assert.ok(b.stdout.length<a.stdout.length);
      const m=(owner,name,kind='v')=>'__miraModule_'+kind+'_'+Buffer.from(owner+' / '+name).toString('hex').toUpperCase();
      assert.ok(!b.stdout.includes(m('Core','dead data')));
      assert.ok(!b.stdout.includes(m('Core','unused','s')));
      assert.ok(b.stdout.includes(m('Core','rate')));
      assert.ok(b.stdout.includes('legacyValue'));
      const file=join(dir,target==='js'?'program.mjs':'program.php');
      for(const code of [a.stdout,b.stdout]){
        const init=target==='js'?'const events=[]; const __miraHost={"tick:":x=>(events.push(x),x)};\n':'$events=[]; $GLOBALS["__miraHost"]=["tick:"=>function($x){global $events;$events[]=$x;return $x;}];\n';
        const out=target==='js'?'\nconsole.log(JSON.stringify(['+m('App','result')+','+m('App','parity')+',events]));':'\necho json_encode([$'+m('App','result')+',$'+m('App','parity')+',$events]);';
        writeFileSync(file,target==='js'?init+code+out:code.replace('declare(strict_types=1);','declare(strict_types=1);\n'+init)+out);
        const run=spawnSync(target==='js'?'node':'php',[file],{encoding:'utf8'});
        assert.equal(run.status,0,run.stderr);assert.deepEqual(JSON.parse(run.stdout),[7,true,[3]]);
      }
      const located=compile(true,true);assert.equal(located.status,0,located.stderr);
      assert.equal(JSON.parse(located.stdout).output,b.stdout);
    }
    const rejected=spawnSync('node',['dist/mira.cjs',input,'js','--tree-shake'],{encoding:'utf8'});
    assert.notEqual(rejected.status,0);assert.match(rejected.stderr,/requires --checked/);
    // A checked numerical guard in an unused initializer must still execute.
    writeFileSync(join(dir,'Guarded.mira'),'module Guarded; interface implementation Percentage :: Number where _ >= 0 AND _ <= 100; bad (Percentage) = tick: 101;');
    writeFileSync(input,'module App; import Guarded { * }; result = 1;');
    for(const target of ['js','php']){
      const g=spawnSync('node',['dist/mira.cjs',input,target,'--checked','--tree-shake','--host',host],{encoding:'utf8'});
      assert.equal(g.status,0,g.stderr);assert.match(g.stdout,/__miraNumericValue/);
    }
    // Checking precedes pruning: unused invalid code cannot disappear.
    writeFileSync(join(dir,'Broken.mira'),'module Broken; interface implementation bad: x (Number) -> Text = x;');
    writeFileSync(input,'module App; import Broken { * }; result = 1;');
    const bad=spawnSync('node',['dist/mira.cjs',input,'js','--checked','--tree-shake'],{encoding:'utf8'});
    assert.notEqual(bad.status,0);assert.match(bad.stderr,/Type check/);
  }finally{rmSync(dir,{recursive:true,force:true});}
});


test('0.73 build-time provider selection is checked and emits the original direct calls on both targets',()=>{
  const dir=mkdtempSync(join(tmpdir(),'mira-provider-binding-'));
  try {
    const input=join(dir,'program.mira'),manifest=join(dir,'bindings.json');
    mkdirSync(join(dir,'Providers'),{recursive:true});
    for(const [name,body] of [['Memory','x + initial'],['Native','x * initial'],['Broken','"bad"']])
      writeFileSync(join(dir,'Providers',name+'.mira'),'module Providers / '+name+'; interface initial; read: ; identity: ; extra; implementation initial = 2; read: x = '+body+'; identity: x = x; extra = 99;');
    const contract='initial (Number); read: :: (Number) -> Number; identity (T): :: (T) -> T;';
    const src='module App; import Services / Storage {read: => load: ; identity: ;}; result = load: (identity: 5);';
    const config=(provider,text=contract)=>writeFileSync(manifest,JSON.stringify({'Services / Storage':{provider,contract:text}}));
    const compile=(target,extra=[])=>spawnSync('node',['dist/mira.cjs',input,target,...extra],{encoding:'utf8'});
    for(const [provider,expected] of [['Providers / Memory',7],['Providers / Native',10]]){
      config(provider);
      for(const target of ['js','php']){
        writeFileSync(input,src);
        const a=compile(target,['--checked','--tree-shake','--bindings',manifest]);
        assert.equal(a.status,0,a.stderr);
        writeFileSync(input,src.replace('Services / Storage',provider));
        const direct=compile(target,['--checked','--tree-shake']);
        assert.equal(direct.status,0,direct.stderr);
        assert.equal(a.stdout,direct.stdout);
        const name='__miraModule_v_'+Buffer.from('App / result').toString('hex').toUpperCase();
        const file=join(dir,target==='js'?'out.mjs':'out.php');
        writeFileSync(file,a.stdout+(target==='js'?'\nconsole.log('+name+');':'\necho $'+name+';'));
        const executed=spawnSync(target==='js'?'node':'php',[file],{encoding:'utf8'});
        assert.equal(executed.status,0,executed.stderr);assert.equal(Number(executed.stdout),expected);
      }
    }
    config('Providers / Memory');
    for(const [source,pattern] of [
      ['module App; import Services / Storage {extra;}; result = extra;',/Symbol not exported/],
      ['module App; import Services / Storage { * }; result = extra;',/Unknown identifier/],
      ['module App; import Services / Storage {read: ;}; result = read: "bad";',/Type check/]
    ]){
      writeFileSync(input,source);
      const x=compile('--check',['--bindings',manifest]);
      assert.notEqual(x.status,0,source);assert.match(x.stderr,pattern);
    }
    writeFileSync(input,src);
    const unchecked=compile('js',['--bindings',manifest]);
    assert.notEqual(unchecked.status,0);assert.match(unchecked.stderr,/requires --checked/);
    config('Providers / Broken');
    const broken=compile('js',['--checked','--bindings',manifest]);
    assert.notEqual(broken.status,0);assert.match(broken.stderr,/Type check/);
    config('Providers / Memory',contract+' missing (Number);');
    const missing=compile('js',['--checked','--bindings',manifest]);
    assert.notEqual(missing.status,0);assert.match(missing.stderr,/Contract symbol not publicly defined/);
    config('Services / Storage');
    const loop=compile('js',['--checked','--bindings',manifest]);
    assert.notEqual(loop.status,0);assert.match(loop.stderr,/Provider must be a concrete module/);
  }finally{rmSync(dir,{recursive:true,force:true});}
});


test('0.74 interface-only modules supply public signatures and abstract representations to providers',()=>{
  const dir=mkdtempSync(join(tmpdir(),'mira-interface-contract-'));
  try {
    mkdirSync(join(dir,'Services'),{recursive:true});
    mkdirSync(join(dir,'Providers'),{recursive:true});
    const input=join(dir,'program.mira'),manifest=join(dir,'bindings.json'),contractFile=join(dir,'Services','Storage.mira');
    const contract='module Services / Storage; interface Storage; open: :: (Text) -> Storage; read: key: :: (Storage, Text) -> Text; close: :: (Storage) -> Boolean;';
    writeFileSync(contractFile,contract);
    const prefix=name=>'module Providers / '+name+'; implements Services / Storage; implementation ';
    const memory=prefix('Memory')+'Storage :: {name: Text}; open: name = {name: name}; read: store, key: k = store ~ name; close: store = true; extra = 99;';
    const native=prefix('Native')+'Storage :: Text; open: name = name; read: store, key: k = k; close: store = true;';
    writeFileSync(join(dir,'Providers','Memory.mira'),memory);
    writeFileSync(join(dir,'Providers','Native.mira'),native);
    const source='module App; import Services / Storage {Storage; open: ; read: key: ; close: ;}; store (Storage) = open: "memory"; result = read: store, key: "native"; done = close: store;';
    const config=provider=>writeFileSync(manifest,JSON.stringify({'Services / Storage':{provider}}));
    const compile=(target,flags)=>spawnSync('node',['dist/mira.cjs',input,target,...flags],{encoding:'utf8'});
    for(const [provider,expected] of [['Providers / Memory','memory'],['Providers / Native','native']]){
      config(provider);
      for(const target of ['js','php']){
        writeFileSync(input,source);
        const bound=compile(target,['--checked','--bindings',manifest,'--tree-shake']);
        assert.equal(bound.status,0,bound.stderr);
        writeFileSync(input,source.replace('import Services / Storage','import '+provider));
        const direct=compile(target,['--checked','--tree-shake']);
        assert.equal(direct.status,0,direct.stderr);assert.equal(bound.stdout,direct.stdout);
        const name='__miraModule_v_'+Buffer.from('App / result').toString('hex').toUpperCase();
        const file=join(dir,target==='js'?'out.mjs':'out.php');
        writeFileSync(file,bound.stdout+(target==='js'?'\nconsole.log('+name+');':'\necho $'+name+';'));
        const run=spawnSync(target==='js'?'node':'php',[file],{encoding:'utf8'});
        assert.equal(run.status,0,run.stderr);assert.equal(run.stdout.trim(),expected);
      }
    }
    config('Providers / Memory');
    for(const [bad,pattern] of [
      [source+' leaked = store ~ name;',/Type check/],
      ['module App; import Services / Storage {Storage;}; store (Storage) = {name: "forged"};',/Type check/],
      ['module App; import Services / Storage {extra;}; result = extra;',/Symbol not exported/]
    ]){
      writeFileSync(input,bad);const x=compile('--check',['--bindings',manifest]);assert.notEqual(x.status,0);assert.match(x.stderr,pattern);
    }
    writeFileSync(input,source.replace('import Services / Storage','import Providers / Memory'));
    const unchecked=compile('js',[]);assert.notEqual(unchecked.status,0);assert.match(unchecked.stderr,/require checked compilation/);
    writeFileSync(input,source);
    writeFileSync(join(dir,'Providers','Memory.mira'),memory.replace('Storage :: {name: Text};',''));
    let bad=compile('--check',['--bindings',manifest]);assert.notEqual(bad.status,0);assert.match(bad.stderr,/Missing abstract type implementation/);
    writeFileSync(join(dir,'Providers','Memory.mira'),memory.replace('close: store = true;',''));
    bad=compile('--check',['--bindings',manifest]);assert.notEqual(bad.status,0);assert.match(bad.stderr,/Unknown interface export/);
    writeFileSync(join(dir,'Providers','Memory.mira'),memory.replace('close: store = true;','close: store = "bad";'));
    bad=compile('--check',['--bindings',manifest]);assert.notEqual(bad.status,0);assert.match(bad.stderr,/Type check/);
    writeFileSync(join(dir,'Providers','Memory.mira'),'module Providers / Memory; interface implementation');
    bad=compile('--check',['--bindings',manifest]);assert.notEqual(bad.status,0);assert.match(bad.stderr,/must implement contract/);
    writeFileSync(join(dir,'Providers','Memory.mira'),memory);
    writeFileSync(contractFile,contract+' implementation');
    bad=compile('--check',['--bindings',manifest]);assert.notEqual(bad.status,0);assert.match(bad.stderr,/cannot contain implementation/);
  }finally{rmSync(dir,{recursive:true,force:true});}
});


test('0.75 checks a consumer and a contract before a provider exists, but never emits unbound contracts',()=>{
  const dir=mkdtempSync(join(tmpdir(),'mira-abstract-check-'));
  try {
    mkdirSync(join(dir,'Services'),{recursive:true});
    const input=join(dir,'program.mira');
    const contract='module Services / Storage; interface Storage; Box (T); Envelope (T) :: {box: Box (T)}; version (Number); open: :: (Text) -> Storage; read: key: :: (Storage, Text) -> Text; box (T): :: (T) -> Box (T); item (T): :: (Box (T)) -> T;';
    writeFileSync(join(dir,'Services','Storage.mira'),contract);
    writeFileSync(join(dir,'Services','Other.mira'),'module Services / Other; interface Storage; open: :: (Text) -> Storage;');
    const source='module App; import Services / Storage {Storage; Box; Envelope; version; open: ; read: key: ; box: ; item: ;}; store (Storage) = open: "db"; result = read: store, key: "x"; n (Box (Number)) = box: 7; s (Box (Text)) = box: "text"; e (Envelope (Number)) = {box: n}; number result = item: (e ~ box); text result = item: s;';
    const run=(src,flags)=>{writeFileSync(input,src);return spawnSync('node',['dist/mira.cjs',input,...flags],{encoding:'utf8'});};
    const checked=run(source,['--check-json']);assert.equal(checked.status,0,checked.stderr);
    const report=JSON.parse(checked.stdout);assert.equal(report.ok,true);
    const row=name=>report.types.find(x=>x.name===name);
    assert.equal(row('App / store').schema.name,'Services / Storage / Storage');
    assert.equal(row('App / store').schema.kind,'Opaque');
    assert.equal(row('App / number result').type,'Number');
    assert.equal(row('App / text result').type,'Text');
    assert.equal(row('Services / Storage / open:').abstractContract,true);
    for(const target of ['js','php'])for(const flags of [[],['--checked'],['--checked','--tree-shake']]){
      const emitted=run(source,[target,...flags]);assert.notEqual(emitted.status,0);assert.match(emitted.stderr,/selected provider/);
    }
    for(const bad of [
      source+' leaked = store ~ name;',
      source+' forged (Storage) = "forged";',
      source+' invalid (Box (Text)) = n;',
      source+' invalid = read: 42, key: "x";',
      'module App; import Services / Storage {Storage; read: key: ;}; import Services / Other {Storage => Other Storage; open: ;}; other (Other Storage) = open: "db"; result = read: other, key: "x";'
    ]){
      const result=run(bad,['--check-json']);assert.notEqual(result.status,0,bad);assert.equal(JSON.parse(result.stdout).ok,false);
    }
    const standalone=run('module Standalone; interface Token; make: :: (Number) -> Token;',['--check']);
    assert.equal(standalone.status,0,standalone.stderr);
    const typo=run('module Standalone; interface value (Misspelled);',['--check']);
    assert.notEqual(typo.status,0);
  }finally{rmSync(dir,{recursive:true,force:true});}
});


test('0.76 contract type identities remain stable before linking and across different providers',()=>{
  const dir=mkdtempSync(join(tmpdir(),'mira-contract-identity-'));
  try{
    mkdirSync(join(dir,'Services'),{recursive:true});mkdirSync(join(dir,'Providers'),{recursive:true});
    const input=join(dir,'program.mira'),manifest=join(dir,'bindings.json');
    writeFileSync(join(dir,'Services','Storage.mira'),'module Services / Storage; interface Storage; Envelope :: {store: Storage}; open: :: (Text) -> Storage; read: key: :: (Storage, Text) -> Text; wrap: :: (Storage) -> Envelope;');
    const provider=(name,type,body,read)=>'module Providers / '+name+'; implements Services / Storage; implementation Storage :: '+type+'; open: x = '+body+'; read: s, key: k = '+read+'; wrap: s = {store: s};';
    writeFileSync(join(dir,'Providers','Memory.mira'),provider('Memory','{name: Text}','{name: x}','s ~ name'));
    writeFileSync(join(dir,'Providers','Native.mira'),provider('Native','Text','x','k'));
    const source='module App; import Services / Storage {Storage; Envelope; open: ; read: key: ; wrap: ;}; store (Storage) = open: "memory"; envelope (Envelope) = wrap: store; result = read: (envelope ~ store), key: "native";';
    const run=(src,flags)=>{writeFileSync(input,src);return spawnSync('node',['dist/mira.cjs',input,...flags],{encoding:'utf8'});};
    function rows(flags){const r=run(source,['--check',...flags]);assert.equal(r.status,0,r.stderr);return JSON.parse(r.stdout).filter(x=>x.module==='App').map(x=>({name:x.name,type:x.type,schema:x.schema}));}
    const abstract=rows([]);
    assert.equal(abstract.find(x=>x.name==='App / store').schema.name,'Services / Storage / Storage');
    assert.equal(abstract.find(x=>x.name==='App / envelope').schema.name,'Services / Storage / Envelope');
    for(const [name,expected] of [['Memory','memory'],['Native','native']]){
      writeFileSync(manifest,JSON.stringify({'Services / Storage':{provider:'Providers / '+name}}));
      const flags=['--bindings',manifest];
      assert.deepEqual(rows(flags),abstract);
      const forbidden=run(source+' leaked = store ~ name;',['--check',...flags]);
      assert.notEqual(forbidden.status,0);assert.match(forbidden.stderr,/Type check/);
      for(const target of ['js','php']){
        const compiled=run(source,[target,'--checked','--tree-shake',...flags]);
        assert.equal(compiled.status,0,compiled.stderr);
        const result='__miraModule_v_'+Buffer.from('App / result').toString('hex').toUpperCase();
        const file=join(dir,target==='js'?'out.mjs':'out.php');
        writeFileSync(file,compiled.stdout+(target==='js'?'\nconsole.log('+result+');':'\necho $'+result+';'));
        const executed=spawnSync(target==='js'?'node':'php',[file],{encoding:'utf8'});
        assert.equal(executed.status,0,executed.stderr);assert.equal(executed.stdout.trim(),expected);
      }
    }
    writeFileSync(manifest,JSON.stringify({'Services / Storage':{provider:'Providers / Memory'}}));
    const imports='module App; import Services / Storage {Storage; open: ; read: key: ;}; import Providers / Native {Storage => Native Storage; open: => native open: ; read: key: => native read: key: ;}; ';
    const mixed=imports+'a (Storage) = open: "one"; b (Native Storage) = native open: "two"; result = native read: b, key: "ok";';
    const valid=run(mixed,['--check','--bindings',manifest]);assert.equal(valid.status,0,valid.stderr);
    const report=JSON.parse(valid.stdout);
    assert.equal(report.find(x=>x.name==='App / b').schema.name,'Providers / Native / Storage');
    const invalid=run(mixed+' wrong = read: b, key: "bad";',['--check','--bindings',manifest]);
    assert.notEqual(invalid.status,0);assert.match(invalid.stderr,/Type check/);
    const unbound=run(mixed+' wrong = read: b, key: "bad";',['--check']);
    assert.notEqual(unbound.status,0);assert.match(unbound.stderr,/Type check/);
  }finally{rmSync(dir,{recursive:true,force:true});}
});


test('0.77 canonical public interface fingerprints ignore private changes and detect public type changes',()=>{
  const dir=mkdtempSync(join(tmpdir(),'mira-interfaces-'));
  try{
    const input=join(dir,'program.mira');
    const src='module Lib; interface Secret; Window :: Number where _ >= 0 AND _ <= 10; Unused :: {x: Text, y: Number}; value (Number); id (T): :: (T) -> T; make: :: (Text) -> Secret; implementation Secret :: {name: Text}; value = 1; id: x = x; make: x = {name: x}; private value = 3;';
    const snapshot=source=>{
      writeFileSync(input,source);
      const r=spawnSync('node',['dist/mira.cjs',input,'--interfaces'],{encoding:'utf8'});
      assert.equal(r.status,0,r.stderr);
      const report=JSON.parse(r.stdout);assert.equal(report.format,1);
      const data=report.interfaces.find(x=>x.module==='Lib');
      assert.equal(data.fingerprint,createHash('sha256').update(data.canonical).digest('hex'));
      assert.deepEqual(JSON.parse(data.canonical),data.surface);
      return data;
    };
    const first=snapshot(src);
    assert.equal(first.surface.types.find(x=>x.name==='Secret').schema.kind,'Opaque');
    assert.ok(!first.canonical.includes('private value'));
    assert.ok(!first.canonical.includes('"name":"name"'));
    assert.equal(snapshot(src.replace('private value = 3','private value = 300').replace('value = 1','value = 99').replace('Secret :: {name: Text}','Secret :: Text').replace('make: x = {name: x}','make: x = x')).fingerprint,first.fingerprint);
    assert.equal(snapshot(src.replace('value (Number); id (T): :: (T) -> T;','id (U): :: (U) -> U; value (Number);').replace('{x: Text, y: Number}','{y: Number, x: Text}')).fingerprint,first.fingerprint);
    assert.notEqual(snapshot(src.replace('_ <= 10','_ <= 20')).fingerprint,first.fingerprint);
    assert.notEqual(snapshot(src.replace('y: Number','y: Text')).fingerprint,first.fingerprint);
    assert.notEqual(snapshot(src.replace('value (Number)','value (Integer)')).fingerprint,first.fingerprint);
    writeFileSync(join(dir,'Core.mira'),'module Core; interface Item :: {text: Text}; read: :: (Text) -> Text; implementation read: x = x;');
    writeFileSync(input,'module Facade; interface export Core {Item => Public Item; read: => load: ;}; implementation');
    const f=spawnSync('node',['dist/mira.cjs',input,'--interfaces'],{encoding:'utf8'});
    assert.equal(f.status,0,f.stderr);
    const facade=JSON.parse(f.stdout).interfaces.find(x=>x.module==='Facade');
    assert.equal(facade.surface.types[0].schema.name,'Core / Item');
    assert.equal(facade.surface.symbols[0].name,'load:');
    assert.equal(facade.surface.symbols[0].schema.result.kind,'Text');
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('0.79 interface reports hash the entry and the exact resolver reads independently of public surfaces',()=>{
  const dir=mkdtempSync(join(tmpdir(),'mira-interface-inputs-'));
  try{
    const input=join(dir,'program.mira');
    const source='module App; interface result; import Core {rate;}; implementation result = rate;';
    const core='module Core; interface rate (Number); implementation rate = 2;';
    const hash=text=>createHash('sha256').update(text).digest('hex');
    writeFileSync(input,source);writeFileSync(join(dir,'Core.mira'),core);
    writeFileSync(join(dir,'Unused.mira'),'module Unused; x = 3;');
    const run=()=>{const r=spawnSync('node',['dist/mira.cjs',input,'--interfaces'],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);return JSON.parse(r.stdout);};
    const first=run();
    assert.deepEqual(first.sourceInputs,{entry:hash(source),reads:[{path:'Core',fingerprint:hash(core)}]});
    const changed=core.replace('rate = 2','rate = 9');
    writeFileSync(join(dir,'Core.mira'),changed);
    const second=run();
    assert.equal(second.sourceInputs.reads[0].fingerprint,hash(changed));
    assert.deepEqual(second.interfaces.map(x=>x.fingerprint),first.interfaces.map(x=>x.fingerprint));
    assert.equal(second.sourceInputs.entry,first.sourceInputs.entry);
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('0.80 CLI profiles the checked pipeline without changing either emitter output',()=>{
  const dir=mkdtempSync(join(tmpdir(),'mira-profile-'));
  try{
    const input=join(dir,'program.mira');
    writeFileSync(input,'module App; interface result; implementation result = 2 + 3; unused = 7;');
    const run=flags=>spawnSync('node',['dist/mira.cjs',input,...flags],{encoding:'utf8'});
    for(const target of ['js','php'])for(const optimized of [false,true]){
      const flags=[target,'--checked',...(optimized?['--tree-shake']:[])];
      const raw=run(flags),profiled=run([...flags,'--profile']);
      assert.equal(raw.status,0,raw.stderr);assert.equal(profiled.status,0,profiled.stderr);
      const data=JSON.parse(profiled.stdout);
      assert.equal(data.output,raw.stdout);
      assert.deepEqual(data.profile.phases.map(p=>p.phase),['collect','scopes','expressions','checking',...(optimized?['pruning']:[]),'emission']);
      assert.ok(data.profile.phases.every(p=>Number.isFinite(p.ms)&&p.ms>=0));
      assert.ok(Math.abs(data.profile.phases.reduce((sum,p)=>sum+p.ms,0)-data.profile.totalMs)<1e-6);
    }
    assert.notEqual(run(['js','--profile']).status,0);
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('0.81 scoped typed host capabilities support statically selected native adapters on JS and PHP',()=>{
  const dir=mkdtempSync(join(tmpdir(),'mira-host-modules-'));
  try{
    mkdirSync(join(dir,'Services'));mkdirSync(join(dir,'Providers'));
    const input=join(dir,'program.mira'),manifest=join(dir,'host.json'),bindings=join(dir,'bindings.json');
    const source='module App; interface result; import Services / Math {magnitude: ;}; implementation result = magnitude: (0 - 81);';
    const contract='module Services / Math; interface magnitude: :: (Number) -> Number;';
    const native='module Providers / Native; implements Services / Math; implementation magnitude: x = native magnitude x;';
    const pure='module Providers / Pure; implements Services / Math; implementation magnitude: x = if (x < 0) then (0 - x) else x;';
    writeFileSync(join(dir,'Services','Math.mira'),contract);
    writeFileSync(join(dir,'Providers','Native.mira'),native);
    writeFileSync(join(dir,'Providers','Pure.mira'),pure);
    const host={callables:['native magnitude'],types:{'native magnitude':{parameters:['Number'],result:'Number'}},scopes:{'native magnitude':['Providers / Native']}};
    writeFileSync(manifest,JSON.stringify(host));
    const bind=provider=>writeFileSync(bindings,JSON.stringify({'Services / Math':{provider}}));
    const run=(src,flags)=>{writeFileSync(input,src);return spawnSync('node',['dist/mira.cjs',input,...flags,'--host',manifest],{encoding:'utf8'});};
    const flags=['--bindings',bindings];
    const resultName='__miraModule_v_'+Buffer.from('App / result').toString('hex').toUpperCase();
    for(const [provider,isNative] of [['Providers / Native',true],['Providers / Pure',false]]){
      bind(provider);
      for(const target of ['js','php']){
        const emitted=run(source,[target,'--checked','--tree-shake',...flags]);
        assert.equal(emitted.status,0,emitted.stderr);
        assert.equal(emitted.stdout.includes('native magnitude'),isNative);
        const file=join(dir,target==='js'?'out.mjs':'out.php');
        const js=(isNative?'const __miraHost={"native magnitude":Math.abs};\n':'')+emitted.stdout+'\nconsole.log('+resultName+');';
        const php=(isNative?emitted.stdout.replace('declare(strict_types=1);','declare(strict_types=1);\n$GLOBALS["__miraHost"]=["native magnitude"=>abs(...)];'):emitted.stdout)+'\necho $'+resultName+';';
        writeFileSync(file,target==='js'?js:php);
        const executed=spawnSync(target==='js'?'node':'php',[file],{encoding:'utf8'});
        assert.equal(executed.status,0,executed.stderr);assert.equal(executed.stdout.trim(),'81');
      }
    }
    bind('Providers / Native');
    for(const bad of [source+' leak = native magnitude (0 - 81);',source+' leak = native magnitude;', 'result = native magnitude (0 - 81);']){
      for(const target of ['--check','js','php']){
        const r=run(bad,target==='--check'?[target,...flags]:[target,'--checked',...flags]);
        assert.notEqual(r.status,0,bad);
      }
    }
    writeFileSync(join(dir,'Providers','Native.mira'),native.replace('native magnitude x','native magnitude "bad"'));
    const wrong=run(source,['--check',...flags]);assert.notEqual(wrong.status,0);assert.match(wrong.stderr,/expected Number, got Text/);
    for(const scopes of [{'missing':['App']},{'native magnitude':[]},{'native magnitude':['../App']},{'native magnitude':['App','App']}]) {
      writeFileSync(manifest,JSON.stringify({...host,scopes}));
      const invalid=run('result = 1;',['--check']);assert.notEqual(invalid.status,0);assert.match(invalid.stderr,/scope/i);
    }
    writeFileSync(manifest,JSON.stringify({...host,types:{}}));
    assert.notEqual(run('result = 1;',['--check']).status,0);
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('0.83 Text service runs on both CLI targets using the reusable native adapters',()=>{
  const dir=mkdtempSync(join(tmpdir(),'mira-text-'));
  try{
    const expected={points:7,contains:true,starts:true,ends:true};
    const result='__miraModule_v_417070202F20726573756C74';
    for(const target of ['js','php']){
      const r=spawnSync('node',['dist/mira.cjs','lib/text/App.mira',target,'--checked','--tree-shake','--host','lib/text/host.json','--bindings','lib/text/bindings.json'],{encoding:'utf8'});
      assert.equal(r.status,0,r.stderr);
      const file=join(dir,target==='js'?'out.mjs':'out.php');
      const js='await import('+JSON.stringify(pathToFileURL(resolve('lib/text/text-host.js')).href)+');\nconst __miraHost=globalThis.MiraTextHost;\n'+r.stdout+'\nconsole.log(JSON.stringify('+result+'));';
      const php=r.stdout.replace('declare(strict_types=1);','declare(strict_types=1);\n$GLOBALS["__miraHost"]=require $argv[1];')+'\necho json_encode($'+result+');';
      writeFileSync(file,target==='js'?js:php);
      const executed=spawnSync(target==='js'?'node':'php',target==='js'?[file]:[file,'lib/text/text-host.php'],{encoding:'utf8'});
      assert.equal(executed.status,0,executed.stderr);assert.deepEqual(JSON.parse(executed.stdout),expected);
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('0.84 CLI generates the JSON decoder manifest from the independent contract',async()=>{
  const {generateJsonDecoder}=await import('../scripts/json-contract.mjs');
  const {readFileSync}=await import('node:fs');
  const run=spawnSync('node',['dist/mira.cjs','lib/json/App.mira','--interfaces','--module-root','lib/common'],{encoding:'utf8'});assert.equal(run.status,0,run.stderr);
  const config=JSON.parse(readFileSync('lib/json/decoder.json','utf8'));
  const report=JSON.parse(run.stdout),generated=generateJsonDecoder(report,config);
  assert.equal(generated.host.types[config.capability].result.record.hours,'Number');
  const dir=mkdtempSync(join(tmpdir(),'mira-json-'));
  try{
    const host=join(dir,'host.json'),bindings=join(dir,'bindings.json');
    writeFileSync(host,JSON.stringify(generated.host));writeFileSync(bindings,JSON.stringify(generated.bindings));
    for(const target of ['js','php']){
      const out=spawnSync('node',['dist/mira.cjs','lib/json/App.mira',target,'--module-root','lib/common','--checked','--tree-shake','--host',host,'--bindings',bindings],{encoding:'utf8'});
      assert.equal(out.status,0,out.stderr);
      const name='__miraModule_v_417070202F20726573756C74';
      const file=join(dir,target==='js'?'out.mjs':'out.php');
      const js='await import('+JSON.stringify(pathToFileURL(resolve('runtime/js/typed-data.js')).href)+');\nawait import('+JSON.stringify(pathToFileURL(resolve('lib/json/json-host.js')).href)+');\nconst __miraHost=globalThis.MiraJsonDecoder.host('+JSON.stringify(generated.decoder)+');\n'+out.stdout+'\nconsole.log(JSON.stringify('+name+'));';
      const php=out.stdout.replace('declare(strict_types=1);','declare(strict_types=1);\nrequire $argv[1];$GLOBALS["__miraHost"]=\\Mira\\Json\\host(json_decode($argv[2],true));')+'\necho json_encode($'+name+');';
      writeFileSync(file,target==='js'?js:php);
      const actual=spawnSync(target==='js'?'node':'php',target==='js'?[file]:[file,'lib/json/json-host.php',JSON.stringify(generated.decoder)],{encoding:'utf8'});
      assert.equal(actual.status,0,actual.stderr);assert.deepEqual(JSON.parse(actual.stdout),{name:'Ada',total:60,paid:false,tags:['chitarra']});
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
  const changed=structuredClone(report);changed.interfaces.find(m=>m.module===config.service).surface.symbols.find(s=>s.name===config.selector).schema.result={kind:'Variable',id:0};
  assert.throws(()=>generateJsonDecoder(changed,config),/concrete data types/);
});

test('0.85 fallible JSON schema is consistent with direct decoder and rejects divergence',async()=>{
  const {generateJsonDecoder}=await import('../scripts/json-contract.mjs');
  const {readFileSync}=await import('node:fs');
  const run=spawnSync('node',['dist/mira.cjs','lib/json/App.mira','--interfaces','--module-root','lib/common'],{encoding:'utf8'});assert.equal(run.status,0,run.stderr);
  const config=JSON.parse(readFileSync('lib/json/decoder.json','utf8'));
  const report=JSON.parse(run.stdout),generated=generateJsonDecoder(report,config);
  assert.equal(report.interfaces.find(m=>m.module===config.service).surface.symbols.find(s=>s.name===config.fallibleSelector).schema.result.name,'Data / Outcome / Result');
  const wrongIdentity=structuredClone(report);
  wrongIdentity.interfaces.find(m=>m.module===config.service).surface.symbols.find(s=>s.name===config.fallibleSelector).schema.result.name='Services / Json / Result';
  assert.throws(()=>generateJsonDecoder(wrongIdentity,config),/Result/);
  assert.equal(generated.decoder.fallibleCapability,config.fallibleCapability);
  assert.deepEqual(generated.host.types[config.fallibleCapability].result.record.values.list,generated.host.types[config.capability].result);
  const altered=structuredClone(report);
  altered.interfaces.find(m=>m.module===config.service).surface.symbols.find(s=>s.name===config.fallibleSelector).schema.result.alternatives.find(x=>x.tag==='Ok').payload={kind:'Text'};
  assert.throws(()=>generateJsonDecoder(altered,config),/Result/);
  const dir=mkdtempSync(join(tmpdir(),'mira-json-result-'));
  try{
    const host=join(dir,'host.json'),bindings=join(dir,'bindings.json');
    writeFileSync(host,JSON.stringify(generated.host));writeFileSync(bindings,JSON.stringify(generated.bindings));
    const expected=[{accepted:true,total:60,error:''},{accepted:false,total:0,error:'invalid_json_data'},{accepted:false,total:0,error:'invalid_json_data'}];
    for(const target of ['js','php']){
      const out=spawnSync('node',['dist/mira.cjs','lib/json/Fallible.mira',target,'--module-root','lib/common','--checked','--tree-shake','--host',host,'--bindings',bindings],{encoding:'utf8'});
      assert.equal(out.status,0,out.stderr);
      const name='__miraModule_v_417070202F20726573756C74',file=join(dir,target==='js'?'out.mjs':'out.php');
      const js='await import('+JSON.stringify(pathToFileURL(resolve('runtime/js/typed-data.js')).href)+');\nawait import('+JSON.stringify(pathToFileURL(resolve('lib/json/json-host.js')).href)+');\nconst __miraHost=globalThis.MiraJsonDecoder.host('+JSON.stringify(generated.decoder)+');\n'+out.stdout+'\nconsole.log(JSON.stringify('+name+'));';
      const php=out.stdout.replace('declare(strict_types=1);','declare(strict_types=1);\nrequire $argv[1];$GLOBALS["__miraHost"]=\\Mira\\Json\\host(json_decode($argv[2],true));')+'\necho json_encode($'+name+');';
      writeFileSync(file,target==='js'?js:php);
      const actual=spawnSync(target==='js'?'node':'php',target==='js'?[file]:[file,'lib/json/json-host.php',JSON.stringify(generated.decoder)],{encoding:'utf8'});
      assert.equal(actual.status,0,actual.stderr);assert.deepEqual(JSON.parse(actual.stdout),expected);
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('0.86 Date service CLI emits portable date operations without exposing representation',()=>{
  const dir=mkdtempSync(join(tmpdir(),'mira-date-'));
  try{
    const expected={start:'2028-02-28',finish:'2028-03-01',elapsed:2,weekday:3,leap:true,invalid:false};
    for(const target of ['js','php']){
      const out=spawnSync('node',['dist/mira.cjs','lib/date/App.mira',target,'--checked','--tree-shake','--host','lib/date/host.json','--bindings','lib/date/bindings.json'],{encoding:'utf8'});
      assert.equal(out.status,0,out.stderr);
      const name='__miraModule_v_417070202F20726573756C74',file=join(dir,target==='js'?'out.mjs':'out.php');
      const js='await import('+JSON.stringify(pathToFileURL(resolve('lib/date/date-host.js')).href)+');\nconst __miraHost=globalThis.MiraDateHost;\n'+out.stdout+'\nconsole.log(JSON.stringify('+name+'));';
      const php=out.stdout.replace('declare(strict_types=1);','declare(strict_types=1);\n$GLOBALS["__miraHost"]=require $argv[1];')+'\necho json_encode($'+name+');';
      writeFileSync(file,target==='js'?js:php);
      const actual=spawnSync(target==='js'?'node':'php',target==='js'?[file]:[file,'lib/date/date-host.php'],{encoding:'utf8'});
      assert.equal(actual.status,0,actual.stderr);assert.deepEqual(JSON.parse(actual.stdout),expected);
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('0.87 Storage CLI providers and private filesystem persist across PHP processes',async()=>{
  const {symlinkSync,existsSync,readFileSync}=await import('node:fs');
  const dir=mkdtempSync(join(tmpdir(),'mira-storage-'));
  try{
    const store=join(dir,'private');mkdirSync(store);
    const result='__miraModule_v_417070202F20726573756C74';
    for(const [target,provider] of [['js','browser'],['php','files']]){
      const out=spawnSync('node',['dist/mira.cjs','lib/storage/App.mira',target,'--checked','--tree-shake','--host','lib/storage/host.json','--bindings','lib/storage/bindings-'+provider+'.json'],{encoding:'utf8'});
      assert.equal(out.status,0,out.stderr);
      assert.ok(out.stdout.includes(provider+' read text'));
      if(target==='js'){
        const file=join(dir,'program.mjs');
        const js='await import('+JSON.stringify(pathToFileURL(resolve('lib/storage/storage-host.js')).href)+');\nconst map=new Map();const __miraHost=globalThis.MiraStorageHost.browser({getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)},"test");\n'+out.stdout+'\nconst p='+result+';console.log(JSON.stringify([p.read("note"),p.save("","note"),p.read("note"),p.save("Caffè 🎸","note"),p.read("note"),p.remove("note"),p.read("note")]));';
        writeFileSync(file,js);const r=spawnSync('node',[file],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);assert.deepEqual(JSON.parse(r.stdout),[[],true,[''],true,['Caffè 🎸'],true,[]]);
      }else{
        const file=join(dir,'program.php');
        const php=out.stdout.replace('declare(strict_types=1);','declare(strict_types=1);\nrequire $argv[1];$GLOBALS["__miraHost"]=\\Mira\\Storage\\files($argv[2]);')+'\ntry{$p=$'+result+';echo json_encode(["ok"=>true,"value"=>$p[$argv[3]](...array_slice($argv,4))],JSON_THROW_ON_ERROR);}catch(Throwable $e){echo json_encode(["ok"=>false,"error"=>$e->getMessage()]);}';
        writeFileSync(file,php);
        const run=(op,...args)=>{const r=spawnSync('php',[file,'lib/storage/storage-host.php',store,op,...args],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);return JSON.parse(r.stdout);};
        const ok=value=>({ok:true,value}),error=error=>({ok:false,error});
        assert.deepEqual(run('read','note'),ok([]));
        assert.deepEqual(run('save','','note'),ok(true));assert.deepEqual(run('read','note'),ok(['']));
        assert.deepEqual(run('save','Caffè 🎸','note'),ok(true));assert.deepEqual(run('read','note'),ok(['Caffè 🎸']));
        assert.deepEqual(run('read','../note'),error('invalid_key'));
        assert.deepEqual(run('save','x'.repeat(65537),'note'),error('value_too_large'));
        assert.deepEqual(run('read','note'),ok(['Caffè 🎸']));
        assert.deepEqual(run('remove','note'),ok(true));assert.deepEqual(run('remove','note'),ok(true));assert.deepEqual(run('read','note'),ok([]));
        assert.equal(existsSync(join(store,'note.txt')),false);
        const outside=join(dir,'outside.txt');writeFileSync(outside,'untouched');
        symlinkSync(outside,join(store,'link.txt'));
        assert.deepEqual(run('read','link'),error('storage_failure'));assert.deepEqual(run('save','x','link'),error('storage_failure'));assert.deepEqual(run('remove','link'),error('storage_failure'));
        assert.equal(readFileSync(outside,'utf8'),'untouched');
      }
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('0.89.2 scalar equality is portable for numeric representations, sections and polymorphic bodies',()=>{
  const dir=mkdtempSync(join(tmpdir(),'mira-equality-'));
  try{
    const input=join(dir,'program.mira');
    const source=[
      'same: a, as: b = a == b;',
      'different: a, from: b = a != b;',
      'numeric: x (Number) -> Boolean = x == 1.0;',
      'textual: x (Text) -> Boolean = x == "01";',
      'number section = (_ == 1.0);',
      'text section = (_ != "01");',
      'generic section = (_ == _);',
      'later: x = () >> {| equal = x == x; (x + 1) > 0 AND equal};',
      'result = [(1 == 1.0), (1 != 1.0), (same: 1, as: 1.0), (different: 1, from: 1.0), (numeric: 1), (textual: "1"), (1 >> number section), ("1" >> text section), (same: "01", as: "1"), (same: true, as: false), (later: 1), (1 == (2 / 2)), (same: 9007199254740991, as: 9007199254740991.0)];'
    ].join('\n');
    writeFileSync(input,source);
    const expected=[true,false,true,false,true,false,true,true,false,false,true,true,true];
    for(const target of ['js','php']){
      for(const flags of [[],['--checked'],['--checked','--tree-shake']]){
        const out=spawnSync('node',['dist/mira.cjs',input,target,...flags],{encoding:'utf8'});assert.equal(out.status,0,out.stderr);
        const file=join(dir,target==='js'?'program.mjs':'program.php');
        writeFileSync(file,out.stdout+(target==='js'?'\nconsole.log(JSON.stringify(result));':'\necho json_encode($result);'));
        const run=spawnSync(target==='js'?'node':'php',[file],{encoding:'utf8'});assert.equal(run.status,0,run.stderr);assert.deepEqual(JSON.parse(run.stdout),expected);
        if(target==='php'&&flags.includes('--checked')){
          assert.match(out.stdout,/return \(\$x == 1\.0\);/);
          assert.match(out.stdout,/return \(\$x === '01'\);/);
          assert.match(out.stdout,/__miraEqA/);
        }
      }
    }
    // Unchecked mixed scalar types are not coerced; checked ones are rejected.
    writeFileSync(input,'result = [(1 == "1"), (false == 0), ("01" == "1"), (1 != "1")];');
    const out=spawnSync('node',['dist/mira.cjs',input,'php'],{encoding:'utf8'});assert.equal(out.status,0,out.stderr);
    const run=spawnSync('php',['-r',out.stdout.replace(/^<\?php/,'')+'echo json_encode($result);'],{encoding:'utf8'});assert.equal(run.status,0,run.stderr);assert.deepEqual(JSON.parse(run.stdout),[false,false,false,true]);
    assert.notEqual(spawnSync('node',['dist/mira.cjs',input,'--check'],{encoding:'utf8'}).status,0);
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('0.89.3 finite arithmetic differential matrix and fractional remainder',()=>{
  const dir=mkdtempSync(join(tmpdir(),'mira-arithmetic-matrix-'));
  try{
    const input=join(dir,'program.mira');
    // Keep inputs and intermediate results in the portable numeric domain.
    // Binary fractions and ordinary decimals; mixed signs and safe boundary.
    const pairs=[[5.5,2],[-5.5,2],[5.5,-2],[-5.5,-2],[1.5,0.5],[0.75,0.5],[0.1,0.2],[7,3],[0,2],[9007199254740991,2]];
    const ops=['+','-','*','/','%'];
    const calculate=(op,a,b)=>({'+':()=>a+b,'-':()=>a-b,'*':()=>a*b,'/':()=>a/b,'%':()=>a%b})[op]();
    const literal=n=>n<0?'(0 - '+Math.abs(n)+')':String(n);
    const expressions=[],expected=[];
    for(const [a,b] of pairs)for(const op of ops){
      const value=calculate(op,a,b);
      if(!Number.isFinite(value)||Math.abs(value)>Number.MAX_SAFE_INTEGER)continue;
      expressions.push('('+literal(a)+' '+op+' '+literal(b)+')');expected.push(value===0?0:value);
    }
    const source=[
      'by two = (_ % 2);',
      'half divisor = (0.75 % _);',
      'rest: a, by: b = a % b;',
      'result = ['+expressions.join(', ')+', (5.5 >> by two), (0.5 >> half divisor), (rest: 1.5, by: 0.5)];',
      'zero remainder = (5 % 0) != (5 % 0);'
    ].join('\n');
    expected.push(1.5,0.25,0);
    writeFileSync(input,source);
    for(const target of ['js','php'])for(const flags of [[],['--checked'],['--checked','--tree-shake']]){
      const out=spawnSync('node',['dist/mira.cjs',input,target,...flags],{encoding:'utf8'});
      assert.equal(out.status,0,out.stderr);
      if(target==='php')assert.match(out.stdout,/\\fmod\(/);
      const file=join(dir,target==='js'?'program.mjs':'program.php');
      const suffix=target==='js'?'\nconsole.log(JSON.stringify([result,zeroRemainder]));':'\necho json_encode([$result,$zeroRemainder],JSON_THROW_ON_ERROR);';
      writeFileSync(file,out.stdout+suffix);
      const run=spawnSync(target==='js'?'node':'php',[file],{encoding:'utf8'});
      assert.equal(run.status,0,run.stderr);
      const [actual,zero]=JSON.parse(run.stdout);
      assert.deepEqual(actual.map(n=>n===0?0:n),expected,target+' '+flags.join(' '));
      assert.equal(zero,true);
    }
    // No new proof rule for remainder or weakened Integer validation.
    assert.throws(()=>check('bad (Integer) = 5.5 % 2;'),/Integer/);
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('0.89.4 independent contracts share nominal types with inherited selective imports',async()=>{
  const {readFileSync}=await import('node:fs');
  const dir=mkdtempSync(join(tmpdir(),'mira-common-outcomes-'));
  try{
    for(const folder of ['Data','Services','Providers'])mkdirSync(join(dir,folder));
    writeFileSync(join(dir,'Data','Outcome.mira'),readFileSync('lib/common/Data/Outcome.mira','utf8'));
    const a='module Services / A; interface parse: :: (Text) -> Result (Text, Text); import Data / Outcome {Result;};';
    const b='module Services / B; interface inspect: :: (Text) -> Result (Text, Text); import Data / Outcome {Result;};';
    const ca=join(dir,'Services','A.mira');
    writeFileSync(ca,a);writeFileSync(join(dir,'Services','B.mira'),b);
    writeFileSync(join(dir,'Providers','A.mira'),'module Providers / A; implements Services / A; implementation import Data / Outcome {Ok: ; Err: ;}; parse: x = if (x == "") then (Err: "empty") else (Ok: x);');
    writeFileSync(join(dir,'Providers','B.mira'),'module Providers / B; implements Services / B; implementation import Data / Outcome {Ok: ; Err: ;}; inspect: x = Ok: x;');
    const input=join(dir,'App.mira'),manifest=join(dir,'bindings.json');
    const source='module App; interface result; import Services / A {parse: ;}; import Services / B {inspect: ;}; import Data / Outcome {Result;}; implementation summarize: x (Result (Text, Text)) -> Text = match: x {ok: {v | v}, err: {e | e}}; result = [(summarize: (parse: "Ada")), (summarize: (parse: "")), (summarize: (inspect: "Mira"))];';
    writeFileSync(input,source);writeFileSync(manifest,JSON.stringify({'Services / A':{provider:'Providers / A'},'Services / B':{provider:'Providers / B'}}));
    const run=(...flags)=>spawnSync('node',['dist/mira.cjs',input,...flags],{encoding:'utf8'});
    const abstract=run('--interfaces');assert.equal(abstract.status,0,abstract.stderr);
    const bound=run('--interfaces','--bindings',manifest);assert.equal(bound.status,0,bound.stderr);
    const x=JSON.parse(abstract.stdout),y=JSON.parse(bound.stdout);
    for(const name of ['Services / A','Services / B']){
      const first=x.interfaces.find(m=>m.module===name),second=y.interfaces.find(m=>m.module===name);
      assert.equal(first.fingerprint,second.fingerprint);
      assert.equal(first.surface.symbols[0].schema.result.name,'Data / Outcome / Result');
      assert.deepEqual(first.surface.types,[]);
    }
    assert.ok(x.dependencies.some(e=>e.from==='Services / A'&&e.to==='Data / Outcome'&&e.phase==='interface'));
    assert.ok(y.dependencies.some(e=>e.from==='Providers / A'&&e.to==='Data / Outcome'&&e.phase==='interface'));
    for(const target of ['js','php']){
      const out=run(target,'--checked','--tree-shake','--bindings',manifest);assert.equal(out.status,0,out.stderr);
      const file=join(dir,target==='js'?'out.mjs':'out.php'),name='__miraModule_v_417070202F20726573756C74';
      writeFileSync(file,out.stdout+(target==='js'?'\nconsole.log(JSON.stringify('+name+'));':'\necho json_encode($'+name+');'));
      const result=spawnSync(target==='js'?'node':'php',[file],{encoding:'utf8'});assert.equal(result.status,0,result.stderr);assert.deepEqual(JSON.parse(result.stdout),['Ada','empty','Mira']);
    }
    writeFileSync(input,'module App; import Services / A {Result;}; result = 1;');
    let bad=run('--check');assert.notEqual(bad.status,0);assert.match(bad.stderr,/Symbol not exported/);
    writeFileSync(input,source);
    for(const [changed,pattern] of [
      [a.replace('Result;','*;'),/explicit type names/],
      [a.replace('Result;','Ok: ;'),/types only/],
      [a.replace('import Data','export Data'),/selective logical type imports/],
      [a.replace('Data / Outcome','Services / A'),/Import cycle/],
      [a.replace('import Data / Outcome {Result;};','import "foreign.mira";'),/selective logical type imports/]
    ]){
      writeFileSync(ca,changed);
      for(const flags of [[],['--bindings',manifest]]){
        bad=run('--check',...flags);assert.notEqual(bad.status,0,changed);assert.match(bad.stderr,pattern);
      }
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('0.89.7 logical module roots are explicit, unique and do not alter legacy imports',async()=>{
  const {symlinkSync}=await import('node:fs');
  const dir=mkdtempSync(join(tmpdir(),'mira-library-roots-'));
  try{
    const app=join(dir,'app'),lib=join(dir,'lib'),other=join(dir,'other');
    for(const folder of [app,lib,other])mkdirSync(folder);
    const input=join(app,'App.mira');
    writeFileSync(input,'module App; import Library / answer; result = answer;');
    const module='module Library; interface answer; implementation answer = 42;';
    writeFileSync(join(lib,'Library.mira'),module);
    const run=(...flags)=>spawnSync('node',['dist/mira.cjs',input,...flags],{encoding:'utf8'});
    assert.notEqual(run('--check').status,0);
    let out=run('--interfaces','--module-root',lib,'--module-root',lib);assert.equal(out.status,0,out.stderr);
    assert.ok(JSON.parse(out.stdout).interfaces.some(m=>m.module==='Library'));
    writeFileSync(join(other,'Library.mira'),module);
    out=run('--check','--module-root',lib,'--module-root',other);assert.notEqual(out.status,0);assert.match(out.stderr,/Ambiguous module Library/);
    out=run('--check','--module-root',join(dir,'missing'));assert.notEqual(out.status,0);assert.match(out.stderr,/not a directory/);
    out=run('--check','--module-root');assert.notEqual(out.status,0);assert.match(out.stderr,/requires a directory/);
    writeFileSync(join(app,'Library.mira'),module);
    out=run('--check','--module-root',lib);assert.notEqual(out.status,0);assert.match(out.stderr,/Ambiguous module Library/);
    writeFileSync(input,'import "legacy.mira"; result = answer;');
    writeFileSync(join(lib,'legacy.mira'),'answer = 42;');
    assert.notEqual(run('--check','--module-root',lib).status,0);
    writeFileSync(join(app,'legacy.mira'),'answer = 42;');
    out=run('--check','--module-root',lib);assert.equal(out.status,0,out.stderr);
    writeFileSync(input,'module App; import Alias / answer; result = answer;');
    symlinkSync(join(lib,'Library.mira'),join(other,'Alias.mira'));
    out=run('--check','--module-root',other);assert.notEqual(out.status,0);assert.match(out.stderr,/symlinks are not supported/);
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('0.90 project configuration rejects conflicts and composes manifests without silent overrides',async()=>{
  const {loadProject,mergeHosts,mergeBindings}=await import('../scripts/project.mjs');
  const project=loadProject('examples/lesson-import/mira.project.json');
  assert.ok(project.modules['Data / Outcome']);
  assert.ok(project.modules['Providers / Storage Safe Files']);
  assert.equal(Object.hasOwn(project.modules,'App'),false);
  const host=mergeHosts(project.hosts);
  assert.ok(host.types['native checked date']);
  assert.ok(host.scopes['files try read text']);
  assert.throws(()=>mergeHosts([project.hosts[0],project.hosts[0]]),/Duplicate host capability/);
  assert.throws(()=>mergeHosts([{callables:['a'],types:{b:'Text'}}]),/Orphan host types/);
  assert.throws(()=>mergeBindings([{A:{provider:'B'}},{A:{provider:'C'}}]),/Duplicate provider binding/);
  const dir=mkdtempSync(join(tmpdir(),'mira-project-config-'));
  try{
    for(const name of ['a','b']){mkdirSync(join(dir,name));writeFileSync(join(dir,name,'Shared.mira'),'module Shared; x = 1;');}
    writeFileSync(join(dir,'App.mira'),'module App; x = 1;');
    const file=join(dir,'mira.project.json');
    const base={format:1,entry:'App.mira',moduleRoots:[{root:'a',include:['.']}],targets:{js:{}}};
    const load=config=>{writeFileSync(file,JSON.stringify(config));return loadProject(file);};
    assert.ok(load(base).modules.Shared);
    assert.throws(()=>load({...base,moduleRoots:[...base.moduleRoots,{root:'b',include:['.']}]}),/Duplicate logical module/);
    assert.throws(()=>load({...base,moduleRoots:[{root:'a',include:['../b']}]}),/outside module root/);
    assert.throws(()=>load({...base,targets:{go:{}}}),/Unknown targets field/);
    assert.throws(()=>load({...base,typo:true}),/Unknown project field/);
  }finally{rmSync(dir,{recursive:true,force:true});}
});


test('0.96 CLI uses the same bundled declarative style contract without emitting it',async()=>{
  const {readFileSync}=await import('node:fs');
  const gui=readFileSync('lib/gui.mira','utf8')+'\n';
  const dir=mkdtempSync(join(tmpdir(),'mira-style-contract-'));
  try {
    const input=join(dir,'program.mira');
    const source=gui+'result = styled: (text: "x"), with: [{padding: 12}, {width: "fill"}];';
    writeFileSync(input,source);
    for(const target of ['js','php']){
      const ordinary=spawnSync('node',['dist/mira.cjs',input,target],{encoding:'utf8'});
      const checked=spawnSync('node',['dist/mira.cjs',input,target,'--checked'],{encoding:'utf8'});
      assert.equal(ordinary.status,0,ordinary.stderr);
      assert.equal(checked.status,0,checked.stderr);
      assert.equal(checked.stdout,ordinary.stdout);
      assert.doesNotMatch(checked.stdout,/Scalar Rule|style rules|currentColor/);
    }
    assert.throws(()=>check(gui+'result = styled: (text: "x"), with: [{padding: 5000}];'),/Invalid style value for padding/);
    assert.throws(()=>check(gui+'result = styled: (text: "x"), with: [{width: "huge"}];'),/Invalid style value for width/);
  } finally {rmSync(dir,{recursive:true,force:true});}
});


test('0.97 scalar variants preserve nominal identity and exhaustiveness',()=>{
  const source='Alignment :: Start = "start" | Center = "center" | End = "end"; a (Alignment) = Center; alignment label: x (Alignment) -> Text = match: x {start: {| "S"}, center: {| "C"}, end: {| "E"}}; result = alignment label: a; list = [Start, Center, End];';
  const t=check(source);
  assert.equal(t.a,'Alignment');
  assert.equal(t.Center,'Alignment');
  assert.equal(t.list,'[Alignment]');
  assert.equal(t.result,'Text');
  for(const extra of [
    'wrong (Alignment) = "center";',
    'Other :: Other Center = "center" | Other Start = "start"; wrong (Alignment) = Other Center;',
    'wrong = [Start, "start"];',
    'wrong: x (Alignment) = match: x {start: {| 1}, center: {| 2}};',
    'wrong: x (Alignment) = match: x {start: {| 1}, center: {n | 2}, end: {| 3}};'
  ]) assert.throws(()=>check(source+extra),undefined,extra);
  for(const invalid of [
    'A :: First = "x" | Second = "x";',
    'A :: First = 1 | Second = 1;',
    'A :: First = 0 | Second = -0;',
    'A :: First = "x" | Second;',
    'A :: First (Number) = 1 | Second = 2;',
    'A :: First = 1.5 | Second = 2;',
    'A :: First = 9007199254740992 | Second = 0;',
    'A :: First = 01 | Second = 2;',
    'A :: First = 1 + 2 | Second = 0;',
    'A (T) :: First = "x" | Second = "y";'
  ]) assert.throws(()=>check(invalid),undefined,invalid);
});

test('0.97 checked JS/PHP use native scalar values and strict matches without tags',()=>{
  const dir=mkdtempSync(join(tmpdir(),'mira-scalar-variants-'));
  try{
    const input=join(dir,'program.mira');
    const source='Alignment :: Start = "start" | Center = "center" | End = "end"; Code :: Zero = 0 | Negative = -1 | Text Zero = "0"; label: x (Alignment) = match: x {start: {| "S"}, center: {| "C"}, end: {| "E"}}; decode: x (Code) = match: x {zero: {| 10}, negative: {| 20}, text Zero: {| 30}}; mapper = {x (Alignment) | label: x}; result = {values: [Start, Center, End], labels: (collect: [Start, Center, End], with: mapper), codes: [Zero, Negative, Text Zero], decoded: (collect: [Zero, Negative, Text Zero], with: (decode: _))};';
    writeFileSync(input,source);
    const expected={values:['start','center','end'],labels:['S','C','E'],codes:[0,-1,'0'],decoded:[10,20,30]};
    for(const target of ['js','php']){
      const ordinary=spawnSync('node',['dist/mira.cjs',input,target],{encoding:'utf8'});
      assert.notEqual(ordinary.status,0);
      assert.match(ordinary.stderr,/Scalar variants require checked compilation/);
      {
        const built=spawnSync('node',['dist/mira.cjs',input,target,'--checked'],{encoding:'utf8'});
        assert.equal(built.status,0,built.stderr);
        assert.doesNotMatch(built.stdout,/\.tag|\['tag'\]|["']tag["']\s*[:=]/);
        const executed=target==='js'
          ? spawnSync('node',['-e',built.stdout+'\nconsole.log(JSON.stringify(result));'],{encoding:'utf8'})
          : spawnSync('php',['-r',built.stdout.replace(/^<\?php/,'')+'\necho json_encode($result);'],{encoding:'utf8'});
        assert.equal(executed.status,0,executed.stderr);
        assert.deepEqual(JSON.parse(executed.stdout),expected);
      }
    }
  } finally {rmSync(dir,{recursive:true,force:true});}
});


test('0.97.1 scalar module contracts keep identity and encoding across provider bindings',()=>{
  const dir=mkdtempSync(join(tmpdir(),'mira-modular-scalars-'));
  try{
    for(const folder of ['Services','Providers'])mkdirSync(join(dir,folder));
    const contractPath=join(dir,'Services','Layout.mira');
    const input=join(dir,'App.mira'),manifest=join(dir,'bindings.json');
    const contract='module Services / Layout; interface Alignment :: Start = "start" | Center = "center" | End = "end"; preferred: :: (Text) -> Alignment;';
    writeFileSync(contractPath,contract);
    writeFileSync(join(dir,'Providers','A.mira'),'module Providers / A; implements Services / Layout; implementation preferred: x = if (x == "wide") then Center else Start;');
    writeFileSync(join(dir,'Providers','B.mira'),'module Providers / B; implements Services / Layout; implementation preferred: x = End;');
    const source='module App; import Services / Layout {Alignment => Position; Center => Middle; preferred: ;}; label: x (Position) = match: x {start: {| "S"}, center: {| "C"}, end: {| "E"}}; result = {native: (preferred: "wide"), label: (label: (preferred: "wide")), middle: Middle};';
    writeFileSync(input,source);
    const run=(...flags)=>spawnSync('node',['dist/mira.cjs',input,...flags],{encoding:'utf8'});
    const report=(...flags)=>{
      const r=run('--interfaces',...flags);assert.equal(r.status,0,r.stderr);
      return JSON.parse(r.stdout).interfaces.find(m=>m.module==='Services / Layout');
    };
    const abstract=report();
    const schema=abstract.surface.types.find(t=>t.name==='Alignment').schema;
    assert.equal(schema.name,'Services / Layout / Alignment');
    assert.deepEqual(schema.representation,{kind:'Scalar',cases:[{tag:'Center',value:'center'},{tag:'End',value:'end'},{tag:'Start',value:'start'}]});
    for(const [provider,native,label] of [['A','center','C'],['B','end','E']]){
      writeFileSync(manifest,JSON.stringify({'Services / Layout':{provider:'Providers / '+provider}}));
      const flags=['--bindings',manifest];
      assert.equal(report(...flags).fingerprint,abstract.fingerprint);
      for(const target of ['js','php']){
        const r=run(target,'--checked','--tree-shake',...flags);
        assert.equal(r.status,0,r.stderr);
        const result=target==='js'?spawnSync('node',['-e',r.stdout+'\nconsole.log(JSON.stringify(__miraModule_v_417070202F20726573756C74));'],{encoding:'utf8'}):
          spawnSync('php',['-r',r.stdout.replace(/^<\?php/,'')+'\necho json_encode($__miraModule_v_417070202F20726573756C74);'],{encoding:'utf8'});
        assert.equal(result.status,0,result.stderr);
        assert.deepEqual(JSON.parse(result.stdout),{native,label,middle:'center'});
      }
    }
    writeFileSync(contractPath,contract.replace('Center = "center"','Center = "middle"'));
    assert.notEqual(report().fingerprint,abstract.fingerprint);
    writeFileSync(contractPath,contract.replace('Start = "start" | Center = "center" | End = "end"','End = "end" | Start = "start" | Center = "center"'));
    assert.equal(report().fingerprint,abstract.fingerprint);
    writeFileSync(join(dir,'Providers','B.mira'),'module Providers / B; implements Services / Layout; implementation Alignment :: Start = "s" | Center = "c" | End = "e"; preferred: x = End;');
    const invalid=run('--check','--bindings',manifest);
    assert.notEqual(invalid.status,0);
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('0.97.1 private scalar representations remain opaque in public interface reports',()=>{
  const dir=mkdtempSync(join(tmpdir(),'mira-opaque-scalar-'));
  try{
    const input=join(dir,'program.mira');
    const source='module Lib; interface Mode; make: :: (Text) -> Mode; implementation Mode :: Local = "local" | Remote = "remote"; make: x = if (x == "local") then Local else Remote;';
    writeFileSync(input,source);
    const run=()=>{const r=spawnSync('node',['dist/mira.cjs',input,'--interfaces'],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);return JSON.parse(r.stdout).interfaces[0];};
    const before=run();
    assert.equal(before.surface.types.find(t=>t.name==='Mode').schema.kind,'Opaque');
    assert.ok(!before.canonical.includes('"remote"'));
    writeFileSync(input,source.replace('Remote = "remote"','Remote = "remote-v2"'));
    assert.equal(run().fingerprint,before.fingerprint);
  }finally{rmSync(dir,{recursive:true,force:true});}
});


test('0.98 native variants keep payload types, nominality and exhaustive matches',()=>{
  const source='Pixels :: Number where _ >= 0 AND _ <= 4096; Size :: Fixed (Pixels) = _ | Fill = "fill" | Auto = "auto"; pixels (Pixels) = 240; width (Size) = Fixed: pixels; dimensions = [width, Fill, Auto]; resolve: s (Size) -> Number = match: s {fixed: {p | p + 1}, fill: {| 100}, auto: {| 0}};';
  const types=check(source);
  assert.equal(types.width,'Size');
  assert.equal(types.dimensions,'[Size]');
  assert.equal(types['Fixed:'],'(Pixels) -> Size');
  for(const extra of [
    'bad (Size) = "fill";',
    'bad (Size) = 240;',
    'bad = Fixed: "240";',
    'bad = [width, "auto"];',
    'bad: s (Size) = match: s {fixed: {p | p}, fill: {| 0}};',
    'bad: s (Size) = match: s {fixed: {| 0}, fill: {| 1}, auto: {| 2}};'
  ])assert.throws(()=>check(source+extra),undefined,extra);
  for(const invalid of [
    'Size :: Width (Number) = _ | Height (Number) = _;',
    'Size :: Whole (Integer) = _ | Fraction (Number) = _;',
    'Size :: Fixed (Number) = _ | Default = 0;',
    'Size :: Caption (Text) = _ | Auto = "auto";',
    'Size :: Auto = "auto" | Caption (Text) = _;',
    'Size :: Fixed (Number) = _ | Auto;',
    'Size :: Fixed (Number) | Auto = "auto";',
    'Size :: Fixed (Number) = 1 | Auto = "auto";',
    'Size :: Fill = _ | Auto = "auto";',
    'Size :: Fixed ({value: Number}) = _ | Auto = "auto";',
    'Size :: Fixed ([Number]) = _ | Auto = "auto";',
    'Size (T) :: Fixed (T) = _ | Auto = "auto";',
    'Tiny :: Number where _ >= 0 AND _ <= 1; Huge :: Number where _ >= 100 AND _ <= 200; Size :: Small (Tiny) = _ | Large (Huge) = _;'
  ])assert.throws(()=>check(invalid),undefined,invalid);
});

test('0.98 native variants execute without value wrappers on JS and PHP',()=>{
  const dir=mkdtempSync(join(tmpdir(),'mira-native-variants-'));
  try{
    const input=join(dir,'program.mira');
    const source='Pixels :: Number where _ >= 0 AND _ <= 4096; Size :: Fixed (Pixels) = _ | Fill = "fill" | Auto = "auto"; width (Pixels) = 240; fraction (Pixels) = 12.5; sizes = [(Fixed: width), (Fixed: fraction), Fill, Auto]; to pixels: s (Size) -> Number = match: s {fixed: {p | p + 0}, fill: {| 100}, auto: {| 0}}; Message :: Amount (Number) = _ | Caption (Text) = _ | Active (Boolean) = _; messages = [(Amount: 4.5), (Caption: "4.5"), (Active: false)]; describe: x (Message) -> Number = match: x {amount: {n | n + 1}, caption: {t | if (t == "4.5") then 2 else 0}, active: {b | if (b) then 1 else 3}}; result = {sizes: sizes, pixels: (collect: sizes, with: (to pixels: _)), messages: messages, decoded: (collect: messages, with: (describe: _))};';
    writeFileSync(input,source);
    const expected={sizes:[240,12.5,'fill','auto'],pixels:[240,12.5,100,0],messages:[4.5,'4.5',false],decoded:[5.5,2,3]};
    for(const target of ['js','php']){
      const ordinary=spawnSync('node',['dist/mira.cjs',input,target],{encoding:'utf8'});
      assert.notEqual(ordinary.status,0);
      for(const flags of [[],['--tree-shake']]){
        const built=spawnSync('node',['dist/mira.cjs',input,target,'--checked',...flags],{encoding:'utf8'});
        assert.equal(built.status,0,built.stderr);
        assert.doesNotMatch(built.stdout,/\.tag|\['tag'\]|\.value|\['value'\]/);
        const executed=target==='js'?spawnSync('node',['-e',built.stdout+'\nconsole.log(JSON.stringify(result));'],{encoding:'utf8'}):
          spawnSync('php',['-r',built.stdout.replace(/^<\?php/,'')+'\necho json_encode($result);'],{encoding:'utf8'});
        assert.equal(executed.status,0,executed.stderr);
        assert.deepEqual(JSON.parse(executed.stdout),expected);
      }
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('0.98 public native payload encodings survive module aliases and ABI reports',()=>{
  const dir=mkdtempSync(join(tmpdir(),'mira-native-module-'));
  try{
    const input=join(dir,'App.mira'),lib=join(dir,'Layout.mira');
    const contract='module Layout; interface Pixels :: Number where _ >= 0 AND _ <= 4096; Size :: Fixed (Pixels) = _ | Fill = "fill" | Auto = "auto"; implementation';
    writeFileSync(lib,contract);
    const source='module App; import Layout {Pixels; Size => Dimension; Fixed: => Px: ; Fill; Auto;}; n (Pixels) = 12.5; label: s (Dimension) -> Number = match: s {fixed: {p | p + 0}, fill: {| 100}, auto: {| 0}}; result = {width: (Px: n), label: (label: (Px: n)), other: Fill};';
    writeFileSync(input,source);
    const run=(...args)=>spawnSync('node',['dist/mira.cjs',input,...args],{encoding:'utf8'});
    const report=()=>{const r=run('--interfaces');assert.equal(r.status,0,r.stderr);return JSON.parse(r.stdout).interfaces.find(m=>m.module==='Layout');};
    const before=report();
    assert.deepEqual(before.surface.types.find(x=>x.name==='Size').schema.representation,{kind:'Native',cases:[{tag:'Auto',value:'auto'},{tag:'Fill',value:'fill'},{tag:'Fixed',domain:'number'}]});
    for(const target of ['js','php']){
      const built=run(target,'--checked','--tree-shake');
      assert.equal(built.status,0,built.stderr);
      const name='__miraModule_v_417070202F20726573756C74';
      const actual=target==='js'?spawnSync('node',['-e',built.stdout+'\nconsole.log(JSON.stringify('+name+'));'],{encoding:'utf8'}):
        spawnSync('php',['-r',built.stdout.replace(/^<\?php/,'')+'\necho json_encode($'+name+');'],{encoding:'utf8'});
      assert.equal(actual.status,0,actual.stderr);
      assert.deepEqual(JSON.parse(actual.stdout),{width:12.5,label:12.5,other:'fill'});
    }
    writeFileSync(lib,contract.replace('Fill = "fill"','Fill = "stretch"'));
    assert.notEqual(report().fingerprint,before.fingerprint);
  }finally{rmSync(dir,{recursive:true,force:true});}
});


test('0.99 closed optional record schemas preserve presence, types and nominal identity',()=>{
  const source='Style :: {name: Text, padding?: Number, color?: Text}; empty (Style) = {name: "base"}; padded (Style) = {name: "padded", padding: 12}; colored (Style) = {name: "colored", color: "#ff0000"}; styles = [empty, padded, colored]; title: s (Style) = s ~ name; read: s ({name: Text, padding?: Number, color?: Text}) = s ~ name; a = read: {name: "a"}; b = read: padded; changed = update: empty, with: {padding: 16}; c = title: changed;';
  const types=check(source);
  assert.equal(types.empty,'Style');
  assert.equal(types.styles,'[Style]');
  assert.equal(types.changed,'Style');
  assert.equal(types.a,'Text');
  assert.equal(types.b,'Text');
  assert.equal(types.c,'Text');
  assert.equal(check('Style :: {padding?: Number}; empty (Style) = {};').empty,'Style');
  for(const extra of [
    'bad (Style) = {padding: 12};',
    'bad (Style) = {name: "x", paddding: 12};',
    'bad (Style) = {name: "x", padding: "12"};',
    'bad = empty ~ padding;',
    'bad: s (Style) = s ~ color;',
    'bad = update: empty, with: {padding: "16"};',
    'bad = update: empty, with: {extra: 1};',
    'bad = read: {name: "a", extra: 1};',
    'Maybe Name :: {name?: Text, padding?: Number}; other (Maybe Name) = {}; bad = read: other;',
    'Other :: {name: Text, padding?: Number, color?: Text}; other (Other) = {name: "x"}; bad (Style) = other;',
    'bad: s ({name: Text}) = s ~ name; bad result = bad: empty;',
    'bad: s (~ Style) = s ~ name;'
  ])assert.throws(()=>check(source+extra),undefined,extra);
  for(const invalid of [
    'Bad :: {name: Text, name?: Text};',
    'Bad :: {name?: Text, name: Text};',
    'x = {padding?: 12};'
  ])assert.throws(()=>check(invalid),undefined,invalid);
});

test('0.99 optional record schemas compose with parametric records and native variants',()=>{
  const source='Pixels :: Number where _ >= 0 AND _ <= 4096; Size :: Fixed (Pixels) = _ | Fill = "fill" | Auto = "auto"; Style :: {width?: Size, padding?: Pixels}; s (Style) = {width: Fill}; n (Pixels) = 12; changed = update: s, with: {padding: n}; Box (T) :: {value: T, hint?: T}; box (Box (Text)) = {value: "a"}; result = box ~ value;';
  const types=check(source);
  assert.equal(types.s,'Style');
  assert.equal(types.changed,'Style');
  assert.equal(types.result,'Text');
  assert.throws(()=>check(source+'bad (Style) = {width: "fill"};'));
  assert.throws(()=>check(source+'bad (Box (Text)) = {value: "x", hint: 2};'));
  assert.throws(()=>check(source+'bad = box ~ hint;'));
});

test('0.99 optional records erase to existing native records and update immutably',()=>{
  const dir=mkdtempSync(join(tmpdir(),'mira-optional-records-'));
  try{
    const input=join(dir,'program.mira');
    const typed='Style :: {name: Text, padding?: Number, color?: Text}; original (Style) = {name: "base"}; changed = update: original, with: {padding: 12}; result = {original: original, changed: changed, title: (changed ~ name)};';
    const bare='original = {name: "base"}; changed = update: original, with: {padding: 12}; result = {original: original, changed: changed, title: (changed ~ name)};';
    for(const target of ['js','php']){
      const build=(source,flags)=>{writeFileSync(input,source);return spawnSync('node',['dist/mira.cjs',input,target,...flags],{encoding:'utf8'});};
      const checked=build(typed,['--checked']),ordinary=build(bare,[]);
      assert.equal(checked.status,0,checked.stderr);
      assert.equal(ordinary.status,0,ordinary.stderr);
      assert.equal(checked.stdout,ordinary.stdout);
      const r=target==='js'?spawnSync('node',['-e',checked.stdout+'\nconsole.log(JSON.stringify(result));'],{encoding:'utf8'}):
        spawnSync('php',['-r',checked.stdout.replace(/^<\?php/,'')+'\necho json_encode($result);'],{encoding:'utf8'});
      assert.equal(r.status,0,r.stderr);
      assert.deepEqual(JSON.parse(r.stdout),{original:{name:'base'},changed:{name:'base',padding:12},title:'base'});
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('0.99 optional field presence is public ABI and required/optional signature differences fail',()=>{
  const dir=mkdtempSync(join(tmpdir(),'mira-optional-abi-'));
  try{
    const input=join(dir,'program.mira');
    const source='module Lib; interface Style :: {name: Text, padding?: Number}; title: :: ({name: Text, padding?: Number}) -> Text; implementation title: s ({name: Text, padding?: Number}) = s ~ name;';
    const report=src=>{writeFileSync(input,src);return spawnSync('node',['dist/mira.cjs',input,'--interfaces'],{encoding:'utf8'});};
    const a=report(source);
    assert.equal(a.status,0,a.stderr);
    const first=JSON.parse(a.stdout).interfaces[0];
    const fields=first.surface.types.find(x=>x.name==='Style').schema.base.fields;
    assert.deepEqual(fields,[{name:'name',type:{kind:'Text'}},{name:'padding',type:{kind:'Number'},optional:true}]);
    const b=report(source.replace('Style :: {name: Text, padding?: Number}','Style :: {name: Text, padding: Number}'));
    assert.equal(b.status,0,b.stderr);
    assert.notEqual(JSON.parse(b.stdout).interfaces[0].fingerprint,first.fingerprint);
    const c=report(source.replace('Style :: {name: Text, padding?: Number}','Style :: {padding?: Number, name: Text}'));
    assert.equal(c.status,0,c.stderr);
    assert.equal(JSON.parse(c.stdout).interfaces[0].fingerprint,first.fingerprint);
    const bad=report(source.replace('title: s ({name: Text, padding?: Number})','title: s ({name: Text, padding: Number})'));
    assert.notEqual(bad.status,0);
  }finally{rmSync(dir,{recursive:true,force:true});}
});


test('0.100 safe optional access reuses the visible nominal Option and payload type',()=>{
  const source='Option (T) :: Some (T) | None; Style :: {name: Text, padding?: Number, active?: Boolean}; original (Style) = {name: "base"}; padded (Style) = {name: "padded", padding: 0, active: false}; missing = original ~? padding; present = padded ~? padding; flag = padded ~? active; read: s (Style) -> Number = match: (s ~? padding) {some: {p | p}, none: {| 12}}; result = read: padded;';
  const types=check(source);
  assert.equal(types.missing,'Option (Number)');
  assert.equal(types.present,'Option (Number)');
  assert.equal(types.flag,'Option (Boolean)');
  assert.equal(types.result,'Number');
  for(const extra of [
    'bad = original ~ padding;',
    'bad = original ~? typo;',
    'bad = original ~? name;',
    'bad = {padding: 12} ~? padding;',
    'bad = 12 ~? padding;',
    'bad: r = r ~? padding;',
    'bad (Option (Text)) = original ~? padding;',
    'bad = match: (original ~? padding) {some: {p | p}};',
    'bad = match: (original ~? padding) {some: {| 1}, none: {| 0}};'
  ])assert.throws(()=>check(source+extra),undefined,extra);
  for(const bad of [
    'Style :: {padding?: Number}; s (Style) = {}; x = s ~? padding;',
    'Option (T) :: Some (Text) | None; Style :: {padding?: Number}; s (Style) = {}; x = s ~? padding;',
    'Option (T) :: Some (T) | None (T); Style :: {padding?: Number}; s (Style) = {}; x = s ~? padding;'
  ])assert.throws(()=>check(bad),undefined,bad);
});

test('0.100 optional access evaluates once, distinguishes false and zero, and fuses immediate matches on JS/PHP',()=>{
  const dir=mkdtempSync(join(tmpdir(),'mira-safe-optional-'));
  try{
    const input=join(dir,'program.mira');
    const pre='Option (T) :: Some (T) | None; Style :: {padding?: Number, active?: Boolean, text?: Text}; original (Style) = {}; padded (Style) = {padding: 0, active: false, text: ""}; read: s (Style) -> Number = match: (s ~? padding) {some: {p | p}, none: {| 12}}; reversed: s (Style) -> Number = match: (s ~? padding) {none: {| 12}, some: {p | p}}; capture: s (Style) = {| match: (s ~? padding) {some: {p | p}, none: {| 12}}};';
    const source=pre+'result = {missing: (original ~? padding), zero: (padded ~? padding), flag: (padded ~? active), text: (padded ~? text), values: [(read: original), (read: padded), (reversed: original), (reversed: padded), (() >> (capture: padded))]};';
    const expected={missing:{tag:'None'},zero:{tag:'Some',value:0},flag:{tag:'Some',value:false},text:{tag:'Some',value:''},values:[12,0,12,0,0]};
    for(const target of ['js','php']){
      const run=src=>{writeFileSync(input,src);return spawnSync('node',['dist/mira.cjs',input,target,'--checked','--tree-shake'],{encoding:'utf8'});};
      const built=run(source);
      assert.equal(built.status,0,built.stderr);
      const r=target==='js'?spawnSync('node',['-e',built.stdout+'\nconsole.log(JSON.stringify(result));'],{encoding:'utf8'}):
        spawnSync('php',['-r',built.stdout.replace(/^<\?php/,'')+'\necho json_encode($result);'],{encoding:'utf8'});
      assert.equal(r.status,0,r.stderr);
      assert.deepEqual(JSON.parse(r.stdout),expected);
      const fused=run(pre+'result = read: padded;');
      assert.equal(fused.status,0,fused.stderr);
      const label=target==='js'?'function read(s)':'function read($s)';
      const body=fused.stdout.slice(fused.stdout.indexOf(label)).split('\n}')[0];
      assert.ok(body.includes(target==='js'?'Object.hasOwn':'array_key_exists'),body);
      assert.doesNotMatch(body,/['"]?(?:tag|Some|None)['"]?\s*[:=]|\.tag|\['tag'\]/);
      assert.equal((body.match(target==='js'?/Object\.hasOwn/g:/array_key_exists/g)||[]).length,1,body);
      const once=run(pre+'make: n (Number) -> Style = {padding: n}; result = match: ((make: 0) ~? padding) {some: {p | p}, none: {| 12}};');
      assert.equal(once.status,0,once.stderr);
      assert.equal((once.stdout.match(/make\(0\)/g)||[]).length,1);
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('0.100 safe access imports standard Option by nominal identity',async()=>{
  const {readFileSync}=await import('node:fs');
  const dir=mkdtempSync(join(tmpdir(),'mira-optional-import-'));
  try{
    mkdirSync(join(dir,'Data'));
    writeFileSync(join(dir,'Data','Outcome.mira'),readFileSync('lib/common/Data/Outcome.mira','utf8'));
    const input=join(dir,'App.mira');
    const source='module App; import Data / Outcome {Option;}; Style :: {padding?: Number}; s (Style) = {padding: 2}; value = s ~? padding; result = match: value {some: {p | p}, none: {| 0}};';
    writeFileSync(input,source);
    const checkResult=spawnSync('node',['dist/mira.cjs',input,'--check'],{encoding:'utf8'});
    assert.equal(checkResult.status,0,checkResult.stderr);
    assert.equal(JSON.parse(checkResult.stdout).find(x=>x.name==='App / value').schema.name,'Data / Outcome / Option');
    for(const target of ['js','php']){
      const built=spawnSync('node',['dist/mira.cjs',input,target,'--checked','--tree-shake'],{encoding:'utf8'});
      assert.equal(built.status,0,built.stderr);
      const name='__miraModule_v_417070202F20726573756C74';
      const r=target==='js'?spawnSync('node',['-e',built.stdout+'\nconsole.log('+name+');'],{encoding:'utf8'}):
        spawnSync('php',['-r',built.stdout.replace(/^<\?php/,'')+'\necho '+ '$'+name+';'],{encoding:'utf8'});
      assert.equal(r.status,0,r.stderr);assert.equal(r.stdout.trim(),'2');
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});


test('0.101 presence facts preserve nominal identity and lexical shadowing',()=>{
  const source='Option (T) :: Some (T) | None; Style :: {padding?: Number, color?: Text}; original (Style) = {}; padded (Style) = {padding: 12}; alias = padded; updated = update: original, with: {padding: 0}; again = update: updated, with: {color: "red"}; a = padded ~ padding; b = alias ~ padding; c = updated ~ padding; d = again ~ color; local = () >> {| s (Style) = {padding: 7}; copy = s; nested = {| copy ~ padding}; () >> nested}; from unknown: s (Style) = (update: s, with: {padding: 9}) ~ padding; shadow: padded (Style) = padded ~? padding;';
  const types=check(source);
  assert.equal(types.alias,'Style');
  assert.equal(types.updated,'Style');
  assert.equal(types.again,'Style');
  for(const key of ['a','b','c','local'])assert.equal(types[key],'Number');
  assert.equal(types.d,'Text');
  assert.equal(types['from unknown:'],'(Style) -> Number');
  assert.equal(types['shadow:'],'(Style) -> Option (Number)');
  for(const extra of [
    'bad = original ~ padding;',
    'bad = updated ~ color;',
    'bad: padded (Style) = padded ~ padding;',
    'bad = () >> {| padded (Style) = {}; padded ~ padding};',
    'bad: s (Style) = s ~ padding;',
    'factory: n (Number) -> Style = {padding: n}; bad = (factory: 4) ~ padding;'
  ])assert.throws(()=>check(source+extra),undefined,extra);
  const branch=source+'choose: b (Boolean) = if (b) then padded else updated; joined = if (true) then padded else updated; result = joined ~ padding;';
  assert.equal(check(branch).result,'Number');
  assert.throws(()=>check(source+'joined = if (true) then padded else original; result = joined ~ padding;'));
  assert.throws(()=>check(source+'bad = () >> {| s (Style) = {padding: 1}; f = {s (Style) | s ~ padding}; f};'));
});

test('0.101 proven optional fields remove checks without changing native JS/PHP values',()=>{
  const dir=mkdtempSync(join(tmpdir(),'mira-presence-'));
  try{
    const input=join(dir,'program.mira');
    const source='Option (T) :: Some (T) | None; Style :: {padding?: Number, active?: Boolean}; a (Style) = {padding: 0, active: false}; b (Style) = {}; c = update: b, with: {padding: 12}; read: s (Style) -> Number = (update: s, with: {padding: 9}) ~ padding; direct = a ~ padding; flag = a ~ active; retained = a ~? padding; matched = match: (c ~? padding) {none: {| 99}, some: {p | p}}; local = () >> {| s (Style) = {padding: 8}; f = {| s ~ padding}; () >> f}; result = {direct: direct, flag: flag, retained: retained, matched: matched, local: local, updated: (read: b), original: b};';
    for(const target of ['js','php']){
      const run=src=>{writeFileSync(input,src);return spawnSync('node',['dist/mira.cjs',input,target,'--checked','--tree-shake'],{encoding:'utf8'});};
      const built=run(source);
      assert.equal(built.status,0,built.stderr);
      assert.doesNotMatch(built.stdout,/Object\.hasOwn|array_key_exists|Missing record field/);
      const r=target==='js'?spawnSync('node',['-e',built.stdout+'\nconsole.log(JSON.stringify(result));'],{encoding:'utf8'}):
        spawnSync('php',['-r',built.stdout.replace(/^<\?php/,'')+'\necho json_encode($result);'],{encoding:'utf8'});
      assert.equal(r.status,0,r.stderr);
      assert.deepEqual(JSON.parse(r.stdout),{direct:0,flag:false,retained:{tag:'Some',value:0},matched:12,local:8,updated:9,original:target==='js'?{}:[]});
      const unknown=run('Option (T) :: Some (T) | None; Style :: {padding?: Number}; read: s (Style) = match: (s ~? padding) {some: {p | p}, none: {| 7}}; s (Style) = {}; result = read: s;');
      assert.equal(unknown.status,0,unknown.stderr);
      assert.match(unknown.stdout,target==='js'?/Object\.hasOwn/:/array_key_exists/);
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});


test('0.102 finite text refinements prove literal choices without implicit runtime validation',()=>{
  const source='Alignment :: Text where _ == "start" OR _ == "center" OR _ == "end"; Middle :: Alignment where _ == "center"; raw = "center"; a (Alignment) = raw; m (Middle) = a; copy (Alignment) = m; read: x (Alignment) -> Text = x; result = read: a; choose: b (Boolean) -> Alignment = if (b) then "start" else "end"; local = () >> {| local raw = "start"; x (Alignment) = local raw; x};';
  const types=check(source);
  assert.equal(types.a,'Alignment');
  assert.equal(types.m,'Middle');
  assert.equal(types.copy,'Alignment');
  assert.equal(types.result,'Text');
  assert.equal(types.local,'Alignment');
  assert.equal(types['choose:'],'(Boolean) -> Alignment');
  for(const [extra,pattern] of [
    ['bad (Alignment) = "middle";',/text refinement violated/],
    ['bad: x (Text) -> Alignment = x;',/text refinement not statically proven/],
    ['bad = read: "center";',/expected Alignment/],
    ['Other :: Text where _ == "center"; other (Other) = "center"; bad (Alignment) = other;',/expected Alignment/],
    ['Empty :: Middle where _ == "end";',/Empty text refinement/],
    ['bad (Alignment) = 1;',/expected Text/],
    ['bad: b (Boolean) -> Alignment = if (b) then "start" else "bad";',/text refinement not statically proven/],
    ['bad: raw (Text) -> Alignment = raw;',/text refinement not statically proven/]
  ])assert.throws(()=>check(source+extra),pattern,extra);
  for(const invalid of ['X :: Text where _ == 1;','X :: Text where _ != "x";','X :: Text where _ == "x" AND _ == "y";'])
    assert.throws(()=>check(invalid),undefined,invalid);
});

test('0.102 text refinements erase to native Text and explicit validation uses strict membership on JS/PHP',()=>{
  const dir=mkdtempSync(join(tmpdir(),'mira-text-refinement-'));
  try{
    const input=join(dir,'program.mira');
    const prefix='Alignment :: Text where _ == "start" OR _ == "center" OR _ == "0" OR _ == "01" OR _ == "" OR _ == "è";';
    const source=prefix+'Result (T, E) :: Ok (T) | Err (E); raw = "center"; a (Alignment) = raw; parse: x (Text) = validate: (x), as: (Alignment); read: v (Alignment) -> Text = v; label: x (Text) -> Text = validate: (x), as: (Alignment), then: {v | read: v}, else: {e | "invalid"}; result = {value: a, valid: (parse: "0"), invalid: (parse: "00"), empty: (parse: ""), unicode: (parse: "è"), numeric: (validate: (0), as: (Alignment)), label: (label: "bad")};';
    const expected={value:'center',valid:{tag:'Ok',value:'0'},invalid:{tag:'Err',value:'Invalid text value'},empty:{tag:'Ok',value:''},unicode:{tag:'Ok',value:'è'},numeric:{tag:'Err',value:'Invalid text value'},label:'invalid'};
    for(const target of ['js','php']){
      const build=(src,flags)=>{writeFileSync(input,src);return spawnSync('node',['dist/mira.cjs',input,target,...flags],{encoding:'utf8'});};
      const checked=build(prefix+'raw = "center"; a (Alignment) = raw;',['--checked']);
      const bare=build('raw = "center"; a = raw;',[]);
      assert.equal(checked.status,0,checked.stderr);
      assert.equal(checked.stdout,bare.stdout);
      const invalid=build(prefix+'bad: x (Text) -> Alignment = x;',['--checked']);
      assert.notEqual(invalid.status,0);
      assert.match(invalid.stderr,/text refinement not statically proven/);
      const built=build(source,['--checked','--tree-shake']);
      assert.equal(built.status,0,built.stderr);
      assert.match(built.stdout,/===/);
      const executed=target==='js'?spawnSync('node',['-e',built.stdout+'\nconsole.log(JSON.stringify(result));'],{encoding:'utf8'}):
        spawnSync('php',['-r',built.stdout.replace(/^<\?php/,'')+'\necho json_encode($result);'],{encoding:'utf8'});
      assert.equal(executed.status,0,executed.stderr);
      assert.deepEqual(JSON.parse(executed.stdout),expected);
      const constant=build(prefix+'Result (T, E) :: Ok (T) | Err (E); result = validate: ("start"), as: (Alignment);',['--checked','--tree-shake']);
      assert.equal(constant.status,0,constant.stderr);
      assert.doesNotMatch(constant.stdout,/===/);
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('0.102 public text refinement fingerprints canonicalize choice order and reject changes',()=>{
  const dir=mkdtempSync(join(tmpdir(),'mira-text-abi-'));
  try{
    const input=join(dir,'program.mira');
    const source='module Lib; interface Alignment :: Text where _ == "start" OR _ == "center"; value (Alignment); implementation value = "start";';
    const report=src=>{writeFileSync(input,src);const r=spawnSync('node',['dist/mira.cjs',input,'--interfaces'],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);return JSON.parse(r.stdout).interfaces[0];};
    const first=report(source);
    assert.deepEqual(first.surface.types.find(t=>t.name==='Alignment').schema.base,{kind:'TextRefined',base:{kind:'Text'},choices:['center','start']});
    assert.equal(report(source.replace('_ == "start" OR _ == "center"','_ == "center" OR _ == "start" OR _ == "start"')).fingerprint,first.fingerprint);
    assert.notEqual(report(source.replace('_ == "center"','_ == "end"')).fingerprint,first.fingerprint);
  }finally{rmSync(dir,{recursive:true,force:true});}
});


test('0.103 typed GUI styles use the ordinary checker and preserve the native descriptor',async()=>{
  const {readFileSync}=await import('node:fs');
  const dir=mkdtempSync(join(tmpdir(),'mira-typed-gui-'));
  try{
    mkdirSync(join(dir,'lib'));
    for(const file of ['gui.mira','gui-typed-styles.mira','grammar.mira'])writeFileSync(join(dir,'lib',file),readFileSync('lib/'+file,'utf8'));
    const input=join(dir,'program.mira');
    const source="import \"lib/gui.mira\"; import \"lib/gui-typed-styles.mira\"; px (GUI Pixels) = 12; weight (GUI Font Weight) = 600; flex amount (GUI Flex) = 1; border (GUI Border Style) = \"solid\"; justify value (GUI Justify) = \"space-between\"; wrapping (GUI Wrap) = \"nowrap\"; text alignment (GUI Text Align) = \"center\"; shadow value (GUI Shadow) = \"soft\"; panel (GUI Style) = {padding: px, margin: px, gap: px, radius: px, borderWidth: px, fontSize: px, fontWeight: weight, flex: flex amount, width: Style Fill, minWidth: (Style Fixed: px), maxWidth: Style Auto, borderStyle: border, align: Align Center, justify: justify value, wrap: wrapping, textAlign: text alignment, shadow: shadow value}; extra (GUI Style) = {}; layers (Style Layers) = [panel, extra]; result = styled: (text: \"Mira\"), with styles: layers;";
    const run=(src,...flags)=>{writeFileSync(input,src);return spawnSync('node',['dist/mira.cjs',input,...flags],{encoding:'utf8',maxBuffer:16*1024*1024});};
    const checked=run(source,'--check');assert.equal(checked.status,0,checked.error?.message || checked.stderr);
    const rows=JSON.parse(checked.stdout);assert.equal(rows.find(x=>x.name==='layers').type,'Style Layers');
    for(const bad of ['bad (GUI Pixels) = 4097;','bad (GUI Font Weight) = 600.5;','bad (GUI Style) = {padding: "12"};','bad (GUI Style) = {paddding: px};','bad (GUI Style) = {width: "fill"};','bad (GUI Style) = {color: "#fff"};','bad (GUI Wrap) = "anything";','bad = styled: (text: "x"), with styles: [{padding: 12}];'])assert.notEqual(run(source+bad,'--check').status,0,bad);
    for(const target of ['js','php']){
      const built=run(source,target,'--checked','--tree-shake');assert.equal(built.status,0,built.stderr);
      const executed=target==='js'?spawnSync('node',['-e',built.stdout+'\nconsole.log(JSON.stringify(result));'],{encoding:'utf8'}):spawnSync('php',['-r',built.stdout.replace(/^<\?php/,'')+'\necho json_encode($result);'],{encoding:'utf8'});
      assert.equal(executed.status,0,executed.stderr);
      const descriptor=JSON.parse(executed.stdout);
      assert.deepEqual(descriptor,{type:'styled',view:{type:'text',text:'Mira'},styles:[{padding:12,margin:12,gap:12,radius:12,borderWidth:12,fontSize:12,fontWeight:600,flex:1,width:'fill',minWidth:12,maxWidth:'auto',borderStyle:'solid',align:'center',justify:'space-between',wrap:'nowrap',textAlign:'center',shadow:'soft'},target==='js'?{}:[]]});
    }
    const typed=readFileSync(join(dir,'lib','gui-typed-styles.mira'),'utf8');
    writeFileSync(join(dir,'lib','gui-typed-styles.mira'),typed.replace('type: "styled"','type: "forged"'));
    assert.notEqual(run(source+'root = column: [result];','--check').status,0);
  }finally{rmSync(dir,{recursive:true,force:true});}
});


test('0.106 CLI resolves nested grammar imports and checks all GUI color properties',async()=>{
  const {readFileSync}=await import('node:fs');
  const dir=mkdtempSync(join(tmpdir(),'mira-color-gui-'));
  try{
    mkdirSync(join(dir,'lib'));
    for(const file of ['gui.mira','gui-typed-styles.mira','grammar.mira'])writeFileSync(join(dir,'lib',file),readFileSync('lib/'+file,'utf8'));
    const input=join(dir,'program.mira');
    const source='import "lib/gui.mira"; import "lib/gui-typed-styles.mira"; ink (GUI Color) = "#aBcD"; paper (GUI Color) = "transparent"; stroke (GUI Color) = "currentColor"; panel (GUI Style) = {color: ink, background: paper, borderColor: stroke}; layers (Style Layers) = [panel]; result = styled: (text: "Mira"), with styles: layers;';
    const run=(src,...flags)=>{writeFileSync(input,src);return spawnSync('node',['dist/mira.cjs',input,...flags],{encoding:'utf8',maxBuffer:16*1024*1024});};
    for(const src of [source,source.replace('import "lib/gui.mira"; import "lib/gui-typed-styles.mira";','import "lib/gui-typed-styles.mira"; import "lib/gui.mira";'), 'import "lib/grammar.mira"; '+source]){
      const checked=run(src,'--check');assert.equal(checked.status,0,checked.error?.message || checked.stderr);
      for(const target of ['js','php']){
        const built=run(src,target,'--checked','--tree-shake');assert.equal(built.status,0,built.stderr);
        assert.doesNotMatch(built.stdout,/transitions|miraGrammarMatches|gui_hex_digit|gui_color_grammar/);
        const r=target==='js'?spawnSync('node',['-e',built.stdout+'\nconsole.log(JSON.stringify(result));'],{encoding:'utf8'}):spawnSync('php',['-r',built.stdout.replace(/^<\?php/,'')+'\necho json_encode($result);'],{encoding:'utf8'});
        assert.equal(r.status,0,r.stderr);
        assert.deepEqual(JSON.parse(r.stdout),{type:'styled',view:{type:'text',text:'Mira'},styles:[{color:'#aBcD',background:'transparent',borderColor:'currentColor'}]});
      }
    }
    for(const value of ['red','#12','#12345','#ggg','Transparent','currentcolor',''])assert.notEqual(run(source+'bad (GUI Color) = '+JSON.stringify(value)+';','--check').status,0,value);
    const grammar=readFileSync(join(dir,'lib','grammar.mira'),'utf8');
    writeFileSync(join(dir,'lib','grammar.mira'),grammar.replace('Literal: value;','Literal: "";'));
    const forged=source.replace('ink (GUI Color) = "#aBcD"','ink (GUI Color) = ""').replace('paper (GUI Color) = "transparent"','paper (GUI Color) = ""').replace('stroke (GUI Color) = "currentColor"','stroke (GUI Color) = ""');
    assert.notEqual(run(forged+'root = column: [result];','--check').status,0,'modified grammar cannot grant trusted View');
  }finally{rmSync(dir,{recursive:true,force:true});}
});


test('0.107 list cardinality uses existing numeric intervals and immutable facts',()=>{
  const source='Small :: [Number] where (length of: _) >= 1 AND (length of: _) <= 3; raw = [1, 2]; first (Small) = raw; expanded = append: 3, to: first; next (Small) = expanded; mapped = collect: next, with: {x | x + 1}; mapped small (Small) = mapped; local = () >> {| xs = [1, 2]; ys = xs; local small (Small) = ys; local small}; choose: b (Boolean) -> Small = if (b) then [1] else [1, 2];';
  const types=check(source);
  for(const name of ['first','next','mapped small','local'])assert.equal(types[name],'Small');
  for(const extra of [
    'bad (Small) = [];',
    'bad (Small) = [1, 2, 3, 4];',
    'bad (Small) = ["1"];',
    'bad: xs ([Number]) -> Small = xs;',
    'bad: b (Boolean) -> Small = if (b) then [1] else [1, 2, 3, 4];',
    'bad (Small) = append: 4, to: next;',
    'bad: xs (Small) -> Small = append: 4, to: xs;',
    'Other :: [Number] where (length of: _) <= 3; other (Other) = [1]; bad (Small) = other;'
  ])assert.throws(()=>check(source+extra),undefined,extra);
  for(const bad of [
    'Impossible :: [Number] where (length of: _) < 0;',
    'Impossible :: [Number] where (length of: _) == 1.5;',
    'Impossible :: Number where (length of: _) <= 3;',
    'Impossible :: [Number] where (length of: _) >= 3 AND (length of: _) <= 2;'
  ])assert.throws(()=>check(bad),undefined,bad);
  assert.equal(check('Bounded :: [Number] where (length of: _) <= 2; a (Bounded) = []; b (Bounded) = [1, 2];').b,'Bounded');
});

test('0.107 cardinality validation preserves item type and executes on both targets',()=>{
  const dir=mkdtempSync(join(tmpdir(),'mira-list-cardinality-'));
  try{
    const input=join(dir,'program.mira');
    const pre='Result (T,E) :: Ok (T) | Err (E); Small :: [Number] where (length of: _) >= 1 AND (length of: _) <= 3;';
    const source=pre+'parse: xs ([Number]) = validate: (xs), as: (Small); read: xs (Small) -> [Number] = xs; handle: xs ([Number]) -> [Number] = validate: (xs), as: (Small), then: {v | read: v}, else: {e | []}; result = {ok: (parse: [1, 2]), empty: (parse: []), long: (parse: [1, 2, 3, 4]), literal: (validate: ([3]), as: (Small)), fallback: (handle: [])};';
    const expected={ok:{tag:'Ok',value:[1,2]},empty:{tag:'Err',value:'Invalid list cardinality'},long:{tag:'Err',value:'Invalid list cardinality'},literal:{tag:'Ok',value:[3]},fallback:[]};
    for(const target of ['js','php']){
      const run=(src,...flags)=>{writeFileSync(input,src);return spawnSync('node',['dist/mira.cjs',input,target,...flags],{encoding:'utf8'});};
      const built=run(source,'--checked','--tree-shake');assert.equal(built.status,0,built.stderr);
      assert.match(built.stdout,target==='js'?/\.length/:/\\count\(/);
      const r=target==='js'?spawnSync('node',['-e',built.stdout+'\nconsole.log(JSON.stringify(result));'],{encoding:'utf8'}):spawnSync('php',['-r',built.stdout.replace(/^<\?php/,'')+'\necho json_encode($result);'],{encoding:'utf8'});
      assert.equal(r.status,0,r.stderr);assert.deepEqual(JSON.parse(r.stdout),expected);
      const folded=run(pre+'result = validate: ([1]), as: (Small);','--checked','--tree-shake');
      assert.equal(folded.status,0,folded.stderr);assert.doesNotMatch(folded.stdout,/\.length|\\count\(|array_is_list|Array.isArray/);
      const erased=run(pre+'result (Small) = [1, 2];','--checked','--tree-shake');
      const plain=run('Result (T,E) :: Ok (T) | Err (E); result = [1, 2];','--checked','--tree-shake');
      assert.equal(erased.status,0,erased.stderr);assert.equal(erased.stdout,plain.stdout);
      for(const bad of ['bad = validate: (["x"]), as: (Small);','bad = validate: (42), as: (Small);','bad = validate: ({x: 1}), as: (Small);'])assert.notEqual(run(pre+bad,'--checked').status,0,bad);
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('Cozy GUI checked constructors accept typed controlled values and reject wrong updater signatures',()=>{
  const gui=readFileSync('lib/gui.mira','utf8')+'\n';
  const program=`
cozy view: n = column: [
  slider: "Percent", value: (n ~ amount), update: {old, v | update: old, with: {amount: v}},
  toggle: "Active", checked: (n ~ active), update: {old, v | update: old, with: {active: v}},
  tabs: "Tab", value: (n ~ tab), options: ["A", "B"], update: {old, v | update: old, with: {tab: v}},
  stepper: "Count", value: (n ~ count), update: {old, v | update: old, with: {count: v}},
  led: (n ~ tab)
];
result = state: {amount: 65, active: true, tab: "A", count: 0}, view: (cozy view: _);
`;
  assert.doesNotThrow(()=>check(gui+program));
  for(const bad of [
    program.replace('value: (n ~ amount)','value: "65"'),
    program.replace('checked: (n ~ active)','checked: 1'),
    program.replace('options: ["A", "B"]','options: [1, 2]'),
    program.replace('value: (n ~ count)','value: false'),
    program.replace('with: {amount: v}','with: {amount: "bad"}')
  ])assert.throws(()=>check(gui+bad),undefined,bad);
});


test('Core Lists: length returns Integer and shares cardinality facts with refinements',()=>{
  const source='Small :: [Number] where (length of: _) >= 1 AND (length of: _) <= 3; Count :: Integer where _ >= 1 AND _ <= 3; Exact :: Integer where _ == 2; xs (Small) = [1,2]; n = length of: xs; length fn = (length of: _); generic length: items = length of: items; bounded length: items (Small) -> Count = length of: items; exact (Exact) = length of: [1,2]; empty = length of: [];';
  const t=check(source);
  assert.equal(t.n,'Integer');assert.equal(t.empty,'Integer');assert.equal(t.exact,'Exact');
  assert.match(t['generic length:'],/Integer$/);assert.match(t['length fn'],/Integer$/);
  assert.throws(()=>check('bad = length of: "abc";'));
  assert.throws(()=>check('bad = length of: {a: 2};'));
  assert.throws(()=>check('Exact :: Integer where _ == 2; bad (Exact) = length of: [1];'));
  assert.throws(()=>check('Exact :: Integer where _ == 2; unknown: items ([Number]) -> Exact = length of: items;'));
});


test('Core Lists: any/all infer Boolean and reject non-Boolean predicates',()=>{
  const t=check('Small :: [Number] where (length of: _) <= 3; xs (Small) = [1,2]; a = any: xs, satisfies: (_ > 1); b = all: ["a","b"], satisfy: (_ != ""); pred = (any: _, satisfies: (_ > 0)); empty = all: [], satisfy: {_ | false};');
  for(const name of ['a','b','empty'])assert.equal(t[name],'Boolean');
  assert.match(t.pred,/Boolean$/);
  for(const source of ['a = any: [1], satisfies: {x | x};','a = all: [1], satisfy: {x | "yes"};','a = any: "x", satisfies: {x | true};','a = all: [1], satisfy: {x (Text) | true};'])assert.throws(()=>check(source),undefined,source);
});


test('Core index: lookup preserves nominal text key and value identity',()=>{
 const prefix='Node Id :: Text; Edge Id :: Text; Node :: {id: Node Id, value: Number}; nid (Node Id) = "n"; eid (Edge Id) = "n"; n (Node) = {id:nid,value:42}; node key: item (Node) -> Node Id = item ~ id; lookup = index: [n], by: (node key: _); ';
 assert.doesNotThrow(()=>check(prefix+'result = nid >> lookup;'));
 assert.throws(()=>check(prefix+'result = eid >> lookup;'));
 assert.throws(()=>check(prefix+'result = "n" >> lookup;'));
 assert.throws(()=>check('lookup = index: [1,2], by: {x | x};'));
 assert.throws(()=>check('lookup = index: [1], by: {x (Text) | x};'));
 const t=check('lookup = index: ["a","b"], by: {x | x}; result = "a" >> lookup;');
 assert.equal(t.result,'[Text]');
});


test('explicit function types: value, higher-order parameter, returned closure, nullary and multiple parameters',()=>{
 const source="apply twice: value (Number), with: f ((Number) -> Number) -> Number =\n  (value >> f) >> f;\ndouble ((Number) -> Number) = {x | x * 2};\nresult = apply twice: 3, with: double;\n"+' make adder: n (Number) -> (Number) -> Number = {x | x + n}; add three = make adder: 3; a = 4 >> add three; zero (() -> Number) = {| 7}; b = () >> zero; pair ((Number, Number) -> Number) = {x,y | x + y}; c = fold: [1,2], with: pair, from: 0; nested ([(Number) -> Number]) = [double,add three]; d = {f: double};';
 const t=check(source);
 for(const key of ['result','a','b','c'])assert.equal(t[key],'Number');
 assert.equal(t.double,'(Number) -> Number');
 assert.match(t['make adder:'],/Number.*->.*Number.*->.*Number/);
 assert.match(t.nested,/Number.*->.*Number/);
 assert.doesNotThrow(()=>check('transform (T,U): value (T), with: f ((T) -> U) -> U = value >> f; result = transform: 2, with: {n | n > 0};'));
 assert.doesNotThrow(()=>check('f ({run: (Number) -> Number}) = {run: {x | x + 1}}; callback = f ~ run; result = 2 >> callback;'));
 assert.doesNotThrow(()=>check('result = 2 >> {x | local ((Number) -> Number) = {y | y + x}; 3 >> local};'));
});

test('explicit function types reject incompatible arity, input, output and nominal identity',()=>{
 const pre='Node Id :: Text; Edge Id :: Text; node (Node Id) = "n"; edge (Edge Id) = "n"; f ((Node Id) -> Node Id) = {x | x}; ';
 for(const bad of [
  'bad ((Number) -> Text) = {x | x + 1};',
  'bad ((Number) -> Number) = {x,y | x+y};',
  'bad (() -> Number) = {x | x};',
  'bad ((Number) -> Number) = {x (Text) | 1};',
  pre+'result = edge >> f;',
  pre+'bad ((Edge Id) -> Node Id) = f;',
  'bad ((Number, ) -> Number) = {x | x};',
  'bad ((Number)) = {x | x};',
  'bad ((Number) ->) = {x | x};'
 ])assert.throws(()=>check(bad),undefined,bad);
});

test('explicit function annotation erasure and execution on JS/PHP',()=>{
 const dir=mkdtempSync(join(tmpdir(),'mira-function-annotations-'));
 try{
  const input=join(dir,'program.mira');
  const typed="apply twice: value (Number), with: f ((Number) -> Number) -> Number =\n  (value >> f) >> f;\ndouble ((Number) -> Number) = {x | x * 2};\nresult = apply twice: 3, with: double;\n";
  const inferred='apply twice: value, with: f = (value >> f) >> f; double = {x | x * 2}; result = apply twice: 3, with: double;';
  for(const target of ['js','php']){
   const build=source=>{writeFileSync(input,source);return spawnSync('node',['dist/mira.cjs',input,target,'--checked'],{encoding:'utf8'})};
   const a=build(typed),b=build(inferred);assert.equal(a.status,0,a.stderr);assert.equal(b.status,0,b.stderr);assert.equal(a.stdout,b.stdout);
   const r=target==='js'?spawnSync('node',['-e',a.stdout+'\nconsole.log(JSON.stringify(result));'],{encoding:'utf8'}):spawnSync('php',['-r',a.stdout.replace(/^<\?php/,'')+'\necho json_encode($result);'],{encoding:'utf8'});
   assert.equal(r.status,0,r.stderr);assert.equal(JSON.parse(r.stdout),12);
  }
 }finally{rmSync(dir,{recursive:true,force:true})}
});

test('public contracts support nested function signatures and reject conflicting implementation',()=>{
 const dir=mkdtempSync(join(tmpdir(),'mira-function-contract-'));
 try{
  const file=join(dir,'Transform.mira'),app=join(dir,'App.mira');
  const prefix='module Transform; interface apply: with: :: (Number, (Number) -> Number) -> Number; implementation ';
  writeFileSync(app,'module App; import Transform {apply: with:;}; result = apply: 4, with: {x | x * 2};');
  for(const target of ['js','php']){
   writeFileSync(file,prefix+'apply: n (Number), with: f ((Number) -> Number) -> Number = n >> f;');
   const compile=()=>spawnSync('node',['dist/mira.cjs',app,target,'--checked'],{encoding:'utf8'});
   const ok=compile();assert.equal(ok.status,0,ok.stderr);
   writeFileSync(file,prefix+'apply: n (Number), with: f ((Text) -> Number) -> Number = 1;');
   const bad=compile();assert.notEqual(bad.status,0);assert.match(bad.stderr,/conflicts with public signature/);
  }
 }finally{rmSync(dir,{recursive:true,force:true})}
});

test('transparent aliases: parameterized, nested, nominal identity, local annotations and multiple instantiations',()=>{
 const source='Node Id :: Text; Edge Id :: Text; Position := Node Id; Predicate (T) := (T) -> Boolean; Transform (A,B) := (A) -> B; Values (T) := [T]; Entry (T) := {value: T}; Number Predicate := Predicate (Number); positive (Number Predicate) = {x | x > 0}; nonempty (Predicate (Text)) = {x | x != ""}; numbers (Values (Number)) = [1,2]; item (Entry (Text)) = {value:"ok"}; n (Position) = "node"; apply (A,B): value (A), with: f (Transform (A,B)) -> B = value >> f; result = apply: 3, with: positive; local result = () >> {| f (Number Predicate) = {x | x > 0}; 2 >> f};';
 const t=check(source);
 assert.equal(t.result,'Boolean');assert.equal(t['local result'],'Boolean');assert.equal(t.n,'Node Id');assert.equal(t.numbers,'[Number]');
 assert.equal(t.positive,'(Number) -> Boolean');assert.equal(t.nonempty,'(Text) -> Boolean');
});

test('transparent aliases reject unknown, cyclic, duplicate, reserved and incompatible types',()=>{
 for(const source of [
  'A := A; result = 1;',
  'A := B; B := A; result = 1;',
  'A := Number; A := Text; result = 1;',
  'A := Number; A :: Text; result = 1;',
  'A :: Number; A := Text; result = 1;',
  'Number := Text; result = 1;',
  'P (T) := (T) -> Boolean; x (P) = {n | true};',
  'P (T) := (T) -> Boolean; x (P (Number,Text)) = {n | true};',
  'P (T) := (T) -> Boolean; x (P (Number)) = {n | n+1};',
  'Node Id :: Text; Edge Id :: Text; Position := Node Id; e (Edge Id) = "x"; n (Position) = e;',
  'module A; interface P := Missing; implementation result = 1;',
  'module A; P := Missing; result = 1;'
 ])assert.throws(()=>check(source),undefined,source);
});

test('transparent aliases: identical checked emission and execution on JS/PHP',()=>{
 const dir=mkdtempSync(join(tmpdir(),'mira-type-alias-'));
 try {
  const file=join(dir,'program.mira');
  const aliased="Predicate (T) := (T) -> Boolean;\nNumber Predicate := Predicate (Number);\npositive (Number Predicate) = {x | x > 0};\nresult = select: [0, 3, 7], with: positive;\n";
  const expanded='positive ((Number) -> Boolean) = {x | x > 0}; result = select: [0, 3, 7], with: positive;';
  for(const target of ['js','php']){
   const build=source=>{writeFileSync(file,source);return spawnSync('node',['dist/mira.cjs',file,target,'--checked'],{encoding:'utf8'})};
   const a=build(aliased), b=build(expanded);assert.equal(a.status,0,a.stderr);assert.equal(b.status,0,b.stderr);assert.equal(a.stdout,b.stdout);
   const r=target==='js'?spawnSync('node',['-e',a.stdout+'\nconsole.log(JSON.stringify(result));'],{encoding:'utf8'}):spawnSync('php',['-r',a.stdout.replace(/^<\?php/,'')+'\necho json_encode($result);'],{encoding:'utf8'});
   assert.equal(r.status,0,r.stderr);assert.deepEqual(JSON.parse(r.stdout),[3,7]);
  }
 }finally{rmSync(dir,{recursive:true,force:true})}
});

test('separate signatures: generic aliases, before or after definition, complete signature aliases',()=>{
 const source="Transformation (A, B) := (A) -> B;\n\napply twice (T): with: ::\n  (T, Transformation (T, T)) -> T;\n\napply twice: value, with: f =\n  (value >> f) >> f;\n\nresult = apply twice: 3, with: {x | x * 2};\n";
 assert.equal(check(source).result,'Number');
 const after='increment: x = x+1; increment: :: (Number) -> Number; result = increment: 2;';
 assert.equal(check(after).result,'Number');
 const whole='Transformation (A,B) := (A) -> B; identity (T): :: Transformation (T,T); identity: x = x; n = identity: 3; s = identity: "ok";';
 const types=check(whole);assert.equal(types.n,'Integer');assert.equal(types.s,'Text');
 assert.equal(check('inc: :: (Number) -> Number; inc: x (Number) -> Number = x+1; result = inc: 2;').result,'Number');
});

test('separate signatures reject duplicates, missing bodies, wrong arity, conflicting annotations and invalid bodies',()=>{
 for(const [source,pattern] of [
  ['f: :: (Number) -> Number; f: :: (Number) -> Number; f: x = x;',/Duplicate separate signature/],
  ['f: :: (Number) -> Number; result = 1;',/Missing implementation/],
  ['f: with: :: (Number) -> Number; f: x, with: y = x;',/arity mismatch/],
  ['f: :: (Number) -> Number; f: x (Text) = x;',/conflicts with separate signature/],
  ['f: :: (Number) -> Text; f: x = x+1;',/Type check:/],
  ['f: :: (Number) -> Number; f: x = x; f: y = y;',/Duplicate implementation/],
  ['Scalar := Number; f: :: Scalar; f: x = x;',/Expected function type/],
  ['module Test; f: :: (Number) -> Number; result = 1;',/Missing implementation/]
 ])assert.throws(()=>check(source),pattern,source);
});

test('separate signatures emit identical checked JS/PHP to inline annotations',()=>{
 const dir=mkdtempSync(join(tmpdir(),'mira-separated-signatures-'));
 try{
  const file=join(dir,'program.mira');
  const separate="Transformation (A, B) := (A) -> B;\n\napply twice (T): with: ::\n  (T, Transformation (T, T)) -> T;\n\napply twice: value, with: f =\n  (value >> f) >> f;\n\nresult = apply twice: 3, with: {x | x * 2};\n";
  const inline='apply twice (T): value (T), with: f ((T) -> T) -> T = (value >> f) >> f; result = apply twice: 3, with: {x | x * 2};';
  for(const target of ['js','php']){
   const build=source=>{writeFileSync(file,source);return spawnSync('node',['dist/mira.cjs',file,target,'--checked'],{encoding:'utf8'})};
   const a=build(separate),b=build(inline);
   assert.equal(a.status,0,a.stderr);assert.equal(b.status,0,b.stderr);assert.equal(a.stdout,b.stdout);
   const result=target==='js'?spawnSync('node',['-e',a.stdout+'\nconsole.log(JSON.stringify(result));'],{encoding:'utf8'}):spawnSync('php',['-r',a.stdout.replace(/^<\?php/,'')+'\necho json_encode($result);'],{encoding:'utf8'});
   assert.equal(result.status,0,result.stderr);assert.equal(JSON.parse(result.stdout),12);
  }
 }finally{rmSync(dir,{recursive:true,force:true})}
});

test('modular aliases: public, renamed import, re-export, local annotations and nominal identity',()=>{
 const dir=mkdtempSync(join(tmpdir(),'mira-module-alias-'));
 try{
  const app=join(dir,'App.mira');
  writeFileSync(join(dir,'Types.mira'),'module Types; interface Node Id :: Text; Edge Id :: Text; Position := Node Id; Transform (A,B) := (A) -> B; implementation');
  writeFileSync(join(dir,'Facade.mira'),'module Facade; interface export Types {Transform => Mapping; Position; Node Id; Edge Id;}; implementation');
  const source='module App; import Facade {Mapping; Position; Node Id; Edge Id;}; Predicate := Mapping (Number,Boolean); pos (Position) = "a"; check positive: n (Number), using: f (Predicate) -> Boolean = n >> f; result = () >> {| predicate (Predicate) = {n | n > 0}; check positive: 3, using: predicate};';
  writeFileSync(app,source);
  const run=(...args)=>spawnSync('node',['dist/mira.cjs',app,...args],{encoding:'utf8'});
  for(const target of ['js','php']){const r=run(target,'--checked');assert.equal(r.status,0,r.stderr);}
  const report=run('--interfaces');assert.equal(report.status,0,report.stderr);
  const modules=JSON.parse(report.stdout).interfaces;
  const aliases=modules.find(x=>x.module==='Facade').surface.aliases;
  const mapping=aliases.find(x=>x.name==='Mapping');
  assert.equal(mapping.arity,2);assert.equal(mapping.schema.kind,'Function');
  assert.equal(mapping.schema.parameters[0].id,0);assert.equal(mapping.schema.result.id,1);
  writeFileSync(app,source+' e (Edge Id) = "a"; bad (Position) = e;');
  assert.notEqual(run('--check').status,0);
 }finally{rmSync(dir,{recursive:true,force:true})}
});

test('modular aliases: signatures use public scope, private aliases cannot be imported',()=>{
 const dir=mkdtempSync(join(tmpdir(),'mira-alias-visibility-'));
 try{
  const app=join(dir,'App.mira'),lib=join(dir,'Lib.mira');
  const run=(...args)=>spawnSync('node',['dist/mira.cjs',app,...args],{encoding:'utf8'});
  writeFileSync(lib,'module Lib; interface Predicate (T) := (T) -> Boolean; test: using: :: (Number, Predicate (Number)) -> Boolean; implementation Private := Number; test: n (Private), using: f (Predicate (Number)) -> Boolean = n >> f;');
  writeFileSync(app,'module App; import Lib {test: using:; Predicate;}; result = test: 3, using: {n | n > 0};');
  const ok=run('--check');assert.equal(ok.status,0,ok.stderr);
  writeFileSync(app,'module App; import Lib {Private;}; result = 1;');
  const bad=run('--check');assert.notEqual(bad.status,0);assert.match(bad.stderr,/not exported/);
  writeFileSync(lib,'module Lib; interface Exposed := Hidden; implementation Hidden :: Number;');
  writeFileSync(app,'module App; import Lib {Exposed;}; result = 1;');
  assert.notEqual(run('--check').status,0);
 }finally{rmSync(dir,{recursive:true,force:true})}
});

test('modular aliases: independent contract exposes template without a nominal identity',()=>{
 const dir=mkdtempSync(join(tmpdir(),'mira-contract-alias-'));
 try{
  const app=join(dir,'App.mira');
  writeFileSync(join(dir,'Service.mira'),'module Service; interface Callback (T) := (T) -> T; apply: with: :: (Number, Callback (Number)) -> Number;');
  writeFileSync(app,'module App; import Service {Callback; apply: with:;}; f (Callback (Number)) = {n | n+1}; result = apply: 2, with: f;');
  const r=spawnSync('node',['dist/mira.cjs',app,'--interfaces'],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);
  const service=JSON.parse(r.stdout).interfaces.find(x=>x.module==='Service');
  assert.equal(service.surface.aliases[0].name,'Callback');
  assert.deepEqual(service.surface.types,[]);
 }finally{rmSync(dir,{recursive:true,force:true})}
});

test('functional type library: actual module compiles and executes on both targets with no alias runtime output',()=>{
 const app=resolve('examples/functional-types/App.mira');
 const dir=mkdtempSync(join(tmpdir(),'mira-functional-types-'));
 try{
  const source=readFileSync(app,'utf8');
  const expanded=source.replace(/import Functional \/ Types \{[\s\S]*?\};/,'')
    .replaceAll('Transformation (T, T)','(T) -> T')
    .replaceAll('Predicate (Number)','(Number) -> Boolean')
    .replaceAll('Transformation (Number, Number)','(Number) -> Number')
    .replaceAll('Reducer (Number, Number)','(Number, Number) -> Number')
    .replaceAll('Action (Number)','() -> Number');
  const input=join(dir,'App.mira');writeFileSync(input,expanded);
  const name='__miraModule_v_'+Buffer.from('App / result').toString('hex').toUpperCase();
  for(const target of ['js','php']){
   const build=file=>spawnSync('node',['dist/mira.cjs',file,target,'--checked','--module-root',resolve('lib/common')],{encoding:'utf8'});
   const a=build(app),b=build(input);assert.equal(a.status,0,a.stderr);assert.equal(b.status,0,b.stderr);assert.equal(a.stdout,b.stdout);
   const r=target==='js'?spawnSync('node',['-e',a.stdout+'\nconsole.log(JSON.stringify('+name+'));'],{encoding:'utf8'}):spawnSync('php',['-r',a.stdout.replace(/^<\?php/,'')+'\necho json_encode($'+name+');'],{encoding:'utf8'});
   assert.equal(r.status,0,r.stderr);assert.deepEqual(JSON.parse(r.stdout),{selected:[3,7],mapped:[0,6,14],total:10,twice:12});
  }
 }finally{rmSync(dir,{recursive:true,force:true})}
});

test('module-local signatures remain private, and cannot override a public contract',()=>{
 const dir=mkdtempSync(join(tmpdir(),'mira-module-separate-'));
 try{
  const app=join(dir,'App.mira'),lib=join(dir,'Lib.mira');
  const run=()=>spawnSync('node',['dist/mira.cjs',app,'--check'],{encoding:'utf8'});
  writeFileSync(lib,'module Lib; interface increment: :: (Number) -> Number; implementation increment: n = n+1; increment: :: (Number) -> Number; private function: x = x; private function: :: (Text) -> Text;');
  writeFileSync(app,'module App; import Lib {increment: ;}; result = increment: 2;');
  const ok=run();assert.equal(ok.status,0,ok.stderr);
  writeFileSync(app,'module App; import Lib {private function: ;}; result = private function: "x";');
  const hidden=run();assert.notEqual(hidden.status,0);assert.match(hidden.stderr,/not exported/);
  writeFileSync(app,'module App; import Lib {increment: ;}; result = increment: 2;');
  writeFileSync(lib,'module Lib; interface increment: :: (Number) -> Number; implementation increment: :: (Text) -> Text; increment: n = n;');
  const bad=run();assert.notEqual(bad.status,0);assert.match(bad.stderr,/conflicts with public signature/);
 }finally{rmSync(dir,{recursive:true,force:true})}
});

test('GUI callback aliases: static transition and binding contracts, descriptor execution on JS/PHP',()=>{
 const library=readFileSync('lib/gui.mira','utf8');
 const example=readFileSync('catalog/examples/gui-checked-callbacks.mira','utf8')
   .replace('render app;','result = app;');
 const dir=mkdtempSync(join(tmpdir(),'mira-gui-callbacks-'));
 try{
  const input=join(dir,'App.mira');writeFileSync(input,library+'\n'+example);
  const code=check(library+'\n'+example);
  assert.match(code.increment,/Number/);
  const jsHarness='\nlet current=result.initial; const first=result.view(current); current=first.children[2].update(current); current=first.children[3].update(current,"Mira"); current=first.children[4].update(current,true); console.log(JSON.stringify({initial:result.initial,current}));';
  const phpHarness='\n$current=$result["initial"]; $first=($result["view"])($current); $current=($first["children"][2]["update"])($current); $current=($first["children"][3]["update"])($current,"Mira"); $current=($first["children"][4]["update"])($current,true); echo json_encode(["initial"=>$result["initial"],"current"=>$current]);';
  for(const target of ['js','php']){
   const r=spawnSync('node',['dist/mira.cjs',input,target,'--checked'],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);
   const executed=target==='js'?spawnSync('node',['-e',r.stdout+jsHarness],{encoding:'utf8'}):spawnSync('php',['-r',r.stdout.replace(/^<\?php/,'')+phpHarness],{encoding:'utf8'});
   assert.equal(executed.status,0,executed.stderr);
   assert.deepEqual(JSON.parse(executed.stdout),{initial:{hours:2,student:'Ada',paid:false},current:{hours:3,student:'Mira',paid:true}});
  }
  // Exact previously trusted GUI source stays compatible.
  assert.doesNotThrow(()=>check(library.slice(0,2336)+'\nresult = state: 0, view: {n | button: "Increment", update: {old | old+1}};'));
 }finally{rmSync(dir,{recursive:true,force:true})}
});

test('explicit opaque View annotations: ordinary type aliases, generic forwarding and root state',()=>{
 const gui=readFileSync('lib/gui.mira','utf8')+'\n';
 const source=gui+
  'View Factory (S) := (S) -> View (S); '+
  'wrap (S): :: (View (S)) -> View (S); wrap: child = column: [child]; '+
  'counter: n (Number) -> View (Number) = wrap: (button: "+1", update: {old | old+1}); '+
  'factory (View Factory (Number)) = (counter: _); '+
  'result (View (No State)) = state: 0, view: factory;';
 const t=check(source);
 assert.equal(t.result,'#GUI.View (#GUI.NoState)');
 assert.equal(t.factory,'(Number) -> #GUI.View (Number)');
 assert.match(t['wrap:'],/#GUI.View/);
 for(const bad of [
  'fake (View (Number)) = {type:"text", text:"forged"};',
  'fake (View (Number)) = 42;',
  'fake (View (No State)) = button: "bad", update: {old | old};',
  'wrong: n (Number) -> View (Text) = button: "bad", update: {old | old+1};',
  'bad (View) = text: "x";',
  'bad (View (Number,Text)) = text: "x";',
  'fake (View (Number)) = text: "x"; result = fake ~ type;',
  'bad (View (Number)) = text: "x"; result (~ View (Number)) = bad;',
  'bad (S): n (S) -> View (S) = button: "bad", update: {old | old};'
 ])assert.throws(()=>check(gui+bad),undefined,bad);
 assert.equal(check('View :: Text; value (View) = "old application";').value,'View');
 assert.equal(check('No State := Number; value (No State) = 2;').value,'Number');
});

test('explicit View contracts cross module interfaces without introducing a nominal declaration',()=>{
 const dir=mkdtempSync(join(tmpdir(),'mira-view-contract-'));
 try{
  const app=join(dir,'App.mira');
  writeFileSync(join(dir,'Layout.mira'),'module Layout; interface pass (S): :: (View (S)) -> View (S); implementation pass: child = child;');
  writeFileSync(app,'module App; interface forward (S): :: (View (S)) -> View (S); import Layout {pass: ;}; implementation forward: child = pass: child;');
  const r=spawnSync('node',['dist/mira.cjs',app,'--interfaces'],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);
  const report=JSON.parse(r.stdout).interfaces;
  const surface=report.find(x=>x.module==='Layout').surface;
  assert.deepEqual(surface.types,[]);
  const signature=surface.symbols.find(x=>x.name==='pass:').schema;
  assert.equal(signature.parameters[0].kind,'Opaque');assert.equal(signature.parameters[0].name,'#GUI.View');
  assert.deepEqual(signature.parameters[0],signature.result);
 }finally{rmSync(dir,{recursive:true,force:true})}
});

test('scalar equality: primitive Integer and Number are comparable without unifying types',()=>{
  const source=[
    'count (Integer) = 2;',
    'number (Number) = 2.0;',
    'empty: items = (length of: items) == 0;',
    'not empty: items = 0 != (length of: items);',
    'matches: n (Integer), value: x (Number) = n == x;',
    'section = (count == number);',
    'zero section = (_ == 0);',
    'result = [(empty: []), (empty: [1]), (not empty: [1]), (count == number), (number == count), (count != 2.5), (2.5 == count), (matches: count, value: number), section, ((length of: []) >> zero section), ((length of: [1,2]) == 2.0)];'
  ].join('\n');
  const types=check(source);
  assert.equal(types.count,'Integer');
  assert.equal(types.number,'Number');
  assert.equal(types.result,'[Boolean]');
  assert.equal(check('zero = 0;').zero,'Integer');
  assert.equal(check('zero = 0.0;').zero,'Number');
  for(const bad of [
    'n (Integer) = 2; bad = n == "2";',
    'n (Integer) = 2; bad = false != n;',
    'Meters :: Integer; Seconds :: Number; m (Meters) = 2; s (Seconds) = 2; bad = m == s;',
    'Meters :: Integer; m (Meters) = 2; bad = m == 2;',
    'Meters :: Number; m (Meters) = 2; n (Integer) = 2; bad = n != m;',
    'take: n (Integer) = n; x (Number) = 2.5; bad = take: x;'
  ])assert.throws(()=>check(bad),undefined,bad);
  const dir=mkdtempSync(join(tmpdir(),'mira-mixed-equality-'));
  try{
    const input=join(dir,'program.mira');
    writeFileSync(input,source);
    const expected=[true,false,true,true,true,true,false,true,true,true,true];
    for(const target of ['js','php']){
      for(const flags of [['--checked'],['--checked','--tree-shake']]){
        const out=spawnSync('node',['dist/mira.cjs',input,target,...flags],{encoding:'utf8'});
        assert.equal(out.status,0,out.stderr);
        const file=join(dir,target==='js'?'program.mjs':'program.php');
        writeFileSync(file,out.stdout+(target==='js'?'\nconsole.log(JSON.stringify(result));':'\necho json_encode($result);'));
        const run=spawnSync(target==='js'?'node':'php',[file],{encoding:'utf8'});
        assert.equal(run.status,0,run.stderr);
        assert.deepEqual(JSON.parse(run.stdout),expected);
      }
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});


test('checked fresh record projections use native access without trusting external inputs',()=>{
  const dir=mkdtempSync(join(tmpdir(),'mira-fresh-record-'));
  try{
    const input=join(dir,'program.mira'),host=join(dir,'host.json');
    writeFileSync(host,JSON.stringify({callables:['probe','touch'],types:{
      probe:{parameters:['Number'],result:'Number'},
      touch:{forall:['a'],parameters:[{var:'a'}],result:'Boolean'}
    }}));
    const build=(source,target,checked=true)=>{
      writeFileSync(input,source);
      const r=spawnSync('node',['dist/mira.cjs',input,target,...(checked?['--checked']:[]),'--host',host],{encoding:'utf8'});
      assert.equal(r.status,0,r.stderr);return r.stdout;
    };
    const source='literal = ({a: (probe 1), b: (probe 2)}) ~ a; choose: yes (Boolean) = (if (yes) then {a: 3} else {a: 4}) ~ a; local = () >> {| rec = {a: 5}; rec ~ a}; local binding = () >> {| rec = {a: 6}; v = rec ~ a; v}; result = [literal, (choose: true), (choose: false), local, local binding];';
    for(const target of ['js','php']){
      const checked=build(source,target),unchecked=build(source,target,false);
      assert.doesNotMatch(checked,/Object\.hasOwn|array_key_exists|Missing record field/);
      assert.match(unchecked,/Missing record field/);
      assert.ok(Buffer.byteLength(checked)<Buffer.byteLength(unchecked));
      const code=target==='js'?
        'const trace=[];const __miraHost={probe:x=>{trace.push(x);return x;}};\n'+checked+'\nconsole.log(JSON.stringify({result,trace}));':
        checked.replace('declare(strict_types=1);','declare(strict_types=1); $trace=[]; $GLOBALS["__miraHost"]=["probe"=>function($x) use (&$trace){$trace[]=$x;return $x;}];').replace(/^<\?php/,'')+'\necho json_encode(["result"=>$result,"trace"=>$trace]);';
      const executed=spawnSync(target==='js'?'node':'php',[target==='js'?'-e':'-r',code],{encoding:'utf8'});
      assert.equal(executed.status,0,executed.stderr);
      assert.deepEqual(JSON.parse(executed.stdout),{result:[1,3,4,5,6],trace:[1,2]});
      const unknown=build('read field: r ({a: Number}) -> Number = r ~ a;',target);
      assert.match(unknown,/Missing record field/);
      const escaped=build('result = () >> {| rec = {a: 5}; touch rec; rec ~ a};',target);
      assert.match(escaped,/Missing record field/);
      const nested=build('result = () >> {| rec = {a: 5}; f = {| rec ~ a}; () >> f};',target);
      assert.match(nested,/Missing record field/);
      const global=build('rec = {a: 5}; result = rec ~ a;',target);
      assert.match(global,/Missing record field/);
      if(target==='js'){
        const invalid=spawnSync('node',['-e','const __miraHost={touch:r=>{delete r.a;return true;}};\n'+escaped],{encoding:'utf8'});
        assert.notEqual(invalid.status,0);assert.match(invalid.stderr,/Missing record field: a/);
        const bad=spawnSync('node',['-e',unknown+'\nread_field({});'],{encoding:'utf8'});
        assert.notEqual(bad.status,0);assert.match(bad.stderr,/Missing record field: a/);
      }else{
        const bad=spawnSync('php',['-r',unknown.replace(/^<\?php/,'')+'\nread_field([]);'],{encoding:'utf8'});
        assert.notEqual(bad.status,0);assert.match(bad.stderr,/Missing record field: a/);
      }
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});


test('checked direct match branches avoid handler allocation and preserve dispatch semantics',()=>{
  const dir=mkdtempSync(join(tmpdir(),'mira-direct-match-'));
  try{
    const input=join(dir,'program.mira'),host=join(dir,'host.json');
    writeFileSync(host,JSON.stringify({callables:['probe'],types:{probe:{parameters:['Number'],result:'Number'}}}));
    const build=(source,target,checked=true)=>{
      writeFileSync(input,source);
      const r=spawnSync('node',['dist/mira.cjs',input,target,...(checked?['--checked']:[]),'--host',host],{encoding:'utf8'});
      assert.equal(r.status,0,r.stderr);return r.stdout;
    };
    const source='State :: Idle | Running (Number); select state: s (State) -> Number = match: s {idle: {| probe 0}, running: {n | probe n}}; result = [ (select state: (Running: (probe 7))), (select state: Idle) ];';
    const scalar='Code :: Zero = 0 | Word (Text) = _; decode: x (Code) -> Text = match: x {zero: {| "zero"}, word: {v | v}}; result = [(decode: Zero), (decode: (Word: "x"))];';
    const optional='Option (T) :: Some (T) | None; Style :: {padding?: Number}; read: s (Style) -> Number = match: (s ~? padding) {some: {p | p}, none: {| 9}}; a (Style) = {padding: 0}; b (Style) = {}; result = [(read: a),(read: b)];';
    for(const target of ['js','php']){
      const checked=build(source,target),unchecked=build(source,target,false);
      assert.doesNotMatch(checked,/__miraMatchHandler/);
      assert.match(unchecked,/__miraMatchHandler/);
      assert.ok(Buffer.byteLength(checked)<Buffer.byteLength(unchecked));
      const execute=(code,withProbe=false)=>{
        const jsHead=withProbe?'const trace=[];const __miraHost={probe:x=>{trace.push(x);return x;}};\n':'';
        const phpHead=withProbe?' $trace=[]; $GLOBALS["__miraHost"]=["probe"=>function($x)use(&$trace){$trace[]=$x;return $x;}];':'';
        const jsEnd=withProbe?'\nconsole.log(JSON.stringify({result,trace}));':'\nconsole.log(JSON.stringify(result));';
        const phpEnd=withProbe?'\necho json_encode(["result"=>$result,"trace"=>$trace]);':'\necho json_encode($result);';
        const program=target==='js'?jsHead+code+jsEnd:code.replace(/^<\?php/,'').replace('declare(strict_types=1);','declare(strict_types=1);'+phpHead)+phpEnd;
        const r=spawnSync(target==='js'?'node':'php',[target==='js'?'-e':'-r',program],{encoding:'utf8'});
        assert.equal(r.status,0,r.stderr);return JSON.parse(r.stdout);
      };
      for(const code of [checked,unchecked])assert.deepEqual(execute(code,true),{result:[7,0],trace:[7,7,0]});
      for(const [src,expected] of [[scalar,['zero','x']],[optional,[0,9]]]){
        const code=build(src,target);assert.doesNotMatch(code,/__miraMatchHandler/);assert.deepEqual(execute(code),expected);
      }
      const fallback='State :: Idle | Running (Number); read: x (Number) = match: (Running: 2) {idle: {| x}, running: {n | n+x}}; result = read: 4;';
      const capture=build(fallback,target);assert.doesNotMatch(capture,/__miraMatchHandler/);assert.equal(execute(capture),6);
      assert.equal(execute(build(fallback,target,false)),6);
      const shadow='State :: Idle | Running (Number); read: x (Number), from: s (State) = match: s {idle: {| x}, running: {x | x + 1}}; result = [(read: 9, from: Idle),(read: 9, from: (Running: 2))];';
      const shadowed=build(shadow,target);assert.doesNotMatch(shadowed,/__miraMatchHandler/);
      assert.deepEqual(execute(shadowed),[9,3]);assert.deepEqual(execute(build(shadow,target,false)),[9,3]);
      const returned='State :: Idle | Running (Number); make: x (Number), from: s (State) = match: s {idle: {| {v | x+v}}, running: {n | {v | x+n+v}}}; a = make: 4, from: Idle; b = make: 4, from: (Running: 2); result = [3 >> a,3 >> b];';
      const escaped=build(returned,target);assert.doesNotMatch(escaped,/__miraMatchHandler/);
      assert.deepEqual(execute(escaped),[7,9]);assert.deepEqual(execute(build(returned,target,false)),[7,9]);
      const effect='State :: Idle | Running (Number); seed = {value: 1}; select: x (Number) = match: (Running: (probe x)) {idle: {| seed ~ value}, running: {n | (seed ~ value)+n}}; result = select: 2;';
      for(const mode of [true,false]){
        const compiled=build(effect,target,mode);
        if(mode)assert.doesNotMatch(compiled,/__miraMatchHandler/);
        const program=target==='js'?'const __miraHost={probe:x=>{seed.value=8;return x;}};\n'+compiled+'\nconsole.log(result);':
          compiled.replace(/^<\?php/,'').replace('declare(strict_types=1);','declare(strict_types=1);$GLOBALS["__miraHost"]=["probe"=>function($x){$GLOBALS["seed"]["value"]=8;return $x;}];')+'\necho $result;';
        const run=spawnSync(target==='js'?'node':'php',[target==='js'?'-e':'-r',program],{encoding:'utf8'});
        assert.equal(run.status,0,run.stderr);assert.equal(run.stdout.trim(),'10');
      }
      const steps=build('State :: Idle | Running (Number); result = match: (Running: 2) {idle: {| 0}, running: {n | v = n+1; v}};',target);
      assert.match(steps,/__miraMatchHandler/);assert.equal(execute(steps),3);
      const malformed=target==='js'?checked+'\nselect_state({tag:"Other"});':checked.replace(/^<\?php/,'')+'\nselect_state(["tag"=>"Other"]);';
      // Provide probe for the earlier top-level initializers.
      const bad=target==='js'?spawnSync('node',['-e','const __miraHost={probe:x=>x};\n'+malformed],{encoding:'utf8'}):spawnSync('php',['-r',malformed.replace('declare(strict_types=1);','declare(strict_types=1);$GLOBALS["__miraHost"]=["probe"=>fn($x)=>$x];')],{encoding:'utf8'});
      assert.notEqual(bad.status,0);assert.match(bad.stderr,/Mira unmatched sum alternative/);
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});


test('checked tail blocks lower to local statements without changing effects or PHP captures',()=>{
  const dir=mkdtempSync(join(tmpdir(),'mira-tail-blocks-'));
  try{
    const input=join(dir,'program.mira'),host=join(dir,'host.json');
    writeFileSync(host,JSON.stringify({callables:['probe'],types:{probe:{parameters:['Number'],result:'Number'}}}));
    const build=(source,target,checked=true)=>{
      writeFileSync(input,source);
      const r=spawnSync('node',['dist/mira.cjs',input,target,...(checked?['--checked']:[]),'--host',host],{encoding:'utf8'});
      assert.equal(r.status,0,r.stderr);return r.stdout;
    };
    const source='read: n (Number) = if (n > 0) then (() >> {| doubled = probe (n*2); probe 7; doubled+1}) else (probe 0); result = [(read: 3),(read: 0)];';
    const global='seed = {value: 1}; read: n (Number) = () >> {| v = probe n; v + (seed ~ value)}; r = read: 2; result = [r, seed ~ value];';
    const globalClosure='seed = {value: 1}; read: n (Number) = () >> {| v = probe n; {x | x+v+(seed ~ value)}}; f = read: 2; result = [3 >> f, seed ~ value];';
    const collision='read: n (Number) = () >> {| n = 7; n}; result = read: 2;';
    const escaped='read: n (Number) = () >> {| v = n+1; {x | x+v}}; f = read: 3; result = 5 >> f;';
    for(const target of ['js','php']){
      const execute=(code,mutate=false)=>{
        const jsHead='const trace=[];const __miraHost={probe:x=>{trace.push(x);'+(mutate?'seed.value=8;':'')+'return x;}};\n';
        const phpHead=' $trace=[]; $GLOBALS["__miraHost"]=["probe"=>function($x)use(&$trace){$trace[]=$x;'+(mutate?'$GLOBALS["seed"]["value"]=8;':'')+'return $x;}];';
        const program=target==='js'?jsHead+code+'\nconsole.log(JSON.stringify({result,trace}));':code.replace(/^<\?php/,'').replace('declare(strict_types=1);','declare(strict_types=1);'+phpHead)+'\necho json_encode(["result"=>$result,"trace"=>$trace]);';
        const r=spawnSync(target==='js'?'node':'php',[target==='js'?'-e':'-r',program],{encoding:'utf8'});
        assert.equal(r.status,0,r.stderr);return JSON.parse(r.stdout);
      };
      const checked=build(source,target),plain=build(source,target,false);
      assert.match(checked,/if \(/);
      assert.match(checked,target==='js'?/const doubled =/:/\$doubled =/);
      assert.doesNotMatch(checked,target==='js'?/\(\(\) => \{/:/function\(\) use/);
      assert.match(plain,target==='js'?/\(\(\) => \{/:/function\(\) use/);
      for(const code of [checked,plain])assert.deepEqual(execute(code),{result:[7,0],trace:[6,7,0]});
      const g=build(global,target),gp=build(global,target,false);
      if(target==='php'){
        assert.doesNotMatch(g,/function\(\) use/);
        assert.match(g,/\$__miraTailCapture0 = \$seed;/);
        assert.match(g,/unset\(\$seed\)/);
        assert.match(gp,/function\(\) use/);
      }else assert.doesNotMatch(g,/\(\(\) => \{/);
      for(const code of [g,gp])assert.deepEqual(execute(code,true),{result:[target==='php'?3:10,8],trace:[2]});
      for(const mode of [true,false]){
        const compiled=build(globalClosure,target,mode);
        if(mode&&target==='php')assert.match(compiled,/unset\(\$seed\)/);
        assert.deepEqual(execute(compiled,true),{result:[target==='php'?6:13,8],trace:[2]});
      }
      // Local shadowing is intentionally forbidden by the language.
      writeFileSync(input,collision);
      for(const mode of [true,false]){
        const rejected=spawnSync('node',['dist/mira.cjs',input,target,...(mode?['--checked']:[]),'--host',host],{encoding:'utf8'});
        assert.notEqual(rejected.status,0);assert.match(rejected.stderr,/Duplicate or shadowed local name n/);
      }
      for(const mode of [true,false])assert.deepEqual(execute(build(escaped,target,mode)),{result:9,trace:[]});
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});


test('checked closed-world forwarders preserve effects, sections and provider host boundaries',()=>{
  const dir=mkdtempSync(join(tmpdir(),'mira-forwarders-'));
  try{
    const input=join(dir,'program.mira'),host=join(dir,'host.json');
    writeFileSync(host,JSON.stringify({selectors:['tick:'],types:{'tick:':{parameters:['Number'],result:'Number'}}}));
    writeFileSync(join(dir,'Helpers.mira'),'module Helpers; interface pass: ; again: ; implementation pass: n = tick: n; again: n = pass: n;');
    const m=(selector)=>'__miraModule_s_'+Buffer.from('Helpers / '+selector).toString('hex').toUpperCase();
    const result='__miraModule_v_'+Buffer.from('App / result').toString('hex').toUpperCase();
    const simple='module App; interface result; implementation import Helpers {again: ;}; read: n (Number) = again: n; result = [(again: 2),(read: 3)];';
    const effectful='module App; interface result; implementation import Helpers {pass: ;}; seed = 4; f = pass: _; result = [(pass: (tick: 1)),(pass: seed),5 >> f];';
    const build=(source,target,shake)=>{
      writeFileSync(input,source);
      const r=spawnSync('node',['dist/mira.cjs',input,target,'--checked','--host',host,...(shake?['--tree-shake']:[])],{encoding:'utf8'});
      assert.equal(r.status,0,r.stderr);return r.stdout;
    };
    for(const target of ['js','php']){
      const execute=code=>{
        const js='const events=[];const __miraHost={"tick:":x=>(events.push(x),x)};\n'+code+'\nconsole.log(JSON.stringify(['+result+',events]));';
        const php=code.replace(/^<\?php/,'').replace('declare(strict_types=1);','declare(strict_types=1);$events=[];$GLOBALS["__miraHost"]=["tick:"=>function($x)use(&$events){$events[]=$x;return $x;}];')+'\necho json_encode([$'+result+',$events]);';
        const r=spawnSync(target==='js'?'node':'php',[target==='js'?'-e':'-r',target==='js'?js:php],{encoding:'utf8'});
        assert.equal(r.status,0,r.stderr);return JSON.parse(r.stdout);
      };
      const a=build(simple,target,false),b=build(simple,target,true);
      assert.ok(a.includes(m('pass'))&&a.includes(m('again')));
      assert.ok(!b.includes(m('pass'))&&!b.includes(m('again')),b);
      assert.ok(Buffer.byteLength(b)<Buffer.byteLength(a));
      for(const code of [a,b])assert.deepEqual(execute(code),[[2,3],[2,3]]);
      const c=build(effectful,target,false),d=build(effectful,target,true);
      assert.ok(d.includes(m('pass')));
      for(const code of [c,d])assert.deepEqual(execute(code),[[1,4,5],[1,1,4,5]]);
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});


test('checked forwarding recognizes host callable applications, preserves late dispatch and scoped capability',()=>{
  const dir=mkdtempSync(join(tmpdir(),'mira-forward-callable-'));
  try{
    const input=join(dir,'program.mira'),host=join(dir,'host.json');
    writeFileSync(host,JSON.stringify({callables:['native tick','replace native'],types:{
      'native tick':{parameters:['Number'],result:'Number'},
      'replace native':{parameters:['Number'],result:'Number'}
    },scopes:{'native tick':['Helpers']}}));
    writeFileSync(join(dir,'Helpers.mira'),'module Helpers; interface pass: ; again: ; implementation pass: n = native tick n; again: n = pass: n;');
    const m=selector=>'__miraModule_s_'+Buffer.from('Helpers / '+selector).toString('hex').toUpperCase();
    const result='__miraModule_v_'+Buffer.from('App / result').toString('hex').toUpperCase();
    const simple='module App; interface result; implementation import Helpers {again: ;}; read: n (Number) = again: n; result = [(again: 2),(read: 3)];';
    const effectful='module App; interface result; implementation import Helpers {pass: ;}; result = pass: (replace native 5);';
    function build(source,target,shake){
      writeFileSync(input,source);
      return spawnSync('node',['dist/mira.cjs',input,target,'--checked','--host',host,...(shake?['--tree-shake']:[])],{encoding:'utf8'});
    }
    for(const target of ['js','php']){
      const execute=code=>{
        const js='const events=[];const __miraHost={"native tick":x=>(events.push("old"),x), "replace native":x=>{events.push("replace");__miraHost["native tick"]=y=>(events.push("new"),y+10);return x;}};\n'+code+'\nconsole.log(JSON.stringify(['+result+',events]));';
        const php=code.replace(/^<\?php/,'').replace('declare(strict_types=1);','declare(strict_types=1);$events=[];$GLOBALS["__miraHost"]=["native tick"=>function($x)use(&$events){$events[]="old";return $x;},"replace native"=>function($x)use(&$events){$events[]="replace";$GLOBALS["__miraHost"]["native tick"]=function($y)use(&$events){$events[]="new";return $y+10;};return $x;}];')+'\necho json_encode([$'+result+',$events]);';
        const r=spawnSync(target==='js'?'node':'php',[target==='js'?'-e':'-r',target==='js'?js:php],{encoding:'utf8'});
        assert.equal(r.status,0,r.stderr);return JSON.parse(r.stdout);
      };
      for(const shake of [false,true]){
        const a=build(simple,target,shake);assert.equal(a.status,0,a.stderr);
        if(shake){assert.ok(!a.stdout.includes(m('pass'))&&!a.stdout.includes(m('again')),a.stdout);}
        else assert.ok(a.stdout.includes(m('pass'))&&a.stdout.includes(m('again')));
        assert.deepEqual(execute(a.stdout),[[2,3],['old','old']]);
        const b=build(effectful,target,shake);assert.equal(b.status,0,b.stderr);
        assert.ok(b.stdout.includes(m('pass')));
        assert.deepEqual(execute(b.stdout),[15,['replace','new']]);
        const bad=build('module App; result = native tick 3;',target,shake);
        assert.notEqual(bad.status,0,'Optimization must not grant source-level access to scoped native capabilities');
      }
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('numeric join: concrete primitive alternatives widen without unifying identities',()=>{
  const source=[
    'count (Integer) = 2;',
    'other (Integer) = 4;',
    'amount (Number) = 2.5;',
    'ints = [count, other];',
    'left = [count, amount, other];',
    'right = [amount, count, other];',
    'middle = [count, other, amount];',
    'yes = if (true) then count else amount;',
    'no = if (false) then amount else count;',
    'both = if (true) then count else other;',
    'Choice :: Whole (Integer) | General (Number);',
    'choice = Whole: count;',
    'matched = match: choice {whole: {n | n}, general: {n | n}};',
    'reverse = match: choice {general: {n | n}, whole: {n | n}};',
    'selected = [yes, no, both, matched, reverse];',
    'result = [selected, left, right, middle];'
  ].join('\n');
  const types=check(source);
  for(const name of ['left','right','middle','selected'])assert.equal(types[name],'[Number]',name);
  assert.equal(types.result,'[[Number]]');
  assert.equal(types.ints,'[Integer]');
  for(const name of ['yes','no','matched','reverse'])assert.equal(types[name],'Number',name);
  assert.equal(types.both,'Integer');
  assert.equal(types.count,'Integer');
  assert.equal(types.amount,'Number');
  for(const bad of [
    'n (Integer) = 2; bad = [n, 2.5, "no"];',
    'n (Integer) = 2; bad = if (true) then n else "no";',
    'Meters :: Integer; Seconds :: Integer; m (Meters) = 2; s (Seconds) = 3; bad = [m, s];',
    'Meters :: Integer; m (Meters) = 2; bad = [m, 2.5];',
    'n (Integer) = 2; bad (Integer) = if (true) then n else 2.5;',
    'take: n (Integer) = n; x (Number) = 2.5; bad = take: x;'
  ])assert.throws(()=>check(bad),undefined,bad);
  const dir=mkdtempSync(join(tmpdir(),'mira-numeric-join-'));
  try{
    const input=join(dir,'program.mira');
    writeFileSync(input,source);
    for(const target of ['js','php']){
      for(const flags of [['--checked'],['--checked','--tree-shake']]){
        const out=spawnSync('node',['dist/mira.cjs',input,target,...flags],{encoding:'utf8'});
        assert.equal(out.status,0,out.stderr);
        const file=join(dir,target==='js'?'program.mjs':'program.php');
        writeFileSync(file,out.stdout+(target==='js'?'\nconsole.log(JSON.stringify(result));':'\necho json_encode($result);'));
        const run=spawnSync(target==='js'?'node':'php',[file],{encoding:'utf8'});
        assert.equal(run.status,0,run.stderr);
        assert.deepEqual(JSON.parse(run.stdout),[[2,2,2,2,2],[2,2.5,4],[2.5,2,4],[2,4,2.5]]);
      }
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('numeric inference N3: lexical intention, portable proofs and immutable aliases',()=>{
  const source=[
    'whole = 6;',
    'divisor = 2;',
    'decimal = 2.0;',
    'fraction = 2.5;',
    'quotient = 6 / 2;',
    'mixed = 6 / 2.0;',
    'decimal left = 6.0 / 2;',
    'both decimal = 6.0 / 2.0;',
    'numerator = 6.0;',
    'decimal via names = numerator / divisor;',
    'inexact = 5 / 2;',
    'via names = whole / divisor;',
    'declared (Number) = 6;',
    'widened = declared / divisor;',
    'sum = 2 + 3;',
    'product = 2 * 3;',
    'remainder = 7 % 2;',
    'decimal sum = 2.0 + 3;',
    'rounded decimal = 2.0000000000000001;',
    'large = 9007199254740992;',
    'overflow = 9007199254740991 + 1;',
    'increment: n (Integer) = n + 1;',
    'divide: n (Integer) = n / 1;',
    'local calculation = {| a = 6; b = 2; a / b};',
    'converted (Integer) = 2.0;',
    'ints = [1, 2, 3];',
    'numbers = [1, 2.0, 3];',
    'result = [quotient, mixed, decimal left, both decimal, inexact, decimal via names, via names, widened, sum, product, remainder, decimal sum, converted];'
  ].join('\n');
  const types=check(source);
  for(const name of ['whole','divisor','quotient','via names','sum','product','remainder','converted'])assert.equal(types[name],'Integer',name);
  for(const name of ['decimal','fraction','mixed','decimal left','both decimal','numerator','decimal via names','inexact','declared','widened','decimal sum','rounded decimal','large','overflow'])assert.equal(types[name],'Number',name);
  assert.equal(types['increment:'],'(Integer) -> Number');
  assert.equal(types['divide:'],'(Integer) -> Integer');
  assert.equal(types['local calculation'],'() -> Integer');
  assert.equal(types.ints,'[Integer]');
  assert.equal(types.numbers,'[Number]');
  assert.equal(types.result,'[Number]');
  for(const bad of [
    'bad (Integer) = 5 / 2;',
    'bad (Integer) = 9007199254740991 + 1;',
    'bad (Integer) = 2.0000000000000001;',
    'take: n (Integer) = n; x (Number) = 2.5; bad = take: x;'
  ])assert.throws(()=>check(bad),undefined,bad);
  const dir=mkdtempSync(join(tmpdir(),'mira-numeric-inference-'));
  try{
    const input=join(dir,'program.mira');
    writeFileSync(input,source);
    for(const target of ['js','php']){
      for(const flags of [['--checked'],['--checked','--tree-shake']]){
        const out=spawnSync('node',['dist/mira.cjs',input,target,...flags],{encoding:'utf8'});
        assert.equal(out.status,0,out.stderr);
        const file=join(dir,target==='js'?'program.mjs':'program.php');
        writeFileSync(file,out.stdout+(target==='js'?'\nconsole.log(JSON.stringify(result));':'\necho json_encode($result);'));
        const run=spawnSync(target==='js'?'node':'php',[file],{encoding:'utf8'});
        assert.equal(run.status,0,run.stderr);
        assert.deepEqual(JSON.parse(run.stdout),[3,3,3,3,2.5,3,3,3,5,6,1,5,2], [target,...flags].join(' '));
      }
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('N3 contextual numeric compatibility preserves direction and immutable shape identities',()=>{
  const source=[
    'Point := {x: Number, y: Number};',
    'origin (Point) = {x: 0, y: 0};',
    'read: p (Point) -> Number = p ~ x;',
    'raw = {x: 2, y: 3};',
    'read raw = read: raw;',
    'mapped = collect: [1,2], with: {x (Number) | x + 1};',
    'total = fold: [1,2], with: (+), from: 0;',
    'mixed = append: 2.5, to: [1];',
    'reverse = append: 1, to: [2.5];',
    'same: a, as: b = a == b;',
    'equal = same: 2, as: 2.0;',
    'equal reverse = same: 2.0, as: 2;',
    'result = [read raw, total, (length of: mapped), (length of: mixed), (length of: reverse)];'
  ].join('\n');
  const types=check(source);
  assert.equal(types.raw,'{x: Integer, y: Integer}');
  assert.equal(types['read raw'],'Number');
  assert.equal(types.mapped,'[Number]');
  assert.equal(types.total,'Number');
  assert.equal(types.mixed,'[Number]');
  assert.equal(types.reverse,'[Number]');
  assert.equal(types.equal,'Boolean');
  assert.equal(types['equal reverse'],'Boolean');
  for(const bad of [
    'read: p ({x: Integer}) = p ~ x; bad = read: {x: 2.5};',
    'read: p ({x: Number}) = p ~ x; bad = read: {x: 2, y: 3};',
    'Meters :: Integer; Seconds :: Integer; m (Meters) = 2; read: p ({x: Seconds}) = p ~ x; bad = read: {x: m};',
    'bad = collect: [2.5], with: {x (Integer) | x};',
    'bad = fold: [1,2], with: {acc (Integer), x (Integer) | acc + x}, from: 0;',
    'bad = fold: [1,2], with: {acc (Integer), x (Integer) | acc}, from: 0.5;',
    'bad = append: "x", to: [1];'
  ])assert.throws(()=>check(bad),undefined,bad);
  const dir=mkdtempSync(join(tmpdir(),'mira-numeric-context-'));
  try{
    const input=join(dir,'program.mira');
    writeFileSync(input,source);
    for(const target of ['js','php']){
      for(const flags of [['--checked'],['--checked','--tree-shake']]){
        const out=spawnSync('node',['dist/mira.cjs',input,target,...flags],{encoding:'utf8'});
        assert.equal(out.status,0,out.stderr);
        const file=join(dir,target==='js'?'program.mjs':'program.php');
        writeFileSync(file,out.stdout+(target==='js'?'\nconsole.log(JSON.stringify(result));':'\necho json_encode($result);'));
        const run=spawnSync(target==='js'?'node':'php',[file],{encoding:'utf8'});
        assert.equal(run.status,0,run.stderr);
        assert.deepEqual(JSON.parse(run.stdout),[2,3,2,2,2]);
      }
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('N3 structural join keeps closed shapes and nominal leaves while widening numeric alternatives',()=>{
  const source=[
    'Unit :: Integer;',
    'unit (Unit) = 1;',
    'first = {value: 0, info: {valid: false, unit: unit}, samples: [1]};',
    'second = {value: 2.5, info: {valid: true, unit: unit}, samples: [2.5]};',
    'selected = if (true) then first else second;',
    'reverse = if (false) then second else first;',
    'rows = [first, second];',
    'nested = [[1], [2.5]];',
    'result = [selected ~ value, reverse ~ value, (length of: rows), (length of: nested)];'
  ].join('\n');
  const types=check(source);
  const shape='{info: {unit: Unit, valid: Boolean}, samples: [Number], value: Number}';
  assert.equal(types.selected,shape);
  assert.equal(types.reverse,shape);
  assert.equal(types.rows,'['+shape+']');
  assert.equal(types.nested,'[[Number]]');
  for(const bad of [
    'bad = if (true) then {x: 1} else {y: 2.5};',
    'bad = [{x: 1}, {x: "text"}];',
    'Meters :: Integer; Seconds :: Integer; m (Meters) = 2; s (Seconds) = 3; bad = [{x: m}, {x: s}];',
    'Option (T) :: Some (T) | None; bad = [(Some: 1), (Some: 2.5)];'
  ])assert.throws(()=>check(bad),undefined,bad);
  const dir=mkdtempSync(join(tmpdir(),'mira-structural-numeric-join-'));
  try{
    const input=join(dir,'program.mira');
    writeFileSync(input,source);
    for(const target of ['js','php']){
      for(const flags of [['--checked'],['--checked','--tree-shake']]){
        const out=spawnSync('node',['dist/mira.cjs',input,target,...flags],{encoding:'utf8'});
        assert.equal(out.status,0,out.stderr);
        const file=join(dir,target==='js'?'program.mjs':'program.php');
        writeFileSync(file,out.stdout+(target==='js'?'\nconsole.log(JSON.stringify(result));':'\necho json_encode($result);'));
        const run=spawnSync(target==='js'?'node':'php',[file],{encoding:'utf8'});
        assert.equal(run.status,0,run.stderr);
        assert.deepEqual(JSON.parse(run.stdout),[0,0,2,2]);
      }
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('N3 shared numeric parameters respect callback directions and nominal invariant anchors',()=>{
  const base='apply both (T): value (T), using: f ((T) -> T) -> T = value >> f; ';
  const source=base+'a = apply both: 1, using: {x (Number) | x + 1}; b = apply both: 2, using: {x (Integer) | x}; result = [a,b];';
  const types=check(source);
  assert.equal(types.a,'Number');
  assert.equal(types.b,'Integer');
  assert.equal(types.result,'[Number]');
  assert.throws(()=>check(base+'bad = apply both: 1.5, using: {x (Integer) | x};'),/Type check/);
  const option='Option (T) :: Some (T) | None; choose (T): option (Option (T)), fallback: value (T) -> T = match: option {some: {x | x}, none: {| value}}; ';
  assert.equal(check(option+'a = choose: (Some: 2.0), fallback: 0;').a,'Number');
  assert.throws(()=>check(option+'bad = choose: (Some: 2), fallback: 0.5;'),/Type check/);
  const dir=mkdtempSync(join(tmpdir(),'mira-numeric-shared-'));
  try{
    const input=join(dir,'program.mira');
    writeFileSync(input,source);
    for(const target of ['js','php']){
      const out=spawnSync('node',['dist/mira.cjs',input,target,'--checked','--tree-shake'],{encoding:'utf8'});
      assert.equal(out.status,0,out.stderr);
      const file=join(dir,target==='js'?'program.mjs':'program.php');
      writeFileSync(file,out.stdout+(target==='js'?'\nconsole.log(JSON.stringify(result));':'\necho json_encode($result);'));
      const run=spawnSync(target==='js'?'node':'php',[file],{encoding:'utf8'});
      assert.equal(run.status,0,run.stderr);
      assert.deepEqual(JSON.parse(run.stdout),[2,2]);
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('N3 contextual producer instantiation selects numeric arguments without nominal variance',()=>{
  const base='Option (T) :: Some (T) | None; Envelope (T) :: Wrapped (Option (T)) | Missing; read: o (Option (Number)) -> Number = match: o {some: {n | n}, none: {| 0}}; ';
  const source=base+'inferred = Some: 2; annotated (Option (Number)) = Some: 2; nested (Envelope (Number)) = Wrapped: (Some: 3); direct = read: (Some: 4); result = [read: annotated, direct];';
  const types=check(source);
  assert.equal(types.inferred,'Option (Integer)');
  assert.equal(types.annotated,'Option (Number)');
  assert.equal(types.nested,'Envelope (Number)');
  assert.equal(types.direct,'Number');
  for(const bad of [
    'x = Some: 2; bad (Option (Number)) = x;',
    'x = Some: 2; bad = read: x;',
    'bad (Option (Integer)) = Some: 2.5;',
    'bad (Option (Number)) = Some: "text";',
    'Other (T) :: Another (T) | Absent; bad (Option (Number)) = Another: 2;'
  ])assert.throws(()=>check(base+bad),/Type check/,bad);
  const dir=mkdtempSync(join(tmpdir(),'mira-numeric-contextual-producer-'));
  try{
    const input=join(dir,'program.mira');
    writeFileSync(input,source);
    for(const target of ['js','php']){
      const out=spawnSync('node',['dist/mira.cjs',input,target,'--checked','--tree-shake'],{encoding:'utf8'});
      assert.equal(out.status,0,out.stderr);
      const file=join(dir,target==='js'?'program.mjs':'program.php');
      writeFileSync(file,out.stdout+(target==='js'?'\nconsole.log(JSON.stringify(result));':'\necho json_encode($result);'));
      const run=spawnSync(target==='js'?'node':'php',[file],{encoding:'utf8'});
      assert.equal(run.status,0,run.stderr);
      assert.deepEqual(JSON.parse(run.stdout),[2,4]);
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('N3 invariant structural anchors guide immutable state and append uses the common shape',()=>{
  const base='Option (T) :: Some (T) | None; pick (T): fallback (T), from: option (Option (T)) -> T = match: option {some: {x | x}, none: {| fallback}}; ';
  const source=base+'wide ({hours: Number}) = {hours: 2}; option = Some: wide; chosen = pick: {hours: 0}, from: option; mixed = append: {hours: 0}, to: [wide]; result = [chosen ~ hours, (length of: mixed)];';
  const types=check(source);
  assert.equal(types.chosen,'{hours: Number}');
  assert.equal(types.mixed,'[{hours: Number}]');
  assert.throws(()=>check(base+'narrow = Some: {hours: 2}; bad = pick: {hours: 1.5}, from: narrow;'),/Type check/);
  assert.throws(()=>check('bad = append: {hours: "wrong"}, to: [{hours: 2}];'),/Type check/);
  assert.throws(()=>check('bad = append: {extra: true, hours: 2}, to: [{hours: 2.5}];'),/Type check/);
  const dir=mkdtempSync(join(tmpdir(),'mira-structural-anchor-'));
  try{
    const input=join(dir,'program.mira');
    writeFileSync(input,source);
    for(const target of ['js','php']){
      const out=spawnSync('node',['dist/mira.cjs',input,target,'--checked','--tree-shake'],{encoding:'utf8'});
      assert.equal(out.status,0,out.stderr);
      const file=join(dir,target==='js'?'program.mjs':'program.php');
      writeFileSync(file,out.stdout+(target==='js'?'\nconsole.log(JSON.stringify(result));':'\necho json_encode($result);'));
      const run=spawnSync(target==='js'?'node':'php',[file],{encoding:'utf8'});
      assert.equal(run.status,0,run.stderr);
      assert.deepEqual(JSON.parse(run.stdout),[2,2]);
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('N3 symmetric covariant structural constraints reuse a read-only common shape',()=>{
  const base=[
    'Unit :: Integer;',
    'Other :: Integer;',
    'Positive :: Integer where _ > 0;',
    'unit (Unit) = 2;',
    'other (Other) = 2;',
    'positive (Positive) = 3;',
    'Option (T) :: Some (T) | None;',
    'choice = Some: 1;',
    'pick (T): a (T), or: b (T) -> T = a;',
    'pick three (T): a (T), or: b (T), otherwise: c (T) -> T = a;',
    'consume (T): value (T), using: f ((T) -> Number) -> Number = value >> f;'
  ].join('\n');
  const source=base+'\n'+[
    'low = {x: 1, data: [{amount: 2, label: "a", unit: unit, proof: positive, option: choice}]};',
    'high = {x: 2.5, data: [{amount: 3.5, label: "b", unit: unit, proof: positive, option: choice}]};',
    'left = pick: low, or: high;',
    'right = pick: high, or: low;',
    'left list = pick: [1], or: [2.5];',
    'right list = pick: [2.5], or: [1];',
    'three = pick three: low, or: high, otherwise: low;',
    'three reverse = pick three: high, or: low, otherwise: high;',
    'alternatives = [low, high];',
    'shared narrow: x = if (true) then {a: x, b: x} else {a: 1, b: 2.5};',
    'shared wide: x = if (true) then {a: x, b: x} else {a: 2.5, b: 1};',
    'safe = consume: {x: 1}, using: {r ({x: Number}) | r ~ x};',
    'result = [left ~ x, right ~ x, (length of: left list), (length of: right list), three ~ x, three reverse ~ x, safe];'
  ].join('\n');
  const types=check(source);
  const shape='{data: [{amount: Number, label: Text, option: Option (Integer), proof: Positive, unit: Unit}], x: Number}';
  for(const name of ['left','right','three','three reverse'])assert.equal(types[name],shape,name);
  for(const name of ['left list','right list'])assert.equal(types[name],'[Number]',name);
  assert.equal(types.alternatives,'['+shape+']');
  // Ordinary joins must retain incremental inference of shared variables.
  assert.equal(types['shared narrow:'],'(Integer) -> {a: Integer, b: Number}');
  assert.equal(types['shared wide:'],'(Number) -> {a: Number, b: Number}');
  assert.equal(types.low,'{data: [{amount: Integer, label: Text, option: Option (Integer), proof: Positive, unit: Unit}], x: Integer}');
  for(const [a,b] of [
    ['{x: 1}','{y: 2.5}'],
    ['{x: 1, proof: unit}','{x: 2.5, proof: other}'],
    ['{x: 1, proof: positive}','{x: 2.5, proof: 3}'],
    ['{x: 1, option: choice}','{x: 2.5, option: (Some: 2.5)}'],
    ['{x: 1, data: [1]}','{x: 2.5, data: ["a"]}'],
    ['{x: 1, f: {n (Integer) | n}}','{x: 2.5, f: {n (Number) | n}}']
  ])for(const [x,y] of [[a,b],[b,a]])assert.throws(()=>check(base+'\nbad = pick: '+x+', or: '+y+';'),/Type check/,x+' / '+y);
  assert.throws(()=>check(base+'\nbad = consume: {x: 2.5}, using: {r ({x: Integer}) | r ~ x};'),/Type check/);
  const dir=mkdtempSync(join(tmpdir(),'mira-symmetric-structural-constraints-'));
  try{
    const input=join(dir,'program.mira');
    writeFileSync(input,source);
    for(const target of ['js','php'])for(const flags of [['--checked'],['--checked','--tree-shake']]){
      const out=spawnSync('node',['dist/mira.cjs',input,target,...flags],{encoding:'utf8'});
      assert.equal(out.status,0,out.stderr);
      const file=join(dir,target==='js'?'program.mjs':'program.php');
      writeFileSync(file,out.stdout+(target==='js'?'\nconsole.log(JSON.stringify(result));':'\necho json_encode($result);'));
      const run=spawnSync(target==='js'?'node':'php',[file],{encoding:'utf8'});
      assert.equal(run.status,0,run.stderr);
      assert.deepEqual(JSON.parse(run.stdout),[1,2.5,1,1,1,2.5,1]);
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('N3 symmetric structural constraints plan flexible leaf evidence without mutating the solver',()=>{
  const base='pick (T): a (T), or: b (T) -> T = a;\n';
  const source=base+[
    'left = pick: {x: 1, data: []}, or: {x: 2.5, data: [1]};',
    'right = pick: {x: 2.5, data: [1]}, or: {x: 1, data: []};',
    'empty left = pick: {x: 1, data: []}, or: {x: 2.5, data: []};',
    'empty right = pick: {x: 2.5, data: []}, or: {x: 1, data: []};',
    'nested = pick: {x: 1, data: [[]]}, or: {x: 2.5, data: [[1]]};',
    'from: x = pick: {a: x, b: x, n: 1}, or: {a: 1, b: 2, n: 2.5};',
    'from reverse: x = pick: {a: 1, b: 2, n: 2.5}, or: {a: x, b: x, n: 1};',
    'alias: x, and: y = pick: {a: x, b: x, n: 1}, or: {a: y, b: 1, n: 2.5};',
    'alias reverse: x, and: y = pick: {a: y, b: 1, n: 2.5}, or: {a: x, b: x, n: 1};',
    'example = from: 4;',
    'result = [left ~ x, right ~ x, (length of: (left ~ data)), (length of: (right ~ data)), (length of: (empty left ~ data)), example ~ a];'
  ].join('\n');
  const types=check(source);
  for(const name of ['left','right'])assert.equal(types[name],'{data: [Integer], x: Number}',name);
  for(const name of ['empty left','empty right'])assert.equal(types[name],"{data: ['a], x: Number}",name);
  assert.equal(types.nested,'{data: [[Integer]], x: Number}');
  for(const name of ['from:','from reverse:'])assert.equal(types[name],'(Integer) -> {a: Integer, b: Integer, n: Number}',name);
  for(const name of ['alias:and:','alias reverse:and:'])assert.equal(types[name],'(Integer, Integer) -> {a: Integer, b: Integer, n: Number}',name);
  for(const [a,b] of [
    ['{a: x, b: x, n: 1}','{a: 1, b: "bad", n: 2.5}'],
    ['{a: x, b: x, n: 1}','{a: [1], b: "bad", n: 2.5}']
  ])for(const [x,y] of [[a,b],[b,a]])assert.throws(()=>check(base+'bad: x = pick: '+x+', or: '+y+';'),/Type check/);
  assert.throws(()=>check(base+'rigid (T): x (T) -> T = (pick: {a: x, n: 1}, or: {a: 2, n: 2.5}) ~ a;'),/Type check/);
  assert.throws(()=>check(base+'bad = pick: {x: 1, data: []}, or: {y: 2.5, data: [1]};'),/Type check/);
  const dir=mkdtempSync(join(tmpdir(),'mira-symmetric-flexible-leaves-'));
  try{
    const input=join(dir,'program.mira');
    writeFileSync(input,source);
    for(const target of ['js','php'])for(const flags of [['--checked'],['--checked','--tree-shake']]){
      const out=spawnSync('node',['dist/mira.cjs',input,target,...flags],{encoding:'utf8'});
      assert.equal(out.status,0,out.stderr);
      const file=join(dir,target==='js'?'program.mjs':'program.php');
      writeFileSync(file,out.stdout+(target==='js'?'\nconsole.log(JSON.stringify(result));':'\necho json_encode($result);'));
      const run=spawnSync(target==='js'?'node':'php',[file],{encoding:'utf8'});
      assert.equal(run.status,0,run.stderr);
      assert.deepEqual(JSON.parse(run.stdout),[1,2.5,0,1,0,4]);
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});


test('N3 shared flexible numeric leaves meet upper bounds independently of traversal order',()=>{
  const base=[
    'pick (T): a (T), or: b (T) -> T = a;',
    'pick three (T): a (T), or: b (T), otherwise: c (T) -> T = a;'
  ].join('\n')+'\n';
  const source=base+[
    'from mixed: x = pick: {a: x, b: x, n: 1}, or: {a: 1, b: 2.5, n: 2.5};',
    'from mixed reverse: x = pick: {a: 1, b: 2.5, n: 2.5}, or: {a: x, b: x, n: 1};',
    'from swapped: x = pick: {a: x, b: x, n: 1}, or: {a: 2.5, b: 1, n: 2.5};',
    'from swapped reverse: x = pick: {a: 2.5, b: 1, n: 2.5}, or: {a: x, b: x, n: 1};',
    'without extra: x = pick: {a: x, b: x}, or: {a: 1, b: 2.5};',
    'without extra reverse: x = pick: {a: 1, b: 2.5}, or: {a: x, b: x};',
    'early alias: x, and: y = pick: {a: x, b: x, c: y}, or: {a: y, b: 2.5, c: 1};',
    'early alias reverse: x, and: y = pick: {a: y, b: 2.5, c: 1}, or: {a: x, b: x, c: y};',
    'late alias: x, and: y = pick: {a: x, b: y, c: x}, or: {a: 2.5, b: 1, c: y};',
    'late alias reverse: x, and: y = pick: {a: 2.5, b: 1, c: y}, or: {a: x, b: y, c: x};',
    'nested upper: x = pick: {a: [x], b: {value: x}}, or: {a: [2.5], b: {value: 1}};',
    'nested upper reverse: x = pick: {a: [2.5], b: {value: 1}}, or: {a: [x], b: {value: x}};',
    'three upper: x = pick three: {a: x, b: x}, or: {a: 1, b: 1}, otherwise: {a: 2.5, b: 2};',
    'three upper reverse: x = pick three: {a: 2.5, b: 2}, or: {a: 1, b: 1}, otherwise: {a: x, b: x};',
    'mixed = from mixed: 4;',
    'reversed = from mixed reverse: 4;',
    'swapped = from swapped: 5;',
    'aliased = early alias: 6, and: 7;',
    'late = late alias reverse: 8, and: 9;',
    'nested = nested upper: 10;',
    'triple = three upper reverse: 11;',
    'result = [mixed ~ a, mixed ~ b, reversed ~ b, swapped ~ a, aliased ~ c, late ~ a, (nested ~ b) ~ value, triple ~ a];'
  ].join('\n');
  const types=check(source);
  for(const name of ['from mixed:','from mixed reverse:'])assert.equal(types[name],'(Integer) -> {a: Integer, b: Number, n: Number}',name);
  for(const name of ['from swapped:','from swapped reverse:'])assert.equal(types[name],'(Integer) -> {a: Number, b: Integer, n: Number}',name);
  for(const name of ['without extra:','without extra reverse:'])assert.equal(types[name],'(Integer) -> {a: Integer, b: Number}',name);
  for(const name of ['early alias:and:','early alias reverse:and:'])assert.equal(types[name],'(Integer, Integer) -> {a: Integer, b: Number, c: Integer}',name);
  for(const name of ['late alias:and:','late alias reverse:and:'])assert.equal(types[name],'(Integer, Integer) -> {a: Number, b: Integer, c: Integer}',name);
  for(const name of ['nested upper:','nested upper reverse:'])assert.equal(types[name],'(Integer) -> {a: [Number], b: {value: Integer}}',name);
  for(const name of ['three upper:','three upper reverse:'])assert.equal(types[name],'(Integer) -> {a: Number, b: Integer}',name);
  assert.throws(()=>check(source+'\nbad fraction = from mixed: 2.5;'),/Type check/);
  assert.throws(()=>check(source+'\nbad fraction = from mixed reverse: 2.5;'),/Type check/);
  const identity=base+'Unit :: Integer; Other :: Integer; Positive :: Integer where _ > 0; unit (Unit) = 2; other (Other) = 2; positive (Positive) = 3;\n';
  for(const [a,b] of [
    ['{a:x,b:x,n:1}','{a:unit,b:other,n:2.5}'],
    ['{a:x,b:x,n:1}','{a:positive,b:2,n:2.5}'],
    ['{a:x,b:x,n:1}','{a:1,b:"incompatible",n:2.5}']
  ])for(const [x,y] of [[a,b],[b,a]])assert.throws(()=>check(identity+'bad: x = pick: '+x+', or: '+y+';'),/Type check/);
  assert.throws(()=>check(base+'rigid (T): x (T) -> T = (pick: {a:x,b:x}, or:{a:1,b:2.5}) ~ a;'),/Type check/);
  const dir=mkdtempSync(join(tmpdir(),'mira-shared-numeric-upper-bounds-'));
  try{
    const input=join(dir,'program.mira');
    writeFileSync(input,source);
    for(const target of ['js','php'])for(const flags of [['--checked'],['--checked','--tree-shake']]){
      const out=spawnSync('node',['dist/mira.cjs',input,target,...flags],{encoding:'utf8'});
      assert.equal(out.status,0,out.stderr);
      const file=join(dir,target==='js'?'program.mjs':'program.php');
      writeFileSync(file,out.stdout+(target==='js'?'\nconsole.log(JSON.stringify(result));':'\necho json_encode($result);'));
      const run=spawnSync(target==='js'?'node':'php',[file],{encoding:'utf8'});
      assert.equal(run.status,0,run.stderr);
      assert.deepEqual(JSON.parse(run.stdout),[4,4,2.5,5,7,2.5,10,2.5]);
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});
