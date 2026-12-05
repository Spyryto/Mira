import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {spawnSync} from 'node:child_process';
const ctx={};runInNewContext(readFileSync(new URL('../dist/studio/compiler.js',import.meta.url),'utf8'),ctx);
const bridge=ctx.MiraStudioCompiler,permission=JSON.stringify({allowExterns:true});
const source = 'native double: x (Number) -> Number = extern {JS expression: """x * 2""", PHP expression: """$x * 2"""};\n'
  +'native sum: n (Integer) -> Number = extern {JS body: """\nlet total = 0;\nfor (let i = 0; i < n; i++) { total += i; }\nreturn total;\n""", PHP body: """\n$total = 0;\nfor ($i=0; $i<$n; $i++) { $total += $i; }\nreturn $total;\n"""};\n'
  +'count (Integer) = 5; result = [(native double: 6), (native sum: count)];';
test('typed extern: checked expression and multiline body on both targets',()=>{
  const checked=bridge.check(source,permission);assert.equal(checked.ok,true,checked.message);
  for(const target of ['js','php']){
    const out=bridge.compile(source,target,permission,false,null,true,true);
    assert.equal(out.ok,true,out.message);
    assert.ok(!out.output.includes('__miraHost'));
    if(target==='js')assert.deepEqual(Array.from(runInNewContext(out.output+'\nresult',{})),[12,10]);
    else {
      const php=spawnSync('php',['-r',out.output.replace(/^<\?php/,'')+'\necho json_encode($result);'],{encoding:'utf8'});
      assert.equal(php.status,0,php.stderr);assert.deepEqual(JSON.parse(php.stdout),[12,10]);
    }
  }
});
test('extern: trust, target, type and syntax diagnostics',()=>{
  assert.equal(bridge.check(source).ok,false);
  assert.equal(bridge.compile(source,'js',permission,false,null,false).ok,false);
  assert.equal(bridge.compile(source.replace('native double: 6','native double: "bad"'),'js',permission,false,null,true).ok,false);
  assert.equal(bridge.check(source.replace('x (Number)','x'),permission).ok,false);
  assert.equal(bridge.check(source.replace('PHP expression: """$x * 2"""','JS expression: "x"'),permission).ok,false);
  const only='native double: x (Number) -> Number = extern {JS expression: "x * 2"}; result = native double: 4;';
  assert.equal(bridge.compile(only,'php',permission,false,null,true).ok,false);
  assert.equal(bridge.compile(only,'js',permission,false,null,true).ok,true);
  assert.equal(bridge.check('x = """unterminated',permission).ok,false);
  assert.equal(bridge.check(source,JSON.stringify({allowExterns:"true"})).ok,false);
  assert.equal(bridge.check('extern double: x (Number) -> Number = {JS: expression "x * 2"};',permission).ok,false);
  assert.equal(bridge.check('double: x (Number) -> Number = extern {JS: expression "x * 2"};',permission).ok,false);
  assert.equal(bridge.check('double: x (Number) -> Number = extern {};',permission).ok,false);
  assert.equal(bridge.check('double: x (Number) -> Number = extern {JS expression: "x", JS body: "return x;"};',permission).ok,false);
  assert.equal(bridge.check('double: x (Number) -> Number = extern {Go expression: "x"};',permission).ok,false);
  assert.equal(bridge.check('value (Number) = extern {JS expression: "1"};',permission).ok,false);
  assert.equal(bridge.check('double: x (Number) -> Number = extern {JS expression: 42};',permission).ok,false);
});
test('extern imported module preserves canonical selector and public type',()=>{
  const modules=JSON.stringify({'Providers / Native Demo':'module Providers / Native Demo; interface double: :: (Number) -> Number; implementation double: x (Number) -> Number = extern {JS expression: "x * 2", PHP expression: "$x * 2"};'});
  const src='module App; interface result; import Providers / Native Demo { double: ; }; implementation result = double: 9;';
  for(const target of ['js','php']){
    const out=bridge.compile(src,target,permission,false,modules,true,true);
    assert.equal(out.ok,true,out.message);
    const name='__miraModule_v_417070202F20726573756C74';
    if(target==='js')assert.equal(runInNewContext(out.output+'\n'+name,{}),18);
    else {const r=spawnSync('php',['-r',out.output.replace(/^<\?php/,'')+'\necho $'+name+';'],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);assert.equal(r.stdout,'18');}
  }
});

test('native extern documentation is static and discoverable offline',()=>{
  const read=path=>readFileSync(new URL('../dist/studio/'+path,import.meta.url),'utf8');
  assert.ok(JSON.parse(read('docs/index.json')).sezioni.some(s=>s.id==='externs'));
  const page=read('docs/externs/index.html');
  assert.match(page,/Native extern/);assert.match(page,/allowExterns/);
  assert.doesNotMatch(page,/compiler\.js/);
  for(const name of ['externs/index.html','externs/data.json','externs/externs.mira'])
    assert.ok(read('sw.js').includes('./docs/'+name));
});

test('extern preserves ordinary definitions and mixes target forms',()=>{
  const mixed='square root: x (Number) -> Number = extern {JS expression: """Math.sqrt(x)""", PHP body: """return sqrt($x);"""}; result = square root: 81;';
  for(const target of ['js','php']){
    const out=bridge.compile(mixed,target,permission,false,null,true,true);
    assert.equal(out.ok,true,out.message);
    if(target==='js')assert.equal(runInNewContext(out.output+'\nresult',{}),9);
    else {const r=spawnSync('php',['-r',out.output.replace(/^<\?php/,'')+'\necho $result;'],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);assert.equal(r.stdout,'9');}
  }
  const ordinary='double: x (Number) -> Number = x * 2; result = double: 9;';
  const out=bridge.compile(ordinary,'js',null,false,null,true);
  assert.equal(out.ok,true,out.message);assert.equal(runInNewContext(out.output+'\nresult',{}),18);
});
