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


test('checked tree shaking inlines two named extern calls without removing validation or duplicating effects',()=>{
  const modules=JSON.stringify({'Providers / Native Demo':`module Providers / Native Demo;
interface measure: :: (Number) -> Number;
implementation
checked: n (Number) -> Number = extern {
  JS body: """if (n < 0) throw new Error('negative'); return n;""",
  PHP body: """if ($n < 0) throw new \RuntimeException('negative'); return $n;"""
};
raw: n (Number) -> Number = extern {
  JS expression: """n * 2""", PHP expression: """$n * 2"""
};
measure: n = raw: (checked: n);
`});
  const host=JSON.stringify({allowExterns:true,callables:['probe'],types:{probe:{parameters:['Number'],result:'Number'}}});
  const name='__miraModule_v_417070202F20726573756C74';
  const symbol=selector=>'__miraModule_s_'+Buffer.from('Providers / Native Demo / '+selector).toString('hex').toUpperCase();
  const src='module App; interface result; import Providers / Native Demo {measure: ;}; implementation result = {run: {n | measure: n}};';
  for(const target of ['js','php']){
    for(const shake of [false,true]){
      const out=bridge.compile(src,target,host,false,modules,true,shake);
      assert.equal(out.ok,true,out.message);
      assert.equal(out.output.includes(symbol('measure')),!shake);
      for(const selector of ['checked','raw'])assert.ok(out.output.includes(symbol(selector)));
      const run=arg=>target==='js'?spawnSync('node',['-e',out.output+'\nconsole.log('+name+'.run('+arg+'));'],{encoding:'utf8'}):spawnSync('php',['-r',out.output.replace(/^<\?php/,'')+'\necho $'+name+'["run"]('+arg+');'],{encoding:'utf8'});
      const good=run(4);assert.equal(good.status,0,good.stderr);assert.equal(good.stdout.trim(),'8');
      const bad=run(-1);assert.notEqual(bad.status,0);assert.match(bad.stderr,/negative/);
    }
    const effect=bridge.compile('module App; interface result; import Providers / Native Demo {measure: ;}; implementation result = measure: (probe 4);',target,host,false,modules,true,true);
    assert.equal(effect.ok,true,effect.message);assert.ok(effect.output.includes(symbol('measure')));
    const section=bridge.compile('module App; interface result; import Providers / Native Demo {measure: ;}; implementation result = measure: _;',target,host,false,modules,true,true);
    assert.equal(section.ok,true,section.message);assert.ok(section.output.includes(symbol('measure')));
  }
});


test('native expression inlining: exact PHP strlen, argument once, sections and opaque snippets',()=>{
  const mod='module Providers / Native Demo; interface bytes: :: (Text) -> Number; other: :: (Text) -> Number; implementation bytes: x (Text) -> Number = extern {JS expression: """x.length""", PHP expression: """strlen($x)"""}; other: x (Text) -> Number = extern {JS expression: """x.length""", PHP expression: """strlen($x) + 1"""};';
  const modules=JSON.stringify({'Providers / Native Demo':mod});
  const host=JSON.stringify({allowExterns:true,callables:['probe'],types:{probe:{parameters:['Text'],result:'Text'}}});
  const name='__miraModule_v_417070202F20726573756C74';
  const symbol=selector=>'__miraModule_s_'+Buffer.from('Providers / Native Demo / '+selector).toString('hex').toUpperCase();
  const src='module App; interface result; import Providers / Native Demo {bytes: ; other: ;}; implementation result = [(bytes: (probe "abc")),(other: "ab")];';
  const execute=code=>{
    const php=code.replace(/^<\?php/,'').replace('declare(strict_types=1);','declare(strict_types=1);$trace=[];$GLOBALS["__miraHost"]=["probe"=>function($x)use(&$trace){$trace[]=$x;return $x;}];')+'\necho json_encode([$'+name+',$trace]);';
    const r=spawnSync('php',['-r',php],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);return JSON.parse(r.stdout);
  };
  for(const shake of [false,true]){
    const p=bridge.compile(src,'php',host,false,modules,true,shake);
    assert.equal(p.ok,true,p.message);
    assert.equal(p.output.includes(symbol('bytes')),!shake);
    assert.ok(p.output.includes(symbol('other')));
    if(shake)assert.match(p.output,/\\strlen\(/);
    assert.deepEqual(execute(p.output),[[3,3],['abc']]);
  }
  const section=bridge.compile('module App; interface result; import Providers / Native Demo {bytes: ;}; implementation f = bytes: _; result = "abc" >> f;','php',host,false,modules,true,true);
  assert.equal(section.ok,true,section.message);assert.ok(section.output.includes(symbol('bytes')));
  const js=bridge.compile(src,'js',host,false,modules,true,true);
  assert.equal(js.ok,true,js.message);assert.ok(js.output.includes(symbol('bytes')));
  const missing=JSON.stringify({'Providers / Native Demo':mod.replace('JS expression: """x.length""", PHP expression: """strlen($x)"""','JS expression: """x.length"""')});
  assert.equal(bridge.compile(src,'php',host,false,missing,true,true).ok,false);
  assert.equal(bridge.compile(src,'php',null,false,modules,true,true).ok,false);
});


test('PHP Text builtins inline reversed arguments without reversing effects or deleting validation',()=>{
  const mod='module Providers / Native Demo; interface has:in: :: (Text,Text) -> Boolean; starts:in: :: (Text,Text) -> Boolean; ends:in: :: (Text,Text) -> Boolean; chars: :: (Text) -> [Text]; implementation '
    +'has: needle (Text), in: value (Text) -> Boolean = extern {JS expression: """value.includes(needle)""", PHP expression: """str_contains($value, $needle)"""}; '
    +'starts: needle (Text), in: value (Text) -> Boolean = extern {JS expression: """value.startsWith(needle)""", PHP expression: """str_starts_with($value, $needle)"""}; '
    +'ends: needle (Text), in: value (Text) -> Boolean = extern {JS expression: """value.endsWith(needle)""", PHP expression: """str_ends_with($value, $needle)"""}; '
    +'chars: value (Text) -> [Text] = extern {JS expression: """Array.from(value)""", PHP expression: """preg_split(\'//u\', $value, -1, PREG_SPLIT_NO_EMPTY)"""};';
  const modules=JSON.stringify({'Providers / Native Demo':mod});
  const host=JSON.stringify({allowExterns:true,callables:['probe'],types:{probe:{parameters:['Text'],result:'Text'}}});
  const name='__miraModule_v_417070202F20726573756C74';
  const symbol=selector=>'__miraModule_s_'+Buffer.from('Providers / Native Demo / '+selector).toString('hex').toUpperCase();
  const src='module App; interface result; import Providers / Native Demo {has:in: ; starts:in: ; ends:in: ; chars: ;}; implementation result = {has: (has: (probe "b"), in: (probe "abc")), starts: (starts: (probe "a"), in: (probe "abc")), ends: (ends: (probe "c"), in: (probe "abc")), chars: (chars: (probe "è🎸"))};';
  for(const shake of [false,true]){
    const p=bridge.compile(src,'php',host,false,modules,true,shake);
    assert.equal(p.ok,true,p.message);
    for(const selector of ['has','starts','ends','chars'])assert.equal(p.output.includes(symbol(selector)),!shake);
    if(shake){
      assert.match(p.output,/\\str_contains\(needle: /);
      assert.match(p.output,/\\preg_split\('\/\/u',/);
    }
    const php=p.output.replace(/^<\?php/,'').replace('declare(strict_types=1);','declare(strict_types=1);$trace=[];$GLOBALS["__miraHost"]=["probe"=>function($x)use(&$trace){$trace[]=$x;return $x;}];')+'\necho json_encode([$'+name+',$trace]);';
    const r=spawnSync('php',['-r',php],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);
    assert.deepEqual(JSON.parse(r.stdout),[{has:true,starts:true,ends:true,chars:['è','🎸']},['b','abc','a','abc','c','abc','è🎸']]);
    // The first argument can fail: the second must not be evaluated.
    const fail=php.replace('$trace[]=$x;return $x;', '$trace[]=$x;if($x==="b")throw new RuntimeException("first");return $x;');
    const failing=fail.replace('declare(strict_types=1);','declare(strict_types=1);register_shutdown_function(function(){echo json_encode($GLOBALS["trace"]);});');
    const bad=spawnSync('php',['-r',failing],{encoding:'utf8'});
    assert.notEqual(bad.status,0);assert.match(bad.stderr,/first/);assert.deepEqual(JSON.parse(bad.stdout),['b']);
  }
  const section=bridge.compile('module App; interface result; import Providers / Native Demo {has:in: ;}; implementation result = has: _, in: "abc";','php',host,false,modules,true,true);
  assert.equal(section.ok,true,section.message);assert.ok(section.output.includes(symbol('has')));
  const js=bridge.compile(src,'js',host,false,modules,true,true);
  assert.equal(js.ok,true,js.message);for(const selector of ['has','starts','ends','chars'])assert.ok(js.output.includes(symbol(selector)));
});

test('generic extern: static instantiation, native emission, permissions and provider contracts on JS/PHP',()=>{
  const declaration='native identity (T): x (T) -> T = extern {JS expression: "x", PHP expression: "$x"}; '
    +'native concat (T): left ([T]), with: right ([T]) -> [T] = extern {JS expression: "left.concat(right)", PHP expression: "array_merge($left,$right)"}; '
    +'native flatten (T): chunks ([[T]]) -> [T] = extern {JS expression: "chunks.flat()", PHP expression: "array_merge(...$chunks)"}; ';
  const body='result = {number: (native identity: 7), text: (native identity: "é"), records: (native concat: [{name:"Ada"}], with: [{name:"Mira"},{name:"Ada"}]), numbers: (native concat: [1,2], with: [2,3]), texts: (native concat: ["a"], with: ["b"]), nested: (native concat: [[1],[]], with: [[2]]), flattened: (native flatten: [[[1],[]],[[2]]]), empty: (native flatten: [[],[]])};';
  const expected={number:7,text:'é',records:[{name:'Ada'},{name:'Mira'},{name:'Ada'}],numbers:[1,2,2,3],texts:['a','b'],nested:[[1],[],[2]],flattened:[[1],[],[2]],empty:[]};
  const contract='module Services / Native Lists; interface native identity (T): :: (T) -> T; native concat (T): with: :: ([T], [T]) -> [T]; native flatten (T): :: ([[T]]) -> [T];';
  const provider='module Providers / Native Lists; implements Services / Native Lists; implementation '+declaration;
  const modules=JSON.stringify({'Services / Native Lists':contract,'Providers / Native Lists':provider});
  const bindings=JSON.stringify({'Services / Native Lists':{provider:'Providers / Native Lists'}});
  const entry='module App; interface result; import Services / Native Lists {native identity: ; native concat: with: ; native flatten: ;}; implementation '+body;
  const name='__miraModule_v_417070202F20726573756C74';
  const execute=(out,target,resultName)=>{
    assert.equal(out.ok,true,out.message);
    assert.ok(!out.output.includes('__miraHost'));
    if(target==='js')return JSON.parse(JSON.stringify(runInNewContext(out.output+'\n'+resultName,{})));
    const native=spawnSync('php',['-r',out.output.replace(/^<\?php/,'')+'\necho json_encode($'+resultName+',JSON_THROW_ON_ERROR);'],{encoding:'utf8'});
    assert.equal(native.status,0,native.stderr);
    return JSON.parse(native.stdout);
  };
  for(const target of ['js','php']){
    for(const shake of [false,true]){
      const direct=bridge.compile(declaration+body,target,permission,false,null,true,shake);
      assert.deepEqual(execute(direct,target,'result'),expected);
      const bound=bridge.compile(entry,target,permission,false,modules,true,shake,bindings);
      assert.deepEqual(execute(bound,target,name),expected);
      // The same declared implementation serves Number, Text, records and
      // nested lists. No host table, specialization or dynamic type dispatch.
      assert.equal((direct.output.match(target==='js'?/left\.concat\(right\)/g:/array_merge\(\$left,\$right\)/g)||[]).length,1);
    }
    for(const invalid of [
      'bad = native concat: [1], with: ["a"];',
      'bad ([Text]) = native concat: [1], with: [2];',
      'bad = native flatten: [1,2];',
      'bad ([Number]) = native flatten: [[[1]]];',
      'bad (Text) = native identity: 1;'
    ])assert.equal(bridge.compile(declaration+invalid,target,permission,false,null,true,false).ok,false,invalid);
    for(const invalid of [
      'native (T): x -> T = extern {JS expression: "x", PHP expression: "$x"};',
      'native (T): x (T) = extern {JS expression: "x", PHP expression: "$x"};',
      'native (T,T): x (T) -> T = extern {JS expression: "x", PHP expression: "$x"};',
      'native: x (T) -> T = extern {JS expression: "x", PHP expression: "$x"};',
      'native (T): long name (T) -> T = extern {JS expression: "1", PHP expression: "1"};'
    ])assert.equal(bridge.compile(invalid,target,permission,false,null,true,false).ok,false,invalid);
    assert.equal(bridge.compile(declaration+body,target,null,false,null,true,false).ok,false);
    assert.equal(bridge.compile(declaration+body,target,permission,false,null,false,false).ok,false);
    assert.equal(bridge.compile(entry,target,null,false,modules,true,true,bindings).ok,false);
    const incompatible=JSON.stringify({'Services / Native Lists':contract,'Providers / Native Lists':provider.replace('x (T) -> T = extern','x (T) -> [T] = extern')});
    assert.equal(bridge.compile(entry,target,permission,false,incompatible,true,true,bindings).ok,false);
  }
  const only='native (T): x (T) -> T = extern {JS expression: "x"}; result = native: 1;';
  assert.equal(bridge.compile(only,'php',permission,false,null,true,false).ok,false);
  assert.equal(bridge.compile(only,'js',permission,false,null,true,false).ok,true);
});
