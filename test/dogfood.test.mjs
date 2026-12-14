import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {runInNewContext} from 'node:vm';

const root = fileURLToPath(new URL('../', import.meta.url));
const cli = resolve(root, 'dist/mira.cjs');
const studio = resolve(root, 'dist/studio');
const browser = {};
runInNewContext(readFileSync(resolve(studio, 'compiler.js'), 'utf8'), browser);
const bridge = browser.MiraStudioCompiler;
const inspectorSource = readFileSync(resolve(studio, 'inspector.mira'), 'utf8');
const hostJson = readFileSync(resolve(studio, 'inspector-host.json'), 'utf8');
const consoleHostJson = readFileSync(resolve(studio, 'host.json'), 'utf8');
const {createInspectorHost, executeInspector, childrenOf} = await import(
  pathToFileURL(resolve(studio, 'inspector-host.js')).href
);
const fixture = 'add: x, and: y = x + y;\n' +
  'increment = (add: _, and: 1);\nresult = 5 >> increment;';

function transpile(source, target, manifest) {
  const directory = mkdtempSync(join(tmpdir(), 'mira-host-'));
  try {
    const path = join(directory, 'program.mira');
    writeFileSync(path, source);
    const args = [cli, path, target];
    if (manifest !== undefined) {
      const hostPath = join(directory, 'host.json');
      writeFileSync(hostPath, manifest);
      args.push('--host', hostPath);
    }
    return spawnSync('node', args, {encoding: 'utf8'});
  } finally {
    rmSync(directory, {recursive: true, force: true});
  }
}

function fixtureAst(source) {
  const response = bridge.ast(source);
  assert.equal(response.ok, true, response.message);
  return JSON.parse(response.output);
}

function inspect(source, program = inspectorSource) {
  const ast = fixtureAst(source);
  const compiled = bridge.compile(program, 'js', hostJson);
  assert.equal(compiled.ok, true, compiled.message);
  return {ast, stats: executeInspector(compiled.output, ast)};
}

function totalNodes(node) {
  return 1 + childrenOf(node).reduce((sum, child) => sum + totalNodes(child), 0);
}

test('log is ordinary unary application to an explicitly registered host callable', () => {
  const source = 'log "hey there"; result = 9;';
  const without = transpile(source, 'js');
  assert.notEqual(without.status, 0);
  assert.match(without.stderr, /Unknown identifier/);

  for (const target of ['js', 'php']) {
    const withHost = transpile(source, target, consoleHostJson);
    assert.equal(withHost.status, 0, withHost.stderr);
    assert.doesNotMatch(withHost.stdout, /MiraHost::call|__miraHost\.call/);
  }

  const result = bridge.compile(source, 'js', consoleHostJson);
  assert.equal(result.ok, true, result.message);
  assert.match(result.output, /__miraHost\["log"\]/);
  const messages = [];
  const value = new Function('__miraHost', result.output + '\nreturn result;')({
    log: message => messages.push(message)
  });
  assert.equal(value, 9);
  assert.deepEqual(messages, ['hey there']);
});

test('the same host log is a PHP callable, not the native logarithm', () => {
  const source = 'log "hey there"; result = 9;';
  const compiled = transpile(source, 'php', consoleHostJson);
  assert.equal(compiled.status, 0, compiled.stderr);
  assert.match(compiled.stdout, /\$GLOBALS\["__miraHost"\]/);

  const phpHeader = '<?php\ndeclare(strict_types=1);\n' +
    '$GLOBALS["__miraHost"] = ["log" => static function($msg) { echo $msg, "\\n"; }];\n';
  const program = phpHeader +
    compiled.stdout.replace(/^<\?php\s*declare\(strict_types=1\);\s*/, '') +
    '\necho $result;\n';
  const dir = mkdtempSync(join(tmpdir(), 'mira-host-php-'));
  try {
    const file = join(dir, 'program.php');
    writeFileSync(file, program);
    const result = spawnSync('php', [file], {encoding: 'utf8'});
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, 'hey there\n9');
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
});

test('expression statements and unary juxtaposition appear in the real browser AST', () => {
  const source = 'add: x, and: y = x + y;\n' +
    'increment = (add: _, and: 1);\nresult = increment 5;\nlog "done";';
  const result = bridge.ast(source, consoleHostJson);
  assert.equal(result.ok, true, result.message);
  const ast = JSON.parse(result.output);
  assert.equal(ast.definitions.at(-1).kind, 'ExpressionStatement');
  assert.equal(ast.definitions.at(-1).body.kind, 'Apply');
  assert.equal(ast.definitions.at(-1).body.callee.kind, 'HostRef');
  assert.equal(ast.definitions.find(d => d.name === 'result').body.kind, 'Apply');
  assert.equal(bridge.compile(source, 'js', consoleHostJson).ok, true);
});

test('unknown host names, malformed manifests and collisions are rejected', () => {
  for (const invalid of [
    '{"callables":[123]}',
    '{"selectors":["broken:selector"]}',
    '{"values":["x"],"callables":["x"]}'
  ]) {
    assert.equal(bridge.compile('result = 1;', 'js', invalid).ok, false);
  }
  const collision = bridge.compile('log = 1; result = log;', 'js', consoleHostJson);
  assert.equal(collision.ok, false);
  assert.match(collision.message, /conflicting/);
});

test('Mira inspector uses the same registered selectors on both targets', () => {
  for (const target of ['js', 'php']) {
    const output = transpile(inspectorSource, target, hostJson);
    assert.equal(output.status, 0, output.stderr);
    assert.match(output.stdout, /fold:with:from:/);
    assert.match(output.stdout, /node:is:/);
    assert.doesNotMatch(output.stdout, /MiraHost::call|__miraHost\.call/);
  }
  assert.equal(bridge.compile(inspectorSource, 'js').ok, false);
});

test('Mira calculates genuine AST node metrics', () => {
  const {ast, stats} = inspect(fixture);
  assert.equal(stats.total, totalNodes(ast));
  assert.equal(stats.functions, 1);
  assert.equal(stats.values, 2);
  assert.equal(stats.calls, 0);
  assert.equal(stats.sections, 1);
  assert.equal(stats.applies, 1);
  assert.equal(stats.binary, 1);
});

test('Mira itself constructs per-definition records with subtree metrics', () => {
  const {ast, stats} = inspect(fixture);
  assert.equal(stats.definitions.length, ast.definitions.length);
  assert.deepEqual(stats.definitions.map(item => item.name),
    ['add:and:', 'increment', 'result']);
  for (const entry of stats.definitions) {
    assert.ok(entry.nodes >= 2, entry.name);
    assert.ok(Number.isInteger(entry.calls));
    assert.ok(['Function', 'Value'].includes(entry.kind));
  }
  assert.equal(stats.definitions[0].calls, 0);
  assert.equal(stats.definitions[1].calls, 0);
});

test('changing a Mira reducer changes the result without changing the host', () => {
  const baseline = inspect(fixture);
  const modified = inspectorSource.replace(
    'count: total, node: item = total + 1;',
    'count: total, node: item = total + 2;'
  );
  assert.notEqual(modified, inspectorSource);
  const changed = inspect(fixture, modified);
  assert.equal(changed.stats.total, baseline.stats.total * 2);
  assert.equal(changed.stats.sections, baseline.stats.sections);
});

test('the host object exposes only declared names and direct callables', () => {
  const host = createInspectorHost(fixtureAst(fixture));
  assert.equal(Object.getPrototypeOf(host), null);
  assert.equal(host['missing'], undefined);
  assert.equal(typeof host['node:is:'], 'function');
  assert.throws(() => host['fold:with:from:']([], 'bad', 0), /requires a root/);
});

test('the PHP host array and JS host object run identical Mira reducers', () => {
  const {ast, stats} = inspect(fixture);
  const php = transpile(inspectorSource, 'php', hostJson);
  assert.equal(php.status, 0, php.stderr);
  const adapter = resolve(root, 'test/fixtures/InspectorHost.php');
  const encoded = Buffer.from(JSON.stringify(ast)).toString('base64');
  const script = '<?php\ndeclare(strict_types=1);\nrequire_once ' +
    JSON.stringify(adapter) + ';\n' +
    '$GLOBALS["__miraHost"] = makeInspectorHost(json_decode(base64_decode("' + encoded + '"), true));\n' +
    php.stdout.replace(/^<\?php\s*declare\(strict_types=1\);\s*/, '') +
    '\necho json_encode(["total"=>$totalNodes, "functions"=>$functionNodes,' +
    '"values"=>$valueNodes, "calls"=>$callNodes, "binary"=>$binaryNodes,' +
    '"sections"=>$sectionNodes, "applies"=>$applyNodes,' +
    '"definitions"=>$definitionSummaries]);\n';
  const dir = mkdtempSync(join(tmpdir(), 'mira-inspector-php-'));
  try {
    const file = join(dir, 'inspector.php');
    writeFileSync(file, script);
    const result = spawnSync('php', [file], {encoding: 'utf8'});
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), stats);
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
});

test('both host manifests and inspector remain offline-cacheable', () => {
  const sw = readFileSync(resolve(studio, 'sw.js'), 'utf8');
  for (const name of ['host.json', 'inspector-host.json', 'inspector.mira',
    'ast-inspector.js', 'inspector-host.js', 'inspector-worker.js']) {
    assert.ok(sw.includes('./' + name), name);
    assert.ok(readFileSync(resolve(studio, name)).length > 0, name);
  }
});

test('Compiler API C1: checked Mira consumer uses the real lexer without a JSON round trip', async t => {
  // Existing JS test runner is the temporary executable/ABI comparison harness.
  const {loadProject, buildProject} = await import('../scripts/project.mjs');
  const project = loadProject(resolve(root, 'examples/compiler-api/mira.project.json'));
  const d = buildProject(bridge, project);
  assert.equal(d.php, undefined);
  assert.match(d.js, /MiraStudioCompiler\.lexRecords/);
  assert.doesNotMatch(d.js, /__miraHost|JSON\.parse/);
  const name = '__miraModule_v_417070202F20726573756C74';
  // A fresh realm contains the actual Haxe-built compiler and Mira-built program.
  const ctx = {};
  runInNewContext(readFileSync(resolve(studio, 'compiler.js'), 'utf8'), ctx);
  const program = runInNewContext(d.js + '\n' + name, ctx);
  const plain = value => JSON.parse(JSON.stringify(value));
  assert.deepEqual(plain(program.example), ['Word', 'Symbol', 'Number', 'Symbol', 'End']);
  for (const source of ['', '# comment\nx = 42;', 'x = "Caffè 🎸";', 'a = """one\ntwo""";', 'x >= 2 AND y != 3;']) {
    const reference = bridge.tokens(source);
    assert.equal(reference.ok, true, reference.message);
    const actual = plain(program.scan(source));
    assert.equal(actual.tag, 'Ok');
    assert.deepEqual(actual.value.map(({kind,value,line,column}) => ({kind,value,line,column})), JSON.parse(reference.output));
    assert.deepEqual(plain(program.kinds(source)), actual.value.map(token => token.kind));
    for (const token of actual.value) {
      assert.ok(Number.isInteger(token.endLine) && Number.isInteger(token.endColumn));
      assert.ok(token.endLine > token.line || (token.endLine === token.line && token.endColumn >= token.column));
    }
  }
  for (const source of ['# comment\n@', 'x = "unterminated', 'x = """unterminated', 'x = "\\q";']) {
    const reference = bridge.tokens(source);
    const actual = plain(program.scan(source));
    assert.equal(reference.ok, false);
    assert.equal(actual.tag, 'Err');
    const {code,message,line,column,endLine,endColumn} = reference.diagnostic;
    assert.deepEqual(actual.value, {code,message,line,column,endLine,endColumn});
  }
  const fixture = readFileSync(resolve(root, 'test/fixtures/compiler-api.mira'), 'utf8');
  const checked = bridge.compile(fixture, 'js', d.host, false, d.modules, true, true, d.jsBindings);
  assert.equal(checked.ok, true, checked.message);
  const fixtureCtx = {};
  runInNewContext(readFileSync(resolve(studio, 'compiler.js'), 'utf8'), fixtureCtx);
  assert.deepEqual(plain(runInNewContext(checked.output + '\n' + name, fixtureCtx)), [true,true,true]);
  assert.equal(bridge.compile(project.source,'js','{}',false,d.modules,true,true,d.jsBindings).ok,false);
  assert.equal(bridge.compile(project.source,'php',d.host,false,d.modules,true,true,d.jsBindings).ok,false);
  const invalid = project.source + '\nbad = tokenize: 12;';
  assert.equal(bridge.compile(invalid,'js',d.host,false,d.modules,true,true,d.jsBindings).ok,false);
  // Exploratory end-to-end timings, not a regression gate or isolated boundary cost.
  const sample = 'x = 42;\n'.repeat(100);
  const measure = fn => {
    for(let i=0;i<20;i++)fn(sample);
    const start=process.hrtime.bigint();
    for(let i=0;i<100;i++)fn(sample);
    return Number(process.hrtime.bigint()-start)/100/1e6;
  };
  t.diagnostic(JSON.stringify({scope:'100 lines, ms/call, exploratory; legacy JSON versus typed record result', legacy:measure(s=>ctx.MiraStudioCompiler.tokens(s)), mira:measure(program.scan), emittedBytes:Buffer.byteLength(d.js)}));
});

test('Compiler AST Toolkit: recursive constructors, preorder fold and postorder rewrite on JS/PHP', () => {
  // Host code only loads/compiles/runs and checks independent golden values.
  const source = readFileSync(resolve(root, 'test/fixtures/compiler-ast.mira'), 'utf8');
  const model = readFileSync(resolve(root, 'lib/compiler/Compiler/Expression.mira'), 'utf8');
  const typeModel = readFileSync(resolve(root,'lib/compiler/Compiler/Type.mira'),'utf8');
  const modules = JSON.stringify({'Compiler / Expression': model,'Compiler / Type':typeModel,
    'Compiler / Boolean Folding':readFileSync(resolve(root,'lib/compiler/Compiler/Boolean Folding.mira'),'utf8'),
    'Data / Outcome':readFileSync(resolve(root,'lib/common/Data/Outcome.mira'),'utf8')});
  const name = '__miraModule_v_417070202F20726573756C74';
  const js = bridge.compile(source, 'js', '{}', false, modules, true, true);
  assert.equal(js.ok, true, js.message);
  const php = bridge.compile(source, 'php', '{}', false, modules, true, true);
  assert.equal(php.ok, true, php.message);
  for (const out of [js,php]) assert.doesNotMatch(out.output, /__miraHost|MiraStudioCompiler|JSON\.parse/);
  const actual = JSON.parse(JSON.stringify(runInNewContext(js.output + '\n' + name, {})));
  const native = spawnSync('php', ['-r', php.output.replace(/^<\?php/, '') + '\necho json_encode($' + name + ', JSON_THROW_ON_ERROR);'], {encoding:'utf8'});
  assert.equal(native.status, 0, native.stderr);
  assert.deepEqual(JSON.parse(native.stdout), actual);
  assert.deepEqual(actual.checks, [true,true,true,true,true,true,true,true]);
  assert.deepEqual(actual.closedChecks,[true,true,false,false,false]);
  const bool=value=>({tag:'AstBoolean',value});
  assert.deepEqual(actual.booleanTruthTable,[true,false,false,false,true,true,true,false].map(bool));
  assert.deepEqual(actual.booleanNested,bool(true));
  assert.deepEqual(actual.booleanIdempotent,bool(true));
  assert.deepEqual(actual.booleanMixed,{tag:'AstBinary',value:{symbol:'AND',left:bool(false),right:{tag:'AstNumeric',value:'2.50'}}});
  assert.deepEqual(actual.booleanUnknown,{tag:'AstBinary',value:{symbol:'OR',left:bool(true),right:{tag:'AstName',value:'lesson'}}});
  assert.deepEqual(actual.booleanOther,{tag:'AstBinary',value:{symbol:'*',left:{tag:'AstFieldGet',value:{record:{tag:'AstName',value:'lesson'},key:'hours'}},right:{tag:'AstNumeric',value:'2.50'}}});
  assert.deepEqual(actual.booleanConditional,actual.booleanOriginalConditional);
  assert.deepEqual(actual.sumIdentity,actual.sumOriginal);
  assert.deepEqual(actual.sumTrace,[4,1,0,1,0,1,0,0]);
  assert.equal(actual.sumCount,8);
  assert.equal(actual.sumRewrittenCount,16);
  assert.deepEqual(actual.sumOriginal.value[3].value,{sum:actual.sumOriginal.value[2].value.sum,tag:'None'});
  assert.deepEqual(actual.validationIdentity,actual.validationOriginal);
  assert.deepEqual(actual.validationTrace,[3,0,1,2,2,1,0,0,0,0]);
  assert.deepEqual(actual.validationMapped.value.required,actual.validationOriginal.value.required);
  assert.equal(actual.validationMapped.value.input.tag,'AstSequence');
  assert.equal(actual.validationMapped.value.success.tag,'AstSequence');
  assert.equal(actual.validationMapped.value.failure.tag,'AstSequence');
  assert.deepEqual(actual.hostMatchIdentity,actual.hostMatchOriginal);
  assert.deepEqual(actual.hostMatchTrace,[3,0,1,1,0,1,2,0,0]);
  assert.equal(actual.hostMatchCount,9);
  assert.equal(actual.hostMatchRewrittenCount,18);
  assert.deepEqual(actual.hostMatchOriginal.value.alternatives.map(arm=>arm.tag),['Some','None']);
  assert.deepEqual(actual.extendedIdentity,actual.extendedOriginal);
  assert.deepEqual(actual.extendedTrace,[5,1,2,0,0,0,0,2,0,0,2,0,0]);
  assert.equal(actual.extendedCount,13);
  assert.equal(actual.extendedRewrittenCount,26);
  assert.deepEqual(actual.extendedOriginal.value[0].value.value.value.map(field=>field.key),['z','a']);
  assert.deepEqual(actual.extendedOriginal.value[3].value.left,{tag:'AstPlaceholder'});
  assert.deepEqual(actual.extendedOriginal.value[4].value.arguments[0],{tag:'AstPlaceholder'});
  assert.deepEqual(actual.identity, actual.original);
  assert.deepEqual(actual.originalTrace, [2,3,0,2,1,2,2,1,0,0,0,0,1,0,0]);
  assert.equal(actual.originalCount, 15);
  assert.equal(actual.rewrittenCount, 30);
  // Golden shape on a specific one-layer rewrite: non-child data stays exact.
  assert.deepEqual(actual.immediate, {
    tag:'AstBinary', value:{symbol:'*',
      left:{tag:'AstSequence',value:[{tag:'AstFieldGet',value:{record:{tag:'AstName',value:'lesson'},key:'hours'}}]},
      right:{tag:'AstSequence',value:[{tag:'AstNumeric',value:'2.50'}]}
    }
  });
  assert.equal(actual.rewritten.tag, 'AstSequence');
  assert.equal(actual.rewritten.value[0].tag, 'AstSequence');
  // Recursive nominal types and callback result types must not be bypassed.
  for (const extra of [
    'bad = AstBinary: {symbol:"+",left:1,right:number node};',
    'bad = rewrite expression: tree, with: {node | 1};',
    'bad = match: tree {astName: {x | x}};'
  ]) {
    const invalid = bridge.compile(source + '\n' + extra,'js','{}',false,modules,true,true);
    assert.equal(invalid.ok, false, extra);
  }
});

test('Compiler API C2.2: real parsed bodies feed Mira traversal and rewrite', async t => {
  const {loadProject, buildProject} = await import('../scripts/project.mjs');
  const project = loadProject(resolve(root, 'examples/compiler-ast-api/mira.project.json'));
  const d = buildProject(bridge, project);
  assert.match(d.js, /MiraStudioCompiler\.parseBodies/);
  assert.doesNotMatch(d.js, /__miraHost|JSON\.parse/);
  const name = '__miraModule_v_417070202F20726573756C74';
  const ctx = {};
  runInNewContext(readFileSync(resolve(studio,'compiler.js'),'utf8'),ctx);
  const app = runInNewContext(d.js+'\n'+name,ctx);
  const plain = value => JSON.parse(JSON.stringify(value));
  const source = '# heading\nresult = 2.50 + 3 * 4;';
  const num = value => ({tag:'AstNumeric',value});
  const binary = (symbol,left,right) => ({tag:'AstBinary',value:{symbol,left,right}});
  // Mira arithmetic groups left to right, regardless of mathematical precedence.
  const body = binary('*',binary('+',num('2.50'),num('3')),num('4'));
  const parsed = plain(app.parse(source));
  assert.equal(parsed.tag,'Ok');
  assert.equal(parsed.value.length,1);
  assert.deepEqual(parsed.value[0],{name:'result',kind:'Value',labels:[],parameters:[],origin:{line:2,column:1,endLine:2,endColumn:7},body});
  assert.deepEqual(plain(app.counts(source)),{tag:'Ok',value:[5]});
  assert.deepEqual(plain(app.rewrite(source)),{tag:'Ok',value:[binary('*',binary('+',num('2.75'),num('3')),num('4'))]});
  assert.match(d.js,/MiraStudioCompiler\.roundTripExpression/);
  assert.deepEqual(plain(app.roundTrip(body)),{tag:'Ok',value:body});
  assert.deepEqual(plain(app.roundTripRewrite(body)),{tag:'Ok',value:binary('*',binary('+',num('2.75'),num('3')),num('4'))});
  const roundTree={tag:'AstConditional',value:{
    condition:{tag:'AstBoolean',value:true},
    whenTrue:{tag:'AstSequence',value:[num('2.50'),{tag:'AstText',value:'Caffè 🎸'}]},
    whenFalse:{tag:'AstFieldGet',value:{key:'z',record:{tag:'AstRecord',value:[
      {key:'z',value:num('1')},{key:'a',value:num('2')}
    ]}}}
  }};
  // Every admitted constructor, exact lexemes and record order; inputs are not mutated.
  const snapshot=plain(roundTree);
  assert.deepEqual(plain(app.roundTrip(roundTree)),{tag:'Ok',value:snapshot});
  assert.deepEqual(roundTree,snapshot);
  assert.deepEqual(plain(app.roundTrip({tag:'AstSequence',value:[]})),{tag:'Ok',value:{tag:'AstSequence',value:[]}});
  const closedParsed=plain(app.parse('result = if (true) then [2.50, 3] else [4];'));
  assert.equal(closedParsed.tag,'Ok',JSON.stringify(closedParsed));
  const realClosed=closedParsed.value[0].body;
  assert.deepEqual(plain(app.roundTrip(realClosed)),{tag:'Ok',value:realClosed});
  const rawRoundTrip=ctx.MiraStudioCompiler.roundTripExpression;
  let inverseCalls=0;
  ctx.MiraStudioCompiler.roundTripExpression=root=>{inverseCalls++;return rawRoundTrip(root);};
  for(const rejected of [
    {tag:'AstName',value:'x'},
    {tag:'AstSequence',value:[num('1'),{tag:'AstName',value:'x'}]},
    {tag:'AstHostRef',value:'external'},
    {tag:'AstPlaceholder'},
    {tag:'AstBlock',value:{parameters:[],body:num('1')}}
  ]) {
    const failure=plain(app.roundTrip(rejected));
    assert.equal(failure.tag,'Err');
    assert.equal(failure.value.code,'unsupported_ast');
    assert.deepEqual(failure.value.locations,[]);
    assert.equal(rawRoundTrip(rejected).errors[0].code,'unsupported_ast');
  }
  assert.equal(inverseCalls,0); // Mira policy rejects before the native ABI
  assert.deepEqual(plain(app.roundTrip(body)),{tag:'Ok',value:body});
  assert.equal(inverseCalls,1);
  ctx.MiraStudioCompiler.roundTripExpression=rawRoundTrip;
  assert.deepEqual(plain(app.parse(source)),parsed);
  // Same real parser, independent legacy projection and constructed goldens.
  const legacy=JSON.parse(bridge.ast(source).output);
  assert.equal(legacy.definitions[0].body.symbol,'*');
  assert.equal(legacy.definitions[0].body.left.symbol,'+');
  assert.equal(legacy.definitions[0].body.left.left.value,'2.50');
  // Explicit grouping remains distinct from the default association.
  assert.equal(plain(app.parse('result = 2.50 + (3 * 4);')).value[0].body.value.symbol,'+');
  assert.deepEqual(plain(app.parse('')),{tag:'Ok',value:[]});
  const span=(line,column,endLine,endColumn)=>({line,column,endLine,endColumn});
  const projectedOrigins=plain(app.projection(source)).value.origins;
  assert.deepEqual(projectedOrigins.map(o=>o.path),[[],[0],[0,0],[0,1],[1]]);
  assert.ok(projectedOrigins.every(o=>o.bodyIndex===0));
  assert.deepEqual(projectedOrigins[0].anchor,[span(2,19,2,20)]);
  assert.deepEqual(projectedOrigins[0].extent,[span(2,10,2,22)]);
  assert.deepEqual(projectedOrigins[1].anchor,[span(2,15,2,16)]);
  assert.deepEqual(projectedOrigins[1].extent,[span(2,10,2,18)]);
  assert.deepEqual(projectedOrigins[2].anchor,[span(2,10,2,14)]);
  assert.deepEqual(projectedOrigins[2].extent,[]);
  assert.deepEqual(plain(app.rewriteProjection(source)).value.origins,projectedOrigins);
  assert.deepEqual(plain(app.projection('')).value.origins,[]);
  const repeated=plain(app.projection('result = [7, 7];')).value.origins;
  assert.deepEqual(repeated.map(o=>o.path),[[],[0],[1]]);
  assert.deepEqual(repeated[1].anchor,[span(1,11,1,12)]);
  assert.deepEqual(repeated[2].anchor,[span(1,14,1,15)]);
  const multi=plain(app.projection('a = 1; b = 2;')).value.origins;
  assert.deepEqual(multi.map(o=>[o.bodyIndex,o.path]),[[0,[]],[1,[]]]);
  const holes=plain(app.projection('result = (_ + 2);')).value.origins;
  assert.deepEqual(holes.map(o=>o.path),[[],[0],[1]]);
  assert.deepEqual(holes[1].anchor,[]);
  assert.deepEqual(holes[1].extent,[]);
  const callOrigins=plain(app.projection('add: x, and: y = x + y; result = add: 2, and: 3;')).value.origins;
  const callRoot=callOrigins.find(o=>o.bodyIndex===1&&o.path.length===0);
  assert.equal(callRoot.selectorLabels.length,4);
  const simpleBindings=plain(app.projection('f: x = x;')).value;
  assert.deepEqual(simpleBindings.bindings,[{id:0,name:'x',kind:'parameter',anchor:span(1,4,1,5)}]);
  assert.deepEqual(simpleBindings.bindingOccurrences,[
    {bindingId:0,declaration:true,tokens:[span(1,4,1,5)]},
    {bindingId:0,declaration:false,tokens:[span(1,8,1,9)]}
  ]);
  assert.deepEqual(simpleBindings.globalReferences,[]);
  assert.deepEqual(simpleBindings.bindingSites,[{bindingId:0,bodyIndex:0,path:[],kind:'FunctionParameter',slot:0}]);
  assert.deepEqual(simpleBindings.origins.map(o=>[o.path,o.bindingId]),[[[],[0]]]);
  assert.ok(projectedOrigins.every(o=>o.bindingId.length===0));
  assert.ok(holes.every(o=>o.bindingId.length===0));
  const shadowSource='outer: x = () >> {| y = x; a = 1 >> {x | x + y}; a + x};';
  const shadow=plain(app.projection(shadowSource));
  assert.equal(shadow.tag,'Ok',JSON.stringify(shadow));
  const scope=shadow.value;
  assert.deepEqual(scope.bindings.map(b=>[b.id,b.name,b.kind]),[
    [0,'x','parameter'],[1,'y','local'],[2,'x','parameter'],[3,'a','local']
  ]);
  assert.deepEqual(scope.bindingOccurrences.map(o=>[o.bindingId,o.declaration]),[
    [0,true],[0,false],[1,true],[2,true],[2,false],[1,false],[3,true],[3,false],[0,false]
  ]);
  assert.deepEqual(plain(app.bindingSummaries(shadowSource)),{tag:'Ok',value:[
    {id:0,name:'x',references:2},{id:1,name:'y',references:1},
    {id:2,name:'x',references:1},{id:3,name:'a',references:1}
  ]});
  assert.deepEqual(plain(app.projection(shadowSource)),shadow);
  assert.deepEqual(scope.bindingSites,[
    {bindingId:0,bodyIndex:0,path:[],kind:'FunctionParameter',slot:0},
    {bindingId:1,bodyIndex:0,path:[0,0,0],kind:'Local',slot:0},
    {bindingId:3,bodyIndex:0,path:[0,0,1],kind:'Local',slot:0},
    {bindingId:2,bodyIndex:0,path:[0,0,1,0,0],kind:'BlockParameter',slot:0}
  ]);
  assert.deepEqual(scope.bindingSites.map(s=>s.bindingId).sort((a,b)=>a-b),scope.bindings.map(b=>b.id));
  const resolvedNodes=scope.origins.filter(o=>o.bindingId.length);
  assert.deepEqual(resolvedNodes.map(o=>[o.path,o.bindingId]),[
    [[0,0,0,0],[0]],
    [[0,0,1,0,0,0,0],[2]],
    [[0,0,1,0,0,0,1],[1]],
    [[0,0,2,0],[3]],
    [[0,0,2,1],[0]]
  ]);
  assert.deepEqual(resolvedNodes.map(o=>[o.bindingId[0],o.anchor[0]]),
    scope.bindingOccurrences.filter(o=>!o.declaration).map(o=>[o.bindingId,o.tokens[0]]));
  const explicitHole=plain(app.projection('result = {_ | _};')).value;
  assert.deepEqual(explicitHole.origins.filter(o=>o.bindingId.length).map(o=>[o.path,o.bindingId]),[[[0],[0]]]);
  const multipleBodies=plain(app.projection('f: x = x; g: x = x;')).value;
  assert.deepEqual(multipleBodies.origins.filter(o=>o.bindingId.length).map(o=>[o.bodyIndex,o.path,o.bindingId]),[[0,[],[0]],[1,[],[1]]]);
  // A function header and a root block may share [] but are different owners.
  const siteSlots=plain(app.projection('f: x, with: y = {x, z | local (Number) = 2; [x, y, z, local]};')).value;
  assert.deepEqual(siteSlots.bindingSites,[
    {bindingId:0,bodyIndex:0,path:[],kind:'FunctionParameter',slot:0},
    {bindingId:1,bodyIndex:0,path:[],kind:'FunctionParameter',slot:1},
    {bindingId:2,bodyIndex:0,path:[],kind:'BlockParameter',slot:0},
    {bindingId:3,bodyIndex:0,path:[],kind:'BlockParameter',slot:1},
    {bindingId:4,bodyIndex:0,path:[0,0],kind:'Local',slot:0}
  ]);
  assert.deepEqual(multipleBodies.bindingSites.map(s=>[s.bindingId,s.bodyIndex,s.path]),[[0,0,[]],[1,1,[]]]);
  assert.deepEqual(explicitHole.bindingSites,[{bindingId:0,bodyIndex:0,path:[],kind:'BlockParameter',slot:0}]);
  const globalSource='global value = 2; f: x = x + global value; result = f: 1;';
  const globals=plain(app.projection(globalSource)).value;
  assert.equal(globals.globalReferences.length,1);
  assert.equal(globals.globalReferences[0].name,'global value');
  assert.equal(globals.globalReferences[0].tokens.length,2);
  assert.deepEqual(globals.origins.filter(o=>o.bindingId.length).map(o=>[o.bodyIndex,o.path,o.bindingId]),[[1,[0],[0]]]);
  const multiword=plain(app.projection('read: total hours = total hours;')).value;
  assert.equal(multiword.bindings[0].name,'total hours');
  assert.ok(multiword.bindingOccurrences.every(o=>o.tokens.length===2));
  assert.deepEqual(multiword.origins[0].bindingId,[0]);
  const unused=plain(app.bindingSummaries('f: x = 1;'));
  assert.deepEqual(unused,{tag:'Ok',value:[{id:0,name:'x',references:0}]});
  const rewrittenScope=plain(app.rewriteProjection(shadowSource)).value;
  for(const key of ['bindings','bindingOccurrences','globalReferences','origins','bindingSites'])
    assert.deepEqual(rewrittenScope[key],scope[key]);
  // Preserve partial annotations without claiming inference or checking.
  const annotationsSource='value (Integer) = 2; f: x (Text), with: y -> Number = y; identity (T): x (T) -> T = x; result = {hours (Number), other | rate (Number) = 30; hours * rate};';
  const annotated=plain(app.projection(annotationsSource));
  assert.equal(annotated.tag,'Ok',JSON.stringify(annotated));
  const declarations=annotated.value.declarationAnnotations;
  const ctNumber={tag:'CtNumber'},ctText={tag:'CtText'},ctInteger={tag:'CtInteger'},ctVariable={tag:'CtVariable',value:-1};
  assert.deepEqual(declarations.map(d=>d.bodyIndex),[0,1,2,3]);
  assert.deepEqual(declarations[0].resultType,[ctInteger]);
  assert.deepEqual(declarations[0].parameterTypes,[]);
  assert.deepEqual(declarations[1].parameterTypes,[[ctText],[]]);
  assert.deepEqual(declarations[1].resultType,[ctNumber]);
  assert.equal(declarations[1].parameterAnchors.length,2);
  assert.deepEqual(declarations[2].typeParameters,['T']);
  assert.deepEqual(declarations[2].parameterTypes,[[ctVariable]]);
  assert.deepEqual(declarations[2].resultType,[ctVariable]);
  assert.deepEqual(declarations[3].resultType,[]);
  assert.deepEqual(declarations[3].resultAnchor,[]);
  assert.deepEqual(annotated.value.expressionAnnotations,[
    {bodyIndex:3,path:[],types:[[ctNumber],[]]},
    {bodyIndex:3,path:[0,0],types:[[ctNumber]]}
  ]);
  assert.deepEqual(declarations[0].resultAnchor,[span(1,8,1,15)]);
  const separate=plain(app.projection('inc: :: (Number) -> Number; inc: x = x + 1;'));
  assert.equal(separate.tag,'Ok',JSON.stringify(separate));
  assert.deepEqual(separate.value.declarationAnnotations[0].parameterTypes,[[ctNumber]]);
  assert.deepEqual(separate.value.declarationAnnotations[0].resultType,[ctNumber]);
  assert.equal(separate.value.declarationAnnotations[0].publicSignature,false);
  const annotationRewrite=plain(app.rewriteProjection(annotationsSource)).value;
  for(const key of ['declarationAnnotations','expressionAnnotations','sumMaps'])
    assert.deepEqual(annotationRewrite[key],annotated.value[key]);
  const sumAnnotation=plain(app.projection('Option (T) :: Some (T) | None; f: x (Option (Number)) -> Option (Number) = x;'));
  assert.equal(sumAnnotation.tag,'Ok',JSON.stringify(sumAnnotation));
  const fIndex=sumAnnotation.value.bodies.findIndex(b=>b.name==='f:');
  const annotatedSumType=sumAnnotation.value.declarationAnnotations[fIndex].parameterTypes[0][0];
  assert.equal(annotatedSumType.tag,'CtSum');
  assert.deepEqual(annotatedSumType.value.arguments,[ctNumber]);
  assert.ok(sumAnnotation.value.sumMaps.some(m=>m.key===annotatedSumType.value.declaration));
  assert.equal(plain(app.projection('f: x (Missing) = x;')).tag,'Err');
  const noBindings=plain(app.projection('result = 1;')).value;
  for(const key of ['bindings','bindingOccurrences','globalReferences','bindingSites'])
    assert.deepEqual(noBindings[key],[]);
  assert.equal(plain(app.projection('result = () >> {| x = missing; x};')).tag,'Err');
  const examples=[
    ['read: x = x ~ hours;','AstFieldGet'],
    ['result = if (true) then "yes" else "no";','AstConditional'],
    ['result = [1,2];','AstSequence'],
    ['result = {x | x};','AstBlock'],
    ['double: x = x * 2; result = double: 3;','AstCall'],
    ['result = 3 >> {x | x};','AstApply'],
    ['result = () >> {| 7};','AstApplyNullary'],
    ['result = {hours: 2};','AstRecord'],
    ['result = field "hours";','AstFieldAccessor'],
    ['result = (_ ~ hours);','AstFieldSection'],
    ['result = (_ + 2);','AstOperatorSection'],
    ['add: x, and: y = x + y; result = (add: _, and: 2);','AstSection']
  ];
  for (const [input,tag] of examples) {
    const actual=plain(app.parse(input));
    assert.equal(actual.tag,'Ok',input+': '+JSON.stringify(actual));
    assert.equal(actual.value.at(-1).body.tag,tag,input);
  }
  const record=plain(app.parse('result = {z: 2.50, a: "Mira"};')).value[0].body;
  assert.deepEqual(record,{tag:'AstRecord',value:[{key:'z',value:num('2.50')},{key:'a',value:{tag:'AstText',value:'Mira'}}]});
  assert.deepEqual(plain(app.rewrite('result = {z: 2.50, a: "Mira"};')).value[0].value[0],{key:'z',value:num('2.75')});
  const local=plain(app.parse('result = () >> {| x = 2.50; x};')).value[0].body;
  assert.deepEqual(local,{tag:'AstApplyNullary',value:{tag:'AstBlock',value:{parameters:[],body:{tag:'AstSteps',value:[{tag:'AstLocal',value:{name:'x',value:num('2.50')}},{tag:'AstName',value:'x'}]}}}});
  const op=plain(app.parse('result = (_ + 2.50);')).value[0].body;
  assert.deepEqual(op,{tag:'AstOperatorSection',value:{symbol:'+',left:{tag:'AstPlaceholder'},right:num('2.50')}});
  // Match projection is syntax/resolution only; no claim of exhaustiveness.
  const matchSource='read: x = match: x {some: {n | 2.50}, none: {| 0}};';
  const matched=plain(app.parse(matchSource)).value[0].body;
  assert.deepEqual(matched,{tag:'AstMatch',value:{input:{tag:'AstName',value:'x'},alternatives:[
    {tag:'Some',handler:{tag:'AstBlock',value:{parameters:['n'],body:num('2.50')}}},
    {tag:'None',handler:{tag:'AstBlock',value:{parameters:[],body:num('0')}}}
  ]}});
  assert.equal(plain(app.rewrite(matchSource)).value[0].value.alternatives[0].handler.value.body.value,'2.75');
  const names={values:['external value'],callables:['probe'],selectors:['add:and:']};
  const hostParse=input=>plain(app.parseWithHost(input,names));
  assert.deepEqual(hostParse('result = external value;').value[0].body,{tag:'AstHostRef',value:'external value'});
  assert.deepEqual(hostParse('result = probe 2.50;').value[0].body,{tag:'AstApply',value:{callee:{tag:'AstHostRef',value:'probe'},argument:num('2.50')}});
  assert.deepEqual(hostParse('result = add: 2.50, and: 3;').value[0].body,{tag:'AstHostCall',value:{selector:'add:and:',arguments:[num('2.50'),num('3')]}});
  assert.deepEqual(hostParse('result = (add: _, and: 3);').value[0].body,{tag:'AstHostSection',value:{selector:'add:and:',arguments:[{tag:'AstPlaceholder'},num('3')]}});
  assert.equal(plain(app.parse('result = external value;')).tag,'Err');
  assert.equal(plain(app.parseWithHost('result = 1;',{values:['invalid!'],callables:[],selectors:[]})).tag,'Err');
  assert.equal(plain(app.parseWithHost('native: x (Number) -> Number = extern { JS expression: """x""" };',names)).tag,'Err');
  const validation='result = validate: (2.50), as: (Number), then: {n | n}, else: {e | 0};';
  const validated=plain(app.parse(validation));
  assert.equal(validated.tag,'Ok');
  const val=validated.value[0].body;
  assert.deepEqual(val,{tag:'AstValidate',value:{input:num('2.50'),required:{tag:'CtNumber'},
    success:{tag:'AstBlock',value:{parameters:['n'],body:{tag:'AstName',value:'n'}}},
    failure:{tag:'AstBlock',value:{parameters:['e'],body:num('0')}}
  }});
  assert.deepEqual(plain(app.rewrite(validation)).value[0].value.required,val.value.required);
  assert.deepEqual(plain(app.rewrite(validation)).value[0].value.input,num('2.75'));
  const refined='Percentage :: Number where _ >= 0 AND _ < 100; result = validate: (42), as: (Percentage), then: {n | n}, else: {e | 0};';
  const bounded=plain(app.parse(refined));
  assert.equal(bounded.tag,'Ok',JSON.stringify(bounded));
  const required=bounded.value.at(-1).body.value.required;
  assert.deepEqual(required,{tag:'CtNamed',value:{name:'Percentage',base:{tag:'CtRefined',value:{
    base:{tag:'CtNumber'},range:{low:{tag:'FiniteBound',value:0},high:{tag:'FiniteBound',value:100},lowClosed:true,highClosed:false}
  }}}});
  const textRefined=plain(app.parse('Alignment :: Text where _ == "start" OR _ == "end"; result = validate: ("start"), as: (Alignment), then: {n | n}, else: {e | ""};'));
  assert.equal(textRefined.tag,'Ok',JSON.stringify(textRefined));
  assert.deepEqual(textRefined.value.at(-1).body.value.required,{tag:'CtNamed',value:{name:'Alignment',base:{tag:'CtTextRefined',value:{base:{tag:'CtText'},choices:['end','start']}}}});
  const listRefined=plain(app.parse('Small :: [Number] where (length of: _) >= 1 AND (length of: _) <= 3; result = validate: ([1]), as: (Small), then: {n | n}, else: {e | []};'));
  assert.equal(listRefined.tag,'Ok',JSON.stringify(listRefined));
  assert.deepEqual(listRefined.value.at(-1).body.value.required,{tag:'CtNamed',value:{name:'Small',base:{tag:'CtListRefined',value:{
    base:{tag:'CtList',value:{tag:'CtNumber'}},length:{low:{tag:'FiniteBound',value:1},high:{tag:'FiniteBound',value:3},lowClosed:true,highClosed:true}
  }}}});
  // A body-only view must not discard the registry.
  const treeSource='Tree (T) :: Leaf (T) | Branch ([Tree (T)]) | Empty; result = Leaf: 1;';
  const treeProjection=plain(app.projection(treeSource));
  assert.equal(treeProjection.tag,'Ok',JSON.stringify(treeProjection));
  const unit=treeProjection.value;
  assert.equal(unit.sumMaps.length,1);
  assert.ok(unit.origins.every(o=>o.bindingId.length===0)); // synthesized constructor payloads are not source references
  assert.deepEqual(unit.bindingSites,[]);
  const registry=unit.sumMaps[0];
  assert.equal(registry.name,'Tree');
  assert.deepEqual(registry.nullary,['Empty']);
  assert.deepEqual(registry.payloads,[
    {tag:'Branch',type:{tag:'CtList',value:{tag:'CtSumReference',value:{name:'Tree',declaration:registry.key,arguments:[{tag:'CtVariable',value:-1}]}}}},
    {tag:'Leaf',type:{tag:'CtVariable',value:-1}}
  ]);
  const constructors=unit.bodies.filter(b=>b.body.tag==='AstVariant'||b.body.tag==='AstVariantNullary');
  assert.equal(constructors.length,3);
  assert.ok(constructors.every(b=>b.body.value.sum.value.declaration===registry.key));
  assert.ok(constructors.some(b=>b.body.tag==='AstVariantNullary'&&b.body.value.tag==='Empty'));
  assert.deepEqual(plain(app.projection(treeSource)),treeProjection);
  assert.deepEqual(plain(app.projection('result = 1;')).value.sumMaps,[]);
  assert.equal(plain(app.parse(treeSource)).tag,'Err');
  assert.equal(plain(app.parse(treeSource)).value.code,'unsupported_ast');
  assert.equal(plain(app.rewrite(treeSource)).tag,'Err');
  const shortSource='Result (T, E) :: Ok (T) | Err (E); a = validate: (2.50), as: (Number); b = validate: (3), as: (Integer);';
  const short=plain(app.projection(shortSource));
  assert.equal(short.tag,'Ok',JSON.stringify(short));
  const a=short.value.bodies.find(b=>b.name==='a').body;
  const b=short.value.bodies.find(b=>b.name==='b').body;
  assert.equal(a.tag,'AstValidateResult');
  assert.equal(b.tag,'AstValidateResult');
  assert.deepEqual(a.value.required,{tag:'CtNumber'});
  assert.deepEqual(a.value.result.value.arguments,[{tag:'CtNumber'},{tag:'CtText'}]);
  assert.deepEqual(b.value.result.value.arguments,[{tag:'CtInteger'},{tag:'CtText'}]);
  assert.equal(a.value.result.value.name,b.value.result.value.name);
  assert.notEqual(a.value.result.value.declaration,b.value.result.value.declaration);
  assert.equal(short.value.sumMaps.length,3);
  for(const node of [a,b]) {
    const map=short.value.sumMaps.find(m=>m.key===node.value.result.value.declaration);
    assert.equal(map.name,'Result');
    assert.deepEqual(map.payloads,node.value.result.value.payloads);
  }
  const shortRewrite=plain(app.rewriteProjection(shortSource));
  assert.equal(shortRewrite.tag,'Ok');
  assert.deepEqual(shortRewrite.value.sumMaps,short.value.sumMaps);
  assert.deepEqual(shortRewrite.value.bodies.find(b=>b.name==='a').body.value.input,num('2.75'));
  assert.deepEqual(shortRewrite.value.bodies.find(b=>b.name==='a').body.value.result,a.value.result);
  // Inline the real grammar library, keeping this parser API resolver-free.
  const grammarDefinition='digit = character in: "0123456789"; digits = one or more of: digit;';
  const grammarSource=bridge.grammarSource()+'\n'+grammarDefinition+' Digits :: Text where matches: _, grammar: digits; result = validate: ("123"), as: (Digits), then: {n | n}, else: {e | ""};';
  const grammarProjection=plain(app.projection(grammarSource));
  assert.equal(grammarProjection.tag,'Ok',JSON.stringify(grammarProjection));
  const grammarBody=grammarProjection.value.bodies.find(b=>b.name==='result').body;
  assert.equal(grammarBody.tag,'AstValidate');
  assert.equal(grammarBody.value.required.tag,'CtNamed');
  assert.equal(grammarBody.value.required.value.name,'Digits');
  const grammarType=grammarBody.value.required.value.base;
  assert.equal(grammarType.tag,'CtGrammarRefined');
  assert.equal(grammarType.value.name,'digits');
  const machine=grammarType.value.machine;
  assert.equal(machine.rows.length,machine.accepting.length);
  assert.ok(machine.rows.every(row=>row.length===128&&row.every(state=>Number.isInteger(state)&&state>=-1&&state<machine.rows.length)));
  // Independent public Haxe projections: compare every transition and NFA count.
  const legacyGrammar=bridge.ast(grammarSource);
  assert.equal(legacyGrammar.ok,true,legacyGrammar.message);
  const oldMachine=JSON.parse(legacyGrammar.output).definitions.find(b=>b.name==='result').body.grammar;
  assert.deepEqual({rows:machine.rows,accepting:machine.accepting},oldMachine);
  for(const [input,expected] of [['',false],['123',true],['0',true],['12a',false],['é',false]]) {
    const report=bridge.grammarAnalyze(grammarDefinition,'digits',input);
    assert.equal(report.ok,true,report.message);
    const trace=JSON.parse(report.output);
    assert.equal(trace.nfaStates,machine.nfaStates);
    assert.equal(trace.dfaStates,machine.rows.length);
    assert.equal(trace.accepted,expected);
    let state=0;
    const path=[state];
    for(const char of input) {
      const code=char.charCodeAt(0);
      state=code<128?machine.rows[state][code]:-1;
      path.push(state);
      if(state<0)break;
    }
    assert.deepEqual(path,trace.path);
    assert.equal(state>=0&&machine.accepting[state],expected);
  }
  const grammarRewrite=plain(app.rewriteProjection(grammarSource));
  assert.equal(grammarRewrite.tag,'Ok');
  assert.deepEqual(grammarRewrite.value.bodies.find(b=>b.name==='result').body.value.required,grammarBody.value.required);
  const optionSource='Option (T) :: Some (T) | None; Style :: {padding?: Number}; s (Style) = {}; result = s ~? padding;';
  const optional=plain(app.projection(optionSource));
  assert.equal(optional.tag,'Ok',JSON.stringify(optional));
  const access=optional.value.bodies.at(-1).body;
  assert.equal(access.tag,'AstOptionalFieldGet');
  assert.equal(access.value.key,'padding');
  assert.equal(access.value.option.value.declaration,optional.value.sumMaps[0].key);
  assert.deepEqual(access.value.option.value.arguments,[{tag:'CtVariable',value:-1}]);
  assert.equal(plain(app.projection('native: x (Number) -> Number = extern { JS expression: """x""" };')).tag,'Err');
  for(const input of ['result = @;','result = missing;','import "missing.mira"; result = 1;']) {
    const actual=plain(app.parse(input));
    assert.equal(actual.tag,'Err',input);
    assert.equal(actual.value.code,'source_error');
    assert.ok(actual.value.locations.length<=1);
  }
  const fixture=readFileSync(resolve(root,'test/fixtures/compiler-parser.mira'),'utf8');
  const checked=bridge.compile(fixture,'js',d.host,false,d.modules,true,true,d.jsBindings);
  assert.equal(checked.ok,true,checked.message);
  const fixtureCtx={};
  runInNewContext(readFileSync(resolve(studio,'compiler.js'),'utf8'),fixtureCtx);
  assert.deepEqual(plain(runInNewContext(checked.output+'\n'+name,fixtureCtx)),[true,true,true,true,true,true,true]);
  assert.equal(bridge.compile(project.source,'js','{}',false,d.modules,true,true,d.jsBindings).ok,false);
  assert.equal(bridge.compile(project.source,'php',d.host,false,d.modules,true,true,d.jsBindings).ok,false);
  const measure=fn=>{
    for(let i=0;i<20;i++)fn(source);
    const start=process.hrtime.bigint();
    for(let i=0;i<100;i++)fn(source);
    return Number(process.hrtime.bigint()-start)/100/1e6;
  };
  t.diagnostic(JSON.stringify({scope:'one expression; exploratory ms/call, non-identical legacy and typed projections',legacy:measure(s=>ctx.MiraStudioCompiler.ast(s)),typed:measure(app.parse),rewrite:measure(app.rewrite),emittedBytes:Buffer.byteLength(d.js)}));
});

test('Compiler API C2.5b: checked emission from Mira AST on JS/PHP', async () => {
  const {loadProject, buildProject} = await import('../scripts/project.mjs');
  const project = loadProject(resolve(root,'examples/compiler-ast-api/mira.project.json'));
  const d = buildProject(bridge,project);
  assert.match(d.js,/MiraStudioCompiler\.compileClosedExpression/);
  const ctx = {};
  runInNewContext(readFileSync(resolve(studio,'compiler.js'),'utf8'),ctx);
  const app = runInNewContext(d.js+'\n__miraModule_v_417070202F20726573756C74',ctx);
  const plain = value => JSON.parse(JSON.stringify(value));
  const num = value => ({tag:'AstNumeric',value});
  const binary = (symbol,left,right) => ({tag:'AstBinary',value:{symbol,left,right}});
  const bodyOf = source => {
    const parsed=plain(app.parse(source));
    assert.equal(parsed.tag,'Ok',JSON.stringify(parsed));
    return parsed.value[0].body;
  };
  const evaluate = (source,target) => {
    if(target==='js') return plain(runInNewContext(source+'\nresult',{}));
    const native=spawnSync('php',['-r',source.replace(/^<\?php/,'')+'\necho json_encode($result, JSON_THROW_ON_ERROR);'],{encoding:'utf8'});
    assert.equal(native.status,0,native.stderr);
    return JSON.parse(native.stdout);
  };
  const cases=[
    ['result = 2.50 + 3 * 4;',22],
    ['result = if (true) then [2.50, 3] else [4];',[2.5,3]],
    ['result = {hours: 2, rate: 30} ~ hours;',2],
    ['result = {z: "Caffè 🎸", a: true};',{z:'Caffè 🎸',a:true}],
    ['result = 3 == 3;',true],
    ['result = 9 / 2;',4.5]
  ];
  for(const [source,expected] of cases) {
    const root=bodyOf(source);
    for(const target of ['js','php']) {
      const emitted=plain(app.compileClosed(root,target));
      assert.equal(emitted.tag,'Ok',JSON.stringify(emitted));
      const reference=bridge.compile(source,target,'{}',false,undefined,true,false);
      assert.equal(reference.ok,true,reference.message);
      assert.equal(emitted.value,reference.output);
      assert.deepEqual(evaluate(emitted.value,target),expected);
    }
  }
  for(const target of ['js','php']) {
    const root=bodyOf('result = 2.50 + 3 * 4;');
    const changed=plain(app.compileRewrite(root,target));
    assert.equal(changed.tag,'Ok',JSON.stringify(changed));
    assert.deepEqual(evaluate(changed.value,target),23);
    const reference=bridge.compile('result = 2.75 + 3 * 4;',target,'{}',false,undefined,true,false);
    assert.equal(reference.ok,true,reference.message);
    assert.equal(changed.value,reference.output);
    for(const bad of [
      binary('+',{tag:'AstBoolean',value:true},num('1')),
      binary('invalid',num('1'),num('2')),
      {tag:'AstFieldGet',value:{record:{tag:'AstRecord',value:[]},key:'missing'}}
    ]) {
      const rejected=plain(app.compileClosed(bad,target));
      assert.equal(rejected.tag,'Err',JSON.stringify(rejected));
      assert.deepEqual(rejected.value.locations,[]);
    }
    for(const lexeme of ['1; 2','1\n','01','1e3','1.','9'.repeat(400)]) {
      const rejected=plain(app.compileClosed(num(lexeme),target));
      assert.equal(rejected.tag,'Err',lexeme);
      assert.equal(rejected.value.code,'invalid_ast');
    }
    const duplicate={tag:'AstRecord',value:[{key:'a',value:num('1')},{key:'a',value:num('2')}]};
    assert.equal(plain(app.compileClosed(duplicate,target)).value.code,'invalid_ast');
    assert.equal(plain(app.compileClosed({tag:'AstName',value:'x'},target)).value.code,'unsupported_ast');
  }
  assert.equal(plain(app.compileClosed(num('1'),'unknown')).value.code,'unsupported_target');
});

test('Compiler API C3.1: trusted Mira callback between resolution and checking', async () => {
  const {loadProject, buildProject} = await import('../scripts/project.mjs');
  const d=buildProject(bridge,loadProject(resolve(root,'examples/compiler-ast-api/mira.project.json')));
  const ctx={};
  runInNewContext(readFileSync(resolve(studio,'compiler.js'),'utf8'),ctx);
  const app=runInNewContext(d.js+'\n__miraModule_v_417070202F20726573756C74',ctx);
  const plain=value=>JSON.parse(JSON.stringify(value));
  const num=value=>({tag:'AstNumeric',value});
  const source='result = 2.50 + 3 * 4;';
  for(const target of ['js','php']) {
    const ordinary=bridge.compile(source,target,'{}',false,undefined,true,false);
    assert.equal(ordinary.ok,true,ordinary.message);
    let visits=0;
    const kept=plain(app.compilePass(source,target,root=>{visits++;return root;}));
    assert.deepEqual(kept,{tag:'Ok',value:ordinary.output});
    assert.equal(visits,1);
    const changed=plain(app.compilePassRewrite(source,target));
    assert.equal(changed.tag,'Ok',JSON.stringify(changed));
    const expected=bridge.compile('result = 2.75 + 3 * 4;',target,'{}',false,undefined,true,false);
    assert.equal(expected.ok,true,expected.message);
    assert.equal(changed.value,expected.output);
    if(target==='js') assert.equal(runInNewContext(changed.value+'\nresult',{}),23);
    else {
      const native=spawnSync('php',['-r',changed.value.replace(/^<\?php/,'')+'\necho json_encode($result, JSON_THROW_ON_ERROR);'],{encoding:'utf8'});
      assert.equal(native.status,0,native.stderr);
      assert.equal(JSON.parse(native.stdout),23);
    }
    // Preserve the actual result annotation; checking must occur AFTER the callback.
    const fixed=plain(app.compilePass('result (Text) = 2;',target,()=>({tag:'AstText',value:'fixed'})));
    assert.equal(fixed.tag,'Ok',JSON.stringify(fixed));
    const fixedExpected=bridge.compile('result (Text) = "fixed";',target,'{}',false,undefined,true,false);
    assert.equal(fixedExpected.ok,true,fixedExpected.message);
    assert.equal(fixed.value,fixedExpected.output);
    const invalid=plain(app.compilePass('result (Text) = "valid";',target,()=>num('2')));
    assert.equal(invalid.tag,'Err',JSON.stringify(invalid));
    assert.ok(invalid.value.locations.length<=1);
    assert.equal(plain(app.compilePass(source,target,()=>num('1; 2'))).value.code,'invalid_ast');
    assert.equal(plain(app.compilePass(source,target,()=>({tag:'AstName',value:'missing'}))).value.code,'unsupported_ast');
    for(const bad of ['result = @;','result = missing;','result = {x | x};','a = 1; result = 2;','f: x = x;']) {
      let called=false;
      const failure=plain(app.compilePass(bad,target,root=>{called=true;return root;}));
      assert.equal(failure.tag,'Err',JSON.stringify(failure));
      assert.equal(called,false,bad);
    }
    assert.equal(plain(app.compilePass(source,'invalid',()=>num('1'))).value.code,'unsupported_target');
    assert.equal(bridge.compile(source,target,'{}',false,undefined,true,false).output,ordinary.output);
  }
});

test('Compiler API C3.2: Mira boolean constant folding, parity and exploratory compile cost', async t => {
  const {loadProject, buildProject}=await import('../scripts/project.mjs');
  const d=buildProject(bridge,loadProject(resolve(root,'examples/compiler-ast-api/mira.project.json')));
  const ctx={};
  runInNewContext(readFileSync(resolve(studio,'compiler.js'),'utf8'),ctx);
  const app=runInNewContext(d.js+'\n__miraModule_v_417070202F20726573756C74',ctx);
  const compiler=ctx.MiraStudioCompiler;
  const plain=value=>JSON.parse(JSON.stringify(value));
  const ordinary=(source,target)=>{
    const emitted=compiler.compile(source,target,'{}',false,undefined,true,false);
    assert.equal(emitted.ok,true,emitted.message);
    return emitted.output;
  };
  const pass=(source,target,fold=true)=>{
    const emitted=plain((fold?app.compileBooleanPass:app.compileIdentityPass)(source,target));
    assert.equal(emitted.tag,'Ok',JSON.stringify(emitted));
    return emitted.value;
  };
  const evaluate=(output,target)=>{
    if(target==='js')return plain(runInNewContext(output+'\nresult',{}));
    const native=spawnSync('php',['-r',output.replace(/^<\?php/,'')+'\necho json_encode($result, JSON_THROW_ON_ERROR);'],{encoding:'utf8'});
    assert.equal(native.status,0,native.stderr);
    return JSON.parse(native.stdout);
  };
  const cases=[
    ['result (Boolean) = (true AND false) OR (false OR true);','result (Boolean) = true;',true],
    ['result = [true AND false, false OR true];','result = [false, true];',[false,true]],
    ['result = {a: true AND true, b: false OR false};','result = {a: true, b: false};',{a:true,b:false}],
    ['result = if (true AND false) then 1 else 2;','result = if (false) then 1 else 2;',2],
    ['result = 2 + 3;','result = 2 + 3;',5]
  ];
  for(const [source,expectedSource,expected] of cases){
    for(const target of ['js','php']){
      const original=ordinary(source,target);
      const folded=pass(source,target);
      assert.equal(pass(source,target,false),original);
      assert.equal(folded,ordinary(expectedSource,target));
      assert.deepEqual(evaluate(original,target),expected);
      assert.deepEqual(evaluate(folded,target),expected);
    }
    const parsed=plain(app.parse(source));
    assert.equal(parsed.tag,'Ok',JSON.stringify(parsed));
    const folded=plain(app.foldBooleans(parsed.value[0].body));
    assert.deepEqual(plain(app.foldBooleans(folded)),folded);
  }
  for(const target of ['js','php']){
    // No false AND x / true OR x shortcut: both operands must be literal.
    // No conditional elimination before the checker has checked both branches.
    for(const source of [
      'result = false AND 2;',
      'result = true OR 2;',
      'result = if (true AND true) then 1 else "invalid";',
      'result (Text) = true OR false;'
    ]){
      assert.equal(compiler.compile(source,target,'{}',false,undefined,true,false).ok,false,source);
      assert.equal(plain(app.compileBooleanPass(source,target)).tag,'Err',source);
    }
  }
  const median=values=>values.slice().sort((a,b)=>a-b)[Math.floor(values.length/2)];
  // Same compiler instance and source; no execution timed, no CI speed threshold.
  // Rotate order to reduce systematic warm-up effects. Timings are descriptive.
  for(const target of ['js','php'])for(const count of [16,128]){
    const source='result = ['+Array(count).fill('((true AND false) OR (false OR true))').join(', ')+'];';
    const methods={ordinary:()=>ordinary(source,target),identity:()=>pass(source,target,false),folded:()=>pass(source,target)};
    const names=Object.keys(methods);
    const outputs=Object.fromEntries(names.map(name=>[name,methods[name]()]));
    assert.equal(outputs.ordinary,outputs.identity);
    assert.equal(outputs.folded,ordinary('result = ['+Array(count).fill('true').join(', ')+'];',target));
    const parsed=plain(app.parse(source));
    assert.equal(parsed.tag,'Ok',JSON.stringify(parsed));
    const originalCounts=plain(app.counts(source));
    assert.deepEqual(originalCounts,{tag:'Ok',value:[1+7*count]});
    for(const name of names)for(let i=0;i<5;i++)methods[name]();
    const samples=Object.fromEntries(names.map(name=>[name,[]]));
    for(let round=0;round<5;round++)for(let offset=0;offset<names.length;offset++){
      const name=names[(round+offset)%names.length];
      const start=process.hrtime.bigint();
      for(let i=0;i<5;i++)methods[name]();
      samples[name].push(Number(process.hrtime.bigint()-start)/5/1e6);
    }
    t.diagnostic(JSON.stringify({scope:'C3.2 compile-only, exploratory median ms/call, includes provider and test assertion overhead',
      target,originalNodes:1+7*count,foldedNodes:1+count,
      medianMs:Object.fromEntries(names.map(name=>[name,median(samples[name])])),
      emittedBytes:Object.fromEntries(names.map(name=>[name,Buffer.byteLength(outputs[name])]))}));
  }
});

test('C4/C6.1: module path parser implemented in Mira matches bootstrap syntax and diagnostics', async (t) => {
  const {loadProject,buildProject}=await import('../scripts/project.mjs');
  const d=buildProject(bridge,loadProject(resolve(root,'examples/compiler-module-path/mira.project.json')));
  const name='__miraModule_v_417070202F20726573756C74';
  // Supply the native Web API used by Services / Text in an isolated VM.
  const app=runInNewContext(d.js+'\n'+name,{TextEncoder});
  const plain=value=>JSON.parse(JSON.stringify(value));
  // Keep the growing generated compiler out of argv (OS argument-size limits).
  const directory=mkdtempSync(join(tmpdir(),'mira-module-parser-'));
  t.after(()=>rmSync(directory,{recursive:true,force:true}));
  const measure=process.env.MIRA_MEASURE_FRONTEND==='true';
  const phpFile=join(directory,'program.php');
  writeFileSync(phpFile,d.php+'\n$input = json_decode(stream_get_contents(STDIN), true, 512, JSON_THROW_ON_ERROR); echo json_encode($'+name+
    '[$input["member"]](...$input["args"]), JSON_THROW_ON_ERROR);');
  // Profile generated Mira in-process; exclude PHP startup.
  const profileFile=join(directory,'profile.php');
  writeFileSync(profileFile,d.php+'\n$input = json_decode(stream_get_contents(STDIN), true, 512, JSON_THROW_ON_ERROR); $fn = $'+name+'[$input["member"]]; $fn(...$input["args"]); $start = hrtime(true); for ($i=0; $i<$input["repeats"]; $i++) $result=$fn(...$input["args"]); echo json_encode(["ms"=>(hrtime(true)-$start)/1000000/$input["repeats"],"result"=>$result], JSON_THROW_ON_ERROR);');
  // Transitional test ABI: pure generated frontend calls share one PHP
  // process per bounded batch; negative native ABI and effectful calls
  // below keep their original independent subprocesses.
  const batchFile=join(directory,'batch.php');
  writeFileSync(batchFile,d.php+'\n$cases=json_decode(stream_get_contents(STDIN),true,512,JSON_THROW_ON_ERROR); $app=$'+name+'; $out=[]; foreach ($cases as $case) {$out[]=$app[$case["member"]](...$case["args"]);} echo json_encode($out,JSON_THROW_ON_ERROR);');
  const batch=[],stats={calls:0,batches:0,isolated:0,jsMs:0,phpMs:0};
  let batchBytes=0;
  const flush=()=>{
    if(!batch.length)return;
    const cases=batch.splice(0);batchBytes=0;
    const input='['+cases.map(c=>c.input).join(',')+']';
    const start=performance.now();
    const native=spawnSync('php',[batchFile],{encoding:'utf8',input,maxBuffer:64*1024*1024});
    stats.phpMs+=performance.now()-start;stats.batches++;
    assert.ifError(native.error);
    assert.equal(native.status,0,(native.stderr||('PHP terminated: '+native.signal))+'; batch '+cases.map(c=>c.label).join(', '));
    const results=JSON.parse(native.stdout);
    assert.equal(results.length,cases.length);
    for(let i=0;i<cases.length;i++)assert.deepEqual(results[i],JSON.parse(cases[i].expected),cases[i].label);
  };
  const read=(tokens,start,member='read',importing=false,missing=false)=>{
    const args=member==='intervalDomains'?[]:['header','reference','importName','syntax','classifyContract','integerHull','numericType','decimalMagnitude','canonicalChoices','textType','grammarValid','grammarType','grammarNfa','grammarDfa','compileGrammar','constantGrammar','constantGrammarMachine','annotatedName','publicValueSignature','publicSignature','declarationParts','valueHeader','functionHeader','parsedDeclaration','compilationSegments','classifiedSegment','sumConstructors','operatorFacts','operatorValue','potentialCallable','variableSpelling'].includes(member)?[tokens]:member==='item'?[tokens,start,importing]:member==='sections'?[tokens,start,importing,missing]:[tokens,start];
    const jsStart=performance.now();
    const actual=plain(app[member](...args));
    stats.jsMs+=performance.now()-jsStart;
    const input=JSON.stringify({member,args}),expected=JSON.stringify(actual);
    const label=member+' case '+(++stats.calls);
    // Keep an independent process oracle for the first call of each
    // member, to catch differences caused by sharing the batch process.
    if(!seenMembers.has(member)){
      seenMembers.add(member);
      const phpStart=performance.now();
      const native=spawnSync('php',[phpFile],{encoding:'utf8',input,maxBuffer:64*1024*1024});
      stats.phpMs+=performance.now()-phpStart;stats.isolated++;
      assert.ifError(native.error);assert.equal(native.status,0,native.stderr||('PHP terminated: '+native.signal));
      assert.deepEqual(JSON.parse(native.stdout),actual,label);
    }
    const bytes=Buffer.byteLength(input)+Buffer.byteLength(expected);
    if(batch.length>=32||batchBytes+bytes>4*1024*1024)flush();
    batch.push({input,expected,label});batchBytes+=bytes;
    return actual;
  };
  const seenMembers=new Set();
  const tokensOf=source=>{
    const scan=bridge.lexRecords(source);
    assert.deepEqual(plain(scan.errors),[]);
    return plain(scan.tokens);
  };
  for(const [header,path,next] of [
    ['module A;','A',3],
    ['module Compiler / Module Path;','Compiler / Module Path',6],
    ['module  Alpha   Beta / Gamma / Delta Two;','Alpha Beta / Gamma / Delta Two',9],
    ['module A # comment\n / B;','A / B',5],
    ['module true false;','true false',4]
  ]){
    const source=header+'\ninterface\nresult;\nimplementation\nresult = 1;';
    const expected=bridge.compile(source,'js','{}',false,undefined,true,false);
    assert.equal(expected.ok,true,expected.message);
    const binding='__miraModule_v_'+Buffer.from(path+' / result').toString('hex').toUpperCase();
    assert.equal(runInNewContext(expected.output+'\n'+binding,{}),1);
    assert.deepEqual(read(tokensOf(source),1),{tag:'Ok',value:{path,next}});
    assert.deepEqual(read(tokensOf(source),0,'header'),{tag:'Ok',value:{tag:'Some',value:{path,next}}});
  }
  for(const source of [
    'module ;','module A / ;','module / A;','module _;','module A / / B;',
    'module A "B";','module A','module A /','module 42;','module A AND B;'
  ]){
    // ContractModule.read always dispatches a module header to ModulePath.read.
    // Ordinary source detection deliberately permits legacy discursive names
    // and may bypass ModulePath when the first path token is not a Word.
    const entry='module Consumer;\nimplements Test Contract;\nimplementation\nresult = 1;';
    const expected=bridge.compile(entry,'js','{}',false,
      JSON.stringify({'Test Contract':source}),true,false);
    assert.equal(expected.ok,false,source);
    const {code,message,line,column,endLine,endColumn,file}=expected.diagnostic;
    assert.equal(file,'Test Contract',source);
    const tokens=tokensOf(source);
    const actual=read(tokens,1);
    assert.deepEqual(actual,{tag:'Err',value:{code,message,locations:[{line,column,endLine,endColumn}]}},source);
    if(tokens[1].kind==='Word'){
      const ordinary=bridge.compile(source,'js','{}',false,undefined,true,false);
      assert.equal(ordinary.ok,false,source);
      const {code,message,line,column,endLine,endColumn}=ordinary.diagnostic;
      assert.deepEqual(actual,{tag:'Err',value:{code,message,locations:[{line,column,endLine,endColumn}]}},source);
      assert.deepEqual(read(tokens,0,'header'),actual,source);
    } else {
      assert.deepEqual(read(tokens,0,'header'),{tag:'Ok',value:{tag:'None'}},source);
    }
  }
  // Legacy discursive declarations are not module headers, even if they start with module.
  for(const source of [
    'result = 1;', 'module name = 7; result = module name;',
    'module name: x = x;', 'module name (Number) = 7;',
    'module name :: Number;', 'module name := Number;', 'module'
  ]){
    assert.deepEqual(read(tokensOf(source),0,'header'),{tag:'Ok',value:{tag:'None'}},source);
  }
  const legacy=bridge.compile('module name = 7; result = module name;','js','{}',false,undefined,true,false);
  assert.equal(legacy.ok,true,legacy.message);
  assert.equal(runInNewContext(legacy.output+'\nresult',{}),7);
  assert.equal(read([],0,'header').value.code,'invalid_token_stream');
  assert.equal(read(tokensOf('module A;').slice(0,2),0,'header').value.code,'invalid_token_stream');
  // C4/C6.3: implements is contextual, not a reserved discursive prefix.
  const contract='module A / B;\ninterface\nresult (Number);';
  const consumer='module Consumer;\nimplements A / B;\nimplementation\nresult = 7;';
  const compiled=bridge.compile(consumer,'js','{}',false,JSON.stringify({'A / B':contract}),true,false);
  assert.equal(compiled.ok,true,compiled.message);
  assert.deepEqual(read(tokensOf(consumer),3,'inherited'),{tag:'Ok',value:{tag:'Some',value:{contract:'A / B',next:9}}});
  assert.deepEqual(read(tokensOf('implements A / B; implementation'),0,'inherited'),{tag:'Ok',value:{tag:'Some',value:{contract:'A / B',next:6}}});
  const malformed='module Consumer;\nimplements A / / B;\nimplementation\nresult = 7;';
  const diagnostic=bridge.compile(malformed,'js','{}',false,undefined,true,false);
  assert.equal(diagnostic.ok,false);
  const {code,message,line,column,endLine,endColumn}=diagnostic.diagnostic;
  assert.deepEqual(read(tokensOf(malformed),3,'inherited'),{tag:'Err',value:{code,message,locations:[{line,column,endLine,endColumn}]}});
  for(const source of [
    'interface result;', 'implements name = 7; result = implements name;',
    'implements A / B;', 'implements A / B; interface', 'implements ; implementation',
    'implements A / B'
  ]){
    assert.deepEqual(read(tokensOf(source),0,'inherited'),{tag:'Ok',value:{tag:'None'}},source);
  }
  assert.equal(read([],0,'inherited').value.code,'invalid_token_stream');
  assert.equal(read(tokensOf(consumer),-1,'inherited').value.code,'invalid_token_stream');
  assert.equal(read(tokensOf(consumer),99,'inherited').value.code,'invalid_token_stream');
  // C4/C6.4a: the shared reference grammar of ModuleSections and ModuleImport.
  for(const [item,body,name] of [
    ['result','result = 7;','result'],
    ['long  name','long name = 7;','long name'],
    ['add: and:','add: x, and: y = x + y;','add:and:'],
    ['add value: to item:','add value: x, to item: y = x + y;','add value:to item:']
  ]){
    const source='module Ref;\ninterface\n'+item+';\nimplementation\n'+body;
    const compiled=bridge.compile(source,'js','{}',false,undefined,true,false);
    assert.equal(compiled.ok,true,compiled.message);
    const itemTokens=tokensOf(source).slice(4,tokensOf(source).findIndex((t,i)=>i>=4&&t.kind==='Symbol'&&t.value===';'));
    assert.deepEqual(read(itemTokens,0,'reference'),{tag:'Ok',value:name},item);
  }
  for(const item of ['_','name 42','name / other','add: tail','add: _','add: :']){
    const source='module Ref;\ninterface\n'+item+';\nimplementation\nresult = 7;';
    const compiled=bridge.compile(source,'js','{}',false,undefined,true,false);
    assert.equal(compiled.ok,false,item);
    const {code,message,line,column,endLine,endColumn}=compiled.diagnostic;
    const tokens=tokensOf(source);
    const itemTokens=tokens.slice(4,tokens.findIndex((t,i)=>i>=4&&t.kind==='Symbol'&&t.value===';'));
    assert.deepEqual(read(itemTokens,0,'reference'),{tag:'Err',value:{code,message,locations:[{line,column,endLine,endColumn}]}},item);
  }
  assert.equal(read([],0,'reference').value.code,'invalid_token_stream');
  // C4/C6.4b: scan original tokens, respecting nested delimiters.
  for(const [item,flags] of [
    ['result',{marker:false,selector:false,opening:false}],
    ['add: and:',{marker:false,selector:true,opening:false}],
    ['result (Number)',{marker:false,selector:false,opening:true}],
    ['Pair := {left: Number, right: [Number]}',{marker:true,selector:false,opening:false}],
    ['import A { value; other; }',{marker:false,selector:false,opening:false}],
    ['add: x (Number) :: Number',{marker:true,selector:true,opening:true}],
    ['Kind :: (Number)',{marker:true,selector:false,opening:true}],
    ['item {":="; [1; 2]; (3; 4)}',{marker:false,selector:false,opening:false}]
  ]){
    const tokens=tokensOf('module Scan;\ninterface\n'+item+';\nimplementation\nresult = 7;');
    const count=tokensOf(item).length-1;
    assert.deepEqual(read(tokens,4,'declaration'),{tag:'Ok',value:{item:tokens.slice(4,4+count),next:5+count,...flags}},item);
  }
  // Real bootstrap source exercises the nested import group and following item.
  const scanSource='module Scan;\ninterface\nresult (Number);\nimport A { value; other; };\nimplementation\nresult = value;';
  const scanModules=JSON.stringify({'A':'module A;\ninterface\nvalue; other;\nimplementation\nvalue = 7; other = 8;'});
  const scanCompiled=bridge.compile(scanSource,'js','{}',false,scanModules,true,false);
  assert.equal(scanCompiled.ok,true,scanCompiled.message);
  const scanTokens=tokensOf(scanSource);
  const firstScan=read(scanTokens,4,'declaration');
  assert.equal(firstScan.tag,'Ok');
  const secondScan=read(scanTokens,firstScan.value.next,'declaration');
  assert.equal(secondScan.tag,'Ok');
  assert.equal(scanTokens[secondScan.value.next].value,'implementation');
  for(const item of [';', 'result', 'result (Number;', 'import A { value;']){
    const source='module Scan;\ninterface\n'+item;
    const compiled=bridge.compile(source,'js','{}',false,undefined,true,false);
    assert.equal(compiled.ok,false,item);
    const {code,message,line,column,endLine,endColumn}=compiled.diagnostic;
    assert.deepEqual(read(tokensOf(source),4,'declaration'),{tag:'Err',value:{code,message,locations:[{line,column,endLine,endColumn}]}},item);
  }
  assert.equal(read([],0,'declaration').value.code,'invalid_token_stream');
  assert.equal(read(scanTokens,-1,'declaration').value.code,'invalid_token_stream');
  assert.equal(read(scanTokens,999,'declaration').value.code,'invalid_token_stream');
  // C4/C6.4c: classify without reparsing or changing original tokens.
  for(const [item,tag,canonical] of [
    ['result','InterfaceReference','result'],
    ['add: and:','InterfaceReference','add:and:'],
    ['result (Number)','InterfaceSignature'],
    ['add: x (Number) :: Number','InterfaceSignature'],
    ['Pair := {left: Number, right: [Number]}','InterfaceType'],
    ['Kind :: First | Second','InterfaceType'],
    ['import A { value; other; }','InterfaceImport'],
    ['export A { value; }','InterfaceForward']
  ]){
    const tokens=tokensOf('module Scan;\ninterface\n'+item+';\nimplementation\nresult = 7;');
    const count=tokensOf(item).length-1;
    const value=canonical===undefined?tokens.slice(4,4+count):{name:canonical,origin:tokens[4]};
    assert.deepEqual(read(tokens,4,'item'),{tag:'Ok',value:{entry:{tag,value},next:5+count}},item);
  }
  // Existing bootstrap accepts imports after imports and resolves typed signatures.
  const firstItem=read(scanTokens,4,'item');
  assert.equal(firstItem.value.entry.tag,'InterfaceSignature');
  assert.equal(read(scanTokens,firstItem.value.next,'item').value.entry.tag,'InterfaceImport');
  const repeatedImport=tokensOf('import A { value; };');
  assert.equal(read(repeatedImport,0,'item',true).value.entry.tag,'InterfaceImport');
  for(const [prefix,item] of [
    ['', 'add: tail;'],
    ['import A { value; };\n','result;'],
    ['import A { value; };\n','export A { value; };'],
    ['import A { value; };\n','Pair := Number;'],
    ['import A { value; };\n','result (Number);'],
    ['import A { value; };\n','result (Number;']
  ]){
    const source='module Scan;\ninterface\n'+prefix+item+'\nimplementation\nresult = 7;';
    const expected=bridge.compile(source,'js','{}',false,scanModules,true,false);
    assert.equal(expected.ok,false,item);
    const {code,message,line,column,endLine,endColumn}=expected.diagnostic;
    const start=4+tokensOf(prefix).length-1;
    assert.deepEqual(read(tokensOf(source),start,'item',prefix!==''),{tag:'Err',value:{code,message,locations:[{line,column,endLine,endColumn}]}},item);
  }
  assert.equal(read([],0,'item').value.code,'invalid_token_stream');
  // C4/C6.4d: entire module interface, including real terminators and End.
  const fullSource='module Full;\ninterface\nresult;\nPair := {left: Number, right: Number};\nadd: and: :: (Number, Number) -> Number;\nexport A { other; };\nimport A { value; };\nimplementation\nresult = value; add: x, and: y = x + y;';
  const fullTokens=tokensOf(fullSource);
  const fullCompiled=bridge.compile(fullSource,'js','{}',false,scanModules,true,false);
  assert.equal(fullCompiled.ok,true,fullCompiled.message);
  const refCount=tokensOf('result;').length-1;
  const typeCount=tokensOf('Pair := {left: Number, right: Number};').length-1;
  const sigCount=tokensOf('add: and: :: (Number, Number) -> Number;').length-1;
  const exportCount=tokensOf('export A { other; };').length-1;
  const importCount=tokensOf('import A { value; };').length-1;
  const typeStart=4+refCount, sigStart=typeStart+typeCount, directiveStart=sigStart+sigCount;
  const bodyOffset=directiveStart+exportCount+importCount+1;
  assert.equal(fullTokens[bodyOffset-1].value,'implementation');
  assert.deepEqual(read(fullTokens,3,'sections'),{tag:'Ok',value:{
    references:[{name:'result',origin:fullTokens[4]}],
    signatures:[fullTokens.slice(sigStart,directiveStart-1)],
    typeTokens:[...fullTokens.slice(typeStart,sigStart),fullTokens.at(-1)],
    imports:fullTokens.slice(directiveStart,bodyOffset-1),
    bodyOffset,isAbstract:false
  }});
  const contractTokens=tokensOf('module Abstract;\ninterface\nresult (Number);');
  const abstractExpected={tag:'Ok',value:{references:[],signatures:[contractTokens.slice(4,-2)],typeTokens:[contractTokens.at(-1)],imports:[],bodyOffset:contractTokens.length-1,isAbstract:true}};
  assert.deepEqual(read(contractTokens,3,'sections',true),abstractExpected);
  assert.deepEqual(read(contractTokens,3,'sections',false,true),abstractExpected);
  const emptyTokens=tokensOf('module Empty;\ninterface\nimplementation');
  assert.deepEqual(read(emptyTokens,3,'sections'),{tag:'Ok',value:{references:[],signatures:[],typeTokens:[emptyTokens.at(-1)],imports:[],bodyOffset:5,isAbstract:false}});
  for(const [items,tail] of [
    ['result; result;','implementation\nresult = 7;'],
    ['add: and:; add: and:;','implementation\nadd: x, and: y = x + y;'],
    ['interface','implementation\nresult = 7;'],
    ['import A { value; }; result;','implementation\nresult = 7;'],
    ['result (Number;','implementation\nresult = 7;'],
    ['add: tail;','implementation\nresult = 7;']
  ]){
    const source='module Full;\ninterface\n'+items+'\n'+tail;
    const expected=bridge.compile(source,'js','{}',false,scanModules,true,false);
    assert.equal(expected.ok,false,items);
    const {code,message,line,column,endLine,endColumn}=expected.diagnostic;
    assert.deepEqual(read(tokensOf(source),3,'sections'),{tag:'Err',value:{code,message,locations:[{line,column,endLine,endColumn}]}},items);
  }
  const standaloneSource='module A / B;\ninterface\nresult (Number);\nimplementation\nresult = 7;';
  const standaloneExpected=bridge.compile(consumer,'js','{}',false,JSON.stringify({'A / B':standaloneSource}),true,false);
  assert.equal(standaloneExpected.ok,false);
  {
    const {code,message,line,column,endLine,endColumn}=standaloneExpected.diagnostic;
    assert.deepEqual(read(tokensOf(standaloneSource),5,'sections',true),{tag:'Err',value:{code,message,locations:[{line,column,endLine,endColumn}]}});
  }
  assert.equal(read(contractTokens,3,'sections').value.message,'Expected implementation section');
  assert.equal(read([],0,'sections').value.code,'invalid_token_stream');
  assert.equal(read(fullTokens,0,'sections').value.code,'invalid_token_stream');
  assert.equal(read(fullTokens.slice(0,-1),3,'sections').value.code,'invalid_token_stream');
  // C4/C6.5a: import name canonicalization and aliases; original first token.
  for(const [item,name,alias] of [
    ['value','value','value'],
    ['long  name => shorter name','long name','shorter name'],
    ['add: and:','add:and:','add:and:'],
    ['add: and: => sum: with:','add:and:','sum:with:']
  ]){
    const tokens=tokensOf(item).slice(0,-1);
    assert.deepEqual(read(tokens,0,'importName'),{tag:'Ok',value:{name,alias,origin:tokens[0]}},item);
  }
  const aliasModules=JSON.stringify({'A':'module A;\ninterface\nvalue; add: and:;\nimplementation\nvalue = 7; add: x, and: y = x + y;'});
  const aliasSource='module Alias Consumer;\ninterface\nresult;\nimport A { value => renamed; add: and: => sum: with:; };\nimplementation\nresult = sum: renamed, with: 2;';
  const aliasCompiled=bridge.compile(aliasSource,'js','{}',false,aliasModules,true,false);
  assert.equal(aliasCompiled.ok,true,aliasCompiled.message);
  assert.equal(runInNewContext(aliasCompiled.output+'\n__miraModule_v_'+Buffer.from('Alias Consumer / result').toString('hex').toUpperCase(),{}),9);
  for(const item of ['=> value','value =>','value => other => third','_ => value','value => _','add: and: => sum:','value => renamed:','add: tail => value']){
    const source='module Alias Consumer;\ninterface\nresult;\nimport A { '+item+'; };\nimplementation\nresult = 7;';
    const expected=bridge.compile(source,'js','{}',false,aliasModules,true,false);
    assert.equal(expected.ok,false,item);
    const {code,message,line,column,endLine,endColumn}=expected.diagnostic;
    const tokens=tokensOf(source);
    const start=tokens.findIndex(t=>t.kind==='Symbol'&&t.value==='{')+1;
    const end=tokens.findIndex((t,i)=>i>=start&&t.kind==='Symbol'&&t.value===';');
    assert.deepEqual(read(tokens.slice(start,end),0,'importName'),{tag:'Err',value:{code,message,locations:[{line,column,endLine,endColumn}]}},item);
  }
  assert.equal(read([],0,'importName').value.code,'invalid_token_stream');
  // C4/C6.5b: complete logical import directives and original token origins.
  for(const [directive,path,wildcard,entries] of [
    ['import A / value;','A',false,[[3,'value','value']]],
    ['import A / value => renamed;','A',false,[[3,'value','renamed']]],
    ['import A / B / add: and:;','A / B',false,[[5,'add:and:','add:and:']]],
    ['import A { value; add: and: => sum: with:; };','A',false,[[3,'value','value'],[5,'add:and:','sum:with:']]],
    ['import A { * };','A',true,[]],
    ['import A { *; };','A',true,[]],
    ['export A { value => renamed; };','A',false,[[3,'value','renamed']]]
  ]){
    const prefix='module Alias Consumer;\n';
    const tokens=tokensOf(prefix+directive+'\nresult = 7;');
    const start=tokensOf(prefix).length-1;
    const next=start+tokensOf(directive).length-1;
    const names=entries.map(([offset,name,alias])=>({name,alias,origin:tokens[start+offset]}));
    assert.deepEqual(read(tokens,start,'moduleImport'),{tag:'Ok',value:{path,names,wildcard,next}},directive);
    assert.equal(tokens[next].value,'result');
  }
  for(const directive of [
    'import A / value;', 'import A / value => renamed;',
    'import A { value; add: and: => sum: with:; };',
    'import A { * };', 'import A { *; };'
  ]){
    const source='module Alias Consumer;\ninterface\nresult;\nimplementation\n'+directive+'\nresult = 7;';
    const expected=bridge.compile(source,'js','{}',false,aliasModules,true,false);
    assert.equal(expected.ok,true,expected.message);
  }
  const exportSource='module Alias Consumer;\ninterface\nexport A { value => renamed; };\nimplementation';
  const exportCompiled=bridge.compile(exportSource,'js','{}',false,aliasModules,true,false);
  assert.equal(exportCompiled.ok,true,exportCompiled.message);
  for(const directive of [
    'import A / / value;', 'import A / ;','import A;',
    'import A { };', 'import A { ; };', 'import A { value };',
    'import A { value;', 'import A { *; value; };',
    'import A { value; }', 'import A / value',
    'import A / _;', 'import A / 42 { value; };',
    'import A / 42 / _;', 'import A { value => other => third; };',
    'import A { add: and: => sum:; };'
  ]){
    const prefix='module Alias Consumer;\ninterface\nresult;\nimplementation\n';
    const source=prefix+directive;
    const expected=bridge.compile(source,'js','{}',false,aliasModules,true,false);
    assert.equal(expected.ok,false,directive);
    const {code,message,line,column,endLine,endColumn}=expected.diagnostic;
    const start=tokensOf(prefix).length-1;
    assert.deepEqual(read(tokensOf(source),start,'moduleImport'),{tag:'Err',value:{code,message,locations:[{line,column,endLine,endColumn}]}},directive);
  }
  assert.equal(read([],0,'moduleImport').value.code,'invalid_token_stream');
  assert.equal(read(tokensOf('result = 7;'),0,'moduleImport').value.code,'invalid_token_stream');
  assert.equal(read(tokensOf('import A { value; };'),99,'moduleImport').value.code,'invalid_token_stream');
  assert.equal(read(tokensOf('import A { value; };').slice(0,3),0,'moduleImport').value.code,'invalid_token_stream');
  // C4/C6.6: compose the module-level syntax without resolving dependencies.
  const syntaxSource='module Syntax Consumer;\ninterface\nresult;\nexport A { value => renamed; };\nimport A { add: and:; };\nimplementation\nimport B { * };\nresult = add: renamed, and: 2;';
  const syntaxTokens=tokensOf(syntaxSource);
  const syntaxSections=read(syntaxTokens,4,'sections',false,true).value;
  const syntaxBody=syntaxTokens.findIndex((t,i)=>i>=syntaxSections.bodyOffset&&t.value==='result');
  const syntaxExport=syntaxTokens.findIndex(t=>t.value==='export');
  const syntaxPublic=syntaxTokens.findIndex(t=>t.value==='import');
  const syntaxPrivate=syntaxTokens.findIndex((t,i)=>i>=syntaxSections.bodyOffset&&t.value==='import');
  const syntaxExpected={tag:'Ok',value:{
    form:{tag:'ExplicitInterface',value:{path:'Syntax Consumer',sections:syntaxSections}},
    publicDirectives:[
      {directive:{tag:'LogicalExport',value:{path:'A',names:[{name:'value',alias:'renamed',origin:syntaxTokens[syntaxExport+3]}],wildcard:false}},origin:syntaxTokens[syntaxExport]},
      {directive:{tag:'LogicalImport',value:{path:'A',names:[{name:'add:and:',alias:'add:and:',origin:syntaxTokens[syntaxPublic+3]}],wildcard:false}},origin:syntaxTokens[syntaxPublic]}
    ],
    privateDirectives:[{directive:{tag:'LogicalImport',value:{path:'B',names:[],wildcard:true}},origin:syntaxTokens[syntaxPrivate]}],
    bodyOffset:syntaxBody
  }};
  assert.deepEqual(read(syntaxTokens,0,'syntax'),syntaxExpected);
  const syntaxCompiled=bridge.compile(syntaxSource,'js','{}',false,JSON.stringify({...JSON.parse(aliasModules),B:'module B;\ninterface\nother;\nimplementation\nother = 3;'}),true,false);
  assert.equal(syntaxCompiled.ok,true,syntaxCompiled.message);
  assert.equal(runInNewContext(syntaxCompiled.output+'\n__miraModule_v_'+Buffer.from('Syntax Consumer / result').toString('hex').toUpperCase(),{}),9);
  for(const [source,tag,value,bodyOffset] of [
    ['result = 7;','FlatSource',undefined,0],
    ['module name = 7;','FlatSource',undefined,0],
    ['module A; result = 7;','NamedSource','A',3],
    ['module C; implements A / B; implementation result = 7;','InheritedInterface',{path:'C',contract:'A / B'},9]
  ]){
    const form=value===undefined?{tag}:{tag,value};
    assert.deepEqual(read(tokensOf(source),0,'syntax'),{tag:'Ok',value:{form,publicDirectives:[],privateDirectives:[],bodyOffset}},source);
  }

  // C4/C6.14a: compare direct requests with the actual bootstrap report.
  // Reports include recursively visited children; filter only the source
  // under test. Contract imports inherited by a provider are a later step.
  {
    const A='module A; interface value; implementation value = 7;';
    const B='module B; interface other; implementation other = 3;';
    const Service='module Service; interface value (Number);';
    const Provider='module Provider; implements Service; implementation value = 7;';
    const modules={A,B,Service,Provider,'legacy.mira':'value = 7;'};
    const bindings={Service:{provider:'Provider'}};
    const selections=[{service:'Service',provider:'Provider'}];
    const option=value=>value.tag==='Some'?value.value:null;
    const projectEdge=edge=>({from:edge.from??null,to:edge.to,kind:edge.kind,phase:edge.phase,contract:edge.contract??null,wildcard:edge.wildcard??false,names:edge.names??[],line:edge.line,column:edge.column});
    for(const [source,owner] of [
      ['module Client; interface result; implementation import A {value;}; import B {other => number;}; result = value + number;','Client'],
      ['module Facade; interface export A {value => renamed;}; implementation import B {other;}; hidden = other;','Facade'],
      ['module Client; interface result; implementation import Service {*;}; result = value;','Client'],
      [Provider,'Provider'],
      ['import "legacy.mira"; result = value;',null],
      ['module Client; interface result; implementation result = 1;','Client']
    ]){
      const tokens=tokensOf(source);
      const actual=read(tokens,selections,'dependencyRequests');
      assert.equal(actual.tag,'Ok',JSON.stringify(actual));
      const report=bridge.interfaces(source,'{}',JSON.stringify(modules),JSON.stringify(bindings));
      assert.equal(report.ok,true,report.message);
      const expected=JSON.parse(report.output).dependencies.filter(edge=>(edge.from??null)===owner).map(projectEdge);
      assert.deepEqual(actual.value.map(edge=>({from:option(edge.source),to:edge.target,kind:edge.kind,phase:edge.phase,contract:option(edge.contract),wildcard:edge.wildcard,names:edge.names.map(({name,alias})=>({name,alias})),line:edge.origin.line,column:edge.origin.column})),expected,source);
      for(const edge of actual.value)assert.ok(tokens.some(token=>JSON.stringify(token)===JSON.stringify(edge.origin)),source);
    }
    const invalid='module Client; interface result; implementation import A / ; result = 1;';
    const tokens=tokensOf(invalid);
    assert.deepEqual(read(tokens,selections,'dependencyRequests'),read(tokens,0,'syntax'));
  }

  // C4/C6.14b: named logical DFS, no binding or physical loader yet.
  {
    const leaf='module Leaf; interface value; implementation value = 7;';
    const left='module Left; interface export Leaf {value => left;}; implementation';
    const right='module Right; interface right; implementation import Leaf {value;}; right = value;';
    const root='module Root; interface result; implementation import Left {left;}; import Right {right;}; import Left {left => again;}; result = left + right + again;';
    const bundle=modules=>Object.entries(modules).map(([path,source])=>({path,tokens:tokensOf(source)}));
    const option=value=>value.tag==='Some'?value.value:null;
    const projectEdge=edge=>({from:edge.from??null,to:edge.to,kind:edge.kind,phase:edge.phase,contract:edge.contract??null,wildcard:edge.wildcard??false,names:edge.names??[],line:edge.line,column:edge.column});
    const actualEdge=edge=>({from:option(edge.source),to:edge.target,kind:edge.kind,phase:edge.phase,contract:option(edge.contract),wildcard:edge.wildcard,names:edge.names.map(({name,alias})=>({name,alias})),line:edge.origin.line,column:edge.origin.column});
    for(const modules of [{Left:left,Right:right,Leaf:leaf},{Leaf:leaf,Right:right,Left:left}]){
      const actual=read(tokensOf(root),bundle(modules),'moduleGraph');
      assert.equal(actual.tag,'Ok',JSON.stringify(actual));
      assert.deepEqual(actual.value.completed,['Leaf','Left','Right','Root']);
      const report=bridge.interfaces(root,'{}',JSON.stringify(modules),'{}');
      assert.equal(report.ok,true,report.message);
      assert.deepEqual(actual.value.edges.map(actualEdge),JSON.parse(report.output).dependencies.map(projectEdge));
      assert.deepEqual(actual.value.edges.map(e=>[option(e.source),e.target]),[['Root','Left'],['Left','Leaf'],['Root','Right'],['Right','Leaf'],['Root','Left']]);
      for(const edge of actual.value.edges){
        const source=option(edge.source)==='Root'?root:modules[option(edge.source)];
        assert.ok(tokensOf(source).some(token=>JSON.stringify(token)===JSON.stringify(edge.origin)));
      }
    }
    const empty='module Empty; interface result; implementation result = 1;';
    assert.deepEqual(read(tokensOf(empty),[],'moduleGraph'),{tag:'Ok',value:{completed:['Empty'],edges:[]}});
    const rootA='module Root; interface result; implementation import A {value;}; result = value;';
    const cycle='module A; interface value; implementation import Root {result;}; value = result;';
    const nestedMissing='module A; interface value; implementation import Missing {value => other;}; value = other;';
    const wrong='module Other; interface value; implementation value = 1;';
    const chain=Object.fromEntries(Array.from({length:34},(_,i)=>['N'+i,'module N'+i+'; interface value; implementation '+(i===33?'value = 1;':'import N'+(i+1)+' {value => other;}; value = other;')]));
    const chainRoot=rootA.replace('import A','import N0');
    for(const [source,modules,message] of [
      [rootA,{},'Module not found: A'],
      [rootA,{A:cycle},'Import cycle involving Root'],
      [rootA,{A:nestedMissing},'Module not found: Missing'],
      [rootA,{A:wrong},'Module declaration does not match requested path A'],
      [chainRoot,chain,'Module graph limit exceeded']
    ]){
      const actual=read(tokensOf(source),bundle(modules),'moduleGraph');
      assert.equal(actual.tag,'Err',JSON.stringify(actual));
      assert.equal(actual.value.issue.message,message);
      for(const target of ['js','php']){
        const expected=bridge.compile(source,target,'{}',false,JSON.stringify(modules),true,false);
        assert.equal(expected.ok,false,source);
        const {code,message,line,column,endLine,endColumn,file}=expected.diagnostic;
        assert.deepEqual(actual.value.issue,{code,message,locations:[{line,column,endLine,endColumn}]},source);
        assert.equal(option(actual.value.file),file??null,source);
      }
    }
    const flat='result = 1;';
    assert.equal(read(tokensOf(flat),[],'moduleGraph').value.issue.code,'unsupported_module_graph');
    const provider='module Provider; implements Service; implementation value = 1;';
    assert.equal(read(tokensOf(provider),[],'moduleGraph').value.issue.code,'unsupported_module_graph');
    const legacy='module Root; import "legacy.mira"; result = 1;';
    assert.equal(read(tokensOf(legacy),[],'moduleGraph').value.issue.code,'unsupported_module_graph');
  }

  // C4/C6.14c: resolver outcomes, lazy lookup and cumulative size.
  {
    const root='module Root; interface result; implementation import A {value;}; import A {value => again;}; result = value + again;';
    const child='module A; interface value; implementation value = 7;';
    const input=(source,size=source.length)=>({tokens:tokensOf(source),size});
    const entry=(path,resolution)=>({path,resolution});
    const found=(source,size=source.length)=>({tag:'GraphResolved',value:input(source,size)});
    const invoke=(size,entries,available=true)=>read(input(root,size),{available,entries},'resolvedModuleGraph');
    const exact=invoke(1999999,[entry('A',found(child,1)),entry('Unused',{tag:'GraphUnreadable',value:'must not be loaded'})]);
    assert.equal(exact.tag,'Ok',JSON.stringify(exact));
    assert.deepEqual(exact.value.completed,['A','Root']);
    assert.equal(exact.value.edges.length,2);
    assert.deepEqual(exact,read(tokensOf(root),[{path:'A',tokens:tokensOf(child)}],'moduleGraph'));
    const origin=tokensOf(root).find(token=>token.value==='import');
    const expected=message=>({tag:'Err',value:{file:{tag:'None'},issue:{code:'source_error',message,locations:[{line:origin.line,column:origin.column,endLine:origin.endLine,endColumn:origin.endColumn}]}}});
    for(const [entries,available,message] of [
      [[],false,'No module resolver for A'],
      [[],true,'Module not found: A'],
      [[entry('A',{tag:'GraphMissing'})],true,'Module not found: A'],
      [[entry('A',{tag:'GraphUnreadable',value:'permission denied'})],true,'Cannot read module A: permission denied'],
      [[entry('A',found(child,2))],true,'Module source size limit exceeded']
    ])assert.deepEqual(invoke(1999999,entries,available),expected(message));
    const nested='module A; interface value; implementation import B {other;}; value = other;';
    const nestedRoot=invoke(root.length,[entry('A',found(nested)),entry('B',{tag:'GraphUnreadable',value:'offline'})]);
    assert.equal(nestedRoot.tag,'Err');
    assert.deepEqual(nestedRoot.value.file,{tag:'Some',value:'A'});
    assert.equal(nestedRoot.value.issue.message,'Cannot read module B: offline');
    const malformed=invoke(root.length,[entry('A',found('module A / ;',12))]);
    assert.equal(malformed.tag,'Err');
    assert.deepEqual(malformed.value.file,{tag:'Some',value:'A'});
    assert.equal(malformed.value.issue.code,'source_error');
    assert.equal(invoke(-1,[]).value.issue.code,'unsupported_module_graph');
    assert.equal(invoke(0,[entry('A',found(child,-1))]).value.issue.code,'unsupported_module_graph');
    // Real bootstrap source length: padding is comment text, not tokens.
    const over=child+' #'+ 'x'.repeat(2000000-root.length-child.length);
    const bootstrap=bridge.compile(root,'js','{}',false,JSON.stringify({A:over}),true,false);
    assert.equal(bootstrap.ok,false);
    const {code,message,line,column,endLine,endColumn}=bootstrap.diagnostic;
    const sized=invoke(root.length,[entry('A',found(child,over.length))]);
    assert.deepEqual(sized.value.issue,{code,message,locations:[{line,column,endLine,endColumn}]});
    assert.equal(message,'Module source size limit exceeded');
    const noImports='module Empty; interface result; implementation result = 1;';
    assert.deepEqual(read(input(noImports),{available:false,entries:[]},'resolvedModuleGraph'),{tag:'Ok',value:{completed:['Empty'],edges:[]}});
  }

  const abstractSyntax=tokensOf('module A; interface result (Number);');
  const abstractResult=read(abstractSyntax,0,'syntax');
  assert.equal(abstractResult.value.form.tag,'ExplicitInterface');
  assert.equal(abstractResult.value.form.value.sections.isAbstract,true);
  assert.equal(abstractResult.value.bodyOffset,abstractSyntax.length-1);
  const legacySyntax=tokensOf('import "legacy.mira"; result = 7;');
  assert.deepEqual(read(legacySyntax,0,'syntax'),{tag:'Ok',value:{form:{tag:'FlatSource'},publicDirectives:[],privateDirectives:[{directive:{tag:'LegacyImport',value:'legacy.mira'},origin:legacySyntax[0]}],bodyOffset:3}});
  for(const source of [
    'module A / ;', 'module C; implements A / / B; implementation result = 7;',
    'module C; interface result; result; implementation result = 7;',
    'module C; interface result; import A { value }; implementation result = 7;',
    'module C; interface result; implementation import A / ; result = 7;',
    'module C; interface result; export "legacy.mira"; implementation result = 7;',
    'import "legacy.mira"'
  ]){
    const expected=bridge.compile(source,'js','{}',false,aliasModules,true,false);
    assert.equal(expected.ok,false,source);
    const {code,message,line,column,endLine,endColumn}=expected.diagnostic;
    assert.deepEqual(read(tokensOf(source),0,'syntax'),{tag:'Err',value:{code,message,locations:[{line,column,endLine,endColumn}]}},source);
  }
  assert.equal(read([],0,'syntax').value.code,'invalid_token_stream');
  assert.equal(read(syntaxTokens.slice(0,-1),0,'syntax').value.code,'invalid_token_stream');
  // C4/C6.7a: strict independent contract parsing, before type elaboration.
  const contractConsumer='module Contract Consumer;\nimplements A / B;\nimplementation\nresult = 7;';
  const contractTypes='module Types;\ninterface\nCount := Number;\nimplementation';
  for(const source of [
    'module A / B;\ninterface\nresult (Number);',
    'module A / B;\ninterface\nresult (Number);\nimport Types { Count; };'
  ]){
    const tokens=tokensOf(source);
    assert.deepEqual(read(tokens,'A / B','contract'),read(tokens,5,'sections',true,false));
    assert.equal(read(tokens,'A / B','contract').value.isAbstract,true);
    const compiled=bridge.compile(contractConsumer,'js','{}',false,JSON.stringify({'A / B':source,Types:contractTypes}),true,false);
    assert.equal(compiled.ok,true,compiled.message);
    assert.equal(runInNewContext(compiled.output+'\n__miraModule_v_'+Buffer.from('Contract Consumer / result').toString('hex').toUpperCase(),{}),7);
  }
  for(const source of [
    'result = 7;', 'module ;',
    'module Other; interface result (Number);',
    'module A / B; result = 7;',
    'module A / B; interface result (Number); implementation result = 7;',
    'module A / B; interface interface result (Number);',
    'module A / B; interface result (Number); import Types { *; };',
    'module A / B; interface result (Number); export Types { Count; };',
    'module A / B; interface result (Number); import "legacy.mira";',
    'module A / B; interface result (Number); import Types { Count };',
    'module A / B; interface add: and:;',
    'module A / B; interface',
    'module A / B; interface add: and:; import Types { *; };',
    'module A / B; interface import Types { Count; };'
  ]){
    const expected=bridge.compile(contractConsumer,'js','{}',false,JSON.stringify({'A / B':source,Types:contractTypes}),true,false);
    assert.equal(expected.ok,false,source);
    const {code,message,line,column,endLine,endColumn,file}=expected.diagnostic;
    assert.equal(file,'A / B',source);
    assert.deepEqual(read(tokensOf(source),'A / B','contract'),{tag:'Err',value:{code,message,locations:[{line,column,endLine,endColumn}]}},source);
  }
  assert.equal(read([],'A / B','contract').value.code,'invalid_token_stream');
  const truncatedContract=tokensOf('module A / B; interface result (Number);').slice(0,-1);
  assert.equal(read(truncatedContract,'A / B','contract').value.code,'invalid_token_stream');
  // C4/C6.7b1: generic declaration headers, shared with future contract classification.
  for(const [header,body,name,parameters] of [
    ['Count','Number','Count',[]],
    ['Box (T)','{item: T}','Box',['T']],
    ['Pair (T, U)','{left: T, right: U}','Pair',['T','U']],
    ['Long Box (item type)','{item: item type}','Long Box',['item type']],
    ['Pair (left type, right type)','{left: left type, right: right type}','Pair',['left type','right type']]
  ]){
    const source=header+' :: '+body+'; result = 1;';
    const expected=bridge.compile(source,'js','{}',false,undefined,true,false);
    assert.equal(expected.ok,true,expected.message);
    const tokens=tokensOf(source);
    const end=tokens.findIndex(t=>t.kind==='Symbol'&&t.value==='::');
    assert.deepEqual(read(tokens.slice(0,end),[],'typeHeader'),{tag:'Ok',value:{name,parameters}},header);
  }
  for(const [prefix,header,known] of [
    ['', 'Box ()',[]],
    ['', 'Box (, T)',[]],
    ['', 'Box (T,)',[]],
    ['', 'Box (T,, U)',[]],
    ['', 'Box (T, T)',[]],
    ['', 'Box (Number)',[]],
    ['', 'Box (Box)',[]],
    ['', 'Box (_)',[]],
    ['', 'Box (item where type)',[]],
    ['', 'Box (42)',[]],
    ['Known :: Number; ', 'Box (Known)',['Known']],
    ['Alias := Number; ', 'Box (Alias)',['Alias']]
  ]){
    const source=prefix+header+' :: {item: Number}; result = 1;';
    const expected=bridge.compile(source,'js','{}',false,undefined,true,false);
    assert.equal(expected.ok,false,header);
    const {code,message,line,column,endLine,endColumn}=expected.diagnostic;
    const tokens=tokensOf(source);
    const start=tokensOf(prefix).length-1;
    const end=tokens.findIndex((t,i)=>i>=start&&t.kind==='Symbol'&&t.value==='::');
    assert.deepEqual(read(tokens.slice(start,end),known,'typeHeader'),{tag:'Err',value:{code,message,locations:[{line,column,endLine,endColumn}]}},header);
  }
  assert.deepEqual(read([],[],'typeHeader'),{tag:'Err',value:{code:'source_error',message:'Expected an identifier',locations:[]}});
  const unfinishedHeader=tokensOf('Box (T').slice(0,-1);
  const openingToken=unfinishedHeader[1];
  assert.deepEqual(read(unfinishedHeader,[],'typeHeader'),{tag:'Err',value:{code:'source_error',message:'Expected closing ) in type declaration',locations:[{line:openingToken.line,column:openingToken.column,endLine:openingToken.endLine,endColumn:openingToken.endColumn}]}});
  // C4/C6.7b2: contextual classification, with independent expected projections.
  for(const [items,headers,kept] of [
    ['Storage; version (Number);',[['Storage',0]],[0]],
    ['Box (T); result (Box (Number));',[['Box',1]],[1]],
    ['Long Box (item type); result (Long Box (Number));',[['Long Box',1]],[1]],
    ['Pair (T, U); result (Pair (Number, Text));',[['Pair',2]],[1]],
    ['Box (T); Envelope (U) :: {item: Box (U)};',[['Box',1]],[]],
    ['Box (T); Envelope (U) := [Box (U)];',[['Box',1]],[]],
    ['Box (T); result (Long Box (Number));',[],[0,1]],
    ['Box (T); Box (T): :: (T) -> T;',[],[0,1]],
    ['Box (T);',[],[0]],
    ['Box (Number); result (Box (Text));',[],[0,1]],
    ['Known; Box (Known); result (Box (Number));',[['Known',0]],[0,1]],
    ['Known :: Number; Box (Known); result (Box (Number));',[],[0,1]],
    ['Box (T, T); result (Box (Number, Text));',[],[0,1]],
    ['Box (T); wrap (T): :: (T) -> Box (T);',[['Box',1]],[1]],
    ['Box (T); Box (T); result (Box (Number));',[['Box',1],['Box',1]],[2]]
  ]){
    const tokens=tokensOf('module A / B; interface '+items);
    const parsed=read(tokens,'A / B','contract');
    assert.equal(parsed.tag,'Ok',items);
    const sections=parsed.value;
    const actual=read(sections,0,'classifyContract');
    assert.equal(actual.tag,'Ok',items);
    assert.deepEqual(actual.value.headers.map(({name,arity})=>[name,arity]),headers,items);
    assert.deepEqual(actual.value.signatures,kept.map(i=>sections.signatures[i]),items);
    const origins=[...sections.references.map(r=>r.origin),...sections.signatures.filter((s,i)=>!kept.includes(i)).map(s=>s[0])];
    assert.deepEqual(actual.value.headers.map(h=>h.origin),origins,items);
  }
  // Real bootstrap elaboration accepts a generic abstract type used in a
  // public signature, then checks the implementing module's representation.
  const abstractBox='module A / B; interface Box (T); box (T): :: (T) -> Box (T); item (T): :: (Box (T)) -> T;';
  const boxImplementation='module Box Provider; implements A / B; implementation Box (U) :: {item: U}; box: x = {item: x}; item: b = b ~ item;';
  const boxCompiled=bridge.compile(boxImplementation,'js','{}',false,JSON.stringify({'A / B':abstractBox}),true,false);
  assert.equal(boxCompiled.ok,true,boxCompiled.message);
  // A malformed explicit nominal header is not a speculative candidate:
  // its diagnostic propagates during bootstrap typeHeaders collection.
  const invalidNominal='module A / B; interface Broken (T, T) :: {item: T}; result (Number);';
  const nominalExpected=bridge.compile(contractConsumer,'js','{}',false,JSON.stringify({'A / B':invalidNominal}),true,false);
  assert.equal(nominalExpected.ok,false);
  {
    const {code,message,line,column,endLine,endColumn}=nominalExpected.diagnostic;
    const sections=read(tokensOf(invalidNominal),'A / B','contract').value;
    assert.deepEqual(read(sections,0,'classifyContract'),{tag:'Err',value:{code,message,locations:[{line,column,endLine,endColumn}]}});
  }
  // C4/C6.8a: read a discursive type name and select its lexical binding.
  const typeEntries=[
    {name:'Long Box',type:{tag:'CtOpaque',value:{name:'Example / Long Box',arguments:[{tag:'CtVariable',value:-1}]}}},
    {name:'T',type:{tag:'CtVariable',value:-1}}
  ];
  const aliasEntries=[{name:'Items',arity:1,body:{tag:'CtList',value:{tag:'CtVariable',value:-1}}}];
  for(const [text,name,next,binding] of [
    ['Number where _ >= 0','Number',1,{tag:'AnnotationDeclared',value:{tag:'CtNumber'}}],
    ['Integer','Integer',1,{tag:'AnnotationDeclared',value:{tag:'CtInteger'}}],
    ['Text','Text',1,{tag:'AnnotationDeclared',value:{tag:'CtText'}}],
    ['Boolean','Boolean',1,{tag:'AnnotationDeclared',value:{tag:'CtBoolean'}}],
    ['Long   Box (Number)','Long Box',2,{tag:'AnnotationDeclared',value:typeEntries[0].type}],
    ['T','T',1,{tag:'AnnotationDeclared',value:typeEntries[1].type}],
    ['Items (Text)','Items',1,{tag:'AnnotationAlias',value:{arity:1,body:aliasEntries[0].body}}],
    ['View (No State)','View',1,{tag:'AnnotationDeclared',value:{tag:'CtOpaque',value:{name:'#GUI.View',arguments:[{tag:'CtVariable',value:-1}]}}}],
    ['No State','No State',2,{tag:'AnnotationDeclared',value:{tag:'CtOpaque',value:{name:'#GUI.NoState',arguments:[]}}}]
  ]){
    const tokens=tokensOf('result ( '+text+' );');
    const start=2;
    const options={start,fallback:tokens[1],types:typeEntries,aliases:aliasEntries};
    assert.deepEqual(read(tokens,options,'namedAnnotation'),{tag:'Ok',value:{name,origin:tokens[start],next:start+next,binding}},text);
  }
  // Primitives precede aliases; lexical declarations/aliases precede GUI fallback.
  const shadowTypes=[{name:'View',type:{tag:'CtText'}},{name:'Items',type:{tag:'CtBoolean'}}];
  for(const [name,binding] of [
    ['View',{tag:'AnnotationDeclared',value:{tag:'CtText'}}],
    ['Items',{tag:'AnnotationAlias',value:{arity:1,body:aliasEntries[0].body}}],
    ['Number',{tag:'AnnotationDeclared',value:{tag:'CtNumber'}}]
  ]){
    const tokens=tokensOf(name).slice(0,-1);
    const options={start:0,fallback:tokens[0],types:shadowTypes,aliases:[...aliasEntries,{name:'Number',arity:0,body:{tag:'CtText'}}]};
    assert.deepEqual(read(tokens,options,'namedAnnotation'),{tag:'Ok',value:{name,origin:tokens[0],next:1,binding}});
  }
  for(const annotation of ['Unknown','Missing Type','42']){
    const source='result ('+annotation+') = 1;';
    const expected=bridge.compile(source,'js','{}',false,undefined,true,false);
    assert.equal(expected.ok,false,annotation);
    const {code,message,line,column,endLine,endColumn}=expected.diagnostic;
    const tokens=tokensOf(source);
    assert.deepEqual(read(tokens,{start:2,fallback:tokens[1],types:[],aliases:[]},'namedAnnotation'),{tag:'Err',value:{code,message,locations:[{line,column,endLine,endColumn}]}},annotation);
  }
  {
    const fallback=tokensOf('result')[0];
    const options={start:0,fallback,types:[],aliases:[]};
    assert.deepEqual(read([],options,'namedAnnotation'),{tag:'Err',value:{code:'source_error',message:'Expected a type annotation',locations:[{line:fallback.line,column:fallback.column,endLine:fallback.endLine,endColumn:fallback.endColumn}]}});
    assert.equal(read([],{...options,start:1},'namedAnnotation').value.code,'invalid_token_stream');
  }
  for(const source of [
    'result (Number where _ >= 0) = 1;',
    'Long Box (T) :: {item: T}; result (Long Box (Number)) = {item: 1};',
    'Items (T) := [T]; result (Items (Number)) = [1];'
  ]){
    const compiled=bridge.compile(source,'js','{}',false,undefined,true,false);
    assert.equal(compiled.ok,true,compiled.message);
  }
  // C4/C6.8b: local template substitution, with finite recursive references.
  const cv=id=>({tag:'CtVariable',value:id});
  const cn={tag:'CtNumber'}, ct={tag:'CtText'}, cb={tag:'CtBoolean'};
  const cl=item=>({tag:'CtList',value:item});
  const co=(name,args)=>({tag:'CtOpaque',value:{name,arguments:args}});
  const cr=args=>({tag:'CtSumReference',value:{name:'Tree',declaration:'tree',arguments:args}});
  const cf=(parameters,result)=>({tag:'CtFunction',value:{parameters,result}});
  const cc=fields=>({tag:'CtClosedRecord',value:fields});
  const pair=(key,type)=>({key,type});
  const range={low:{tag:'BelowAll'},high:{tag:'AboveAll'},lowClosed:false,highClosed:false};
  const tree=args=>({tag:'CtSum',value:{name:'Tree',declaration:'tree',arguments:args,nullary:['Empty'],payloads:[{tag:'Leaf',type:args[0]},{tag:'Branch',type:cl(cr(args))}]}});
  const param=(base,args)=>({tag:'CtParametricNamed',value:{name:'Box',base,arguments:args}});
  const before=cf([cc([pair('left',cv(-1)),pair('right',cl(cv(-2)))]),cv(4)],co('Result',[cv(-2),cv(-1)]));
  const after=cf([cc([pair('left',cn),pair('right',cl(ct))]),cv(4)],co('Result',[ct,cn]));
  assert.deepEqual(read(before,[{id:-1,type:cn},{id:-2,type:ct}],'substituteType'),after);
  assert.deepEqual(read(before,[cn,ct],'instantiateAlias'),after);
  assert.deepEqual(read(before,[],'instantiateAlias'),before);
  // A replacement is not recursively substituted (local slots do not leak).
  assert.deepEqual(read(cv(-1),[{id:-1,type:cv(-2)},{id:-2,type:cn}],'substituteType'),cv(-2));
  assert.deepEqual(read(cv(-1),[{id:-1,type:cn},{id:-1,type:ct}],'substituteType'),ct);
  for(const [template,args,expected] of [
    [co('Box',[cv(-1)]),[cn],co('Box',[cn])],
    [co('Pair',[cv(-2),cv(-1)]),[ct,cn],co('Pair',[ct,cn])],
    [param(cl(cv(-1)),[cv(-1)]),[ct],param(cl(ct),[ct])],
    [tree([cv(-1)]),[cn],tree([cn])],
    [cr([cv(-1)]),[ct],cr([ct])],
    [co('Root',[]),[],co('Root',[])]
  ]){
    assert.deepEqual(read(template,args,'applyTemplate'),{tag:'Ok',value:expected});
  }
  for(const [template,args,message] of [
    [cn,[],'Expected a parametric type template'],
    [co('Box',[cv(-1)]),[],'Wrong number of type arguments'],
    [co('Box',[cv(1)]),[cn],'Expected a parametric type template'],
    [co('Box',[ct]),[cn],'Expected a parametric type template']
  ]){
    assert.deepEqual(read(template,args,'applyTemplate'),{tag:'Err',value:{code:'source_error',message,locations:[]}});
  }
  for(const [before,after] of [
    [{tag:'CtListRefined',value:{base:cl(cv(-1)),length:range}},{tag:'CtListRefined',value:{base:cl(cn),length:range}}],
    [{tag:'CtOpenRecord',value:{fields:[pair('x',cv(-1))],tail:cv(-2)}},{tag:'CtOpenRecord',value:{fields:[pair('x',cn)],tail:ct}}],
    [{tag:'CtOptionalRecord',value:{required:[pair('x',cv(-1))],optional:[pair('y',cv(-2))]}},{tag:'CtOptionalRecord',value:{required:[pair('x',cn)],optional:[pair('y',ct)]}}]
  ]){
    assert.deepEqual(read(before,[cn,ct],'instantiateAlias'),after);
  }
  // Match the exact substitution boundaries of the bootstrap, not a
  // general rewrite across every structural child of Compiler Type.
  for(const unchanged of [
    cn,ct,cb,{tag:'CtInteger'},cv(2),
    {tag:'CtNamed',value:{name:'Nominal',base:cv(-1)}},
    {tag:'CtRefined',value:{base:cv(-1),range}},
    {tag:'CtTextRefined',value:{base:cv(-1),choices:['x']}},
    {tag:'CtStructural',value:{name:'Shape',fields:[pair('x',cv(-1))]}},
    {tag:'CtGrammarRefined',value:{name:'Empty',machine:{rows:[Array(128).fill(-1)],accepting:[true],nfaStates:1}}}
  ]){
    assert.deepEqual(read(unchanged,[cn,ct],'instantiateAlias'),unchanged);
  }
  for(const source of [
    'Pair (T, U) := {left: T, right: U}; result (Pair (Number, Text)) = {left: 1, right: "x"};',
    'Box (T) :: {item: T}; result (Box (Number)) = {item: 1};',
    'Tree (T) :: Empty | Leaf (T) | Branch ([Tree (T)]); result (Tree (Number)) = Leaf: 1;'
  ]){
    const compiled=bridge.compile(source,'js','{}',false,undefined,true,false);
    assert.equal(compiled.ok,true,compiled.message);
  }
  // C4/C6.8c1: recursive core type expressions. The parser consumes a
  // token slice; trailing refinement and full-annotation checks are separate.
  {
    const types=[{name:'T',type:cv(-1)},{name:'U',type:cv(-2)},{name:'Long Box',type:co('Example / Long Box',[cv(-1)])},{name:'Tree',type:cr([cv(-1)])},{name:'Pair',type:co('Pair',[cv(-1),cv(-2)])}];
    const aliases=[{name:'Items',arity:1,body:cl(cv(-1))},{name:'Value',arity:0,body:ct},{name:'Many',arity:12,body:cv(-12)}];
    const parseType=(source,start=0)=>{
      const tokens=tokensOf(source).slice(0,-1);
      const fallback=tokens[start]??tokensOf('result')[0];
      return read({tokens,fallback,types,aliases},start,'typeExpression');
    };
    for(const [source,expected] of [
      ['Number',cn],['Value',ct],['T',cv(-1)],
      ['[Text]',cl(ct)],['[[Number]]',cl(cl(cn))],
      ['() -> Number',cf([],cn)],
      ['(Number, Text) -> Boolean',cf([cn,ct],cb)],
      ['(Number) -> (Text) -> Boolean',cf([cn],cf([ct],cb))],
      ['[(Number, [Text]) -> Boolean]',cl(cf([cn,cl(ct)],cb))],
      ['Long Box (Items (Text))',co('Example / Long Box',[cl(ct)])],
      ['Pair (Number, [Text])',co('Pair',[cn,cl(ct)])],
      ['View (No State)',co('#GUI.View',[co('#GUI.NoState',[])])],
      ['Tree (T)',cr([cv(-1)])],
      ['Many ('+Array(11).fill('Number').concat('Text').join(', ')+')',ct],
      ['['.repeat(32)+'Number'+']'.repeat(32),Array.from({length:32}).reduce(x=>cl(x),cn)]
    ]){
      assert.deepEqual(parseType(source),{tag:'Ok',value:{type:expected,next:tokensOf(source).length-1}},source);
    }
    assert.deepEqual(parseType('prefix : [Number] where _',2),{tag:'Ok',value:{type:cl(cn),next:5}});
    assert.deepEqual(parseType('Number (Text)'),{tag:'Ok',value:{type:cn,next:1}});
    for(const [source,message,index] of [
      ['[]','Expected a type annotation',1],
      ['[Number','Expected ] in type annotation',0],
      ['(Number Text)','Unknown annotation type Number Text',1],
      ['(Number) Text','Expected -> in type annotation',3],
      ['(Number,) -> Text','Expected a type annotation',3],
      ['(Number) ->','Expected a type annotation',0],
      ['Pair','Type Pair requires 2 type arguments',0],
      ['Pair (Number)','Expected , in type annotation',3],
      ['Pair (Number, Text, Boolean)','Expected ) in type annotation',5],
      ['Items','Type alias Items requires 1 type arguments',0],
      ['Many','Type alias Many requires 12 type arguments',0],
      ['Tree (Number)','Recursive sum must preserve its type parameters',0],
      ['['.repeat(33)+'Number'+']'.repeat(33),'Type annotation nesting exceeds 32',33]
    ]){
      const tokens=tokensOf(source).slice(0,-1);
      const anchor=tokens[index];
      const {line,column,endLine,endColumn}=anchor;
      assert.deepEqual(parseType(source),{tag:'Err',value:{code:'source_error',message,locations:[{line,column,endLine,endColumn}]}},source);
    }
    for(const [prefix,annotation] of [
      ['','(Number,) -> Text'],
      ['','(Number) Text'],
      ['','[]'],
      ['Pair (T, U) := {left: T, right: U}; ','Pair (Number)'],
      ['Items (T) := [T]; ','Items'],
      ['','['.repeat(33)+'Number'+']'.repeat(33)]
    ]){
      const source=prefix+'result ('+annotation+') = 1;';
      const compiled=bridge.compile(source,'js','{}',false,undefined,true,false);
      assert.equal(compiled.ok,false,annotation);
      const {code,message,line,column,endLine,endColumn}=compiled.diagnostic;
      const tokens=tokensOf(source);
      const begin=tokensOf(prefix).length-1+2;
      const end=begin+tokensOf(annotation).length-1;
      const slice=tokens.slice(begin,end);
      // The bootstrap fixture Pair is an alias, not a nominal type.
      const currentAliases=[...aliases,{name:'Pair',arity:2,body:cc([pair('left',cv(-1)),pair('right',cv(-2))])}];
      assert.deepEqual(read({tokens:slice,fallback:slice[0],types,aliases:currentAliases},0,'typeExpression'),{tag:'Err',value:{code,message,locations:[{line,column,endLine,endColumn}]}},annotation);
    }
    for(const source of [
      'result ([[Number]]) = [[1]];',
      'result ((Number) -> (Text) -> Boolean) = {n | {s | true}};',
      'Items (T) := [T]; result (Items (Number)) = [1];'
    ]){
      const compiled=bridge.compile(source,'js','{}',false,undefined,true,false);
      assert.equal(compiled.ok,true,compiled.message);
    }
  }
  // C4/C6.8c2: record fields share the recursive core type parser.
  {
    const optionalRecord=(required,optional)=>({tag:'CtOptionalRecord',value:{required,optional}});
    const types=[{name:'T',type:cv(-1)}];
    const aliases=[{name:'Items',arity:1,body:cl(cv(-1))}];
    const parseRecord=(source,start=0)=>{
      const tokens=tokensOf(source).slice(0,-1);
      return read({tokens,fallback:tokens[start]??tokensOf('result')[0],types,aliases},start,'typeExpression');
    };
    for(const [source,expected] of [
      ['{}',cc([])],
      ['{value: Text}',cc([pair('value',ct)])],
      ['{name: Text, enabled: Boolean}',cc([pair('name',ct),pair('enabled',cb)])],
      ['{long field: Number, where: Text}',cc([pair('long field',cn),pair('where',ct)])],
      ['{"two words": Number, "x-y": Text}',cc([pair('two words',cn),pair('x-y',ct)])],
      ['{"": Text}',cc([pair('',ct)])],
      ['{enabled?: Boolean}',optionalRecord([],[pair('enabled',cb)])],
      ['{flag?: Boolean, value: Text, count?: Number}',optionalRecord([pair('value',ct)],[pair('flag',cb),pair('count',cn)])],
      ['{"optional field"?: [Text]}',optionalRecord([],[pair('optional field',cl(ct))])],
      ['{item: {name: Text, enabled?: Boolean}}',cc([pair('item',optionalRecord([pair('name',ct)],[pair('enabled',cb)]))])],
      ['[{value: T}]',cl(cc([pair('value',cv(-1))]))],
      ['({value: Number}) -> {items: Items (Text)}',cf([cc([pair('value',cn)])],cc([pair('items',cl(ct))]))],
      ['{callback: (Number) -> {value: Text}}',cc([pair('callback',cf([cn],cc([pair('value',ct)])))])],
      ['{x: '.repeat(32)+'Text'+'}'.repeat(32),Array.from({length:32}).reduce(x=>cc([pair('x',x)]),ct)]
    ]){
      assert.deepEqual(parseRecord(source),{tag:'Ok',value:{type:expected,next:tokensOf(source).length-1}},source);
    }
    assert.deepEqual(parseRecord('prefix : {value: Text} where _',2),{tag:'Ok',value:{type:cc([pair('value',ct)]),next:7}});
    for(const [source,message,index] of [
      ['{','Expected record type field',0],
      ['{42: Number}','Expected record type field',1],
      ['{x Number}','Expected : in type annotation',3],
      ['{x?:}','Expected a type annotation',4],
      ['{x: Text,}','Expected record type field',5],
      ['{x: Text','Expected , in type annotation',0],
      ['{x: [Number] y: Text}','Expected , in type annotation',6],
      ['{x: Number, x?: Text}','Duplicate type field x',5],
      ['{x?: Number, "x": Text}','Duplicate type field x',6],
      ['{x?: Number, x?: Text}','Duplicate type field x',6],
      ['{long field: Number, "long field": Text}','Duplicate type field long field',6],
      ['{x: '.repeat(33)+'Text'+'}'.repeat(33),'Type annotation nesting exceeds 32',99]
    ]){
      const tokens=tokensOf(source).slice(0,-1);
      const {line,column,endLine,endColumn}=tokens[index];
      assert.deepEqual(parseRecord(source),{tag:'Err',value:{code:'source_error',message,locations:[{line,column,endLine,endColumn}]}},source);
    }
    for(const annotation of [
      '{42: Number}', '{x Number}', '{x?:}', '{x: Text,}',
      '{x: [Number] y: Text}', '{x: Number, x?: Text}',
      '{x?: Number, "x": Text}', '{x?: Number, x?: Text}',
      '{long field: Number, "long field": Text}',
      '{x: '.repeat(33)+'Text'+'}'.repeat(33)
    ]){
      const source='result ('+annotation+') = 1;';
      const compiled=bridge.compile(source,'js','{}',false,undefined,true,false);
      assert.equal(compiled.ok,false,annotation);
      const {code,message,line,column,endLine,endColumn}=compiled.diagnostic;
      const slice=tokensOf(source).slice(2,-5);
      assert.deepEqual(read({tokens:slice,fallback:slice[0],types,aliases},0,'typeExpression'),{tag:'Err',value:{code,message,locations:[{line,column,endLine,endColumn}]}},annotation);
    }
    for(const source of [
      'result ({name: Text, enabled: Boolean}) = {name: "Mira", enabled: true};',
      'result ({name: Text, enabled?: Boolean}) = {name: "Mira"};',
      'Items (T) := [T]; result ({items: Items (Number)}) = {items: [1]};'
    ]){
      const compiled=bridge.compile(source,'js','{}',false,undefined,true,false);
      assert.equal(compiled.ok,true,compiled.message);
    }
  }
  // C4/C6.8d1: finite/tagged interval algebra; no host infinities.
  {
    const bottom={tag:'BelowAll'}, top={tag:'AboveAll'}, f=value=>({tag:'FiniteBound',value});
    const interval=(low,high,lowClosed=true,highClosed=true)=>({low,high,lowClosed,highClosed});
    const finite=(lo,hi,lc=true,hc=true)=>interval(f(lo),f(hi),lc,hc);
    const any=interval(bottom,top,false,false);
    const integers=finite(-9007199254740991,9007199254740991);
    const cardinality=finite(0,4294967295);
    assert.deepEqual(read(null,0,'intervalDomains'),{any,integers,cardinality});
    for(const [op,expected] of [
      ['>',interval(f(2),top,false,false)],
      ['>=',interval(f(2),top,true,false)],
      ['<',interval(bottom,f(2),false,false)],
      ['<=',interval(bottom,f(2),false,true)],
      ['==',finite(2,2)]
    ]){
      assert.deepEqual(read(op,2,'intervalComparison'),{tag:'Ok',value:expected});
    }
    assert.deepEqual(read('!=',2,'intervalComparison'),{tag:'Err',value:{code:'source_error',message:'Unsupported refinement comparison !=',locations:[]}});
    for(const [left,right,intersection,empty,implies,equal,proof] of [
      [any,any,any,false,true,true,'RangeProven'],
      [finite(2,4),finite(0,10),finite(2,4),false,true,false,'RangeProven'],
      [finite(0,10),finite(2,4),finite(2,4),false,false,false,'RangeUnknown'],
      [finite(0,2),finite(2,4,false,true),finite(2,2,false,true),false,false,false,'RangeViolated'],
      [finite(0,2),finite(2,4),finite(2,2),false,false,false,'RangeUnknown'],
      [finite(2,2,false,true),any,finite(2,2,false,true),true,true,false,'RangeProven'],
      [finite(4,2),any,finite(4,2),true,true,false,'RangeProven'],
      [interval(bottom,f(0),false,false),interval(f(0),top,true,false),finite(0,0,true,false),false,false,false,'RangeViolated'],
      [finite(0,2,false,false),finite(0,2),finite(0,2,false,false),false,true,false,'RangeProven'],
      [finite(0,2),finite(0,2,false,false),finite(0,2,false,false),false,false,false,'RangeUnknown']
    ]){
      assert.deepEqual(read(left,right,'intervalFacts'),{intersection,empty,implies,equal,proof:{tag:proof}});
    }
    for(const [range,value,expected] of [
      [any,0,true],[finite(0,2),0,true],[finite(0,2,false,true),0,false],
      [finite(0,2,true,false),2,false],[finite(0,2),2,true],[finite(4,2),3,false]
    ]) assert.equal(read(range,value,'intervalContains'),expected);
    for(const [range,expected] of [
      [any,integers],[finite(0.1,3.8),finite(1,3)],
      [finite(-3.8,-0.1),finite(-3,-1)],
      [finite(0,3,false,false),finite(1,2)],
      [finite(0.1,0.9),finite(1,0)],
      [finite(2,2,false,false),finite(3,1)],
      [interval(f(0),top,true,false),finite(0,9007199254740991)],
      [finite(4294967295,4294967295),finite(4294967295,4294967295)]
    ]) assert.deepEqual(read(range,0,'integerHull'),expected);
    const integer={tag:'CtInteger'};
    const named=(name,base)=>({tag:'CtNamed',value:{name,base}});
    const refined=(base,range)=>({tag:'CtRefined',value:{base,range}});
    for(const [root,isInteger,range] of [
      [cn,false,any],[integer,true,integers],[ct,false,null],
      [co('Hidden',[]),false,null],[named('Count',integer),true,integers],
      [refined(named('Count',integer),finite(0.1,3.8)),true,finite(1,3)],
      [refined(refined(cn,finite(0,10)),finite(2,20)),false,finite(2,10)],
      [refined(refined(integer,finite(0,10)),finite(2,4,false,false)),true,finite(3,3)],
      [refined(ct,finite(0,10)),false,null]
    ]){
      assert.deepEqual(read(root,0,'numericType'),{integer:isInteger,range:range===null?{tag:'None'}:{tag:'Some',value:range}});
    }
  }
  // C4/C6.8d2: decimal lexical policy and numeric/cardinality predicates.
  {
    const bottom={tag:'BelowAll'}, top={tag:'AboveAll'}, f=value=>({tag:'FiniteBound',value});
    const interval=(low,high,lowClosed=true,highClosed=true)=>({low,high,lowClosed,highClosed});
    const finite=(lo,hi,lc=true,hc=true)=>interval(f(lo),f(hi),lc,hc);
    const above=(lo,lc=true)=>interval(f(lo),top,lc,false);
    const below=(hi,hc=true)=>interval(bottom,f(hi),false,hc);
    const refined=(base,range)=>({tag:'CtRefined',value:{base,range}});
    const listRefined=(base,length)=>({tag:'CtListRefined',value:{base,length}});
    const integer={tag:'CtInteger'};
    const small={tag:'CtNamed',value:{name:'Small',base:refined(cn,finite(0,5))}};
    const types=[{name:'Small',type:small}];
    const aliases=[];
    const context=source=>{
      const tokens=tokensOf(source).slice(0,-1);
      return {tokens,fallback:tokens[0]??tokensOf('result')[0],types,aliases};
    };
    const parseRefinement=env=>{
      const base=read(env,0,'typeExpression');
      assert.equal(base.tag,'Ok');
      assert.equal(env.tokens[base.value.next].value,'where');
      return read(env,{start:base.value.next+1,base:base.value.type},'numericRefinement');
    };
    for(const [literal,value] of [
      ['0',0],['0.0',0],['0.01',0.01],['12.375',12.375],
      ['1.234567890123456789',1.2345678901234567],
      ['9007199254740991',9007199254740991],
      ['0.'+'0'.repeat(323)+'5',5e-324]
    ]){
      assert.deepEqual(read(literal,0,'decimalMagnitude'),{tag:'DecimalValue',value},literal);
    }
    for(const malformed of ['', '01','00.1','.1','1.','1.2.3','1e2','-1','+1','0x10',' 1','1 ','١','NaN','Infinity']){
      assert.deepEqual(read(malformed,0,'decimalMagnitude'),{tag:'DecimalMalformed'},malformed);
    }
    for(const overflow of ['9007199254740992','9'.repeat(400)]){
      assert.deepEqual(read(overflow,0,'decimalMagnitude'),{tag:'DecimalOutsideRange'});
    }
    for(const [source,expected] of [
      ['Number where _ >= -2.5 AND _ < 4',refined(cn,finite(-2.5,4,true,false))],
      ['Number where _ == 0',refined(cn,finite(0,0))],
      ['Number where _ > -1',refined(cn,above(-1,false))],
      ['Number where _ <= 0.1',refined(cn,below(0.1))],
      ['Integer where _ > 0.1 AND _ < 2.9',refined(integer,finite(0.1,2.9,false,false))],
      ['Small where _ >= 3 AND _ <= 8',refined(small,finite(3,8))],
      ['[Text] where (length of: _) > 0.1 AND (length of: _) < 4.9',listRefined(cl(ct),finite(1,4))],
      ['[Number] where (length of: _) <= 2',listRefined(cl(cn),finite(0,2))],
      ['[Number] where (length of: _) >= -1',listRefined(cl(cn),finite(0,4294967295))]
    ]){
      const env=context(source);
      assert.deepEqual(parseRefinement(env),{tag:'Ok',value:{type:expected,next:env.tokens.length}},source);
    }
    // A predicate reader stops at the next token; final annotation
    // consumption and non-numeric refinements belong to the outer parser.
    const raw=context('_ >= 1 AND _ < 3 OR _ == 8');
    assert.deepEqual(read(raw,{start:0,cardinality:false},'numericPredicate'),{tag:'Ok',value:{range:finite(1,3,true,false),next:7}});
    assert.equal(read(raw,{start:99,cardinality:false},'numericPredicate').value.code,'invalid_token_stream');
    for(const [prefix,annotation] of [
      ['', 'Number where x >= 1'],
      ['', 'Number where _ != 1'],
      ['', 'Number where _ >= "bad"'],
      ['', 'Number where _ >= 01'],
      ['', 'Number where _ >= 9007199254740992'],
      ['', 'Number where _ >= 9007199254740992 AND _ < 0'],
      ['', 'Number where _ >='],
      ['', 'Number where _ > 0 AND'],
      ['', 'Number where _ > 0 AND _ <= 0'],
      ['', 'Integer where _ > 0 AND _ < 1'],
      ['', 'Integer where _ == 2.5'],
      ['', 'Boolean where _ > 0'],
      ['', 'Number where (length of: _) <= 3'],
      ['', '[Number] where (size of: _) <= 3'],
      ['', '[Number] where (length by: _) <= 3'],
      ['', '[Number] where (length of: x) <= 3'],
      ['', '[Number] where (length of: _) < 0'],
      ['', '[Number] where (length of: _) == 1.5'],
      ['', '[Number] where (length of: _) > 4294967295'],
      ['Small :: Number where _ >= 0 AND _ <= 5; ', 'Small where _ > 5']
    ]){
      const source=prefix+'result ('+annotation+') = 1;';
      const compiled=bridge.compile(source,'js','{}',false,undefined,true,false);
      assert.equal(compiled.ok,false,annotation);
      const {code,message,line,column,endLine,endColumn}=compiled.diagnostic;
      const begin=tokensOf(prefix).length-1+2;
      const end=begin+tokensOf(annotation).length-1;
      const tokens=tokensOf(source).slice(begin,end);
      assert.deepEqual(parseRefinement({tokens,fallback:tokens[0],types,aliases}),{tag:'Err',value:{code,message,locations:[{line,column,endLine,endColumn}]}},annotation);
    }
    for(const source of [
      'result (Number where _ >= -2.5 AND _ < 4) = 1;',
      'result (Integer where _ > 0.1 AND _ < 2.9) = 1;',
      'result ([Number] where (length of: _) >= 1 AND (length of: _) <= 3) = [1,2];',
      'Small :: Number where _ >= 0 AND _ <= 5; result (Small where _ >= 3 AND _ <= 8) = 4;'
    ]){
      const compiled=bridge.compile(source,'js','{}',false,undefined,true,false);
      assert.equal(compiled.ok,true,compiled.message);
    }
  }
  // C4/C6.8e: canonical finite Text choices, shared proof protocol,
  // and parsing of the bootstrap's equality disjunction subset.
  {
    const named=(name,base)=>({tag:'CtNamed',value:{name,base}});
    const refined=(base,choices)=>({tag:'CtTextRefined',value:{base,choices}});
    const grammar={tag:'CtGrammarRefined',value:{name:'Empty',machine:{rows:[Array(128).fill(-1)],accepting:[true],nfaStates:1}}};
    const alignment=named('Alignment',refined(ct,['center','end','start']));
    const middle=named('Middle',refined(alignment,['center']));
    const types=[{name:'Alignment',type:alignment},{name:'Middle',type:middle},{name:'Grammar Text',type:named('Grammar Text',grammar)}];
    const aliases=[];
    const context=source=>{
      const tokens=tokensOf(source).slice(0,-1);
      return {tokens,fallback:tokens[0]??tokensOf('result')[0],types,aliases};
    };
    const parseChoices=env=>{
      const base=read(env,0,'typeExpression');
      assert.equal(base.tag,'Ok');
      assert.equal(env.tokens[base.value.next].value,'where');
      return read(env,{start:base.value.next+1,base:base.value.type},'textRefinement');
    };
    for(const input of [
      [],['end','center','start','center'],['1','01','0','','1'],
      ['abc','ab','a',''],['é','e','e\u0301','è'],
      ['\uE000','😀','\uFFFF','𐀀','a','\uD7FF','😀','😀x','😀a'],
      ['\n','\t','a','a\n','a\t']
    ]){
      assert.deepEqual(read(input,0,'canonicalChoices'),[...new Set(input)].sort());
    }
    for(const [left,right,intersection,union,implies,equal,proof] of [
      [[],[],[],[],true,true,'RangeProven'],
      [[],['a'],[],['a'],true,false,'RangeProven'],
      [['b','a','a'],['a','b'],['a','b'],['a','b'],true,true,'RangeProven'],
      [['a'],['a','b'],['a'],['a','b'],true,false,'RangeProven'],
      [['a','b'],['a'],['a'],['a','b'],false,false,'RangeUnknown'],
      [['a'],['b'],[],['a','b'],false,false,'RangeViolated'],
      [['01','1'],['1'],['1'],['01','1'],false,false,'RangeUnknown'],
      [['a'],[],[],['a'],false,false,'RangeViolated']
    ]){
      assert.deepEqual(read(left,right,'choiceFacts'),{intersection,union,implies,equal,proof:{tag:proof}});
    }
    for(const [root,textual,grammatical,choices] of [
      [ct,true,false,null],[cn,false,false,null],[grammar,true,true,null],
      [named('G',grammar),true,true,null],[alignment,true,false,['center','end','start']],
      [middle,true,false,['center']],
      [refined(alignment,['center','outside']),true,false,['center']],
      [refined(middle,['outside']),true,false,[]],
      [refined(ct,['b','a','b']),true,false,['a','b']],
      [co('Opaque',[]),false,false,null]
    ]){
      assert.deepEqual(read(root,0,'textType'),{text:textual,grammar:grammatical,choices:choices===null?{tag:'None'}:{tag:'Some',value:choices}});
    }
    for(const [source,expected] of [
      ['Text where _ == "end" OR _ == "center" OR _ == "end"',refined(ct,['center','end'])],
      ['Text where _ == "" OR _ == "01" OR _ == "1"',refined(ct,['','01','1'])],
      ['Text where _ == "è" OR _ == "a"',refined(ct,['a','è'])],
      ['Alignment where _ == "center" OR _ == "outside"',refined(alignment,['center','outside'])],
      ['Middle where _ == "center"',refined(middle,['center'])]
    ]){
      const env=context(source);
      assert.deepEqual(parseChoices(env),{tag:'Ok',value:{type:expected,next:env.tokens.length}},source);
    }
    const raw=context('_ == "a" OR _ == "b" AND _ == "c"');
    assert.deepEqual(read(raw,0,'textPredicate'),{tag:'Ok',value:{choices:['a','b'],next:7}});
    assert.equal(read(raw,99,'textPredicate').value.code,'invalid_token_stream');
    const g=context('Grammar Text where _ == ""');
    const gResult=parseChoices(g);
    assert.equal(gResult.tag,'Err');
    assert.equal(gResult.value.message,'Composed grammar refinements are not yet supported');
    const prefix='Alignment :: Text where _ == "start" OR _ == "center" OR _ == "end"; Middle :: Alignment where _ == "center"; ';
    for(const [pre,annotation] of [
      ['', 'Text where x == "a"'],
      ['', 'Text where _ != "a"'],
      ['', 'Text where _ == 1'],
      ['', 'Text where _ =='],
      ['', 'Text where _ == "a" OR'],
      [prefix,'Middle where _ == "end"']
    ]){
      const source=pre+'result ('+annotation+') = "center";';
      const compiled=bridge.compile(source,'js','{}',false,undefined,true,false);
      assert.equal(compiled.ok,false,annotation);
      const {code,message,line,column,endLine,endColumn}=compiled.diagnostic;
      const begin=tokensOf(pre).length-1+2;
      const end=begin+tokensOf(annotation).length-1;
      const tokens=tokensOf(source).slice(begin,end);
      assert.deepEqual(parseChoices({tokens,fallback:tokens[0],types,aliases}),{tag:'Err',value:{code,message,locations:[{line,column,endLine,endColumn}]}},annotation);
    }
    for(const source of [
      'result (Text where _ == "end" OR _ == "center") = "center";',
      prefix+'result (Alignment where _ == "center" OR _ == "outside") = "center";',
      prefix+'result (Middle where _ == "center") = "center";'
    ]){
      const compiled=bridge.compile(source,'js','{}',false,undefined,true,false);
      assert.equal(compiled.ok,true,compiled.message);
    }
  }
  // C4/C6.8f1: a grammar annotation resolves against an explicitly
  // available preceding constant environment, not a global registry.
  {
    const grammarDefinition='digit = character in: "0123456789"; digits = one or more of: digit; digit pair = exactly: 2, of: digit;';
    const grammarPrefix=bridge.grammarSource()+'\n'+grammarDefinition+' ';
    const grammarSource=grammarPrefix+'Digits :: Text where matches: _, grammar: digits; result = validate: ("123"), as: (Digits), then: {n | n}, else: {e | ""};';
    const legacy=bridge.ast(grammarSource);
    assert.equal(legacy.ok,true,legacy.message);
    const schema=JSON.parse(legacy.output).definitions.find(b=>b.name==='result').body.grammar;
    const report=bridge.grammarAnalyze(grammarDefinition,'digits','123');
    assert.equal(report.ok,true,report.message);
    const machine={...schema,nfaStates:JSON.parse(report.output).nfaStates};
    const pairSource=grammarPrefix+'Pair Digits :: Text where matches: _, grammar: digit pair; result = validate: ("12"), as: (Pair Digits), then: {n | n}, else: {e | ""};';
    const pairAst=bridge.ast(pairSource);
    assert.equal(pairAst.ok,true,pairAst.message);
    const pairReport=bridge.grammarAnalyze(grammarDefinition,'digit pair','12');
    assert.equal(pairReport.ok,true,pairReport.message);
    const pairMachine={...JSON.parse(pairAst.output).definitions.find(b=>b.name==='result').body.grammar,nfaStates:JSON.parse(pairReport.output).nfaStates};
    // C4/C6.8f2: real DFAs from the Haxe bootstrap, differential traces
    // and structural equality (not language equivalence).
    for(const [name,dfa] of [['digits',machine],['digit pair',pairMachine]]){
      assert.equal(read(dfa,0,'grammarValid'),true);
      for(const input of ['', '0','12','123','12a','a12','é','😀','1😀2','\n','\u0000']){
        const legacyTrace=bridge.grammarAnalyze(grammarDefinition,name,input);
        assert.equal(legacyTrace.ok,true,legacyTrace.message);
        // Grammar Lab adds the source grammar to the machine trace.
        // Compare all four fields of GrammarMachine.trace, not the UI envelope.
        const {accepted,path,nfaStates,dfaStates}=JSON.parse(legacyTrace.output);
        const expected={accepted,path,nfaStates,dfaStates};
        assert.deepEqual(read(dfa,input,'grammarTrace'),{tag:'Ok',value:expected},name+' '+JSON.stringify(input));
        assert.equal(read(dfa,input,'grammarMatches'),expected.accepted);
      }
    }
    const rejectingRow=Array(128).fill(-1);
    const acceptEmpty={rows:[rejectingRow],accepting:[true],nfaStates:1};
    const rejectAll={...acceptEmpty,accepting:[false]};
    const asciiAll={rows:[Array(128).fill(0)],accepting:[true],nfaStates:1};
    const unreachable={rows:[rejectingRow,rejectingRow],accepting:[true,false],nfaStates:2};
    for(const [dfa,input,accepted,path] of [
      [acceptEmpty,'',true,[0]],[acceptEmpty,'a',false,[0,-1]],
      [rejectAll,'',false,[0]],[rejectAll,'abc',false,[0,-1]],
      [asciiAll,'\u0000\u007f',true,[0,0,0]],
      [asciiAll,'aéz',false,[0,0,-1]],[asciiAll,'😀x',false,[0,-1]]
    ]){
      assert.equal(read(dfa,0,'grammarValid'),true);
      assert.equal(read(dfa,input,'grammarMatches'),accepted);
      assert.deepEqual(read(dfa,input,'grammarTrace'),{tag:'Ok',value:{accepted,path,nfaStates:dfa.nfaStates,dfaStates:dfa.rows.length}});
    }
    for(const invalid of [
      {rows:[],accepting:[],nfaStates:1},
      {...acceptEmpty,accepting:[]},
      {...acceptEmpty,rows:[Array(127).fill(-1)]},
      {...acceptEmpty,rows:[Array(129).fill(-1)]},
      {...acceptEmpty,rows:[Array(128).fill(-2)]},
      {...acceptEmpty,rows:[Array(128).fill(1)]},
      {...acceptEmpty,nfaStates:0},
      {...acceptEmpty,nfaStates:257},
      {rows:Array(257).fill(rejectingRow),accepting:Array(257).fill(false),nfaStates:1}
    ]) assert.equal(read(invalid,0,'grammarValid'),false);
    for(const [left,right,expected] of [
      [machine,machine,true],[machine,{...machine,nfaStates:machine.nfaStates+1},true],
      [machine,pairMachine,false],[acceptEmpty,rejectAll,false],
      [acceptEmpty,unreachable,false],[asciiAll,acceptEmpty,false],
      [acceptEmpty,{...acceptEmpty,rows:[Array(127).fill(-1)]},false],
      [acceptEmpty,{...acceptEmpty,accepting:[]},false]
    ]) assert.equal(read(left,right,'grammarEqual'),expected);
    const grammarType={tag:'CtGrammarRefined',value:{name:'digits',machine}};
    const named=(name,base)=>({tag:'CtNamed',value:{name,base}});
    for(const [type,expected] of [
      [grammarType,{tag:'Some',value:machine}],
      [named('Nested',named('Digits',grammarType)),{tag:'Some',value:machine}],
      [ct,{tag:'None'}],[named('Text Name',ct),{tag:'None'}],
      [{tag:'CtTextRefined',value:{base:grammarType,choices:['1']}},{tag:'None'}]
    ]) assert.deepEqual(read(type,0,'grammarType'),expected);
    for(const input of ['x'.repeat(4096),'😀'.repeat(2048)]){
      assert.deepEqual(read(rejectAll,input,'grammarTrace'),{tag:'Ok',value:{accepted:false,path:[0,-1],nfaStates:1,dfaStates:1}});
    }
    for(const input of ['x'.repeat(4097),'😀'.repeat(2049)]){
      assert.deepEqual(read(rejectAll,input,'grammarTrace'),{tag:'Err',value:{code:'source_error',message:'Grammar Lab input limit (4096)',locations:[]}});
      assert.equal(read(rejectAll,input,'grammarMatches'),false);
    }
    const unavailable={tag:'None'};
    const resolverIssue={code:'source_error',message:'Constant data evaluation limit',locations:[]};
    const bindings={tag:'Some',value:[
      {name:'digits',resolution:{tag:'Ok',value:machine}},
      {name:'digit pair',resolution:{tag:'Ok',value:pairMachine}},
      {name:'broken',resolution:{tag:'Err',value:resolverIssue}}
    ]};
    const types=[{name:'Named Text',type:{tag:'CtNamed',value:{name:'Named Text',base:ct}}}];
    const aliases=[{name:'Text Alias',arity:0,body:ct}];
    const context=source=>{
      const tokens=tokensOf(source).slice(0,-1);
      return {tokens,fallback:tokens[0]??tokensOf('result')[0],types,aliases};
    };
    const parseGrammar=(env,bindings)=>{
      const base=read(env,0,'typeExpression');
      assert.equal(base.tag,'Ok');
      assert.equal(env.tokens[base.value.next].value,'where');
      return read(env,{start:base.value.next+1,base:base.value.type,bindings},'grammarRefinement');
    };
    for(const [annotation,name,expected] of [
      ['Text where matches: _, grammar: digits','digits',machine],
      ['Text where matches: _, grammar: digit   pair','digit pair',pairMachine],
      ['Text Alias where matches: _, grammar: digits','digits',machine]
    ]){
      const env=context(annotation);
      assert.deepEqual(parseGrammar(env,bindings),{tag:'Ok',value:{type:{tag:'CtGrammarRefined',value:{name,machine:expected}},next:env.tokens.length}},annotation);
    }
    assert.deepEqual(parseGrammar(context('Text where matches: _, grammar: broken'),bindings),{tag:'Err',value:resolverIssue});
    assert.deepEqual(parseGrammar(context('Text where matches: _, grammar: missing'),bindings),{tag:'Err',value:{code:'source_error',message:'Expected preceding constant missing of type Grammar',locations:[]}});
    const empty={tag:'Some',value:[]};
    assert.equal(parseGrammar(context('Text where matches: _, grammar: digits'),empty).value.message,'Expected preceding constant digits of type Grammar');
    assert.equal(parseGrammar(context('Number where matches: _, grammar: broken'),unavailable).value.message,'Grammar refinement requires a flat nominal declaration');
    assert.equal(parseGrammar(context('Named Text where matches: _, grammar: digits'),bindings).value.message,'Grammar refinement currently requires Text as its direct base');
    assert.equal(read(context('Text'),{start:99,base:ct,bindings},'grammarRefinement').value.code,'invalid_token_stream');
    for(const annotation of [
      'Number where matches: _, grammar: digits',
      'Text where matches _, grammar: digits',
      'Text where matches: x, grammar: digits',
      'Text where matches: _ grammar: digits',
      'Text where matches: _, pattern: digits',
      'Text where matches: _, grammar digits',
      'Text where matches: _, grammar:',
      'Text where matches: _, grammar: 42',
      'Text where matches: _, grammar: digits + 1'
    ]){
      const source=grammarPrefix+'Bad :: '+annotation+'; result = 1;';
      const compiled=bridge.compile(source,'js','{}',false,undefined,true,false);
      assert.equal(compiled.ok,false,annotation);
      const {code,message,line,column,endLine,endColumn}=compiled.diagnostic;
      const begin=tokensOf(grammarPrefix).length-1+2;
      const end=begin+tokensOf(annotation).length-1;
      const tokens=tokensOf(source).slice(begin,end);
      assert.deepEqual(parseGrammar({tokens,fallback:tokens[0],types,aliases},bindings),{tag:'Err',value:{code,message,locations:[{line,column,endLine,endColumn}]}},annotation);
    }
    {
      const annotation='Text where matches: _, grammar: digits';
      const source='result ('+annotation+') = "123";';
      const compiled=bridge.compile(source,'js','{}',false,undefined,true,false);
      assert.equal(compiled.ok,false);
      const {code,message,line,column,endLine,endColumn}=compiled.diagnostic;
      const tokens=tokensOf(source).slice(2,2+tokensOf(annotation).length-1);
      assert.deepEqual(parseGrammar({tokens,fallback:tokens[0],types,aliases},unavailable),{tag:'Err',value:{code,message,locations:[{line,column,endLine,endColumn}]}});
    }
  }
  // C4/C6.8f6d: actual grammar resolver, from checked prefix to annotation.
  {
    const ok=value=>({tag:'Ok',value});
    const some=value=>({tag:'Some',value});
    const none={tag:'None'};
    const error=(message,locations=[])=>({tag:'Err',value:{code:'source_error',message,locations}});
    const sourcePrefix=source=>{
      const parsed=bridge.parseBodies(source);
      assert.deepEqual(plain(parsed.errors),[]);
      const checked=bridge.check(source);
      assert.equal(checked.ok,true,checked.message);
      return {
        declarations:plain(parsed.projection.bodies).map(d=>({name:d.name,kind:d.kind,parameters:d.parameters,body:d.body,scalar:none,origin:[d.origin]})),
        types:JSON.parse(checked.output).map(d=>({name:d.name,type:d.type}))
      };
    };
    const env=source=>{
      const tokens=tokensOf(source).slice(0,-1);
      return {tokens,fallback:tokens[0],types:[],aliases:[]};
    };
    const annotation=(source,prefix,base={tag:'CtText'})=>{
      const context=env(source);
      return read(context,{start:0,base,prefix},'resolvedGrammarRefinement');
    };
    const definitions='digit = character in: "0123456789"; digits = one or more of: digit; digit pair = exactly: 2, of: digit; text value = "123";';
    const source=bridge.grammarSource()+'\n'+definitions;
    const prefix=sourcePrefix(source);
    for(const [name,typeName,input] of [['digits','Digits','123'],['digit pair','Pair Digits','12']]){
      const legacy=bridge.ast(source+' '+typeName+' :: Text where matches: _, grammar: '+name+'; result = validate: ("'+input+'"), as: ('+typeName+'), then: {n | n}, else: {e | ""};');
      assert.equal(legacy.ok,true,legacy.message);
      const table=JSON.parse(legacy.output).definitions.find(b=>b.name==='result').body.grammar;
      const trace=bridge.grammarAnalyze(definitions,name,input);
      assert.equal(trace.ok,true,trace.message);
      const machine={...table,nfaStates:JSON.parse(trace.output).nfaStates};
      assert.deepEqual(read(prefix,name,'resolveGrammar'),ok(machine));
      const text='matches: _, grammar: '+name;
      assert.deepEqual(annotation(text,some(ok(prefix))),ok({type:{tag:'CtGrammarRefined',value:{name,machine}},next:env(text).tokens.length}));
      assert.equal(read(machine,input,'grammarMatches'),true);
    }
    for(const name of ['missing','text value','one:']){
      assert.deepEqual(read(prefix,name,'resolveGrammar'),error('Expected preceding constant '+name+' of type Grammar'));
    }
    const withoutType={...prefix,types:prefix.types.filter(d=>d.name!=='digits')};
    assert.deepEqual(read(withoutType,'digits','resolveGrammar'),error('Expected preceding constant digits of type Grammar'));
    const empty={declarations:[],types:[]};
    assert.deepEqual(annotation('matches: _, grammar: digits',some(ok(empty))),error('Expected preceding constant digits of type Grammar'));
    const failure=error('Synthetic upstream type-check error',[{line:2,column:3,endLine:2,endColumn:8}]);
    assert.deepEqual(annotation('matches: _, grammar: digits',some(failure)),failure);
    assert.equal(annotation('matches: _, grammar: digits',none).value.message,'Grammar refinement requires a flat nominal declaration');
    assert.equal(annotation('matches: _, grammar: digits',some(failure),{tag:'CtNumber'}).value.message,'Grammar refinement currently requires Text as its direct base');
    assert.notEqual(annotation('matches _, grammar: digits',some(failure)).value.message,failure.value.message);
    const origin=[{line:2,column:1,endLine:2,endColumn:7}];
    const native={name:'host',kind:'Extern',parameters:[],body:{tag:'AstText',value:''},scalar:none,origin};
    const stmt={...native,kind:'ExpressionStatement'};
    const modular={...native,kind:'Module'};
    assert.deepEqual(read({...prefix,declarations:[...prefix.declarations,native]},'missing','resolveGrammar'),error('Native extern cannot participate in constant grammar evaluation',origin));
    for(const invalid of [stmt,modular]){
      assert.deepEqual(read({...prefix,declarations:[...prefix.declarations,invalid]},'digits','resolveGrammar'),error('Grammar refinement requires preceding flat declarations'));
    }
    for(const [definition,message] of [
      ['example = one: "é";','Grammar 0.104 supports ASCII literals and character sets'],
      ['example = exactly: 65, of: (one: "x");','Grammar repetition bound must be an integer from 0 to 64'],
      ['example = between: 2, and: 1, of: (one: "x");','Invalid grammar repetition bounds'],
      ['example = one: "'+'a'.repeat(255)+'";','Grammar NFA state limit (256)']
    ]){
      const checkedPrefix=sourcePrefix(bridge.grammarSource()+'\n'+definition);
      const legacy=bridge.grammarAnalyze(definition,'example','');
      assert.equal(legacy.ok,false);
      assert.ok(legacy.message.includes(message),legacy.message);
      assert.deepEqual(read(checkedPrefix,'example','resolveGrammar'),error(message));
      assert.deepEqual(annotation('matches: _, grammar: example',some(ok(checkedPrefix))),error(message));
    }
    const recursive={declarations:[{name:'loop',kind:'Value',parameters:[],body:{tag:'AstName',value:'loop'},scalar:none,origin:[]}],types:[{name:'loop',type:'Grammar'}]};
    assert.deepEqual(read(recursive,'loop','resolveGrammar'),error('Constant data evaluation limit'));
  }
  // C4/C6.8g: full annotation parsing, including nominal projections.
  {
    const ok=value=>({tag:'Ok',value});
    const none={tag:'None'};
    const some=value=>({tag:'Some',value});
    const named=(name,base)=>({tag:'CtNamed',value:{name,base}});
    const structural=(name,fields)=>({tag:'CtStructural',value:{name,fields}});
    // The supplied nominal environment uses the bootstrap's canonical field order.
    const shape=[pair('count',cn),pair('name',ct)];
    const types=[
      {name:'Person',type:named('Person',cc(shape))},
      {name:'Employee',type:named('Employee',named('Person',cc(shape)))},
      {name:'Scalar',type:named('Scalar',cn)},
      {name:'Optional Shape',type:named('Optional Shape',{tag:'CtOptionalRecord',value:{required:[],optional:[pair('x',ct)]}})},
      {name:'Open Shape',type:named('Open Shape',{tag:'CtOpenRecord',value:{fields:shape,tail:cv(1)}})}
    ];
    const aliases=[{name:'Person Alias',arity:0,body:types[0].type},{name:'Items',arity:1,body:cl(cv(-1))}];
    const env=source=>{
      const tokens=tokensOf(source).slice(0,-1);
      return {tokens,fallback:tokens[0]??tokensOf('result')[0],types,aliases};
    };
    const parse=(source,allowProjection=true,prefix=none)=>read(env(source),{allowProjection,prefix},'typeAnnotation');
    for(const [annotation,expected] of [
      ['Number',cn],['[Text]',cl(ct)],['(Number, Text) -> Boolean',cf([cn,ct],cb)],
      ['Items (Text)',cl(ct)],['{count: Number, name: Text}',cc(shape)],
      ['Person',types[0].type],['~ Person',structural('Person',shape)],
      ['~ Employee',structural('Employee',shape)],['~ Person Alias',structural('Person',shape)]
    ]) assert.deepEqual(parse(annotation),ok(expected),annotation);
    for(const [annotation,member,base] of [
      ['Number where _ >= 0 AND _ < 100','numericRefinement',cn],
      ['Integer where _ >= 1 AND _ <= 3','numericRefinement',{tag:'CtInteger'}],
      ['[Text] where (length of: _) >= 1 AND (length of: _) <= 3','numericRefinement',cl(ct)],
      ['Text where _ == "left" OR _ == "right"','textRefinement',ct]
    ]){
      const context=env(annotation);
      const core=read(context,0,'typeExpression');
      assert.equal(core.tag,'Ok');
      const separate=read(context,{start:core.value.next+1,base},member);
      assert.equal(separate.tag,'Ok',annotation);
      assert.deepEqual(parse(annotation),ok(separate.value.type),annotation);
    }
    const error=(message,token)=>({tag:'Err',value:{code:'source_error',message,locations:[{line:token.line,column:token.column,endLine:token.endLine,endColumn:token.endColumn}]}});
    for(const [annotation,allow,message,index] of [
      ['~ Person',false,'Structural projection is an annotation, not a nominal base',1],
      ['~ Person where _ == "x"',true,'Refinement cannot refine a structural projection',2],
      ['~ Scalar',true,'Structural projection requires a named record type',0],
      ['~ Optional Shape',true,'Structural projection requires a named record type',0],
      ['~ Open Shape',true,'Structural projection requires a named record type',0],
      ['~ {name: Text}',true,'Structural projection requires a named record type',0],
      ['~ Person (Text)',true,'Unexpected token in type annotation',2],
      ['Number (Text)',true,'Unexpected token in type annotation',1],
      ['Boolean where _ == 1',true,'Refinement requires a Number or Text representation',2],
      ['Text where (length of: _) >= 1',true,'Cardinality refinement currently requires a direct list base',2],
      ['Text where matches: _, grammar: digits',true,'Grammar refinement requires a flat nominal declaration',2]
    ]){
      const context=env(annotation);
      assert.deepEqual(parse(annotation,allow),error(message,context.tokens[index]??context.fallback),annotation);
    }
    // Differential diagnostics from the actual bootstrap, using its token positions.
    for(const [annotation,prefixSource] of [
      ['Number (Text)',''],['~ Number',''],['~ Person where _ == "x"','Person :: {name: Text}; '],
      ['Boolean where _ == 1',''],['Text where (length of: _) >= 1',''],
      ['Text where matches: _, grammar: digits',''],
      ['Number where _ > 2 AND _ < 1',''],['Text where _ == 1','']
    ]){
      const source=prefixSource+'result ('+annotation+') = 1;';
      const compiled=bridge.compile(source,'js','{}',false,undefined,true,false);
      assert.equal(compiled.ok,false,annotation);
      const {code,message,line,column,endLine,endColumn}=compiled.diagnostic;
      const begin=tokensOf(prefixSource).length-1+2;
      const slice=tokensOf(source).slice(begin,begin+tokensOf(annotation).length-1);
      const actual=read({tokens:slice,fallback:slice[0],types,aliases},{allowProjection:true,prefix:none},'typeAnnotation');
      assert.deepEqual(actual,{tag:'Err',value:{code,message,locations:[{line,column,endLine,endColumn}]}},annotation);
    }
    // Successful projections/refinements compare to the real parser's
    // declaration annotation projection (no second implementation in JS).
    for(const [prefixSource,annotation,body] of [
      ['','(Number) -> Text','{n | "x"}'],
      ['','[Text] where (length of: _) >= 1','["x"]'],
      ['','Number where _ >= 0 AND _ < 100','1'],
      ['','Text where _ == "left" OR _ == "right"','"left"'],
      ['Person :: {name: Text, count: Number}; ','~ Person','{name: "x", count: 1}']
    ]){
      const source=prefixSource+'result ('+annotation+') = '+body+';';
      const projected=bridge.parseBodies(source);
      assert.deepEqual(plain(projected.errors),[],annotation);
      const unit=plain(projected.projection);
      const index=unit.bodies.findIndex(d=>d.name==='result');
      const declaration=unit.declarationAnnotations.find(d=>d.bodyIndex===index);
      assert.deepEqual(parse(annotation),ok(declaration.resultType[0]),annotation);
    }
    // Complete annotation uses the actual constant-program resolver.
    const source=bridge.grammarSource()+'\n'+'digit = character in: "0123456789"; digits = one or more of: digit;';
    const parsed=bridge.parseBodies(source);
    assert.deepEqual(plain(parsed.errors),[]);
    const checked=bridge.check(source);
    assert.equal(checked.ok,true,checked.message);
    const prefix={declarations:plain(parsed.projection.bodies).map(d=>({name:d.name,kind:d.kind,parameters:d.parameters,body:d.body,scalar:none,origin:[d.origin]})),types:JSON.parse(checked.output).map(d=>({name:d.name,type:d.type}))};
    const resolved=read(prefix,'digits','resolveGrammar');
    assert.equal(resolved.tag,'Ok');
    assert.deepEqual(parse('Text where matches: _, grammar: digits',false,some(ok(prefix))),ok({tag:'CtGrammarRefined',value:{name:'digits',machine:resolved.value}}));
  }
  // C4/C6.8f3: bounded Thompson construction from a typed grammar tree.
  {
    const literal=value=>({tag:'GmLiteral',value});
    const chars=value=>({tag:'GmCharacterSet',value});
    const sequence=value=>({tag:'GmSequence',value});
    const choice=value=>({tag:'GmChoice',value});
    const repeat=(pattern,min,max,unbounded=false)=>({tag:'GmRepeat',value:{pattern,min,max,unbounded}});
    const ep=(from,to)=>({from,to});
    const edge=(from,to,codes)=>({from,to,codes});
    const nfa=(count,epsilon,edges)=>({tag:'Ok',value:{graph:{count,epsilon,edges},start:0,end:1}});
    for(const [grammar,expected] of [
      [literal(''),nfa(2,[ep(0,1)],[])],
      [literal('ab'),nfa(4,[ep(3,1)],[edge(0,2,[97]),edge(2,3,[98])])],
      [literal('\u0000\u007f'),nfa(4,[ep(3,1)],[edge(0,2,[0]),edge(2,3,[127])])],
      [chars(''),nfa(2,[],[])],
      [chars('baab'),nfa(2,[],[edge(0,1,[98,97,97,98])])],
      [sequence([]),nfa(2,[ep(0,1)],[])],
      [choice([]),nfa(2,[],[])],
      [sequence([literal('a'),chars('bc')]),nfa(7,[ep(4,3),ep(0,2),ep(3,5),ep(6,1)],[edge(2,4,[97]),edge(5,6,[98,99])])],
      [choice([literal('a'),chars('bc')]),nfa(7,[ep(4,3),ep(0,2),ep(3,1),ep(0,5),ep(6,1)],[edge(2,4,[97]),edge(5,6,[98,99])])],
      [repeat(chars('x'),0,0),nfa(2,[ep(0,1)],[])],
      [repeat(chars('x'),1,2),nfa(6,[ep(0,2),ep(3,1),ep(3,4),ep(5,1)],[edge(2,3,[120]),edge(4,5,[120])])],
      [repeat(chars('x'),1,0,true),nfa(6,[ep(0,2),ep(3,1),ep(3,4),ep(5,3)],[edge(2,3,[120]),edge(4,5,[120])])],
      [repeat(literal(''),0,0,true),nfa(4,[ep(0,1),ep(2,3),ep(0,2),ep(3,0)],[])]
    ]){
      assert.deepEqual(read(grammar,0,'grammarNfa'),expected);
    }
    const error=message=>({tag:'Err',value:{code:'source_error',message,locations:[]}});
    const badCount='Grammar repetition bound must be an integer from 0 to 64';
    const nonAscii='Grammar 0.104 supports ASCII literals and character sets';
    for(const [grammar,message] of [
      [literal('é'),nonAscii],[chars('😀'),nonAscii],
      [repeat(literal('x'),-1,2),badCount],
      [repeat(literal('x'),1.5,2),badCount],
      [repeat(literal('x'),0,65),badCount],
      [repeat(literal('x'),2,1),'Invalid grammar repetition bounds'],
      [repeat(literal('x'),0,1,true),'Invalid grammar repetition bounds'],
      [literal('x'.repeat(255)),'Grammar NFA state limit (256)'],
      [sequence(Array(128).fill(chars('x'))),'Grammar NFA state limit (256)'],
      [Array.from({length:65}).reduce(g=>sequence([g]),literal('')),'Grammar nesting limit']
    ]) assert.deepEqual(read(grammar,0,'grammarNfa'),error(message));
    const boundary=read(literal('x'.repeat(254)),0,'grammarNfa');
    assert.equal(boundary.tag,'Ok');
    assert.equal(boundary.value.graph.count,256);
    const depth=read(Array.from({length:64}).reduce(g=>sequence([g]),literal('')),0,'grammarNfa');
    assert.equal(depth.tag,'Ok');
    assert.equal(depth.value.graph.count,130);
    // Compare state counts with real Haxe Grammar Lab output, including
    // mixed grammar trees and epsilon cycles, not a second JS compiler.
    const projectGrammar=g=>{
      switch(g.tag){
        case 'Literal': return literal(g.value);
        case 'Character Set': return chars(g.value);
        case 'Sequence': return sequence(g.value.map(projectGrammar));
        case 'Choice': return choice(g.value.map(projectGrammar));
        case 'Repeat': return repeat(projectGrammar(g.value.pattern),g.value.min,g.value.max,g.value.unbounded);
        default: throw new Error('Unsupported grammar projection: '+g.tag);
      }
    };
    for(const expression of [
      'one: ""','one: "abc"','character in: "baab"',
      'all of: []','one of: []',
      'all of: [(one: "a"), (character in: "bc")]',
      'one of: [(one: "a"), (one: "bb")]',
      'exactly: 0, of: (one: "x")',
      'between: 1, and: 3, of: (character in: "ab")',
      'zero or more of: (one: "")',
      'one or more of: (one of: [(one: "a"), (one: "bc")])'
    ]){
      const report=bridge.grammarAnalyze('example = '+expression+';','example','');
      assert.equal(report.ok,true,report.message);
      const expected=JSON.parse(report.output);
      const actual=read(projectGrammar(expected.grammar),0,'grammarNfa');
      assert.equal(actual.tag,'Ok',expression);
      const {graph,start,end}=actual.value;
      assert.equal(graph.count,expected.nfaStates,expression);
      assert.equal(start,0);
      assert.equal(end,1);
      assert.ok([...graph.epsilon,...graph.edges].every(e=>e.from>=0&&e.from<graph.count&&e.to>=0&&e.to<graph.count));
      assert.ok(graph.edges.every(e=>e.codes.length>0&&e.codes.every(c=>Number.isInteger(c)&&c>=0&&c<128)));
    }
  }
  // C4/C6.8f4: epsilon closure and labeled move on the canonical NFA.
  {
    const ep=(from,to)=>({from,to});
    const edge=(from,to,codes)=>({from,to,codes});
    const graph=(count,epsilon=[],edges=[])=>({count,epsilon,edges});
    const cycle=graph(7,[ep(4,2),ep(2,1),ep(1,4),ep(0,4),ep(4,4),ep(6,5),ep(5,6),ep(0,4)],[edge(1,6,[97]),edge(4,3,[97,98,97]),edge(4,6,[97]),edge(2,1,[0,127])]);
    const reverse=graph(256,Array.from({length:255},(_,i)=>ep(254-i,255-i)));
    const chain=Array.from({length:256},(_,i)=>i);
    for(const [g,seeds,expected] of [
      [graph(2),[],[]],[graph(2),[1,0,1],[0,1]],
      [cycle,[],[]],[cycle,[0],[0,1,2,4]],[cycle,[4],[1,2,4]],
      [cycle,[6,0,6],[0,1,2,4,5,6]],[cycle,[3],[3]],
      [reverse,[0],chain],[reverse,[255],[255]],
      [graph(3,[ep(1,2),ep(0,1)]),[0],[0,1,2]]
    ]){
      const closed=read(g,seeds,'epsilonClosure');
      assert.deepEqual(closed,expected);
      assert.deepEqual(read(g,closed,'epsilonClosure'),expected);
    }
    for(const [states,code,expected] of [
      [[],97,[]],[[0],97,[]],[[4,1,4],97,[3,6]],
      [[4],98,[3]],[[2],0,[1]],[[2],127,[1]],[[1,4],99,[]]
    ]) assert.deepEqual(read(cycle,{states,code},'nfaMove'),expected);
    // C4/C6.8f5: compare the full Mira determinizer to real bootstrap tables.
    // No subset construction algorithm remains in this JS harness.
    const literal=value=>({tag:'GmLiteral',value});
    const chars=value=>({tag:'GmCharacterSet',value});
    const sequence=value=>({tag:'GmSequence',value});
    const choice=value=>({tag:'GmChoice',value});
    const repeat=(pattern,min,max,unbounded=false)=>({tag:'GmRepeat',value:{pattern,min,max,unbounded}});
    for(const [pattern,expression] of [
      [literal(''),'one: ""'],
      [literal('ab'),'one: "ab"'],
      [choice([literal('a'),chars('bc')]),'one of: [(one: "a"), (character in: "bc")]'],
      [sequence([repeat(literal(''),0,0,true),chars('x')]),'all of: [(zero or more of: (one: "")), (character in: "x")]'],
      [repeat(chars('ab'),1,3),'between: 1, and: 3, of: (character in: "ab")'],
      [repeat(choice([literal(''),literal('ab')]),0,0,true),'zero or more of: (one of: [(one: ""), (one: "ab")])']
    ]){
      const source='example = '+expression+';';
      const report=bridge.grammarAnalyze(source,'example','');
      assert.equal(report.ok,true,report.message);
      const nfa=read(pattern,0,'grammarNfa');
      assert.equal(nfa.tag,'Ok');
      const {graph:g,start,end}=nfa.value;
      const ast=bridge.ast(bridge.grammarSource()+'\n'+source+' Example Text :: Text where matches: _, grammar: example; result = validate: (""), as: (Example Text), then: {n | n}, else: {e | ""};');
      assert.equal(ast.ok,true,ast.message);
      const expected=JSON.parse(ast.output).definitions.find(b=>b.name==='result').body.grammar;
      const expectedMachine={...expected,nfaStates:JSON.parse(report.output).nfaStates};
      const actual=read(nfa.value,0,'grammarDfa');
      assert.deepEqual(actual,{tag:'Ok',value:expectedMachine},expression);
      assert.deepEqual(read(pattern,0,'compileGrammar'),actual,expression);
      assert.equal(read(actual.value,0,'grammarValid'),true);
      for(const input of ['', 'a','ab','abc','x','aaa','abab','é']){
        const legacy=bridge.grammarAnalyze(source,'example',input);
        assert.equal(legacy.ok,true,legacy.message);
        const {accepted,path,nfaStates,dfaStates}=JSON.parse(legacy.output);
        assert.deepEqual(read(actual.value,input,'grammarTrace'),{tag:'Ok',value:{accepted,path,nfaStates,dfaStates}},expression+' '+JSON.stringify(input));
      }

    }
  }
  // Boundary fixtures for the complete DFA compiler.
  {
    const error=message=>({tag:'Err',value:{code:'source_error',message,locations:[]}});
    const literal=value=>({tag:'GmLiteral',value});
    const chars=value=>({tag:'GmCharacterSet',value});
    const sequence=value=>({tag:'GmSequence',value});
    const choice=value=>({tag:'GmChoice',value});
    const repeat=(pattern,min,max,unbounded=false)=>({tag:'GmRepeat',value:{pattern,min,max,unbounded}});
    const ep=(from,to)=>({from,to});
    const edge=(from,to,codes)=>({from,to,codes});
    const row=(entries=[])=>{
      const result=Array(128).fill(-1);
      for(const [code,id] of entries)result[code]=id;
      return result;
    };
    for(const [grammar,expected] of [
      [literal(''),{rows:[row()],accepting:[true],nfaStates:2}],
      [chars(''),{rows:[row()],accepting:[false],nfaStates:2}],
      [sequence([]),{rows:[row()],accepting:[true],nfaStates:2}],
      [choice([]),{rows:[row()],accepting:[false],nfaStates:2}],
      [literal('ab'),{rows:[row([[97,1]]),row([[98,2]]),row()],accepting:[false,false,true],nfaStates:4}],
      [chars('\u007f\u0000'),{rows:[row([[0,1],[127,1]]),row()],accepting:[false,true],nfaStates:2}],
      [repeat(literal(''),0,0,true),{rows:[row()],accepting:[true],nfaStates:4}]
    ]) assert.deepEqual(read(grammar,0,'compileGrammar'),{tag:'Ok',value:expected});
    assert.deepEqual(read(literal('é'),0,'compileGrammar'),error('Grammar 0.104 supports ASCII literals and character sets'));
    assert.deepEqual(read(literal('a'.repeat(255)),0,'compileGrammar'),error('Grammar NFA state limit (256)'));
    // A chain with exactly 256 subsets, including the accepting state.
    const chain={graph:{count:256,epsilon:[],edges:Array.from({length:255},(_,i)=>edge(i,i+1,[97]))},start:0,end:255};
    const boundary=read(chain,0,'grammarDfa');
    assert.deepEqual(boundary,{tag:'Ok',value:{rows:Array.from({length:256},(_,i)=>i===255?row():row([[97,i+1]])),accepting:Array.from({length:256},(_,i)=>i===255),nfaStates:256}});
    assert.equal(read(boundary.value,0,'grammarValid'),true);
    // Ninth symbol from the end is 'a': 512 possible subsets in the
    // unbounded construction, so the 257th discovery must fail.
    const explosive={graph:{count:10,epsilon:[],edges:[edge(0,0,[97,98]),edge(0,1,[97]),...Array.from({length:8},(_,i)=>edge(i+1,i+2,[97,98]))]},start:0,end:9};
    assert.deepEqual(read(explosive,0,'grammarDfa'),error('Grammar DFA state limit (256)'));
    const grammar=sequence([repeat(chars('ab'),0,0,true),literal('a'),repeat(chars('ab'),8,8)]);
    const expected=bridge.grammarAnalyze('example = all of: [(zero or more of: (character in: "ab")), (one: "a"), (exactly: 8, of: (character in: "ab"))];','example','');
    assert.equal(expected.ok,false);
    assert.ok(expected.message.includes('Grammar DFA state limit (256)'),expected.message);
    assert.deepEqual(read(grammar,0,'compileGrammar'),error('Grammar DFA state limit (256)'));
  }
  // C4/C6.8f6a: a bounded closed constant AST evaluator.
  {
    const ast=(tag,value)=>({tag,value});
    const number=value=>ast('AstNumeric',value);
    const txt=value=>ast('AstText',value);
    const bool=value=>ast('AstBoolean',value);
    const list=value=>ast('AstSequence',value);
    const record=value=>ast('AstRecord',value);
    const field=(key,value)=>({key,value});
    const val=(tag,value)=>({tag,value});
    const num=value=>val('CvNumber',value);
    const textValue=value=>val('CvText',value);
    const boolean=value=>val('CvBoolean',value);
    const values=value=>val('CvList',value);
    const fields=value=>val('CvRecord',value);
    const sum={tag:'CtNumber'}; // sum metadata is unused by this closed data evaluator.
    const variant=(tag,payload)=>ast('AstVariant',{sum,tag,payload});
    const nullary=tag=>ast('AstVariantNullary',{sum,tag});
    const result=(value,remaining)=>({tag:'Ok',value:{value,remaining}});
    const error=message=>({tag:'Err',value:{code:'source_error',message,locations:[]}});
    const limit=error('Constant data evaluation limit');
    const unsupported=error('Unsupported constant data expression');
    for(const [expression,expected,used] of [
      [number('2.50'),num(2.5),1],
      [number('001'),num(1),1],
      [number('0.0001'),num(0.0001),1],
      [txt(''),textValue(''),1],[txt('Mira 😀'),textValue('Mira 😀'),1],
      [bool(false),boolean(false),1],[bool(true),boolean(true),1],
      [list([]),values([]),1],[record([]),fields([]),1],
      [list([number('1'),txt('a'),bool(false)]),values([num(1),textValue('a'),boolean(false)]),4],
      [record([field('z',number('1')),field('a',list([bool(true)]))]),fields([field('z',num(1)),field('a',values([boolean(true)]))]),4],
      [nullary('Empty'),val('CvVariantNullary','Empty'),1],
      [variant('Literal',txt('ab')),val('CvVariant',{tag:'Literal',payload:textValue('ab')}),2],
      [variant('Sequence',list([variant('Literal',txt('x')),nullary('Empty')])),val('CvVariant',{tag:'Sequence',payload:values([val('CvVariant',{tag:'Literal',payload:textValue('x')}),val('CvVariantNullary','Empty')])}),5]
    ]){
      assert.deepEqual(read(expression,10000,'constantExpression'),result(expected,10000-used));
      assert.deepEqual(read(expression,used,'constantExpression'),result(expected,0));
      assert.deepEqual(read(expression,used-1,'constantExpression'),limit);
    }
    assert.deepEqual(read(number('1'),10001,'constantExpression'),limit);
    assert.deepEqual(read(number('1'),-1,'constantExpression'),limit);
    const deep=n=>Array.from({length:n}).reduce(x=>list([x]),number('1'));
    const deepValue=n=>Array.from({length:n}).reduce(x=>values([x]),num(1));
    assert.deepEqual(read(deep(64),10000,'constantExpression'),result(deepValue(64),9935));
    assert.deepEqual(read(deep(65),10000,'constantExpression'),limit);
    const bad=ast('AstHostRef','host');
    for(const expression of [
      bad,ast('AstName','unknown'),ast('AstCall',{selector:'one:',arguments:[txt('a')]}),
      ast('AstBinary',{symbol:'+',left:number('1'),right:number('2')}),
      ast('AstConditional',{condition:bool(true),whenTrue:number('1'),whenFalse:number('2')}),
      list([number('1'),bad]),record([field('x',bad)]),variant('Literal',bad)
    ]) assert.deepEqual(read(expression,10000,'constantExpression'),unsupported);
    assert.deepEqual(read(list([bad]),1,'constantExpression'),limit);
    // Compare closed checked source data to the real bootstrap evaluator.
    // The test only projects the typed data back to its external JSON form.
    const toJson=value=>{
      switch(value.tag){
        case 'CvNumber':case 'CvText':case 'CvBoolean':return value.value;
        case 'CvList':return value.value.map(toJson);
        case 'CvRecord':return Object.fromEntries(value.value.map(f=>[f.key,toJson(f.value)]));
        case 'CvVariant':return {tag:value.value.tag,value:toJson(value.value.payload)};
        case 'CvVariantNullary':return {tag:value.value};
        default:throw new Error('Unexpected constant tag '+value.tag);
      }
    };
    for(const expression of ['2.50','"Mira"','false','[1,2,3]','{z: 2, a: [true,false]}','{outer: {items: ["a","b"]}}']){
      const source='result = '+expression+';';
      const expected=bridge.constantData(source,'result');
      assert.equal(expected.ok,true,expected.message);
      const projection=bridge.parseBodies(source);
      assert.deepEqual(plain(projection.errors),[]);
      const body=plain(projection.projection.bodies.find(b=>b.name==='result').body);
      const actual=read(body,10000,'constantExpression');
      assert.equal(actual.tag,'Ok');
      assert.deepEqual(toJson(actual.value.value),JSON.parse(expected.output),expression);
    }
  }
  // C4/C6.8f6b: checked constant declarations, local frames and calls.
  {
    const ast=(tag,value)=>({tag,value});
    const number=value=>ast('AstNumeric',value);
    const txt=value=>ast('AstText',value);
    const name=value=>ast('AstName',value);
    const list=value=>ast('AstSequence',value);
    const call=(selector,...arguments_)=>ast('AstCall',{selector,arguments:arguments_});
    const variant=(tag,payload)=>ast('AstVariant',{sum:{tag:'CtNumber'},tag,payload});
    const none={tag:'None'};
    const some=value=>({tag:'Some',value});
    const decl=(name,body,parameters=[],kind='Value',scalar=none,origin=[])=>({name,kind,parameters,body,scalar,origin});
    const fn=(name,parameters,body,scalar=none)=>decl(name,body,parameters,'Function',scalar);
    const num=value=>ast('CvNumber',value);
    const textValue=value=>ast('CvText',value);
    const values=value=>ast('CvList',value);
    const tagged=(tag,payload)=>ast('CvVariant',{tag,payload});
    const evaluate=(declarations,name='result',budget=10000,pureCalls=true)=>read({declarations,pureCalls},{name,budget},'constantProgram');
    const result=(value,remaining)=>({tag:'Ok',value:{value,remaining}});
    const error=(message,locations=[])=>({tag:'Err',value:{code:'source_error',message,locations}});
    const limit=error('Constant data evaluation limit');
    const ctor=fn('Box:',['x'],variant('Box',name('x')));
    const scalarCtor=fn('Scalar:',['x'],variant('Scalar',name('x')),some(name('x')));
    const declarations=[
      decl('x',number('9')),decl('alias',name('x')),
      fn('pair:and:',['a','b'],list([name('a'),name('b')])),
      fn('identity:',['x'],name('x')),
      fn('capture test:',['x'],name('alias')),
      fn('outer:',['x'],call('capture test:',name('x'))),
      ctor,scalarCtor,
      decl('result',call('pair:and:',call('identity:',number('2')),call('outer:',number('3'))))
    ];
    // root name, result call, identity call/arg/body, outer call/arg/body,
    // inner arg/body, global alias body, global x body, pair body+2 refs.
    assert.deepEqual(evaluate(declarations),result(values([num(2),num(9)]),9985));
    assert.deepEqual(evaluate(declarations,'result',15),result(values([num(2),num(9)]),0));
    assert.deepEqual(evaluate(declarations,'result',14),limit);
    assert.deepEqual(evaluate(declarations,'alias'),result(num(9),9997));
    assert.deepEqual(evaluate(declarations,'unknown'),error('Unknown constant unknown'));
    assert.deepEqual(evaluate(declarations,'identity:'),error('Unknown constant identity:'));
    for(const pureCalls of [true,false]){
      assert.deepEqual(evaluate([ctor,decl('result',call('Box:',txt('a')))],'result',3,pureCalls),result(tagged('Box',textValue('a')),0));
      assert.deepEqual(evaluate([scalarCtor,decl('result',call('Scalar:',txt('a')))],'result',3,pureCalls),result(textValue('a'),0));
      assert.deepEqual(evaluate([decl('result',number('2'),[],'Value',some(number('3')))],'result',2,pureCalls),result(num(3),0));
    }
    assert.deepEqual(evaluate([decl('result',variant('Box',txt('a')))],'result',3,false),error('Unsupported constant data expression'));
    assert.deepEqual(evaluate([decl('result',variant('Box',txt('a')))],'result',3,true),result(tagged('Box',textValue('a')),0));
    assert.deepEqual(evaluate([fn('bad:',['x'],name('x')),decl('result',number('1'))],'result',100,false),error('Constant data does not execute functions'));
    assert.deepEqual(evaluate([decl('result',call('missing:',number('1')))]),error('Constant data permits only sum constructors'));
    assert.deepEqual(evaluate([ctor,decl('result',call('Box:'))]),error('Constant data permits only sum constructors'));
    assert.deepEqual(evaluate([decl('result',call('result'))]),error('Constant data permits only sum constructors'));
    assert.deepEqual(evaluate([decl('result',name('result'))]),limit);
    assert.deepEqual(evaluate([fn('loop:',['x'],call('loop:',name('x'))),decl('result',call('loop:',number('1')))]),limit);
    const location={line:2,column:1,endLine:2,endColumn:8};
    assert.deepEqual(evaluate([decl('statement',number('1'),[],'ExpressionStatement',none,[location]),decl('result',number('2'))]),error('Constant data requires plain declarations',[location]));
    assert.deepEqual(evaluate([decl('result',ast('AstHostRef','host'))]),error('Unsupported constant data expression'));
    assert.deepEqual(evaluate([decl('result',number('1'))],'result',10001),limit);
    // Compare real resolved flat declarations to the bootstrap's data
    // evaluator; scalar metadata is absent for these selected fixtures.
    const project=source=>{
      const parsed=bridge.parseBodies(source);
      assert.deepEqual(plain(parsed.errors),[]);
      return plain(parsed.projection.bodies).map(d=>decl(d.name,d.body,d.parameters,d.kind,none,[d.origin]));
    };
    const toJson=value=>{
      switch(value.tag){
        case 'CvNumber':case 'CvText':case 'CvBoolean':return value.value;
        case 'CvList':return value.value.map(toJson);
        case 'CvRecord':return Object.fromEntries(value.value.map(f=>[f.key,toJson(f.value)]));
        case 'CvVariant':return {tag:value.value.tag,value:toJson(value.value.payload)};
        case 'CvVariantNullary':return {tag:value.value};
        default:throw new Error('Unexpected constant tag '+value.tag);
      }
    };
    for(const source of [
      'a = 2; b = a; result = [a,b];',
      'result = {label: greeting, items: [1,2]}; greeting = "Mira";',
      'Tree :: Leaf (Text) | Empty; result = Leaf: "abc";',
      'Tree :: Leaf (Text) | Empty; result = Empty;'
    ]){
      const expected=bridge.constantData(source,'result');
      assert.equal(expected.ok,true,expected.message);
      const actual=evaluate(project(source),'result',10000,false);
      assert.equal(actual.tag,'Ok',JSON.stringify(actual));
      assert.deepEqual(toJson(actual.value.value),JSON.parse(expected.output),source);
    }
    for(const source of [
      'example = one: "abc";',
      'digit = character in: "0123456789"; example = one or more of: digit;',
      'example = between: 1, and: 3, of: (one: "x");',
      'example = all of: [(one: "a"), (zero or more of: (one: ""))];'
    ]){
      const expected=bridge.grammarAnalyze(source,'example','');
      assert.equal(expected.ok,true,expected.message);
      const actual=evaluate(project(bridge.grammarSource()+'\n'+source),'example');
      assert.equal(actual.tag,'Ok',JSON.stringify(actual));
      assert.deepEqual(toJson(actual.value.value),JSON.parse(expected.output).grammar,source);
      const grammar=read(actual.value.value,0,'constantGrammar');
      assert.equal(grammar.tag,'Ok',source);
      const machine=read(actual.value.value,0,'constantGrammarMachine');
      const legacyAst=bridge.ast(bridge.grammarSource()+'\n'+source+' Example Text :: Text where matches: _, grammar: example; result = validate: (""), as: (Example Text), then: {n | n}, else: {e | ""};');
      assert.equal(legacyAst.ok,true,legacyAst.message);
      const table=JSON.parse(legacyAst.output).definitions.find(b=>b.name==='result').body.grammar;
      assert.deepEqual(machine,{tag:'Ok',value:{...table,nfaStates:JSON.parse(expected.output).nfaStates}},source);
      assert.deepEqual(read(grammar.value,0,'compileGrammar'),machine,source);
    }
  }
  // C4/C6.8f6c: typed projection of constant grammar values.
  {
    const cv=(tag,value)=>({tag,value});
    const txt=value=>cv('CvText',value);
    const num=value=>cv('CvNumber',value);
    const bool=value=>cv('CvBoolean',value);
    const list=value=>cv('CvList',value);
    const record=value=>cv('CvRecord',value);
    const field=(key,value)=>({key,value});
    const variant=(tag,payload)=>cv('CvVariant',{tag,payload});
    const literal=value=>variant('Literal',txt(value));
    const chars=value=>variant('Character Set',txt(value));
    const sequence=value=>variant('Sequence',list(value));
    const choice=value=>variant('Choice',list(value));
    const repeatFields=(pattern,min,max,unbounded)=>[
      field('pattern',pattern),field('min',min),field('max',max),field('unbounded',unbounded)
    ];
    const repeat=(pattern,min,max,unbounded=false)=>variant('Repeat',record(repeatFields(pattern,num(min),num(max),bool(unbounded))));
    const gm=(tag,value)=>({tag,value});
    const lit=value=>gm('GmLiteral',value);
    const ch=value=>gm('GmCharacterSet',value);
    const rep=(pattern,min,max,unbounded=false)=>gm('GmRepeat',{pattern,min,max,unbounded});
    const ok=value=>({tag:'Ok',value});
    const error=message=>({tag:'Err',value:{code:'source_error',message,locations:[]}});
    const invalid=error('Invalid Grammar value');
    const badCount=error('Grammar repetition bound must be an integer from 0 to 64');
    const badFlag=error('Invalid grammar repetition flag');
    const badBounds=error('Invalid grammar repetition bounds');
    for(const [value,expected] of [
      [literal(''),lit('')],[literal('ab'),lit('ab')],[chars('baab'),ch('baab')],
      [sequence([]),gm('GmSequence',[])],[choice([]),gm('GmChoice',[])],
      [sequence([literal('a'),choice([chars('bc'),literal('')])]),gm('GmSequence',[lit('a'),gm('GmChoice',[ch('bc'),lit('')])])],
      [repeat(literal('x'),0,0),rep(lit('x'),0,0)],
      [repeat(chars('ab'),1,3),rep(ch('ab'),1,3)],
      [repeat(literal(''),1,0,true),rep(lit(''),1,0,true)],
      [variant('Repeat',record(repeatFields(chars('a'),num(0),num(2),bool(false)).reverse())),rep(ch('a'),0,2)]
    ]){
      assert.deepEqual(read(value,0,'constantGrammar'),ok(expected));
      assert.deepEqual(read(value,0,'constantGrammarMachine'),read(expected,0,'compileGrammar'));
    }
    for(const [value,expected] of [
      [txt('abc'),invalid],[num(1),invalid],[bool(true),invalid],
      [list([]),invalid],[record([]),invalid],[cv('CvVariantNullary','Literal'),invalid],
      [variant('Unknown',txt('x')),invalid],[variant('Literal',num(1)),invalid],
      [variant('Character Set',list([])),invalid],[variant('Sequence',txt('x')),invalid],
      [variant('Choice',list([literal('a'),num(1)])),invalid],
      [variant('Repeat',list([])),invalid],
      [variant('Repeat',record([])),badCount],
      [variant('Repeat',record(repeatFields(literal('x'),txt('1'),num(2),bool(false)))),badCount],
      [repeat(literal('x'),-1,2),badCount],[repeat(literal('x'),0,65),badCount],
      [repeat(literal('x'),0.5,2),badCount],
      [variant('Repeat',record(repeatFields(literal('x'),num(0),num(1),txt('false')))),badFlag],
      [variant('Repeat',record(repeatFields(literal('x'),num(0),num(1),bool(false)).filter(f=>f.key!=='unbounded'))),badFlag],
      [repeat(literal('x'),2,1),badBounds],[repeat(literal('x'),0,1,true),badBounds],
      [variant('Repeat',record(repeatFields(literal('x'),num(0),num(1),bool(false)).filter(f=>f.key!=='pattern'))),invalid],
      [repeat(num(42),0,0),invalid]
    ]){
      assert.deepEqual(read(value,0,'constantGrammar'),expected);
      assert.deepEqual(read(value,0,'constantGrammarMachine'),expected);
    }
    const deep=n=>Array.from({length:n}).reduce(v=>sequence([v]),literal(''));
    assert.equal(read(deep(64),0,'constantGrammar').tag,'Ok');
    assert.deepEqual(read(deep(65),0,'constantGrammar'),error('Grammar nesting limit'));
    assert.deepEqual(read(literal('é'),0,'constantGrammar'),ok(lit('é')));
    assert.deepEqual(read(literal('é'),0,'constantGrammarMachine'),error('Grammar 0.104 supports ASCII literals and character sets'));
    assert.deepEqual(read(literal('a'.repeat(255)),0,'constantGrammarMachine'),error('Grammar NFA state limit (256)'));
  }
  // C4/C6.9a: annotated identifiers and public value signatures.
  {
    const ok=value=>({tag:'Ok',value});
    const none={tag:'None'};
    const some=value=>({tag:'Some',value});
    const shape=cc([pair('name',ct)]);
    const types=[{name:'Person',type:{tag:'CtNamed',value:{name:'Person',base:shape}}}];
    const aliases=[{name:'Items',arity:1,body:cl(cv(-1))}];
    const env=source=>{
      const tokens=tokensOf(source).slice(0,-1);
      return {tokens,fallback:tokens[0]??tokensOf('result')[0],types,aliases};
    };
    for(const source of ['value','long value','where']){
      const context=env(source);
      assert.deepEqual(read(context,0,'annotatedName'),ok({name:source,type:none,typeOrigin:none}));
      const {line,column,endLine,endColumn}=context.tokens[0];
      assert.deepEqual(read(context,0,'publicValueSignature'),{tag:'Err',value:{code:'source_error',message:'Expected public value annotation',locations:[{line,column,endLine,endColumn}]}});
    }
    for(const [source,name,type,index] of [
      ['value (Number)','value',cn,2],
      ['long value ([Text])','long value',cl(ct),3],
      ['handler ((Number) -> Text)','handler',cf([cn],ct),2],
      ['value (Items (Text))','value',cl(ct),2],
      ['value (~ Person)','value',{tag:'CtStructural',value:{name:'Person',fields:shape.value}},2],
      ['value ({name: Text})','value',shape,2]
    ]){
      const context=env(source);
      assert.deepEqual(read(context,0,'annotatedName'),ok({name,type:some(type),typeOrigin:some(context.tokens[index])}),source);
      assert.deepEqual(read(context,0,'publicValueSignature'),ok({name,origin:context.tokens[0],typeParameters:[],parameters:[],result:type}),source);
    }
    for(const [source,message,index] of [
      ['(Number)','Expected name before type annotation',0],
      ['42 (Number)','Expected an identifier word',0],
      ['value (Number','Expected closing ) after type annotation',1],
      ['value ()','Expected a type annotation',1],
      ['value (Unknown)','Unknown annotation type Unknown',2],
      ['value (Number (Text))','Unexpected token in type annotation',3],
      ['value (Text where matches: _, grammar: digits)','Grammar refinement requires a flat nominal declaration',4]
    ]){
      const context=env(source);
      const {line,column,endLine,endColumn}=context.tokens[index];
      const expected={tag:'Err',value:{code:'source_error',message,locations:[{line,column,endLine,endColumn}]}};
      assert.deepEqual(read(context,0,'annotatedName'),expected,source);
      assert.deepEqual(read(context,0,'publicValueSignature'),expected,source);
    }
    // Bootstrap annotation projection provides the actual written type
    // and source anchor; the same annotatedName helper handles public
    // value signatures, parameters and ordinary value declarations.
    for(const [prefix,header,body] of [
      ['','result (Number)','1'],
      ['','result ((Number) -> Text)','{n | "x"}'],
      ['','result (Text where _ == "left")','"left"'],
      ['Person :: {name: Text}; ','result (~ Person)','{name: "x"}'],
      ['Items (T) := [T]; ','result (Items (Text))','["x"]']
    ]){
      const source=prefix+header+' = '+body+';';
      const projected=bridge.parseBodies(source);
      assert.deepEqual(plain(projected.errors),[],source);
      const unit=plain(projected.projection);
      const index=unit.bodies.findIndex(d=>d.name==='result');
      const declaration=unit.declarationAnnotations.find(d=>d.bodyIndex===index);
      const offset=tokensOf(prefix).length-1;
      const tokens=tokensOf(source).slice(offset,offset+tokensOf(header).length-1);
      const context={...env(header),tokens,fallback:tokens[0]};
      const actual=read(context,0,'annotatedName');
      assert.equal(actual.tag,'Ok');
      assert.equal(actual.value.name,'result');
      assert.deepEqual(actual.value.type,some(declaration.resultType[0]),source);
      const {line,column,endLine,endColumn}=actual.value.typeOrigin.value;
      assert.deepEqual(declaration.resultAnchor,[{line,column,endLine,endColumn}],source);
      assert.deepEqual(read(context,0,'publicValueSignature'),ok({name:'result',origin:tokens[0],typeParameters:[],parameters:[],result:declaration.resultType[0]}));
    }
    // Real public signature through the logical-module compiler.
    const contract='module A / B; interface result (Number);';
    const implementation='module A Provider; implements A / B; implementation result = 1;';
    const compiled=bridge.compile(implementation,'js','{}',false,JSON.stringify({'A / B':contract}),true,false);
    assert.equal(compiled.ok,true,compiled.message);
    const sections=read(tokensOf(contract),'A / B','contract');
    assert.equal(sections.tag,'Ok');
    const tokens=sections.value.signatures[0];
    assert.deepEqual(read({...env('result (Number)'),tokens,fallback:tokens[0]},0,'publicValueSignature'),ok({name:'result',origin:tokens[0],typeParameters:[],parameters:[],result:cn}));
  }
  // C4/C6.9b: complete selector signatures, generic slots and aliases.
  {
    const ok=value=>({tag:'Ok',value});
    const types=[{name:'Known',type:cn}];
    const aliases=[
      {name:'Conversion',arity:0,body:cf([cn],ct)},
      {name:'Mapper',arity:2,body:cf([cv(-1)],cv(-2))},
      {name:'Items',arity:1,body:cl(cv(-1))}
    ];
    const env=source=>{
      const tokens=tokensOf(source).slice(0,-1);
      return {tokens,fallback:tokens[0]??tokensOf('result')[0],types,aliases};
    };
    const parse=source=>read(env(source),0,'publicSignature');
    for(const [source,name,typeParameters,parameters,result] of [
      ['value (Number)','value',[],[],cn],
      ['convert: :: (Number) -> Text','convert:',[],[cn],ct],
      ['add: and: :: (Number, Number) -> Number','add:and:',[],[cn,cn],cn],
      ['long name: and other: :: ([Text], {x: Number}) -> Boolean','long name:and other:',[],[cl(ct),cc([pair('x',cn)])],cb],
      ['invoke: :: ((Number, Text) -> Boolean) -> Text','invoke:',[],[cf([cn,ct],cb)],ct],
      ['curry: :: (Number) -> (Text) -> Boolean','curry:',[],[cn],cf([ct],cb)],
      ['identity (T): :: (T) -> T','identity:',['T'],[cv(-1)],cv(-1)],
      ['pair (T, U): and: :: (T, U) -> {first: T, second: U}','pair:and:',['T','U'],[cv(-1),cv(-2)],cc([pair('first',cv(-1)),pair('second',cv(-2))])],
      ['wrap (Long Type): :: (Long Type) -> [Long Type]','wrap:',['Long Type'],[cv(-1)],cl(cv(-1))],
      ['convert: :: Conversion','convert:',[],[cn],ct],
      ['convert: :: Mapper (Number, Text)','convert:',[],[cn],ct],
      ['transform (T, U): :: Mapper (T, U)','transform:',['T','U'],[cv(-1)],cv(-2)],
      ['items (T): :: (T) -> Items (T)','items:',['T'],[cv(-1)],cl(cv(-1))]
    ]){
      assert.deepEqual(parse(source),ok({name,origin:env(source).tokens[0],typeParameters,parameters,result}),source);
    }
    const error=(message,token)=>({tag:'Err',value:{code:'source_error',message,locations:[{line:token.line,column:token.column,endLine:token.endLine,endColumn:token.endColumn}]}});
    for(const [source,message,index] of [
      ['value :: Number','Expected public selector',0],
      ['convert: :: Number','Expected function type for selector convert:',2],
      ['add: and: :: Conversion','Signature arity mismatch for add:and:',0],
      ['add: and: :: (Number) -> Number','Public signature arity mismatch for add:and:',0],
      ['convert: :: () -> Number','Expected (parameter types) -> result type',2],
      ['convert: :: (Number)','Expected (parameter types) -> result type',2],
      ['convert: :: (Number) ->','Expected (parameter types) -> result type',2],
      ['convert: :: (, Number) -> Text','Empty selector segment',4],
      ['convert: :: (Number,) -> Text','Empty final selector segment',5],
      ['identity (T, T): :: (T) -> T','Invalid or duplicate type parameter T',4],
      ['identity (Known): :: (Known) -> Known','Invalid or duplicate type parameter Known',2],
      ['identity (Number): :: (Number) -> Number','Invalid or duplicate type parameter Number',2],
      ['identity (): :: (Number) -> Number','Expected type parameter',1],
      ['convert: :: (Unknown) -> Text','Unknown annotation type Unknown',4]
    ]){
      const context=env(source);
      assert.deepEqual(parse(source),error(message,context.tokens[index]),source);
    }
    // Real separate signatures share the same Haxe PublicSignature.read.
    // Compare applied annotations from its projection to the Mira result.
    for(const [prefix,signature,body] of [
      ['','convert: :: (Number) -> Text','convert: n = "x";'],
      ['','identity (T): :: (T) -> T','identity: x = x;'],
      ['','pair (T, U): and: :: (T, U) -> {first: T, second: U}','pair: x, and: y = {first: x, second: y};'],
      ['Conversion := (Number) -> Text; ','convert: :: Conversion','convert: x = "x";'],
      ['Mapper (T, U) := (T) -> U; ','convert: :: Mapper (Number, Text)','convert: x = "x";'],
      ['','positive: :: (Number where _ > 0) -> Number','positive: n = n;'],
      ['','choose: :: (Text where _ == "left" OR _ == "right") -> Text','choose: value = value;']
    ]){
      const source=prefix+signature+'; '+body;
      const projected=bridge.parseBodies(source);
      assert.deepEqual(plain(projected.errors),[],source);
      const unit=plain(projected.projection);
      const actual=parse(signature);
      assert.equal(actual.tag,'Ok',JSON.stringify(actual));
      const index=unit.bodies.findIndex(d=>d.name===actual.value.name);
      const declaration=unit.declarationAnnotations.find(d=>d.bodyIndex===index);
      assert.ok(declaration,source);
      assert.deepEqual(actual.value.typeParameters,declaration.typeParameters,source);
      assert.deepEqual(actual.value.parameters,declaration.parameterTypes.map(p=>p[0]),source);
      assert.deepEqual(actual.value.result,declaration.resultType[0],source);
    }
    for(const signature of [
      'convert: :: Number','add: and: :: (Number) -> Number',
      'identity (T, T): :: (T) -> T','convert: :: (, Number) -> Text',
      'convert: :: (Number,) -> Text','convert: :: (Unknown) -> Text'
    ]){
      const source=signature+'; result = 1;';
      const compiled=bridge.compile(source,'js','{}',false,undefined,true,false);
      assert.equal(compiled.ok,false,signature);
      const {code,message,line,column,endLine,endColumn}=compiled.diagnostic;
      assert.deepEqual(parse(signature),{tag:'Err',value:{code,message,locations:[{line,column,endLine,endColumn}]}},signature);
    }
    const contract='module A / B; interface identity (T): :: (T) -> T;';
    const implementation='module A Provider; implements A / B; implementation identity: x = x;';
    const compiled=bridge.compile(implementation,'js','{}',false,JSON.stringify({'A / B':contract}),true,false);
    assert.equal(compiled.ok,true,compiled.message);
    const sections=read(tokensOf(contract),'A / B','contract');
    assert.equal(sections.tag,'Ok');
    const tokens=sections.value.signatures[0];
    assert.deepEqual(read({...env('identity (T): :: (T) -> T'),tokens,fallback:tokens[0]},0,'publicSignature'),ok({name:'identity:',origin:tokens[0],typeParameters:['T'],parameters:[cv(-1)],result:cv(-1)}));
  }
  // C4/C6.9c: exact written annotation comparison, not assignability.
  {
    const ci={tag:'CtInteger'};
    const named=(name,base)=>({tag:'CtNamed',value:{name,base}});
    const structural=(name,fields)=>({tag:'CtStructural',value:{name,fields}});
    const optional=(required,optional)=>({tag:'CtOptionalRecord',value:{required,optional}});
    const open=(fields,tail)=>({tag:'CtOpenRecord',value:{fields,tail}});
    const refined=(base,range)=>({tag:'CtRefined',value:{base,range}});
    const textRefined=(base,choices)=>({tag:'CtTextRefined',value:{base,choices}});
    const listRefined=(base,length)=>({tag:'CtListRefined',value:{base,length}});
    const grammar=(name,machine)=>({tag:'CtGrammarRefined',value:{name,machine}});
    const low={...range,low:{tag:'FiniteBound',value:0},lowClosed:true};
    const high={...range,high:{tag:'FiniteBound',value:10},highClosed:true};
    const dfa={rows:[Array(128).fill(-1)],accepting:[true],nfaStates:1};
    const fields=[pair('name',ct),pair('count',cn)];
    const reverse=[...fields].reverse();
    const box=param(cl(cn),[cn]);
    const sum=tree([cn]);
    const sumRef=cr([cn]);
    const same=(left,right,expected)=>{
      assert.equal(read(left,right,'annotationEqual'),expected,JSON.stringify([left,right]));
      assert.equal(read(right,left,'annotationEqual'),expected,JSON.stringify([right,left]));
    };
    for(const type of [cn,ci,ct,cb,cv(-1),named('Person',cc(fields)),co('Person',[]),box,sum,sumRef,
      refined(cn,low),textRefined(ct,['a']),grammar('empty',dfa),structural('Person',fields),cl(ct),
      listRefined(cl(ct),low),cf([cn],ct),cc(fields),open(fields,cv(1)),optional(fields,[pair('x',cb)])]){
      same(type,type,true);
    }
    for(const [a,b,expected] of [
      [cn,ci,false],[ct,cb,false],[cv(-1),cv(-2),false],[cv(-1),cv(1),false],
      [named('Person',cn),named('Person',ct),true],[named('Person',cc(fields)),cc(fields),false],
      [named('Person',cn),named('Employee',cn),false],
      [co('Person',[]),named('Person',cn),true],[co('Person',[cn]),named('Person',cn),false],
      [box,co('Box',[cn]),true],[box,co('Box',[ct]),false],
      [box,param(cl(ct),[cn]),true],[box,param(cl(cn),[ct]),false],
      [sum,sumRef,true],[sum,co('Tree',[cn]),true],[sumRef,co('Tree',[cn]),true],
      [sum,tree([ct]),false],[sumRef,{...sumRef,value:{...sumRef.value,declaration:'another-map-key'}},true],
      [sum,{...sum,value:{...sum.value,nullary:[],payloads:[]}},true],
      [named('Box',cn),param(cl(cn),[]),false],
      [co('Box',[]),named('Box',cn),true],[co('Box',[]),param(cl(cn),[]),true],
      [box,{...sum,value:{...sum.value,name:'Box'}},false],
      [refined(cn,low),refined(cn,{...low,lowClosed:false}),false],
      [refined(cn,low),refined(ci,low),false],[refined(cn,low),refined(cn,high),false],
      [refined(cn,low),cn,false],
      [textRefined(ct,['a','b']),textRefined(ct,['b','a']),true],
      [textRefined(ct,['a']),textRefined(ct,['a','b']),false],
      [textRefined(ct,['a']),textRefined(named('Text Name',ct),['a']),false],
      [grammar('first',dfa),grammar('second',{...dfa,nfaStates:2}),true],
      [grammar('first',dfa),grammar('first',{...dfa,accepting:[false]}),false],
      [grammar('first',dfa),ct,false],
      [cl(cn),cl(ci),false],[cl(cn),listRefined(cl(cn),low),false],
      [listRefined(cl(cn),low),listRefined(cl(cn),high),false],
      [listRefined(cl(cn),low),listRefined(cl(ct),low),false],
      [cf([cn,ct],cb),cf([ct,cn],cb),false],[cf([cn],ct),cf([cn],cb),false],
      [cf([cn],ct),cf([cn,ct],ct),false],
      [cc(fields),cc(reverse),true],[cc(fields),cc([pair('name',ct)]),false],
      [cc(fields),cc([pair('name',ct),pair('count',ci)]),false],
      [cc(fields),cc([pair('name',ct),pair('other',cn)]),false],
      [open(fields,cv(1)),open(reverse,cv(1)),true],[open(fields,cv(1)),open(fields,cv(2)),false],
      [cc(fields),open(fields,cv(1)),false],
      [optional(fields,[pair('x',cb),pair('y',ct)]),optional(reverse,[pair('y',ct),pair('x',cb)]),true],
      [optional([pair('x',ct)],[]),optional([],[pair('x',ct)]),false],
      [optional(fields,[]),cc(fields),false],
      [structural('Person',fields),structural('Person',reverse),true],
      [structural('Person',fields),structural('Employee',fields),false],
      [structural('Person',fields),cc(fields),false],
      [cl(cf([co('Tree',[cn])],cc(fields))),cl(cf([sumRef],cc(reverse))),true]
    ]) same(a,b,expected);
    // Compare with PublicSignature.apply in the real bootstrap. Each
    // implementation body is an identity so a matching signature is valid.
    const env=source=>{
      const tokens=tokensOf(source).slice(0,-1);
      return {tokens,fallback:tokens[0],types:[],aliases:[]};
    };
    for(const [left,right,expected] of [
      ['Number','Number',true],['Number','Integer',false],
      ['[Text]','[Text]',true],['[Text]','[Number]',false],
      ['{x: Number, y: Text}','{y: Text, x: Number}',true],
      ['{x: Number, y?: Text}','{y?: Text, x: Number}',true],
      ['{x: Number, y?: Text}','{x: Number, y: Text}',false],
      ['Number where _ >= 0','Number where _ >= 0',true],
      ['Number where _ >= 0','Number where _ > 0',false],
      ['Text where _ == "a" OR _ == "b"','Text where _ == "b" OR _ == "a"',true],
      ['Text where _ == "a"','Text where _ == "a" OR _ == "b"',false],
      ['(Number) -> Text','(Number) -> Text',true],
      ['(Number) -> Text','(Text) -> Number',false]
    ]){
      const signature='identity: :: ('+left+') -> '+left+';';
      const implementation='identity: x ('+right+') = x;';
      const compiled=bridge.compile(signature+' '+implementation,'js','{}',false,undefined,true,false);
      assert.equal(compiled.ok,expected,compiled.message||signature);
      if(!expected)assert.ok(compiled.message.includes('Implementation parameter annotation conflicts with separate signature'),compiled.message);
      const opts={allowProjection:true,prefix:{tag:'None'}};
      const l=read(env(left),opts,'typeAnnotation'),r=read(env(right),opts,'typeAnnotation');
      assert.equal(l.tag,'Ok',left);assert.equal(r.tag,'Ok',right);
      same(l.value,r.value,expected);
    }
  }
  // C4/C6.9d: immutable signature application and first-error priority.
  {
    const ok=value=>({tag:'Ok',value});
    const none={tag:'None'};
    const some=value=>({tag:'Some',value});
    const env=source=>{
      const tokens=tokensOf(source).slice(0,-1);
      return {tokens,fallback:tokens[0],types:[],aliases:[]};
    };
    const signature=source=>{
      const result=read(env(source),0,'publicSignature');
      assert.equal(result.tag,'Ok',JSON.stringify(result));
      return result.value;
    };
    const apply=(signature,implementation,publicSignature=false)=>read(signature,{implementation,publicSignature},'applySignature');
    const origins=tokensOf('first second third fourth fifth');
    const parameter=(name,origin,annotation=none)=>({name,origin,annotation,typeOrigin:none});
    const sig=signature('pair (T, U): and: :: (T, U) -> {first: T, second: U}');
    const implementation={name:'pair:and:',origin:origins[0],parameters:[parameter('x',origins[1]),parameter('y',origins[2])],typeParameters:[],result:none,resultOrigin:none,publicSignature:false};
    const expected=(sig,impl,publicSignature)=>({...impl,parameters:impl.parameters.map((p,i)=>({...p,annotation:some(sig.parameters[i])})),typeParameters:sig.typeParameters,result:some(sig.result),resultOrigin:some(sig.origin),publicSignature:publicSignature||impl.publicSignature});
    const original=JSON.stringify(implementation);
    for(const publicSignature of [false,true]){
      assert.deepEqual(apply(sig,implementation,publicSignature),ok(expected(sig,implementation,publicSignature)));
      assert.equal(JSON.stringify(implementation),original);
      const explicit={...implementation,typeParameters:['X','Y'],parameters:[parameter('x',origins[1],some(cv(-1))),parameter('y',origins[2],some(cv(-2)))],result:some(sig.result),resultOrigin:some(origins[3])};
      assert.deepEqual(apply(sig,explicit,publicSignature),ok(expected(sig,explicit,publicSignature)));
      const marked={...implementation,publicSignature:true};
      assert.deepEqual(apply(sig,marked,publicSignature),ok(expected(sig,marked,publicSignature)));
      const kind=publicSignature?'public signature':'separate signature';
      const error=(message,token)=>({tag:'Err',value:{code:'source_error',message,locations:token?[{line:token.line,column:token.column,endLine:token.endLine,endColumn:token.endColumn}]:[]}});
      const wrongParams=[parameter('x',origins[1],some(cn)),parameter('y',origins[2],some(ct))];
      const wrong={...implementation,parameters:wrongParams,typeParameters:['X'],result:some(ct),resultOrigin:some(origins[3])};
      assert.deepEqual(apply(sig,{...wrong,parameters:wrongParams.slice(0,1)},publicSignature),error('Signature arity mismatch for pair:and:',sig.origin));
      assert.deepEqual(apply(sig,wrong,publicSignature),error('Implementation type parameter count conflicts with '+kind+' pair:and:',origins[0]));
      assert.deepEqual(apply(sig,{...wrong,typeParameters:[]},publicSignature),error('Implementation parameter annotation conflicts with '+kind+' pair:and:',origins[1]));
      assert.deepEqual(apply(sig,{...wrong,typeParameters:[],parameters:[parameter('x',origins[1],some(cv(-1))),wrongParams[1]]},publicSignature),error('Implementation parameter annotation conflicts with '+kind+' pair:and:',origins[2]));
      assert.deepEqual(apply(sig,{...wrong,typeParameters:[],parameters:implementation.parameters},publicSignature),error('Implementation result annotation conflicts with '+kind+' pair:and:',origins[3]));
      assert.deepEqual(apply(sig,{...wrong,typeParameters:[],parameters:implementation.parameters,resultOrigin:none},publicSignature),error('Implementation result annotation conflicts with '+kind+' pair:and:',null));
    }
    const value=signature('rate (Number)');
    const valueImpl={name:'rate',origin:origins[0],parameters:[],typeParameters:[],result:none,resultOrigin:none,publicSignature:false};
    assert.deepEqual(apply(value,valueImpl,true),ok(expected(value,valueImpl,true)));
    // A real bootstrap projection of a declaration before and after
    // separate signature application, preserving the original coordinates.
    const anchor=t=>({line:t.line,column:t.column,endLine:t.endLine,endColumn:t.endColumn});
    const at=(tokens,location)=>{
      const token=tokens.find(t=>t.line===location.line&&t.column===location.column&&t.endLine===location.endLine&&t.endColumn===location.endColumn);
      assert.ok(token,JSON.stringify(location));
      return token;
    };
    const inspect=(source,name)=>{
      const parsed=bridge.parseBodies(source);
      assert.deepEqual(plain(parsed.errors),[],source);
      const unit=plain(parsed.projection);
      const index=unit.bodies.findIndex(b=>b.name===name);
      assert.ok(index>=0,source);
      const body=unit.bodies[index];
      const annotations=unit.declarationAnnotations.find(d=>d.bodyIndex===index);
      const tokens=tokensOf(source);
      const annotation=annotations??{parameterTypes:body.parameters.map(()=>[]),parameterAnchors:[],resultType:[],resultAnchor:[],typeParameters:[],publicSignature:false};
      const origin=at(tokens,body.origin);
      const params=body.parameters.map((name,i)=>{
        const location=annotation.parameterAnchors[i];
        const parameterOrigin=location?at(tokens,location):tokens.find(t=>t.kind==='Word'&&t.value===name&&t.column>=origin.column);
        assert.ok(parameterOrigin,source);
        return parameter(name,parameterOrigin,annotation.parameterTypes[i]?.length?some(annotation.parameterTypes[i][0]):none);
      });
      return {name,origin,parameters:params,typeParameters:annotation.typeParameters,result:annotation.resultType.length?some(annotation.resultType[0]):none,resultOrigin:annotation.resultAnchor.length?some(at(tokens,annotation.resultAnchor[0])):none,publicSignature:annotation.publicSignature};
    };
    for(const [header,body] of [
      ['identity (T): :: (T) -> T','identity: x = x;'],
      ['identity (T): :: (T) -> T','identity (U): x (U) -> U = x;'],
      ['add: and: :: (Number, Number) -> Number','add: x (Number), and: y = x + y;'],
      ['choose: :: (Text where _ == "a" OR _ == "b") -> Text','choose: x (Text where _ == "b" OR _ == "a") = x;'],
      ['get: :: ({x: Number, y: Text}) -> Number','get: p ({y: Text, x: Number}) = p ~ x;']
    ]){
      const sig=signature(header);
      const source=header+'; '+body;
      const before=inspect(' '.repeat(header.length+2)+body,sig.name);
      const after=inspect(source,sig.name);
      const actual=apply(sig,before);
      assert.equal(actual.tag,'Ok',source);
      // The bootstrap projection canonicalizes record key order; normalize
      // only that comparison by the already verified annotation comparator.
      assert.deepEqual(actual.value.typeParameters,after.typeParameters,source);
      assert.equal(actual.value.publicSignature,after.publicSignature,source);
      assert.deepEqual(actual.value.parameters.map(p=>[p.name,anchor(p.origin)]),after.parameters.map(p=>[p.name,anchor(p.origin)]),source);
      assert.deepEqual(anchor(actual.value.resultOrigin.value),anchor(after.resultOrigin.value),source);
      for(let i=0;i<after.parameters.length;i++)assert.equal(read(actual.value.parameters[i].annotation.value,after.parameters[i].annotation.value,'annotationEqual'),true,source);
      assert.equal(read(actual.value.result.value,after.result.value,'annotationEqual'),true,source);
    }
    for(const [header,body] of [
      ['identity: :: (Number) -> Number','identity: x (Text) = x;'],
      ['identity: :: (Number) -> Number','identity: x -> Text = x;'],
      ['identity (T): :: (T) -> T','identity (T, U): x (T) -> U = x;'],
      ['identity: :: (Number) -> Number','identity: x (Text) -> Boolean = x;']
    ]){
      const sig=signature(header);
      const source=header+'; '+body;
      const before=inspect(' '.repeat(header.length+2)+body,sig.name);
      const compiled=bridge.compile(source,'js','{}',false,undefined,true,false);
      assert.equal(compiled.ok,false,source);
      const {code,message,line,column,endLine,endColumn}=compiled.diagnostic;
      assert.deepEqual(apply(sig,before),{tag:'Err',value:{code,message,locations:[{line,column,endLine,endColumn}]}},source);
    }
  }
  // C4/C6.9e: source-local matching of separate signatures.
  {
    const ok=value=>({tag:'Ok',value});
    const none={tag:'None'};
    const some=value=>({tag:'Some',value});
    const env=tokens=>({tokens,fallback:tokens[0],types:[],aliases:[]});
    const readSignature=tokens=>{
      const actual=read(env(tokens),0,'publicSignature');
      assert.equal(actual.tag,'Ok',JSON.stringify(actual));
      return actual.value;
    };
    const signature=source=>readSignature(tokensOf(source).slice(0,-1));
    const a=signature('first: :: (Number) -> Number');
    const b=signature('second: :: (Text) -> Text');
    const origins=tokensOf('first x second y other z');
    const decl=(name,origin,parameter,options={})=>({
      header:{name,origin,parameters:parameter?[{name:parameter,origin:origins[1],annotation:none,typeOrigin:none}]:[],
        typeParameters:[],result:none,resultOrigin:none,publicSignature:false},
      isFunction:!!parameter,hasBody:false,...options
    });
    const first=decl('first:',origins[0],'x');
    const second=decl('second:',origins[2],'y');
    const value=decl('first:',origins[4],null);
    const unrelated=decl('other:',origins[4],'z');
    const apply=(signatures,declarations)=>read(signatures,declarations,'separateSignatures');
    const error=(message,token)=>({tag:'Err',value:{code:'source_error',message,locations:[{line:token.line,column:token.column,endLine:token.endLine,endColumn:token.endColumn}]}});
    const withSignature=(d,s)=>({...d,header:{...d.header,parameters:d.header.parameters.map((p,i)=>({...p,annotation:some(s.parameters[i])})),typeParameters:s.typeParameters,result:some(s.result),resultOrigin:some(s.origin)}});
    const declarations=[second,value,unrelated,first];
    const before=JSON.stringify(declarations);
    assert.deepEqual(apply([a,b],declarations),ok([withSignature(second,b),value,unrelated,withSignature(first,a)]));
    assert.deepEqual(apply([b,a],declarations),ok([withSignature(second,b),value,unrelated,withSignature(first,a)]));
    assert.equal(JSON.stringify(declarations),before);
    assert.deepEqual(apply([],declarations),ok(declarations));
    assert.deepEqual(apply([a],[first,unrelated,unrelated]),ok([withSignature(first,a),unrelated,unrelated]));
    const duplicate={...a,origin:origins[5]};
    const later={...first,header:{...first.header,origin:origins[3]}};
    const incompatible={...first,header:{...first.header,parameters:[{...first.header.parameters[0],annotation:some(ct)}]}};
    assert.deepEqual(apply([a,duplicate],[first,later]),error('Duplicate separate signature first:',duplicate.origin));
    assert.deepEqual(apply([b,a],[first,later]),error('Duplicate implementation for separate signature first:',later.header.origin));
    assert.deepEqual(apply([a],[value]),error('Missing implementation for separate signature first:',a.origin));
    assert.deepEqual(apply([a],[{...first,hasBody:true}]),error('Missing implementation for separate signature first:',a.origin));
    assert.deepEqual(apply([b,a],[incompatible]),error('Missing implementation for separate signature second:',b.origin));
    assert.deepEqual(apply([a,b],[incompatible]),error('Implementation parameter annotation conflicts with separate signature first:',origins[1]));
    assert.deepEqual(apply([a,b],[first]),error('Missing implementation for separate signature second:',b.origin));
    // Differential diagnostics from actual DefinitionParser.parse. The
    // declaration headers here are explicit projections of these fixtures,
    // with real token anchors; expression parsing is not part of this test.
    for(const [headers,bodies] of [
      [['first: :: (Number) -> Number','first: :: (Number) -> Number'],['first: x = x']],
      [['first: :: (Number) -> Number'],['first: x = x','first: y = y']],
      [['first: :: (Number) -> Number'],['other: z = z']],
      [['second: :: (Text) -> Text','first: :: (Number) -> Number'],['first: x = x','first: y = y']]
    ]){
      const parts=[...headers,...bodies];
      const source=parts.join('; ')+';';
      const tokens=tokensOf(source);
      let offset=0;
      const slices=parts.map(part=>{
        const count=tokensOf(part).length-1;
        const slice=tokens.slice(offset,offset+count);
        offset+=count+1;
        return slice;
      });
      const signatures=slices.slice(0,headers.length).map(readSignature);
      const implementations=slices.slice(headers.length).map(tokens=>({
        header:{name:tokens[0].value+':',origin:tokens[0],parameters:[{name:tokens[2].value,origin:tokens[2],annotation:none,typeOrigin:none}],
          typeParameters:[],result:none,resultOrigin:none,publicSignature:false},
        isFunction:true,hasBody:false
      }));
      const compiled=bridge.compile(source,'js','{}',false,undefined,true,false);
      assert.equal(compiled.ok,false,source);
      const {code,message,line,column,endLine,endColumn}=compiled.diagnostic;
      assert.deepEqual(apply(signatures,implementations),{tag:'Err',value:{code,message,locations:[{line,column,endLine,endColumn}]}},source);
    }
    const source='second: :: (Text) -> Text; first: :: (Number) -> Number; first: x = x; second: y = y;';
    const projected=bridge.parseBodies(source);
    assert.deepEqual(plain(projected.errors),[],source);
    const unit=plain(projected.projection);
    const applied=apply([b,a],[first,second]);
    assert.equal(applied.tag,'Ok');
    for(const declaration of applied.value){
      const index=unit.bodies.findIndex(body=>body.name===declaration.header.name);
      const annotation=unit.declarationAnnotations.find(item=>item.bodyIndex===index);
      assert.ok(annotation,source);
      assert.deepEqual(declaration.header.parameters.map(p=>[p.annotation.value]),annotation.parameterTypes);
      assert.deepEqual([declaration.header.result.value],annotation.resultType);
      assert.equal(declaration.header.publicSignature,annotation.publicSignature);
    }
  }
  // C4/C6.10a: retain original slices and the top-level assignment anchor.
  {
    const readParts=tokens=>read(tokens,0,'declarationParts');
    for(const [source,separator] of [
      ['result = 1',1],
      ['add: x, to: y = x + y',7],
      ['result (Number) = 2',4],
      ['result = {field: 2}',1],
      ['result = {| local = 1; local}',1]
    ]){
      const tokens=tokensOf(source).slice(0,-1);
      assert.equal(tokens[separator].value,'=',source);
      assert.deepEqual(readParts(tokens),{tag:'Ok',value:{
        header:tokens.slice(0,separator),body:tokens.slice(separator+1),
        separator:{tag:'Some',value:tokens[separator]}
      }},source);
    }
    for(const source of ['log "hello"','{| local = 1; local}','log "="']){
      const tokens=tokensOf(source).slice(0,-1);
      assert.deepEqual(readParts(tokens),{tag:'Ok',value:{header:[],body:tokens,separator:{tag:'None'}}},source);
    }
    for(const source of ['= 1','result =','result = 1 = 2','= 1 = 2','result = {| local = 1; local} = 2']){
      const tokens=tokensOf(source).slice(0,-1);
      const compiled=bridge.compile(source+';','js','{}',false,undefined,true,false);
      assert.equal(compiled.ok,false,source);
      const {code,message,line,column,endLine,endColumn}=compiled.diagnostic;
      assert.deepEqual(readParts(tokens),{tag:'Err',value:{code,message,locations:[{line,column,endLine,endColumn}]}},source);
    }
    assert.deepEqual(readParts([]),{tag:'Err',value:{code:'invalid_token_stream',message:'Declaration split requires a nonempty segment',locations:[]}});
  }
  // C4/C6.10b: ordinary value headers share the annotated name reader
  // and supply the header consumed by Signature Application.
  {
    const ok=value=>({tag:'Ok',value});
    const none={tag:'None'};
    const some=value=>({tag:'Some',value});
    const env=tokens=>({tokens,fallback:tokens[0]??tokensOf('result')[0],types:[],aliases:[]});
    const readHeader=tokens=>read(env(tokens),0,'valueHeader');
    for(const [header,body,name,nameLength,type,annotationIndex] of [
      ['result','1','result',1,null,-1],
      ['long value','2','long value',2,null,-1],
      ['result (Number)','1','result',1,cn,2],
      ['long value ([Text])','["x"]','long value',2,cl(ct),3],
      ['result ({name: Text})','{name: "x"}','result',1,cc([pair('name',ct)]),2],
      ['result ((Number) -> Text)','{n | "x"}','result',1,cf([cn],ct),2]
    ]){
      const source=header+' = '+body+';';
      const tokens=tokensOf(source);
      const parts=read(tokens.slice(0,-2),0,'declarationParts');
      assert.equal(parts.tag,'Ok',source);
      const actual=readHeader(parts.value.header);
      const expected={header:{name,origin:tokens[0],parameters:[],typeParameters:[],
        result:type?some(type):none,resultOrigin:annotationIndex<0?none:some(tokens[annotationIndex]),
        publicSignature:false},nameTokens:tokens.slice(0,nameLength)};
      assert.deepEqual(actual,ok(expected),source);
      const parsed=bridge.parseBodies(source);
      assert.deepEqual(plain(parsed.errors),[],source);
      const unit=plain(parsed.projection);
      const index=unit.bodies.findIndex(d=>d.name===name);
      assert.ok(index>=0,source);
      const declaration=unit.declarationAnnotations.find(d=>d.bodyIndex===index);
      if(type){
        assert.ok(declaration,source);
        assert.deepEqual(declaration.resultType,[type],source);
        const {line,column,endLine,endColumn}=tokens[annotationIndex];
        assert.deepEqual(declaration.resultAnchor,[{line,column,endLine,endColumn}],source);
      }else if(declaration){
        assert.deepEqual(declaration.resultType,[],source);
      }
    }
    for(const header of ['(Number)','42 (Number)','result ()','result (Unknown)','result -> Number','result -> Unknown','-> Number']){
      const source=header+' = 1;';
      const tokens=tokensOf(header).slice(0,-1);
      const compiled=bridge.compile(source,'js','{}',false,undefined,true,false);
      assert.equal(compiled.ok,false,source);
      const {code,message,line,column,endLine,endColumn}=compiled.diagnostic;
      assert.deepEqual(readHeader(tokens),{tag:'Err',value:{code,message,locations:[{line,column,endLine,endColumn}]}},source);
    }
    for(const header of ['', 'add: x', 'first, second']){
      assert.deepEqual(readHeader(tokensOf(header).slice(0,-1)),{tag:'Err',value:{code:'invalid_token_stream',message:'Expected a nonempty ordinary value header',locations:[]}});
    }
    const tokens=tokensOf('result (Items (Text))').slice(0,-1);
    const aliased={...env(tokens),aliases:[{name:'Items',arity:1,body:cl(cv(-1))}]};
    assert.deepEqual(read(aliased,0,'valueHeader'),ok({header:{name:'result',origin:tokens[0],parameters:[],typeParameters:[],
      result:some(cl(ct)),resultOrigin:some(tokens[2]),publicSignature:false},nameTokens:[tokens[0]]}));
  }
  // C4/C6.10c: non-generic selector headers, original name/label
  // tokens and source anchors, no body parsing or name resolution.
  {
    const ok=value=>({tag:'Ok',value});
    const none={tag:'None'};
    const some=value=>({tag:'Some',value});
    const env=tokens=>({tokens,fallback:tokens[0]??tokensOf('result')[0],types:[],aliases:[]});
    const readHeader=tokens=>read(env(tokens),0,'functionHeader');
    const anchor=t=>({line:t.line,column:t.column,endLine:t.endLine,endColumn:t.endColumn});
    for(const [header,body,name,labels,labelIndices,params,result,resultIndex] of [
      ['identity: x','x','identity:',['identity'],[0,1],[['x',[2],null]],null,-1],
      ['add value: x (Number), to item: other value (Number) -> Number','x + other value','add value:to item:',
        ['add value','to item'],[0,1,2,8,9,10],[['x',[3],cn],['other value',[11,12],cn]],cn,17],
      ['apply: f ((Number) -> Text), to: x (Number) -> Text','f x','apply:to:',
        ['apply','to'],[0,1,11,12],[['f',[2],cf([cn],ct)],['x',[13],cn]],ct,18]
    ]){
      const source=header+' = '+body+';';
      const tokens=tokensOf(source);
      const parts=read(tokens.slice(0,-2),0,'declarationParts');
      assert.equal(parts.tag,'Ok',source);
      const actual=readHeader(parts.value.header);
      const expected={header:{name,origin:tokens[0],parameters:params.map(([name,indices,type])=>({
        name,origin:tokens[indices[0]],annotation:type?some(type):none,typeOrigin:type?some(tokens[indices.at(-1)+2]):none})),typeParameters:[],
        result:result?some(result):none,resultOrigin:resultIndex<0?none:some(tokens[resultIndex]),publicSignature:false},
        labels,labelTokens:labelIndices.map(i=>tokens[i]),parameterTokens:params.map(([,indices])=>indices.map(i=>tokens[i]))};
      assert.deepEqual(actual,ok(expected),source);
      const parsed=bridge.parseBodies(source);
      assert.deepEqual(plain(parsed.errors),[],source);
      const unit=plain(parsed.projection);
      const index=unit.bodies.findIndex(d=>d.name===name);
      assert.ok(index>=0,source);
      assert.deepEqual(unit.bodies[index].parameters,params.map(([name])=>name),source);
      const declaration=unit.declarationAnnotations.find(d=>d.bodyIndex===index);
      if(result){
        assert.ok(declaration,source);
        assert.deepEqual(declaration.parameterTypes,params.map(([, ,type])=>type?[type]:[]),source);
        assert.deepEqual(declaration.resultType,[result],source);
        assert.deepEqual(declaration.resultAnchor,[anchor(tokens[resultIndex])],source);
      }
    }
    for(const header of ['add:','add: x,','add: x,, to: y',': x','42: x','add: x (Unknown)','add: x -> Unknown','add: x, other -> Number','add: x (Unknown) -> Unknown']){
      const source=header+' = 1;';
      const tokens=tokensOf(header).slice(0,-1);
      const compiled=bridge.compile(source,'js','{}',false,undefined,true,false);
      assert.equal(compiled.ok,false,source);
      const {code,message,line,column,endLine,endColumn}=compiled.diagnostic;
      assert.deepEqual(readHeader(tokens),{tag:'Err',value:{code,message,locations:[{line,column,endLine,endColumn}]}},source);
    }
    for(const header of ['', 'result']){
      assert.deepEqual(readHeader(tokensOf(header).slice(0,-1)),{tag:'Err',value:{code:'invalid_token_stream',message:'Expected a nonempty ordinary function header',locations:[]}});
    }
  }
  // C4/C6.10d: shared generic prefix, local slots and complete annotations.
  {
    const some=value=>({tag:'Some',value});
    const env=tokens=>({tokens,fallback:tokens[0],types:[],aliases:[]});
    const readHeader=tokens=>read(env(tokens),0,'functionHeader');
    for(const [header,body,name,generics,params,result] of [
      ['identity (T): x (T) -> T','x','identity:',['T'],[['x',cv(-1)]],cv(-1)],
      ['choose first (First Type, Second Type): x (First Type), and: y (Second Type) -> First Type','x','choose first:and:',
        ['First Type','Second Type'],[['x',cv(-1)],['y',cv(-2)]],cv(-1)],
      ['wrap (Item): x (Item) -> [Item]','[x]','wrap:',['Item'],[['x',cv(-1)]],cl(cv(-1))]
    ]){
      const source=header+' = '+body+';';
      const tokens=tokensOf(header).slice(0,-1);
      const actual=readHeader(tokens);
      assert.equal(actual.tag,'Ok',source+JSON.stringify(actual));
      assert.equal(actual.value.header.name,name);
      assert.deepEqual(actual.value.header.typeParameters,generics);
      assert.deepEqual(actual.value.header.parameters.map(p=>[p.name,p.annotation]),params.map(([name,type])=>[name,some(type)]));
      assert.deepEqual(actual.value.header.result,some(result));
      assert.deepEqual(actual.value.header.origin,tokens[0]);
      const arrow=tokens.findIndex(t=>t.kind==='Symbol'&&t.value==='->');
      assert.deepEqual(actual.value.header.resultOrigin,some(tokens[arrow+1]));
      const labels=actual.value.labels;
      assert.deepEqual(actual.value.labelTokens.map(t=>t.value),labels.flatMap(label=>[...label.split(' '),':']));
      assert.deepEqual(actual.value.parameterTokens.map(ts=>ts.map(t=>t.value)),params.map(([name])=>name.split(' ')));
      for(const [i,p] of actual.value.header.parameters.entries())assert.deepEqual(p.origin,actual.value.parameterTokens[i][0]);
      const parsed=bridge.parseBodies(source);
      assert.deepEqual(plain(parsed.errors),[],source);
      const unit=plain(parsed.projection);
      const index=unit.bodies.findIndex(d=>d.name===name);
      assert.ok(index>=0,source);
      const declaration=unit.declarationAnnotations.find(d=>d.bodyIndex===index);
      assert.ok(declaration,source);
      assert.deepEqual(declaration.typeParameters,generics,source);
      assert.deepEqual(declaration.parameterTypes,params.map(([,type])=>[type]),source);
      assert.deepEqual(declaration.resultType,[result],source);
    }
    for(const header of [
      'identity (T): x -> T','identity (T): x (T)','identity (T): x',
      'identity (T, T): x (T) -> T','identity (Number): x (Number) -> Number',
      'identity (): x -> Number','identity (T): x (Unknown) -> Unknown',
      'identity (T): x (Unknown) -> T','identity (T): x (T) -> Unknown'
    ]){
      const source=header+' = x;';
      const tokens=tokensOf(header).slice(0,-1);
      const compiled=bridge.compile(source,'js','{}',false,undefined,true,false);
      assert.equal(compiled.ok,false,source);
      const {code,message,line,column,endLine,endColumn}=compiled.diagnostic;
      assert.deepEqual(readHeader(tokens),{tag:'Err',value:{code,message,locations:[{line,column,endLine,endColumn}]}},source);
    }
    // A generic binding must not leak into a later independent header.
    const scoped=env(tokensOf('identity (T): x (T) -> T').slice(0,-1));
    const before=JSON.stringify(scoped);
    assert.equal(read(scoped,0,'functionHeader').tag,'Ok');
    assert.equal(JSON.stringify(scoped),before);
    assert.equal(readHeader(tokensOf('identity: x (T) -> T').slice(0,-1)).tag,'Err');
  }
  // C4/C6.10e: extern target code remains opaque; signature and
  // native-safe parameter checks precede target entry diagnostics.
  {
    const some=value=>({tag:'Some',value});
    const none={tag:'None'};
    const env=tokens=>({tokens,fallback:tokens[0],types:[],aliases:[]});
    const inspect=(header,body)=>{
      const source=header+' = '+body+';';
      const tokens=tokensOf(source).slice(0,-2);
      const parts=read(tokens,0,'declarationParts');
      assert.equal(parts.tag,'Ok',source);
      const context=env(parts.value.header);
      const selector=parts.value.header.some(t=>t.kind==='Symbol'&&t.value===':');
      const parsed=read(context,0,selector?'functionHeader':'valueHeader');
      assert.equal(parsed.tag,'Ok',source+JSON.stringify(parsed));
      return {source,header:parsed.value.header,actual:read(parsed.value.header,parts.value.body,'externDeclaration')};
    };
    for(const [body,js,php] of [
      ['extern {JS expression: "x + 1"}',some({code:'x + 1',expression:true}),none],
      ['extern {PHP body: "return $x;", JS body: "return x;"}',some({code:'return x;',expression:false}),some({code:'return $x;',expression:false})],
      ['extern {PHP expression: "$x"}',none,some({code:'$x',expression:true})]
    ]){
      const item=inspect('native: x (Number) -> Number',body);
      assert.deepEqual(item.actual,{tag:'Ok',value:{header:item.header,js,php}},item.source);
    }
    for(const [header,types,body] of [
      ['native (T): x (T) -> T',['T'],'extern {JS expression: "x", PHP expression: "$x"}'],
      ['native (A, B): x (A), with: y (B) -> A',['A','B'],'extern {JS expression: "x", PHP expression: "$x"}'],
      ['native (T): x ([T]), with: y ([T]) -> [T]',['T'],'extern {JS expression: "x.concat(y)", PHP expression: "array_merge($x,$y)"}']
    ]){
      const item=inspect(header,body);
      assert.equal(item.actual.tag,'Ok',item.source);
      assert.deepEqual(item.actual.value.header.typeParameters,types);
      assert.deepEqual(item.actual.value.header,item.header);
      for(const target of ['js','php']){
        const compiled=bridge.compile(item.source,target,JSON.stringify({allowExterns:true}),false,undefined,true,false);
        assert.equal(compiled.ok,true,item.source+' '+compiled.message);
      }
    }
    for(const [header,body] of [
      ['native: x (Number) -> Number','extern {}'],
      ['native: x -> Number','extern {JS expression: "x"}'],
      ['native: x (Number)','extern {JS expression: "x"}'],
      ['native (Number)','extern {JS expression: "1"}'],
      ['native: long name (Number) -> Number','extern {JS expression: "1"}'],
      ['native: Error (Number) -> Number','extern {JS expression: "1"}'],
      ['native: _SERVER (Number) -> Number','extern {JS expression: "1"}'],
      ['native: __MIRAfoo (Number) -> Number','extern {JS expression: "1"}'],
      ['native: __miraHost (Number) -> Number','extern {JS expression: "1"}'],
      ['native: x (Number), and: x (Number) -> Number','extern {JS expression: "1"}'],
      ['native: x (Number) -> Number','extern {JS expression: " "}'],
      ['native: x (Number) -> Number','extern {JS statement: "x"}'],
      ['native: x (Number) -> Number','extern {Ruby expression: "x"}'],
      ['native: x (Number) -> Number','extern {JS expression: "x", JS body: "return x;"}'],
      ['native: x (Number) -> Number','extern {JS expression: "x",}']
    ]){
      const item=inspect(header,body);
      const compiled=bridge.compile(item.source,'js','{}',false,undefined,true,false);
      assert.equal(compiled.ok,false,item.source);
      const {code,message,line,column,endLine,endColumn}=compiled.diagnostic;
      assert.deepEqual(item.actual,{tag:'Err',value:{code,message,locations:[{line,column,endLine,endColumn}]}},item.source);
    }
  }
  // C4/C6.10f: the single declaration reader composes existing stages.
  {
    const env=tokens=>({tokens,fallback:tokens[0]??tokensOf('result')[0],types:[],aliases:[]});
    const readDecl=source=>read(env(tokensOf(source).slice(0,-1)),0,'parsedDeclaration');
    const some=value=>({tag:'Some',value});
    const none={tag:'None'};
    const ok=value=>({tag:'Ok',value});
    for(const source of ['log "hello"', '{| local = 1; local}', 'log "="']){
      const tokens=tokensOf(source).slice(0,-1);
      assert.deepEqual(readDecl(source),ok({tag:'ExpressionDecl',value:{origin:tokens[0],body:tokens}}),source);
    }
    for(const [source,tag,member] of [
      ['long value (Number) = 1','ValueDecl','valueHeader'],
      ['add: x, to: y = x + y','FunctionDecl','functionHeader'],
      ['identity (T): value (T) -> T = value','FunctionDecl','functionHeader'],
      ['native: x (Number) -> Number = extern {JS expression: "x", PHP body: "return $x;"}','ExternDecl','functionHeader'],
      ['native (T): x (T) -> T = extern {JS expression: "x", PHP body: "return $x;"}','ExternDecl','functionHeader']
    ]){
      const tokens=tokensOf(source).slice(0,-1);
      const parts=read(tokens,0,'declarationParts').value;
      const header=read(env(parts.header),0,member).value;
      const expected={header,body:parts.body};
      if(tag==='ExternDecl'){
        const native=read(header.header,parts.body,'externDeclaration').value;
        expected.js=native.js; expected.php=native.php;
        assert.deepEqual(native.js,some({code:'x',expression:true}));
        assert.deepEqual(native.php,some({code:'return $x;',expression:false}));
      }
      assert.deepEqual(readDecl(source),ok({tag,value:expected}),source);
    }
    // A word named extern without the brace is not dispatched as native.
    const ordinary=readDecl('result = extern');
    assert.equal(ordinary.value.tag,'ValueDecl');
    for(const source of [
      '= 1','result =','result = 1 = 2',
      'first, second = 1','first, = 1',', first = 1',
      'add: x, = 1','add: x,, to: y = 1',
      'result -> Unknown = 1','result -> Number = 1',
      'result -> Number, other = 1',
      'identity (T): x -> T = x',
      'native: x (Unknown) -> Unknown = extern {}',
      'native: x (Unknown) -> Number = extern {JS expression: "x"}',
      'native (Number) = extern {JS expression: "1"}',
      'native: x (Number) -> Number = extern {PHP expression: "$x", PHP expression: "$x"}'
    ]){
      const compiled=bridge.compile(source+';','js','{}',false,undefined,true,false);
      assert.equal(compiled.ok,false,source);
      const {code,message,line,column,endLine,endColumn}=compiled.diagnostic;
      assert.deepEqual(readDecl(source),{tag:'Err',value:{code,message,locations:[{line,column,endLine,endColumn}]}},source);
    }
  }
  // C4/C6.11a: compilation segmentation, nested delimiters, and the
  // completed prefix before a terminal scanner diagnostic.
  {
    const none={tag:'None'};
    const some=value=>({tag:'Some',value});
    const scan=tokens=>read(tokens,0,'compilationSegments');
    for(const sources of [
      [],
      ['result = 1'],
      ['first = 1','second = 2'],
      ['result = {| local = 1; local}','log "hello"'],
      ['result = {name: [";", "}", ")"]}','identity (T): x (T) -> T = x'],
      ['Items (T) := [T]','Choice :: Left | Right','identity: :: (Number) -> Number','identity: x = x'],
      ['native: x (Number) -> Number = extern {JS expression: "x; }", PHP body: "return $x;"}']
    ]){
      const source=';;'+sources.map(s=>s+';').join(' ; ')+';;';
      const tokens=tokensOf(source);
      const expected=[];
      let offset=2;
      for(const segment of sources){
        const count=tokensOf(segment).length-1;
        expected.push(tokens.slice(offset,offset+count));
        offset+=count+2;
      }
      assert.deepEqual(scan(tokens),{segments:expected,issue:none},source);
    }
    const prefix='first = 1; ';
    for(const [suffix,message,position] of [
      ['second = (1];','Unmatched closing delimiter ]',']'],
      ['second = 1);','Unmatched closing delimiter )',')'],
      ['second = {[1};','Unmatched closing delimiter }','}'],
      ['second = (1;','Unclosed delimiter','End'],
      ['second = 2','Expected ; after definition','last']
    ]){
      const source=prefix+suffix;
      const tokens=tokensOf(source);
      const segment=tokens.slice(0,3);
      const at=position==='End'?tokens.at(-1):position==='last'?tokens.at(-2):tokens.find(t=>t.value===position&&t.kind==='Symbol');
      const {line,column,endLine,endColumn}=at;
      assert.deepEqual(scan(tokens),{segments:[segment],issue:some({code:'source_error',message,locations:[{line,column,endLine,endColumn}]})},source);
      const compiled=bridge.compile(source,'js','{}',false,undefined,true,false);
      assert.equal(compiled.ok,false,source);
      assert.equal(compiled.diagnostic.message,message,source);
      assert.deepEqual([compiled.diagnostic.line,compiled.diagnostic.column,compiled.diagnostic.endLine,compiled.diagnostic.endColumn],[line,column,endLine,endColumn],source);
    }
    // A caller can still diagnose an earlier bad completed declaration
    // before reporting a later delimiter error.
    const malformed=tokensOf('= 1; second = (2;');
    const actual=scan(malformed);
    assert.deepEqual(actual.segments,[malformed.slice(0,2)]);
    assert.equal(actual.issue.value.message,'Unclosed delimiter');
    const first=actual.segments[0];
    const parsed=read({tokens:first,fallback:first[0],types:[],aliases:[]},0,'parsedDeclaration');
    assert.equal(parsed.value.message,'A definition needs a name, = and a body');
    const missing=some({code:'invalid_token_stream',message:'Compilation segments require an End token',locations:[]});
    assert.deepEqual(scan([]),{segments:[],issue:missing});
    const complete=tokensOf('first = 1;').slice(0,-1);
    assert.deepEqual(scan(complete),{segments:[complete.slice(0,-1)],issue:missing});
  }
  // C4/C6.11b: classify implementation segments with bootstrap marker
  // precedence, without resolving types or reading expression bodies.
  {
    const ok=value=>({tag:'Ok',value});
    const classify=tokens=>read(tokens,0,'classifiedSegment');
    for(const [source,tag,markerIndex] of [
      ['Items (T) := [T]','AliasSegment',4],
      ['Person :: {name: Text}','NominalSegment',1],
      ['Choice :: Left | Right','SumSegment',1],
      ['Option (T) :: | Some (T) | None','SumSegment',4],
      ['Nested :: ((Number) -> Text)','NominalSegment',1],
      ['Flag :: Text where _ == "|"','NominalSegment',1],
      ['identity: :: (Number) -> Number','SignatureSegment',-1],
      ['identity: ::','SignatureSegment',-1],
      ['result = {| local = 1; local}','OrdinarySegment',-1],
      ['result = ":: :="','OrdinarySegment',-1],
      ['result = {label: ":="}','OrdinarySegment',-1],
      ['log "hello"','OrdinarySegment',-1]
    ]){
      const tokens=tokensOf(source).slice(0,-1);
      const value=markerIndex<0?tokens:{header:tokens.slice(0,markerIndex),marker:tokens[markerIndex],body:tokens.slice(markerIndex+1)};
      assert.deepEqual(classify(tokens),ok({tag,value}),source);
    }
    for(const source of [
      ':= Number','Items :=','Items := Number :: Text',
      'identity: :: (Number) -> Number := Text',':: Number','Person ::'
    ]){
      const tokens=tokensOf(source).slice(0,-1);
      const compiled=bridge.compile(source+';','js','{}',false,undefined,true,false);
      assert.equal(compiled.ok,false,source);
      const {code,message,line,column,endLine,endColumn}=compiled.diagnostic;
      assert.deepEqual(classify(tokens),{tag:'Err',value:{code,message,locations:[{line,column,endLine,endColumn}]}},source);
    }
    assert.deepEqual(classify([]),{tag:'Err',value:{code:'invalid_token_stream',message:'Declaration classification requires a nonempty segment',locations:[]}});
    const unit=tokensOf('Items (T) := [T]; Choice :: Left | Right; identity: :: (Number) -> Number; identity: x = x;');
    const segments=read(unit,0,'compilationSegments');
    assert.equal(segments.issue.tag,'None');
    assert.deepEqual(segments.segments.map(item=>classify(item).value.tag),['AliasSegment','SumSegment','SignatureSegment','OrdinarySegment']);
  }
  // C4/C6.11c: aliases register transparent templates, not nominal
  // identities; local generic slots never escape to the outer name table.
  {
    const none={tag:'None'};
    const ok=value=>({tag:'Ok',value});
    const env={tokens:[],fallback:tokensOf('origin')[0],types:[],aliases:[]};
    const parts=source=>{
      const result=read(tokensOf(source).slice(0,-1),0,'classifiedSegment');
      assert.equal(result.value.tag,'AliasSegment',source);
      return result.value.value;
    };
    const register=(source,context=env)=>read(parts(source),context,'registeredAlias');
    let context=env;
    const cases=[
      ['Count := Number',{name:'Count',arity:0,body:cn}],
      ['Items (T) := [T]',{name:'Items',arity:1,body:cl(cv(-1))}],
      ['Pair (A, B) := {left: A, right: B}',{name:'Pair',arity:2,body:cc([pair('left',cv(-1)),pair('right',cv(-2))])}],
      ['Names := Items (Text)',{name:'Names',arity:0,body:cl(ct)}],
      ['Counter := Count',{name:'Counter',arity:0,body:cn}],
      ['Nested (X) := Items (X)',{name:'Nested',arity:1,body:cl(cv(-1))}]
    ];
    for(const [source,entry] of cases){
      const before=JSON.stringify(context);
      const next={...context,aliases:[...context.aliases,entry]};
      assert.deepEqual(register(source,context),ok({entry,context:next}),source);
      assert.equal(JSON.stringify(context),before);
      context=next;
    }
    assert.deepEqual(context.types,[]);
    const annotate=source=>{
      const tokens=tokensOf(source).slice(0,-1);
      return read({...context,tokens,fallback:tokens[0]},{allowProjection:true,prefix:none},'typeAnnotation');
    };
    assert.deepEqual(annotate('Pair (Text, Count)'),ok(cc([pair('left',ct),pair('right',cn)])));
    assert.deepEqual(annotate('Names'),ok(cl(ct)));
    assert.deepEqual(annotate('Nested (Number)'),ok(cl(cn)));
    assert.equal(annotate('T').tag,'Err');
    const source=cases.map(([text])=>text+';').join(' ')+' result (Pair (Text, Count)) = {left: "x", right: 1};';
    const parsed=bridge.parseBodies(source);
    assert.deepEqual(plain(parsed.errors),[],source);
    const unit=plain(parsed.projection);
    const index=unit.bodies.findIndex(body=>body.name==='result');
    assert.ok(index>=0);
    assert.deepEqual(unit.declarationAnnotations.find(d=>d.bodyIndex===index).resultType,[cc([pair('left',ct),pair('right',cn)])]);
    for(const declaration of [
      'Number := Unknown','Alias := Unknown','Self := Self',
      'Items (T, T) := [T]','Items (Number) := [Number]',
      'Items () := Number','Items (Items) := Number',
      'Projected := ~ Number','Forward := Later'
    ]){
      const compiled=bridge.compile(declaration+';','js','{}',false,undefined,true,false);
      assert.equal(compiled.ok,false,declaration);
      const {code,message,line,column,endLine,endColumn}=compiled.diagnostic;
      assert.deepEqual(register(declaration),{tag:'Err',value:{code,message,locations:[{line,column,endLine,endColumn}]}},declaration);
    }
    const count='Count := Number; ';
    const duplicate='Count := Unknown';
    const prefixTokens=tokensOf(count+duplicate).slice(0,-1);
    const segment=prefixTokens.slice(4);
    const classified=read(segment,0,'classifiedSegment').value.value;
    const compiled=bridge.compile(count+duplicate+';','js','{}',false,undefined,true,false);
    const {code,message,line,column,endLine,endColumn}=compiled.diagnostic;
    assert.deepEqual(read(classified,context,'registeredAlias'),{tag:'Err',value:{code,message,locations:[{line,column,endLine,endColumn}]}});
    const named={...env,types:[{name:'Existing',type:cn}]};
    assert.equal(register('Existing := Text',named).value.message,'Duplicate or reserved type Existing');
    assert.equal(register('Items (Existing) := Text',named).value.message,'Invalid or duplicate type parameter Existing');
    assert.equal(register('Items (Count) := Text',context).value.message,'Invalid or duplicate type parameter Count');
  }
  // C4/C6.11d: nominal identities, local templates and optional flat
  // grammar resolution, without mutating the caller's environment.
  {
    const none={tag:'None'}, some=value=>({tag:'Some',value}), ok=value=>({tag:'Ok',value});
    const named=(name,base)=>({tag:'CtNamed',value:{name,base}});
    const generic=(name,base,args)=>({tag:'CtParametricNamed',value:{name,base,arguments:args}});
    const env={tokens:[],fallback:tokensOf('origin')[0],types:[],aliases:[]};
    const identity={modulePath:none,overrides:[]};
    const parts=source=>{
      const result=read(tokensOf(source).slice(0,-1),0,'classifiedSegment');
      assert.equal(result.value.tag,'NominalSegment',source);
      return result.value.value;
    };
    const register=(source,context=env,ids=identity,prefix=none)=>read(parts(source),{env:context,identity:ids,prefix},'registeredNominal');
    let context=env;
    const cases=[
      ['Count :: Number','Count',named('Count',cn)],
      ['Other Count :: Number','Other Count',named('Other Count',cn)],
      ['Person :: {name: Text}','Person',named('Person',cc([pair('name',ct)]))],
      ['Box (T) :: {value: T}','Box',generic('Box',cc([pair('value',cv(-1))]),[cv(-1)])],
      ['Items (T) :: [T]','Items',generic('Items',cl(cv(-1)),[cv(-1)])],
      ['Pair (A, B) :: {left: A, right?: B}','Pair',generic('Pair',{tag:'CtOptionalRecord',value:{required:[pair('left',cv(-1))],optional:[pair('right',cv(-2))]}},[cv(-1),cv(-2)])],
      ['Derived :: Count','Derived',named('Derived',named('Count',cn))]
    ];
    for(const [source,name,type] of cases){
      const entry={name,type}, next={...context,types:[...context.types,entry]};
      const before=JSON.stringify(context);
      assert.deepEqual(register(source,context),ok({entry,context:next}),source);
      assert.equal(JSON.stringify(context),before);
      context=next;
    }
    const annotate=source=>{
      const tokens=tokensOf(source).slice(0,-1);
      return read({...context,tokens,fallback:tokens[0]},{allowProjection:true,prefix:none},'typeAnnotation');
    };
    assert.deepEqual(annotate('Box (Text)'),ok(generic('Box',cc([pair('value',ct)]),[ct])));
    assert.equal(annotate('T').tag,'Err');
    assert.notDeepEqual(annotate('Count'),annotate('Other Count'));
    const moduleIds={modulePath:some('Domain / Data'),overrides:[]};
    assert.deepEqual(register('Count :: Number',env,moduleIds).value.entry,{name:'Count',type:named('Domain / Data / Count',cn)});
    const overridden={...moduleIds,overrides:[{name:'Count',identity:'Public / Count'}]};
    assert.deepEqual(register('Count :: Number',env,overridden).value.entry,{name:'Count',type:named('Public / Count',cn)});
    const source=cases.map(([text])=>text+';').join(' ')+' result (Box (Text)) = {value: "x"};';
    const parsed=bridge.parseBodies(source);
    assert.deepEqual(plain(parsed.errors),[],source);
    const unit=plain(parsed.projection);
    const index=unit.bodies.findIndex(body=>body.name==='result');
    assert.ok(index>=0);
    assert.deepEqual(unit.declarationAnnotations.find(d=>d.bodyIndex===index).resultType,[generic('Box',cc([pair('value',ct)]),[ct])]);
    for(const declaration of [
      'Number :: Unknown','Self :: Self','Box (T) :: T',
      'Box (T) :: Number','Box (T) :: (T) -> T',
      'Box (T) :: [T] where (length of: _) > 0',
      'Box (T, T) :: [T]','Box (T) :: Text where matches: _, grammar: digits',
      'Projected :: ~ Number','Forward :: Later'
    ]){
      const compiled=bridge.compile(declaration+';','js','{}',false,undefined,true,false);
      assert.equal(compiled.ok,false,declaration);
      const {code,message,line,column,endLine,endColumn}=compiled.diagnostic;
      assert.deepEqual(register(declaration),{tag:'Err',value:{code,message,locations:[{line,column,endLine,endColumn}]}},declaration);
    }
    assert.equal(register('Count :: Unknown',context).value.message,'Duplicate or reserved type Count');
    const aliased={...env,aliases:[{name:'List Alias',arity:1,body:cl(cv(-1))}]};
    assert.deepEqual(register('Items (T) :: List Alias (T)',aliased).value.entry.type,generic('Items',cl(cv(-1)),[cv(-1)]));
    assert.equal(register('List Alias :: Number',aliased).value.message,'Duplicate or reserved type List Alias');
    const grammarDefinition='digit = character in: "0123456789"; digits = one or more of: digit;';
    const preceding=bridge.grammarSource()+'\n'+grammarDefinition;
    const grammarParsed=bridge.parseBodies(preceding);
    assert.deepEqual(plain(grammarParsed.errors),[]);
    const checked=bridge.check(preceding);
    assert.equal(checked.ok,true,checked.message);
    const prefix=some(ok({declarations:plain(grammarParsed.projection.bodies).map(d=>({name:d.name,kind:d.kind,parameters:d.parameters,body:d.body,scalar:none,origin:[d.origin]})),types:JSON.parse(checked.output).map(d=>({name:d.name,type:d.type}))}));
    const grammar='Digits :: Text where matches: _, grammar: digits';
    const result=register(grammar,env,identity,prefix);
    assert.equal(result.tag,'Ok',JSON.stringify(result));
    const legacy=bridge.ast(preceding+' '+grammar+'; result = validate: ("123"), as: (Digits), then: {n | n}, else: {e | ""};');
    assert.equal(legacy.ok,true,legacy.message);
    const table=JSON.parse(legacy.output).definitions.find(b=>b.name==='result').body.grammar;
    const report=bridge.grammarAnalyze(grammarDefinition,'digits','123');
    assert.equal(report.ok,true,report.message);
    assert.deepEqual(result.value.entry.type,named('Digits',{tag:'CtGrammarRefined',value:{name:'digits',machine:{...table,nfaStates:JSON.parse(report.output).nfaStates}}}));
    assert.equal(register(grammar,env,moduleIds,prefix).value.message,'Grammar refinement requires a flat nominal declaration');
    assert.equal(register('Digits (T) :: Text where matches: _, grammar: digits',env,identity,prefix).value.message,'Grammar refinement requires a flat nominal declaration');
  }
  // C4/C6.11e: finite recursive references, alternative provenance,
  // and native encoding metadata (constructor synthesis is separate).
  {
    const none={tag:'None'}, some=value=>({tag:'Some',value});
    const env={tokens:[],fallback:tokensOf('origin')[0],types:[],aliases:[]};
    const settings={identity:{modulePath:none,overrides:[]},key:'tree'};
    const register=(source,context=env,opts=settings)=>{
      const result=read(tokensOf(source).slice(0,-1),0,'classifiedSegment');
      assert.equal(result.value.tag,'SumSegment',source);
      return read(result.value.value,{env:context,settings:opts},'registeredSum');
    };
    const source='Tree (T) :: Leaf (T) | Branch ([Tree (T)]) | Empty';
    const result=register(source);
    assert.equal(result.tag,'Ok',JSON.stringify(result));
    const {entry,context,registry,alternatives}=result.value;
    const payloads=[{tag:'Leaf',type:cv(-1)},{tag:'Branch',type:cl(cr([cv(-1)]))}];
    assert.deepEqual(registry,{key:'tree',name:'Tree',nullary:['Empty'],payloads});
    assert.deepEqual(entry,{name:'Tree',type:{tag:'CtSum',value:{name:'Tree',declaration:'tree',arguments:[cv(-1)],nullary:['Empty'],payloads}}});
    assert.deepEqual(context,{...env,types:[entry]});
    assert.deepEqual(alternatives.map(a=>[a.tag,a.payload,a.encoding]),[['Leaf',some(cv(-1)),none],['Branch',some(cl(cr([cv(-1)]))),none],['Empty',none,none]]);
    const tokens=tokensOf(source);
    assert.deepEqual(alternatives.map(a=>a.origin),['Leaf','Branch','Empty'].map(tag=>tokens.find(t=>t.value===tag)));
    const legacy=bridge.parseBodies(source+'; result = Leaf: 1;');
    assert.deepEqual(plain(legacy.errors),[]);
    const map=plain(legacy.projection).sumMaps[0];
    const expected=JSON.parse(JSON.stringify(registry).replaceAll('"tree"',JSON.stringify(map.key)));
    assert.deepEqual({...expected,payloads:expected.payloads.sort((a,b)=>a.tag.localeCompare(b.tag))},map);
    const encoded=register('Native :: A = "yes" | B = -1 | C (Boolean) = _');
    assert.equal(encoded.tag,'Ok',JSON.stringify(encoded));
    assert.deepEqual(encoded.value.alternatives.map(a=>a.encoding),[some({tag:'NativeText',value:'yes'}),some({tag:'NativeInteger',value:'-1'}),some({tag:'NativePayload',value:'boolean'})]);
    assert.deepEqual(register('One :: | Only').value.registry.nullary,['Only']);
    for(const declaration of [
      'Bad :: Left |','Bad :: | | Right','Bad :: lower | Right',
      'Bad :: Left | Left','Bad :: Left (Unknown) | Right',
      'Bad (T) :: Left (Bad (Text)) | Right',
      'Bad (T) :: Left = 1 | Right = 2',
      'Bad :: Left = _ | Right = 2',
      'Bad :: Left ([Number]) = _ | Right = 2',
      'Bad :: Left (Number) = 1 | Right = 2',
      'Bad :: Left = 9007199254740992 | Right = 2',
      'Bad :: Left = 1.5 | Right = 2',
      'Bad :: Left = 1 - | Right = 2',
      'Bad :: Left = -0 | Right = 0',
      'Bad :: Left = "x" | Right = "x"',
      'Bad :: Left (Number) = _ | Right (Integer) = _',
      'Bad :: Left = 1 | Right',
      'Bad :: Left (Number) = _ | Right = 2'
    ]){
      const compiled=bridge.compile(declaration+';','js','{}',false,undefined,true,false);
      assert.equal(compiled.ok,false,declaration);
      const {code,message,line,column,endLine,endColumn}=compiled.diagnostic;
      assert.deepEqual(register(declaration),{tag:'Err',value:{code,message,locations:[{line,column,endLine,endColumn}]}},declaration);
    }
    assert.equal(register('Tree :: First | Second',context).value.message,'Duplicate or reserved type Tree');
    assert.deepEqual(env.types,[]);
  }
  // C4/C6.11f: constructor synthesis preserves logical Variant bodies,
  // annotation origins and the separate native scalar expression.
  {
    const none={tag:'None'}, some=value=>({tag:'Some',value});
    const env={tokens:[],fallback:tokensOf('origin')[0],types:[],aliases:[]};
    const settings={identity:{modulePath:none,overrides:[]},key:'sum'};
    const register=(source,opts=settings)=>{
      const classified=read(tokensOf(source).slice(0,-1),0,'classifiedSegment');
      assert.equal(classified.value.tag,'SumSegment',source);
      const registered=read(classified.value.value,{env,settings:opts},'registeredSum');
      assert.equal(registered.tag,'Ok',JSON.stringify(registered));
      return registered.value;
    };
    const synthesize=declaration=>read(declaration,0,'sumConstructors');
    const anchorOf=({line,column,endLine,endColumn})=>({line,column,endLine,endColumn});
    // Projection canonicalizes maps; source alternative order stays intact.
    const normalize=value=>Array.isArray(value)?value.map(normalize):value&&typeof value==='object'
      ?Object.fromEntries(Object.entries(value).map(([key,item])=>[
        key, key==='nullary'?item.slice().sort():key==='payloads'?item.slice().sort((a,b)=>a.tag.localeCompare(b.tag)).map(normalize):normalize(item)
      ])):value;
    for(const source of [
      'Choice :: Right | Left',
      'Option (T) :: Some (T) | None',
      'Tree (T) :: Leaf (T) | Branch ([Tree (T)]) | Empty',
      'Reply :: Error Message (Text) | No Reply'
    ]){
      const legacy=bridge.parseBodies(source+';');
      assert.deepEqual(plain(legacy.errors),[],source);
      const projection=plain(legacy.projection);
      const registered=register(source,{...settings,key:projection.sumMaps[0].key});
      const actual=synthesize(registered);
      const sum=registered.entry.type;
      assert.equal(actual.length,registered.alternatives.length);
      assert.deepEqual(projection.bodies.map(d=>d.name),actual.map(d=>d.header.name),source);
      for(let i=0;i<actual.length;i++){
        const d=actual[i], alt=registered.alternatives[i], origin=alt.origin;
        const unary=alt.payload.tag==='Some';
        assert.deepEqual(d,{
          header:{name:alt.tag+(unary?':':''),origin,parameters:unary?[{name:'payload',origin,annotation:alt.payload,typeOrigin:none}]:[],
            typeParameters:[],result:some(sum),resultOrigin:some(origin),publicSignature:false},
          labels:unary?[alt.tag]:[],
          body:unary?{tag:'AstVariant',value:{sum,tag:alt.tag,payload:{tag:'AstName',value:'payload'}}}:{tag:'AstVariantNullary',value:{sum,tag:alt.tag}},
          scalar:none
        },source);
        assert.deepEqual(normalize({name:d.header.name,kind:unary?'Function':'Value',labels:d.labels,parameters:d.header.parameters.map(p=>p.name),origin:anchorOf(origin),body:d.body}),normalize(projection.bodies[i]),source);
        assert.deepEqual(normalize({bodyIndex:i,typeParameters:[],parameterTypes:unary?[[alt.payload.value]]:[],resultType:[sum],resultAnchor:[anchorOf(origin)],parameterAnchors:unary?[anchorOf(origin)]:[],publicSignature:false}),normalize(projection.declarationAnnotations[i]),source);
      }
    }
    const encoded=register('Native :: A = "yes" | B = -1 | C (Boolean) = _');
    const before=JSON.stringify(encoded);
    const constructors=synthesize(encoded);
    assert.deepEqual(constructors.map(d=>d.scalar),[
      some({tag:'AstText',value:'yes'}),some({tag:'AstNumeric',value:'-1'}),some({tag:'AstName',value:'payload'})
    ]);
    assert.deepEqual(constructors.map(d=>d.body.tag),['AstVariantNullary','AstVariantNullary','AstVariant']);
    assert.ok(constructors.every(d=>JSON.stringify(d.header.result)===JSON.stringify(some(encoded.entry.type))));
    assert.equal(JSON.stringify(encoded),before);
    const zero=register('Switch :: Off = -0 | On = 1');
    assert.deepEqual(synthesize(zero).map(d=>d.scalar),[some({tag:'AstNumeric',value:'0'}),some({tag:'AstNumeric',value:'1'})]);
    const qualified=register('Choice :: Left | Right (Number)',{...settings,identity:{modulePath:some('Domain'),overrides:[]}});
    assert.deepEqual(synthesize(qualified).map(d=>d.header.name),['Left','Right:']);
    assert.equal(synthesize(qualified)[0].header.result.value.value.name,'Domain / Choice');
  }
  // C4/C6.11g: sequential declaration integration and error precedence.
  {
    const none={tag:'None'}, some=value=>({tag:'Some',value});
    const options={identity:{modulePath:none,overrides:[]},keyPrefix:'local'};
    const unit=(source,opts=options,types=[],aliases=[])=>{
      const tokens=tokensOf(source);
      return read({tokens,fallback:tokens[0],types,aliases},opts,'compilationUnit');
    };
    const source='Count := Number; Box :: {value: Count}; Choice :: Left (Count) | Right; double: :: (Count) -> Count; double: x = x + x; result (Box) = {value: 1}; double: 1;';
    const parsed=unit(source);
    assert.equal(parsed.tag,'Ok',JSON.stringify(parsed));
    const {context,definitions,signatures,sumMaps}=parsed.value;
    assert.deepEqual(context.aliases,[{name:'Count',arity:0,body:cn}]);
    assert.deepEqual(context.types.map(t=>t.name),['Box','Choice']);
    assert.deepEqual(definitions.map(d=>d.header.tag==='Some'?d.header.value.name:'<expression>'),['Left:','Right','double:','result','<expression>']);
    assert.deepEqual(definitions.map(d=>d.body.tag),['UnitSynthesized','UnitSynthesized','UnitTokens','UnitTokens','UnitTokens']);
    assert.deepEqual(definitions[4].body.value.map(t=>t.value),['double',':','1']);
    assert.equal(sumMaps[0].key,'local:Choice');
    assert.deepEqual(definitions[2].header.value.parameters[0].annotation,some(cn));
    assert.deepEqual(definitions[2].header.value.result,some(cn));
    assert.equal(definitions[2].header.value.publicSignature,false);
    assert.equal(signatures.length,1);
    const legacy=bridge.parseBodies(source);
    assert.deepEqual(plain(legacy.errors),[],source);
    const projection=plain(legacy.projection);
    assert.deepEqual(definitions.map(d=>d.header.tag==='Some'?d.header.value.name:'<expression>'),projection.bodies.map(d=>d.name));
    for(let i=2;i<4;i++){
      const header=definitions[i].header.value, expected=projection.declarationAnnotations[i];
      assert.deepEqual(header.parameters.map(p=>p.annotation.tag==='Some'?[p.annotation.value]:[]),expected.parameterTypes);
      assert.deepEqual(header.result.tag==='Some'?[header.result.value]:[],expected.resultType);
    }
    const empty=unit(';;;');
    assert.equal(empty.tag,'Ok');
    assert.deepEqual(empty.value.definitions,[]);
    const ext=unit('native: x (Number) -> Number = extern {JS expression: "x", PHP body: "return $x;"};');
    assert.equal(ext.tag,'Ok',JSON.stringify(ext));
    assert.deepEqual(ext.value.definitions[0].body.value.js,some({code:'x',expression:true}));
    for(const bad of [
      'Count := Missing; second = (2;',
      'Count := Number; Count :: Unknown;',
      'f: :: (Number) -> Number; f: :: (Number) -> Number; later = (1;',
      'f: :: (Number) -> Number; later = (1;',
      'f: :: (Number) -> Number;',
      'f: :: (Number) -> Number; f: x = x; f: y = y;',
      'f: :: (Number) -> Number; f: x (Text) -> Number = 1;',
      'Choice :: Left (Number) | Right; Left: :: (Number) -> Choice;',
      'f: :: (Number) -> Number; f: x (Number) -> Number = extern {JS expression: "x"};',
      'result (Later) = 1; Later := Number;',
      'result = 1; second = (2;'
    ]){
      const compiled=bridge.compile(bad,'js','{}',false,undefined,true,false);
      assert.equal(compiled.ok,false,bad);
      const {code,message,line,column,endLine,endColumn}=compiled.diagnostic;
      assert.deepEqual(unit(bad),{tag:'Err',value:{code,message,locations:[{line,column,endLine,endColumn}]}},bad);
    }
    const imported=[{name:'Imported',type:cn}];
    const seeded=unit('Local :: Imported; result (Local) = 1;',options,imported);
    assert.equal(seeded.tag,'Ok');
    assert.deepEqual(seeded.value.context.types[0],imported[0]);
    const qualified=unit('Choice :: Left | Right; Other :: First | Second;',{...options,identity:{modulePath:some('Domain'),overrides:[]}});
    assert.equal(qualified.tag,'Ok');
    assert.deepEqual(qualified.value.sumMaps.map(m=>[m.key,m.name]),[['local:Choice','Domain / Choice'],['local:Other','Domain / Other']]);
  }
  // C4/C6.12a: expression syntax policy independent of resolution.
  {
    const none={tag:'None'}, some=value=>({tag:'Some',value}), ok=value=>({tag:'Ok',value});
    const ast=(tag,value)=>({tag,value}), hole={tag:'AstPlaceholder'};
    const number=value=>ast('AstNumeric',value), name=value=>ast('AstName',value);
    const binary=(symbol,left,right)=>ast('AstBinary',{symbol,left,right});
    const field=(record,key)=>ast('AstFieldGet',{record,key});
    const op=(symbol,left,right)=>ast('AstOperatorSection',{symbol,left,right});
    const block=(parameters,body)=>ast('AstBlock',{parameters,body});
    const token=value=>tokensOf(value)[0];
    const anchorOf=({line,column,endLine,endColumn})=>({line,column,endLine,endColumn});
    const issue=(message,at)=>({code:'source_error',message,locations:[anchorOf(at)]});
    for(const symbol of ['+','-','*','/','%','>>','==','!=','<','>','<=','>=','AND','OR','NOT','~','~?',':','(',')','[','{']){
      const binary=['+','-','*','/','%','>>','==','!=','<','>','<=','>='].includes(symbol);
      assert.deepEqual(read(token(symbol),0,'operatorFacts'),{binary,value:(binary&&symbol!=='>>')||['AND','OR','NOT'].includes(symbol),primary:['(','[','{'].includes(symbol)},symbol);
    }
    for(const source of ['hello','true','42','"AND"']) assert.deepEqual(read(token(source),0,'operatorFacts'),{binary:false,value:false,primary:true});
    const body=source=>{
      const parsed=bridge.parseBodies('result = '+source+';');
      assert.deepEqual(plain(parsed.errors),[],source);
      return plain(parsed.projection.bodies[0].body);
    };
    for(const symbol of ['+','-','*','/','%','==','!=','<','>','<=','>=','AND','OR','NOT']){
      assert.deepEqual(read(token(symbol),0,'operatorValue'),ok(body('('+symbol+')')),symbol);
    }
    const at=token(')');
    for(const [expr,source] of [
      [binary('+',hole,number('2.50')),'(_ + 2.50)'],
      [binary('-',number('1'),hole),'(1 - _)'],
      [field(hole,'hours'),'(_ ~ hours)'],
      [binary('+',number('1'),number('2')),'(1 + 2)']
    ]) assert.deepEqual(read(expr,at,'expressionSection'),ok(body(source)),source);
    assert.deepEqual(read(hole,at,'expressionSection'),{tag:'Err',value:issue("Placeholder '_' requires an operator section",at)});
    assert.deepEqual(read(binary('+',field(hole,'hours'),number('2')),at,'expressionSection'),{tag:'Err',value:issue('Complex placeholders require blocks; use a named function for now',at)});
    for(const [expr,source] of [
      [number('2'),'1 >> 2'],
      [op('+',hole,hole),'1 >> (+)'],
      [block([],number('1')),'1 >> {| 1}'],
      [block(['a','b'],name('a')),'1 >> {a,b | a}'],
      [ast('AstFieldAccessor','hours'),'() >> field "hours"']
    ]){
      const parsed=bridge.parseBodies('result = '+source+';');
      const errors=plain(parsed.errors);
      assert.equal(errors.length,1,source);
      const pipe=tokensOf('result = '+source+';').find(t=>t.value==='>>');
      assert.deepEqual(read(expr,{arity:source.startsWith('()')?0:1,token:pipe},'pipelineIssue'),some(errors[0]),source);
    }
    for(const expr of [name('f'),field(name('r'),'f'),op('+',hole,number('1')),block(['x'],name('x'))]){
      assert.deepEqual(read(expr,{arity:1,token:at},'pipelineIssue'),none);
      assert.equal(read(expr,0,'potentialCallable'),true);
    }
    assert.equal(read(number('1'),0,'potentialCallable'),false);
    assert.equal(read(hole,0,'potentialCallable'),false);
    assert.deepEqual(read(block(Array.from({length:12},(_,i)=>'p'+i),number('1')),{arity:1,token:at},'pipelineIssue'),some(issue('Pipeline needs a unary block; this block has 12 parameters',at)));
  }
  // C4/C6.12b: atomic primary syntax and explicit deferred branches.
  {
    const ok=value=>({tag:'Ok',value});
    const ast=(tag,value)=>({tag,value});
    const env=source=>{
      const tokens=tokensOf(source);
      return {tokens,fallback:tokens[0],types:[],aliases:[]};
    };
    const primary=(context,start=0,localPlaceholder=false,allowPlaceholder=false)=>read(context,{start,localPlaceholder,allowPlaceholder},'primaryExpression');
    const atom=(expression,next,anchor,ranged=false,lexicalReference=false)=>ok(ast('PrimaryAtom',{expression,next,anchor,ranged,lexicalReference}));
    const body=source=>{
      const result=bridge.parseBodies('result = '+source+';');
      assert.deepEqual(plain(result.errors),[],source);
      return plain(result.projection.bodies[0].body);
    };
    for(const [source,next,at,ranged] of [
      ['2.50',1,0,false],['"hello"',1,0,false],['""',1,0,false],
      ['true',1,0,false],['false',1,0,false],['field "long key"',2,0,true],
      ['field "AND"',2,0,true],['(+)',3,1,false],['(NOT)',3,1,false],['(OR)',3,1,false]
    ]){
      const context=env(source);
      assert.deepEqual(primary(context),atom(body(source),next,context.tokens[at],ranged),source);
    }
    const offset=env('before 2.50 + 1');
    assert.deepEqual(primary(offset,1),atom(ast('AstNumeric','2.50'),2,offset.tokens[1]));
    const hole=env('_');
    assert.deepEqual(primary(hole,0,false,true),atom({tag:'AstPlaceholder'},1,hole.tokens[0]));
    assert.deepEqual(primary(hole,0,true,true),atom(ast('AstName','_'),1,hole.tokens[0],false,true));
    assert.deepEqual(primary(hole,0,true,false),atom(body('{_ | _}').value.body,1,hole.tokens[0],false,true));
    for(const [source,tag] of [
      ['[1,2]','PrimarySequence'],['{x: 1}','PrimaryBrace'],['{x | x}','PrimaryBrace'],
      ['(1 + 2)','PrimaryGroup'],['(>>)','PrimaryGroup'],['(x)','PrimaryGroup'],
      ['field key','PrimaryWord'],['name','PrimaryWord'],['if (true)','PrimaryWord'],
      ['match: x','PrimaryWord'],['validate: x','PrimaryWord']
    ]) assert.deepEqual(primary(env(source)),ok({tag}),source);
    for(const source of ['_', '()', '+']){
      const full='result = '+source+';';
      const legacy=plain(bridge.parseBodies(full).errors);
      assert.equal(legacy.length,1,source);
      const context=env(full);
      assert.deepEqual(primary(context,2),{tag:'Err',value:legacy[0]},source);
    }
    assert.equal(primary(env('1'),-1).value.code,'invalid_token_stream');
    assert.equal(primary(env('1'),99).value.code,'invalid_token_stream');
    const key=(context,start=0,diagnostic='Expected key')=>read(context,{start,diagnostic},'literalKey');
    for(const [source,expected,next] of [
      ['long key + 1','long key',2],['"long key" other','long key',1],
      ['true where :','true where',2],['"" + 1','',1],['"AND"','AND',1]
    ]) assert.deepEqual(key(env(source)),ok({key:expected,next}),source);
    const keyOffset=env('prefix long key :');
    assert.deepEqual(key(keyOffset,1),ok({key:'long key',next:3}));
    for(const source of ['result = {a: 1} ~ 2;','result = {a: 1} ~ +;']){
      const legacy=plain(bridge.parseBodies(source).errors);
      assert.equal(legacy.length,1,source);
      const context=env(source), start=context.tokens.findIndex(t=>t.value==='~')+1;
      assert.deepEqual(key(context,start,'Expected a field name after ~'),{tag:'Err',value:legacy[0]},source);
    }
    const end=env('x');
    assert.equal(key(end,1).value.message,'Expected key');
    assert.equal(key(end,99).value.code,'invalid_token_stream');
  }
  // C4/C6.12c: precedence layers consume the explicit operand reader.
  {
    const env=source=>{const tokens=tokensOf(source);return {tokens,fallback:tokens[0],types:[],aliases:[]};};
    const parse=(context,start=0)=>read(context,start,'expressionPrecedence');
    const withOperands=(context,operands,start=0)=>read(context,{start,operands},'precedenceOperands');
    const legacy=source=>{
      const parsed=bridge.parseBodies('result = '+source+';');
      assert.deepEqual(plain(parsed.errors),[],source);
      return plain(parsed.projection.bodies[0].body);
    };
    for(const source of [
      '1 + 2 * 3','8 - 3 - 1','2 + 3 == 5','true OR false AND true',
      'NOT true AND false OR true','NOT NOT false','NOT 2 == 3',
      '4 >> (_ + 2)' // grouped section is covered with an explicit operand below
    ].slice(0,-1)){
      const context=env(source), result=parse(context);
      assert.equal(result.tag,'Ok',JSON.stringify(result));
      assert.deepEqual(result.value.expression,legacy(source),source);
      assert.equal(result.value.next,context.tokens.length-1,source);
    }
    const mixed=env('1 + 2 * 3');
    const result=parse(mixed).value;
    assert.deepEqual(result.operators,[{anchor:mixed.tokens[1],first:0,next:3,path:[0]},{anchor:mixed.tokens[3],first:0,next:5,path:[]}]);
    const bool=env('NOT true AND false OR true');
    assert.deepEqual(parse(bool).value.operators,[{anchor:bool.tokens[0],first:0,next:2,path:[0,0]},{anchor:bool.tokens[2],first:0,next:4,path:[0]},{anchor:bool.tokens[4],first:0,next:6,path:[]}]);
    const prefix=env('prefix 1 + 2, next');
    assert.equal(parse(prefix,1).value.next,4);
    assert.deepEqual(parse(prefix,1).value.expression,legacy('1 + 2'));
    for(const source of ['1 >> 2','1 >> (+)','() >> (+)','() + 1','1 + +']){
      const full='result = '+source+';', context=env(full);
      const errors=plain(bridge.parseBodies(full).errors);
      assert.equal(errors.length,1,source);
      assert.deepEqual(parse(context,2),{tag:'Err',value:errors[0]},source);
    }
    for(const [source,operands] of [
      ['4 >> (_ + 2)',[[0,1,'4'],[2,7,'(_ + 2)']]],
      ['() >> {| 42}',[[3,7,'{| 42}']]],
      ['(1 + 2) * 3',[[0,5,'1 + 2'],[6,7,'3']]],
      ['{value: 1} ~ value + 2',[[0,7,'{value: 1} ~ value'],[8,9,'2']]]
    ]){
      const context=env(source);
      const supplied=operands.map(([start,next,expr])=>({start,read:{expression:legacy(expr),next,operators:[],provenance:[],sumMaps:[]}}));
      const actual=withOperands(context,supplied);
      assert.equal(actual.tag,'Ok',JSON.stringify(actual));
      assert.deepEqual(actual.value.expression,legacy(source),source);
      assert.equal(actual.value.next,context.tokens.length-1,source);
    }
    const invalid=env('1');
    assert.equal(withOperands(invalid,[{start:0,read:{expression:legacy('1'),next:0,operators:[],provenance:[],sumMaps:[]}}]).value.code,'invalid_token_stream');
    assert.equal(parse(invalid,-1).value.code,'invalid_token_stream');
  }
  // C4/C6.12d: application, postfix fields and Option template validation.
  {
    const ast=(tag,value)=>({tag,value}), number=value=>ast('AstNumeric',value);
    const env=(source,types=[],aliases=[])=>{const tokens=tokensOf(source);return {tokens,fallback:tokens[0],types,aliases};};
    const operand=(start,next,expression)=>({start,read:{expression,next,operators:[],provenance:[],sumMaps:[]}});
    const readFields=(context,operands,start=0)=>read(context,{start,operands},'fieldApplication');
    const composed=(context,operands,start=0)=>read(context,{start,operands},'composedPrecedence');
    const legacy=(source,prefix='')=>{
      const parsed=bridge.parseBodies(prefix+'result = '+source+';');
      assert.deepEqual(plain(parsed.errors),[],source);
      return plain(parsed.projection.bodies.at(-1).body);
    };
    const source='{value: {inner: 1}} ~ value ~ inner + 2';
    const context=env(source);
    const first=context.tokens.findIndex(t=>t.value==='~');
    const plus=context.tokens.findIndex(t=>t.value==='+');
    const base=operand(0,first,legacy('{value: {inner: 1}}'));
    const fields=readFields(context,[base]);
    assert.deepEqual(fields.value.expression,legacy('{value: {inner: 1}} ~ value ~ inner'));
    assert.equal(fields.value.next,plus);
    const second=context.tokens.findIndex((t,i)=>i>first&&t.value==='~');
    assert.deepEqual(fields.value.operators,[{anchor:context.tokens[first+1],first:0,next:second,path:[0]},{anchor:context.tokens[second+1],first:0,next:plus,path:[]}]);
    const combined=composed(context,[base,operand(plus+1,plus+2,number('2'))]);
    assert.deepEqual(combined.value.expression,legacy(source));
    assert.equal(combined.value.next,context.tokens.length-1);
    const applySource='{x | {y | x + y}} 2 3';
    const app=env(applySource);
    const arg=app.tokens.findIndex(t=>t.kind==='Number'&&t.value==='2');
    const applied=readFields(app,[operand(0,arg,legacy('{x | {y | x + y}}')),operand(arg,arg+1,number('2')),operand(arg+1,arg+2,number('3'))]);
    assert.deepEqual(applied.value.expression,legacy(applySource));
    assert.deepEqual(applied.value.operators,[{anchor:app.tokens[arg],first:0,next:arg+1,path:[0]},{anchor:app.tokens[arg+1],first:0,next:arg+2,path:[]}]);
    const stop=env('1 2');
    assert.equal(readFields(stop,[operand(0,1,number('1'))]).value.next,1);
    const zeroSource='result = {| 1} 2;';
    const zero=env(zeroSource), zeroArg=zero.tokens.findIndex(t=>t.value==='2');
    assert.deepEqual(readFields(zero,[operand(2,zeroArg,legacy('{| 1}'))],2),{tag:'Err',value:plain(bridge.parseBodies(zeroSource).errors)[0]});
    const prefix='Option (T) :: Some (T) | None; ';
    const safeSource='{a: 1} ~? a';
    const safeAst=legacy(safeSource,prefix);
    const template=safeAst.value.option;
    const safe=env(safeSource,[{name:'Option',type:template}]);
    const op=safe.tokens.findIndex(t=>t.value==='~?');
    const supplied=[operand(0,op,legacy('{a: 1}'))];
    assert.deepEqual(readFields(safe,supplied).value.expression,safeAst);
    const error=message=>({tag:'Err',value:{code:'source_error',message,locations:[{line:safe.tokens[op].line,column:safe.tokens[op].column,endLine:safe.tokens[op].endLine,endColumn:safe.tokens[op].endColumn}]}});
    const expected=error('Safe field access requires Option (T) :: Some (T) | None');
    for(const invalid of [
      [],[{name:'Option',type:{tag:'CtNumber'}}],
      [{name:'Option',type:{...template,value:{...template.value,arguments:[{tag:'CtVariable',value:1}]}}}],
      [{name:'Option',type:{...template,value:{...template.value,payloads:[{tag:'Some',type:{tag:'CtVariable',value:-2}}]}}}]
    ]) assert.deepEqual(readFields({...safe,types:invalid},supplied),expected);
    assert.deepEqual(readFields({...safe,types:[],aliases:[{name:'Option',arity:1,body:template}]},supplied),expected);
    const bad=env('result = {a: 1} ~? 2;');
    const badOp=bad.tokens.findIndex(t=>t.value==='~?');
    assert.deepEqual(readFields(bad,[operand(2,badOp,legacy('{a: 1}'))],2),{tag:'Err',value:plain(bridge.parseBodies('result = {a: 1} ~? 2;').errors)[0]});
    const noAdvance=env('1');
    assert.equal(readFields(noAdvance,[operand(0,0,number('1'))]).value.code,'invalid_token_stream');
  }
  // C4/C6.12e: longest word match, lexical shadowing and canonical references.
  {
    const env=source=>{const tokens=tokensOf(source);return {tokens,fallback:tokens[0],types:[],aliases:[]};};
    const empty={locals:[],globals:[],hostValues:[],hostCallables:[],pending:[]};
    const match=(context,name,start=0)=>read(context,{name,start},'matchedName');
    const resolve=(context,scope,start=0)=>read(context,{scope,start},'resolvedName');
    const name=value=>({tag:'AstName',value}), host=value=>({tag:'AstHostRef',value});
    const none={tag:'None'}, some=value=>({tag:'Some',value});
    const ok=(context,spelling,expression,reference,next,start=0)=>({tag:'Ok',value:{name:spelling,expression,reference:{tag:reference},binding:{tag:'None'},next,anchor:context.tokens[start]}});
    const context=env('before total   hours + 1');
    assert.deepEqual(match(context,'total hours',1),some(3));
    assert.deepEqual(match(context,'total',1),some(2));
    for(const spelling of ['total hour','total hours extra','total  hours','total hours +','']) assert.deepEqual(match(context,spelling,1),none,spelling);
    assert.deepEqual(match(env('"total" hours'),'total hours'),none);
    assert.deepEqual(match(context,'total',-1),none);
    const scope={...empty,locals:[{name:'total',binding:{tag:'None'}}],globals:[{name:'total hours',canonical:'Billing / total hours'}],hostValues:['total']};
    assert.deepEqual(resolve(context,scope,1),ok(context,'total hours',name('Billing / total hours'),'GlobalReference',3,1));
    const exact=env('total hours');
    const shadow={...scope,locals:[{name:'total hours',binding:{tag:'None'}},{name:'total',binding:{tag:'None'}}]};
    assert.deepEqual(resolve(exact,shadow),ok(exact,'total hours',name('total hours'),'LocalReference',2));
    const external=env('external value');
    assert.deepEqual(resolve(external,{...empty,hostValues:['external value']}),ok(external,'external value',host('external value'),'HostReference',2));
    const probe=env('probe 2.50');
    assert.deepEqual(resolve(probe,{...empty,hostCallables:['probe']}),ok(probe,'probe',host('probe'),'HostReference',1));
    const legacy=(source,names={values:[],callables:[],selectors:[]})=>{
      const parsed=bridge.parseBodies(source,names);
      assert.deepEqual(plain(parsed.errors),[],source);
      return plain(parsed.projection.bodies.at(-1).body);
    };
    assert.deepEqual(resolve(exact,{...empty,globals:[{name:'total hours',canonical:'total hours'}]}).value.expression,legacy('total hours = 2; result = total hours;'));
    assert.deepEqual(resolve(exact,{...empty,locals:[{name:'total hours',binding:{tag:'None'}}]}).value.expression,legacy('result = {total hours | total hours};').value.body);
    assert.deepEqual(resolve(external,{...empty,hostValues:['external value']}).value.expression,legacy('result = external value;',{values:['external value'],callables:[],selectors:[]}));
    const longest=env('total hours');
    assert.deepEqual(resolve(longest,{...empty,locals:[{name:'total',binding:{tag:'None'}}],globals:[{name:'total hours',canonical:'total hours'}]}).value.expression,legacy('total hours = 1; result = {total | total hours};').value.body);
    const forwardSource='result = {| future value; future value = 2; future value};';
    const forward=env(forwardSource), start=forward.tokens.findIndex(t=>t.value==='future');
    const forwardErrors=plain(bridge.parseBodies(forwardSource).errors);
    assert.equal(forwardErrors.length,1,forwardSource);
    assert.deepEqual(resolve(forward,{...empty,pending:['future value']},start),{tag:'Err',value:forwardErrors[0]});
    const pending=env('future value');
    assert.deepEqual(resolve(pending,{...empty,pending:['future value'],globals:[{name:'future',canonical:'future'}]}),ok(pending,'future',name('future'),'GlobalReference',1));
    const unknown=env('result = missing;');
    assert.deepEqual(resolve(unknown,empty,2),{tag:'Err',value:plain(bridge.parseBodies('result = missing;').errors)[0]});
    assert.equal(resolve(context,empty,-1).value.code,'invalid_token_stream');
    assert.equal(resolve(context,empty,99).value.code,'invalid_token_stream');
  }
  // C4/C6.12f: selector matching is structural and preserves argument slices.
  {
    const env=source=>{const tokens=tokensOf(source);return {tokens,fallback:tokens[0],types:[],aliases:[]};};
    const candidate=(...labels)=>({selector:labels.join(':')+':',labels});
    const none={tag:'None'}, ok=value=>({tag:'Ok',value});
    const match=(context,c,start=0)=>read(context,{start,candidate:c},'matchedSelector');
    const resolve=(context,candidates,start=0)=>read(context,{start,candidates},'resolvedSelector');
    const add=candidate('add','and');
    for(const [source,args,labels] of [
      ['add: 2, and: 3',[['2'],['3']],['add',':','and',':']],
      ['add 2 and 3',[['2'],['3']],['add','and']],
      ['add (2 + (3)) and [4,5]',[['2','+','(','3',')'],['[','4',',','5',']']],['add','and']],
      ['add: total hours and: tax rate',[['total','hours'],['tax','rate']],['add',':','and',':']],
      ['add: _, and: {| 3}',[['_'],['{','|','3','}']],['add',':','and',':']],
      ['add: "and", and: {}',[['and'],['{','}']],['add',':','and',':']]
    ]){
      const ctx=env(source), actual=match(ctx,add);
      assert.equal(actual.tag,'Some',source);
      assert.deepEqual(actual.value.arguments.map(a=>a.tokens.map(t=>t.value)),args,source);
      assert.deepEqual(actual.value.labels.map(t=>t.value),labels,source);
      assert.equal(actual.value.next,ctx.tokens.length-1,source);
      for(const arg of actual.value.arguments) assert.deepEqual(arg.tokens,ctx.tokens.slice(arg.start,arg.start+arg.tokens.length),source);
      assert.deepEqual(resolve(ctx,[add]),ok(actual),source);
      assert.ok(actual.value.labels.every(t=>ctx.tokens.some(original=>JSON.stringify(original)===JSON.stringify(t))),source);
    }
    const multi=candidate('take value','with rate');
    const ctx=env('before take value: total hours with rate: 3 + 1');
    const actual=match(ctx,multi,1);
    assert.deepEqual(actual.value.arguments,[{tokens:ctx.tokens.slice(4,6),start:4},{tokens:ctx.tokens.slice(9,10),start:9}]);
    assert.deepEqual(actual.value.labels,[...ctx.tokens.slice(1,4),...ctx.tokens.slice(6,9)]);
    assert.equal(actual.value.next,10);
    for(const source of ['add x and 2','add: 1','add: () and 2','add (1 and 2','add: 1, and:']){
      assert.deepEqual(match(env(source),add),none,source);
      assert.deepEqual(resolve(env(source),[add]),ok(none),source);
    }
    const longest=env('add 2 and 3');
    assert.deepEqual(resolve(longest,[candidate('add'),add]),ok(match(longest,add)));
    assert.deepEqual(resolve(longest,[add,candidate('add')]),ok(match(longest,add)));
    const full='result = take: x b c: y;';
    const ambiguous=env(full), a=candidate('take','c'), b=candidate('take','b c');
    const errors=plain(bridge.parseBodies(full,{values:[],callables:[],selectors:[a.selector,b.selector]}).errors);
    assert.equal(errors.length,1,full);
    assert.deepEqual(resolve(ambiguous,[a,b],2),{tag:'Err',value:errors[0]});
    const names={values:[],callables:[],selectors:[add.selector]};
    const parsed=bridge.parseBodies('result = add: 2, and: 3;',names);
    assert.deepEqual(plain(parsed.errors),[]);
    assert.equal(plain(parsed.projection.bodies[0].body).value.selector,resolve(env('add: 2, and: 3'),[add]).value.value.selector);
    assert.equal(resolve(longest,[add],99).value.code,'invalid_token_stream');
    assert.deepEqual(match(longest,add,-1),none);
  }
  // C4/C6.12g: selector AST construction with whole-argument holes.
  {
    const ast=(tag,value)=>({tag,value}), number=value=>ast('AstNumeric',value);
    const ok=value=>({tag:'Ok',value}), hole={tag:'AstPlaceholder'};
    const candidate={selector:'add:and:',labels:['add','and']};
    const target={canonical:'add:and:',host:false};
    const match=source=>{
      const tokens=tokensOf(source), env={tokens,fallback:tokens[0],types:[],aliases:[]};
      const found=read(env,{start:0,candidate},'matchedSelector');
      assert.equal(found.tag,'Some',source);
      return found.value;
    };
    const fixture=(tokens,outcome)=>({line:tokens[0].line,column:tokens[0].column,outcome});
    const apply=(matched,target,fixtures)=>read(matched,{target,fixtures},'selectorApplication');
    const expected=(matched,expression,holes)=>ok({expression,next:matched.next,labels:matched.labels,holes});
    const legacy=(source,host=false)=>{
      const prefix=host?'':'add: x, and: y = x + y; ';
      const names={values:[],callables:[],selectors:host?['add:and:']:[]};
      const parsed=bridge.parseBodies(prefix+'result = '+source+';',names);
      assert.deepEqual(plain(parsed.errors),[],source);
      return plain(parsed.projection.bodies.at(-1).body);
    };
    for(const host of [false,true]){
      for(const [source,values,holes] of [
        ['add: 2, and: 3',[number('2'),number('3')],0],
        ['add: _, and: 3',[hole,number('3')],1],
        ['add: 2, and: _',[number('2'),hole],1],
        ['add: _, and: _',[hole,hole],2],
        ['add: "_", and: 3',[ast('AstText','_'),number('3')],0]
      ]){
        const matched=match(source);
        const fixtures=matched.arguments.flatMap((arg,i)=>values[i]===hole?[]:[fixture(arg.tokens,ok(values[i]))]);
        const actual=apply(matched,{...target,host},fixtures);
        assert.deepEqual(actual,expected(matched,legacy(source,host),holes),source);
      }
    }
    const matched=match('add: (_ + 2), and: 3');
    const section=ast('AstOperatorSection',{symbol:'+',left:hole,right:number('2')});
    const fixtures=[fixture(matched.arguments[0].tokens,ok(section)),fixture(matched.arguments[1].tokens,ok(number('3')))];
    assert.deepEqual(apply(matched,target,fixtures),expected(matched,legacy('add: (_ + 2), and: 3'),0));
    assert.deepEqual(apply(matched,{canonical:'Math / add:and:',host:false},fixtures),expected(matched,ast('AstCall',{selector:'Math / add:and:',arguments:[section,number('3')]}),0));
    assert.deepEqual(apply(matched,{canonical:'ignored',host:true},fixtures),expected(matched,legacy('add: (_ + 2), and: 3',true),0));
    const bypass=match('add: (_), and: _');
    assert.deepEqual(apply(bypass,target,[]),expected(bypass,ast('AstSection',{selector:'add:and:',arguments:[hole,hole]}),2));
    const issue=message=>({tag:'Err',value:{code:'source_error',message,locations:[]}});
    const bad=match('add: missing, and: other');
    const first=fixture(bad.arguments[0].tokens,issue('first'));
    const second=fixture(bad.arguments[1].tokens,issue('second'));
    assert.deepEqual(apply(bad,target,[first,second]),issue('first'));
    assert.deepEqual(apply(bad,target,[fixture(bad.arguments[0].tokens,ok(number('1'))),second]),issue('second'));
    // A hole returned by the recursive reader is not a direct selector hole.
    assert.deepEqual(apply(bad,target,[fixture(bad.arguments[0].tokens,ok(hole)),fixture(bad.arguments[1].tokens,ok(number('1')))]),
      expected(bad,ast('AstCall',{selector:'add:and:',arguments:[hole,number('1')]}),0));
  }
  // C4/C6.12h: list/record structure with a recursive-reader boundary.
  {
    const env=source=>{const tokens=tokensOf(source);return {tokens,fallback:tokens[0],types:[],aliases:[]};};
    const atoms=(context,start=0,record=false)=>read(context,{start,record},'aggregateAtoms');
    const operands=(context,start,record,items)=>read(context,{start,record,operands:items},'aggregateOperands');
    const legacy=source=>{
      const parsed=bridge.parseBodies('result = '+source+';');
      assert.deepEqual(plain(parsed.errors),[],source);
      return plain(parsed.projection.bodies[0].body);
    };
    for(const source of ['[]','[1, 2.50, "hello", true]','[1 + 2 * 3, NOT false]','{}','{hours: 2, "tax rate": 3, long key: true}','{"": 1, "AND": false}','{z: 1 + 2, a: 3}']){
      const ctx=env(source), actual=atoms(ctx,0,source.startsWith('{'));
      assert.equal(actual.tag,'Ok',JSON.stringify(actual));
      assert.deepEqual(actual.value.expression,legacy(source),source);
      assert.equal(actual.value.next,ctx.tokens.length-1,source);
      assert.deepEqual(actual.value.operators.at(-1),{anchor:ctx.tokens[0],first:0,next:ctx.tokens.length-1,path:[]});
    }
    const nested=env('[{hours: 1 + 2}, 3]');
    const record=atoms(nested,1,true);
    assert.equal(record.tag,'Ok',JSON.stringify(record));
    const numberIndex=record.value.next+1;
    const parsed=operands(nested,0,false,[{start:1,read:record.value},{start:numberIndex,read:{expression:{tag:'AstNumeric',value:'3'},next:numberIndex+1,operators:[],provenance:[],sumMaps:[]}}]);
    assert.deepEqual(parsed.value.expression,legacy('[{hours: 1 + 2}, 3]'));
    assert.deepEqual(parsed.value.operators,[...record.value.operators.map(s=>({...s,path:[0,...s.path]})),{anchor:nested.tokens[0],first:0,next:nested.tokens.length-1,path:[]}]);
    for(const [source,record] of [
      ['[1,]',false],['[1 2]',false],['{x: 1,}',true],['{x 1}',true],
      ['{2: 1}',true],['{x: 1, x: 2}',true],['{long key: 1, "long key": 2}',true],
      ['{x: 1 y: 2}',true],['{x: +}',true],['[1, +]',false]
    ]){
      const full='result = '+source+';', ctx=env(full);
      const errors=plain(bridge.parseBodies(full).errors);
      assert.equal(errors.length,1,source);
      assert.deepEqual(atoms(ctx,2,record),{tag:'Err',value:errors[0]},source);
    }
    const unclosed=env('[');
    assert.equal(atoms(unclosed).value.message,'Unclosed list literal');
    const noAdvance=env('[1]');
    assert.equal(operands(noAdvance,0,false,[{start:1,read:{expression:{tag:'AstNumeric',value:'1'},next:1,operators:[],provenance:[],sumMaps:[]}}]).value.code,'invalid_token_stream');
    assert.equal(atoms(env('1')).value.code,'invalid_token_stream');
    assert.equal(atoms(env('{}'),-1,true).value.code,'invalid_token_stream');
  }
  // C4/C6.12i: binding lookahead, brace classification and pending locals.
  {
    const env=source=>{const tokens=tokensOf(source);return {tokens,fallback:tokens[0],types:[],aliases:[]};};
    const span=(ctx,start=0)=>read(ctx,start,'bindingSpan');
    const block=(ctx,start=0)=>read(ctx,start,'blockStarts');
    const local=(ctx,start=0)=>read(ctx,start,'localAssignment');
    const pending=(ctx,start=0)=>read(ctx,start,'upcomingLocals');
    const none={tag:'None'}, some=value=>({tag:'Some',value});
    const annotated=env('total hours (Number) = 2');
    assert.deepEqual(span(annotated),some({name:'total hours',origin:annotated.tokens[0],nameEnd:2,next:5}));
    assert.deepEqual(local(annotated),span(annotated));
    const nested=env('before f ((Number) -> Number) |');
    const pipe=nested.tokens.findIndex(t=>t.value==='|');
    assert.deepEqual(span(nested,1),some({name:'f',origin:nested.tokens[1],nameEnd:2,next:pipe}));
    for(const source of ['1','"x"','x (Number','x (']) assert.deepEqual(span(env(source)),none,source);
    for(const source of ['x == 2','x (2)','f: 2','x + 1']) assert.deepEqual(local(env(source)),none,source);
    assert.deepEqual(span(annotated,-1),none);
    for(const [source,expected] of [
      ['{| 1}',true],['{x | x}',true],['{total hours (Number), rate (Number) | total hours * rate}',true],
      ['{_ | _}',true],['{x (Unknown) | x}',true],['{x (|',false],['{x, | x}',false],
      ['{}',false],['{x: 1}',false],['{"x": 1}',false],['{x (2)}',false],['{x, y: 1}',false]
    ]) assert.equal(block(env(source)),expected,source);
    const offset=env('before {| 1}');
    assert.equal(block(offset,1),true);
    assert.equal(block(offset,0),false);
    const scoped=env('first = 1; child = {| inner = 2; inner}; [1, {| hidden = 3; hidden}]; later value (Number) = 4; later value} outside = 8;');
    assert.deepEqual(pending(scoped),['first','child','later value']);
    const steps=env('before first = 1; call: (x = 2); other = 3; other}');
    assert.deepEqual(pending(steps,1),['first','other']);
    assert.deepEqual(pending(env('x == 1; x; y = 2; y}')),['y']);
    assert.deepEqual(pending(env('a = 1; a = 2; a}')),['a','a']);
    assert.deepEqual(pending(env('x (Unknown) = 1; x}')),['x']);
    assert.deepEqual(pending(env('} x = 1;')),[]);
    assert.deepEqual(pending(env('x = 1'),-1),[]);
    for(const source of ['{| 1}','{x | x}','{x (Number), y (Number) | x + y}','{_ | _}','{}','{x: 1}','{"long key": 2}']){
      const parsed=bridge.parseBodies('result = '+source+';');
      assert.deepEqual(plain(parsed.errors),[],source);
      const body=plain(parsed.projection.bodies[0].body);
      assert.equal(block(env(source)),body.tag==='AstBlock',source);
    }
  }
  // C4/C6.12j: portable source spellings and annotated block parameters.
  {
    const env=source=>{const tokens=tokensOf(source);return {tokens,fallback:tokens[0],types:[],aliases:[]};};
    const spell=name=>read(name,0,'variableSpelling');
    for(const [name,generated] of [['total hours','totalHours'],['totalHours','totalHours'],['_','_'],['a _b','a_b'],['a Z','aZ'],['class','__miraEsc_class'],['GLOBALS','__miraEsc_GLOBALS'],['__miraHost','__miraHost'],['__MIRAthing','__miraEsc___MIRAthing'],['__miraEsc_Error','__miraEsc___miraEsc_Error'],['Error','__miraEsc_Error']]) assert.equal(spell(name),generated,name);
    const params=(ctx,start=0,visible=[])=>read(ctx,{start,visible},'blockParameters');
    const empty=env('{| 1}');
    assert.deepEqual(params(empty),{tag:'Ok',value:{parameters:[],next:2}});
    const ctx=env('{total hours (Number), rate (Text), _ | 1}');
    const actual=params(ctx);
    assert.equal(actual.tag,'Ok',JSON.stringify(actual));
    assert.deepEqual(actual.value.parameters.map(p=>[p.name,p.generated,p.annotation]),[['total hours','totalHours',{tag:'Some',value:{tag:'CtNumber'}}],['rate','rate',{tag:'Some',value:{tag:'CtText'}}],['_','_',{tag:'None'}]]);
    assert.deepEqual(actual.value.parameters[0].nameTokens,ctx.tokens.slice(1,3));
    assert.deepEqual(actual.value.parameters[0].origin,ctx.tokens[1]);
    assert.equal(actual.value.next,ctx.tokens.findIndex(t=>t.value==='|')+1);
    const shadow=env('{total hours | total hours}');
    assert.equal(params(shadow,0,['total hours']).tag,'Ok');
    for(const [source,visible] of [
      ['{x, x | 1}',[]],['{total hours, totalHours | 1}',[]],['{__miraHost | 1}',[]],['{x (Unknown) | 1}',[]],
      ['{totalHours | 1}',['total hours']]
    ]){
      const prefix=visible.length?'total hours = 2; ':'';
      const full=prefix+'result = '+source+';', context=env(full), start=context.tokens.findIndex(t=>t.value==='{');
      const legacy=plain(bridge.parseBodies(full).errors);
      assert.equal(legacy.length,1,source);
      assert.deepEqual(params(context,start,visible),{tag:'Err',value:legacy[0]},source);
    }
    const offset=env('before {x | x}');
    assert.equal(params(offset,1).value.next,4);
    assert.equal(params(offset,0).value.code,'invalid_token_stream');
  }
  // C4/C6.12k: local declarations publish their bindings after the initializer.
  {
    const env=source=>{const tokens=tokensOf(source);return {tokens,fallback:tokens[0],types:[],aliases:[]};};
    const scope=(extra={})=>({locals:[],globals:[],hostValues:[],hostCallables:[],pending:[],...extra});
    const local=(context,start,visible)=>read(context,{start,scope:visible},'localBinding');
    const ast=(tag,value)=>({tag,value});
    const full='result = {| first (Number) = 2; second = first; second};';
    const ctx=env(full), start=ctx.tokens.findIndex(t=>t.value==='first');
    const visible=scope({pending:['first','second']});
    const first=local(ctx,start,visible);
    assert.equal(first.tag,'Ok',JSON.stringify(first));
    const tracked=parameter=>({name:parameter.name,binding:{tag:'Some',value:{kind:'local',origin:parameter.origin,annotation:parameter.annotation,typeOrigin:parameter.typeOrigin,nameTokens:parameter.nameTokens}}});
    assert.deepEqual(first.value.scope,{...visible,locals:[tracked(first.value.binding)]});
    assert.deepEqual(first.value.binding.annotation,{tag:'Some',value:{tag:'CtNumber'}});
    assert.deepEqual(first.value.binding.nameTokens,[ctx.tokens[start]]);
    assert.deepEqual(first.value.anchor,first.value.binding.typeOrigin.value);
    const second=local(ctx,first.value.next,first.value.scope);
    assert.equal(second.tag,'Ok',JSON.stringify(second));
    assert.deepEqual(second.value.scope,{...visible,locals:[tracked(second.value.binding),tracked(first.value.binding)]});
    assert.deepEqual(second.value.anchor,second.value.binding.origin);
    assert.deepEqual(second.value.initializer.expression,ast('AstName','first'));
    const parsed=bridge.parseBodies(full);
    assert.deepEqual(plain(parsed.errors),[]);
    assert.deepEqual([first.value.expression,second.value.expression],plain(parsed.projection.bodies[0].body).value.body.value.slice(0,2));
    assert.deepEqual(visible.locals,[]);
    const shadowed=scope({locals:[{name:'first',binding:{tag:'None'}}],pending:['first','second']});
    for(const [source,visible,prefix] of [
      ['{| x = x; x}',scope({pending:['x']}),''],
      ['{| x = ; x}',scope({pending:['x']}),''],
      ['{| x = 1}',scope({pending:['x']}),''],
      ['{| x = 1;}',scope({pending:['x']}),''],
      ['{| x = 1, x}',scope({pending:['x']}),''],
      ['{| __miraHost = 1; 2}',scope({pending:['__miraHost']}),''],
      ['{| x (Unknown) = 1; 2}',scope({pending:['x']}),''],
      ['{x | x = 1; x}',scope({locals:[{name:'x',binding:{tag:'None'}}],pending:['x']}),''],
      ['{| totalHours = 1; 2}',scope({globals:[{name:'total hours',canonical:'total hours'}],pending:['totalHours']}),'total hours = 2; ']
    ]){
      const full=prefix+'result = '+source+';', ctx=env(full);
      const pipe=ctx.tokens.findIndex(t=>t.value==='|');
      const errors=plain(bridge.parseBodies(full).errors);
      assert.equal(errors.length,1,source);
      assert.deepEqual(local(ctx,pipe+1,visible),{tag:'Err',value:errors[0]},source);
    }
    assert.equal(local(env('1'),0,scope()).value.code,'invalid_token_stream');
    assert.equal(local(ctx,start,shadowed).value.message,'Duplicate or shadowed local name first');
  }
  // C4/C6.12l: complete block bodies and immutable nested scope.
  {
    const env=source=>{const tokens=tokensOf(source);return {tokens,fallback:tokens[0],types:[],aliases:[]};};
    const scope=(extra={})=>({locals:[],globals:[],hostValues:[],hostCallables:[],pending:[],...extra});
    const body=(context,start=0,visible=scope())=>read(context,{start,scope:visible},'blockBody');
    for(const source of [
      '{| 1}','{| 1;}','{x (Number) | x + 2}','{_ | _}',
      '{| x (Number) = 2; y = x + 3; y}',
      '{| x = 1; x; x + 2;}','{x | {y | x + y}}',
      '{| x = 1; {| y = x + 2; y}; x}',
      '{x | {x | x}}'
    ]){
      const ctx=env(source), actual=body(ctx);
      assert.equal(actual.tag,'Ok',JSON.stringify(actual));
      const parsed=bridge.parseBodies('result = '+source+';');
      assert.deepEqual(plain(parsed.errors),[],source);
      assert.deepEqual(actual.value.read.expression,plain(parsed.projection.bodies[0].body),source);
      assert.equal(actual.value.read.next,ctx.tokens.length-1,source);
      assert.deepEqual(actual.value.read.operators.at(-1),{anchor:ctx.tokens[0],first:0,next:ctx.tokens.length-1,path:[]});
    }
    const ctx=env('{x (Number) | x; first (Number) = x; second = first + 2; second}');
    const readBody=body(ctx).value;
    assert.equal(readBody.parameters[0].name,'x');
    assert.deepEqual(readBody.parameters[0].annotation,{tag:'Some',value:{tag:'CtNumber'}});
    assert.deepEqual(readBody.locals.map(site=>[site.step,site.binding.name,site.binding.annotation]),[[1,'first',{tag:'Some',value:{tag:'CtNumber'}}],[2,'second',{tag:'None'}]]);
    assert.deepEqual(readBody.locals[0].anchor,readBody.locals[0].binding.typeOrigin.value);
    const outer=scope({locals:[{name:'outside',binding:{tag:'None'}}]});
    assert.equal(body(env('{| inside = outside; inside}'),0,outer).tag,'Ok');
    assert.deepEqual(outer.locals,[{name:'outside',binding:{tag:'None'}}]);
    for(const source of ['{|}','{| x = 1;}','{| x = x; x}','{| later; later = 1; later}','{| x = 1; x = 2; x}','{| {| child = 1; child}; child}','{| {| later}; later = 1; later}','{x | x = 2; x}','{| 1 2}','{| 1;;}']){
      const full='result = '+source+';', ctx=env(full), start=ctx.tokens.findIndex(t=>t.value==='{');
      const errors=plain(bridge.parseBodies(full).errors);
      assert.equal(errors.length,1,source);
      assert.deepEqual(body(ctx,start),{tag:'Err',value:errors[0]},source);
    }
    assert.equal(body(env('1')).value.code,'invalid_token_stream');
  }
  // C4/C6.12m: conditional syntax, bounded then and cursor-based else.
  {
    const env=source=>{const tokens=tokensOf(source);return {tokens,fallback:tokens[0],types:[],aliases:[]};};
    const starts=(ctx,start=0)=>read(ctx,start,'conditionalStarts');
    const parse=(ctx,start,operands,branches)=>read(ctx,{start,operands,branches},'conditionalOperands');
    const legacy=source=>{
      const result=bridge.parseBodies('result = '+source+';');
      assert.deepEqual(plain(result.errors),[],source);
      return plain(result.projection.bodies[0].body);
    };
    const operand=(start,next,expression)=>({start,read:{expression,next,operators:[],provenance:[],sumMaps:[]}});
    const branch=(start,limit,expression)=>({start,limit,read:{expression,next:limit,operators:[],provenance:[],sumMaps:[]}});
    const boolean=value=>({tag:'AstBoolean',value});
    const number=value=>({tag:'AstNumeric',value});
    for(const source of ['if (true) then 1 else 2','if: (true), then: 1, else: 2','if (true), then (1), else (2)','if: (true) then: [1,2] else: 3','if (true) then (if (false) then 3 else 4) else 5']){
      const ctx=env(source), tokens=ctx.tokens;
      const predicate=tokens.findIndex(t=>t.value==='true');
      const then=tokens.findIndex(t=>t.value==='then');
      const lastElse=tokens.findLastIndex(t=>t.value==='else');
      const yesStart=then+1+(tokens[then+1].value===':'?1:0);
      const yesEnd=lastElse-(tokens[lastElse-1].value===','?1:0);
      const noStart=lastElse+1+(tokens[lastElse+1].value===':'?1:0);
      const end=tokens.length-1, ast=legacy(source);
      const actual=parse(ctx,0,[operand(predicate,predicate+1,boolean(true)),operand(noStart,end,ast.value.whenFalse)],[branch(yesStart,yesEnd,ast.value.whenTrue)]);
      assert.equal(actual.tag,'Ok',JSON.stringify(actual));
      assert.deepEqual(actual.value.expression,ast,source);
      assert.equal(actual.value.next,end);
      assert.deepEqual(actual.value.operators.at(-1),{anchor:tokens[0],first:0,next:end,path:[]});
      assert.equal(starts(ctx),true);
    }
    for(const source of ['if','if value','other (true)','"if" (true)']) assert.equal(starts(env(source)),false,source);
    assert.equal(starts(env('before if (true)'),1),true);
    for(const source of ['if: true','if (true) 1 else 2','if (true) then else 2','if (true) then 1','if (true) then 1 else']){
      const full='result = '+source+';';
      // ExpressionParser receives definition.bodyTokens, without the
      // declaration terminator, and appends an End at the last token's start.
      const body=tokensOf(full).slice(2,-2), last=body.at(-1);
      const tokens=[...body,{kind:'End',value:'',line:last.line,column:last.column,endLine:last.line,endColumn:last.column}];
      const ctx={tokens,fallback:tokens[0],types:[],aliases:[]};
      const predicate=tokens.findIndex(t=>t.value==='true'), then=tokens.findIndex(t=>t.value==='then');
      const one=tokens.findIndex(t=>t.value==='1');
      const errors=plain(bridge.parseBodies(full).errors);
      assert.equal(errors.length,1,source);
      const branches=then>=0&&one>=0?[branch(then+1,one+1,number('1'))]:[];
      assert.deepEqual(parse(ctx,0,[operand(predicate,predicate+1,boolean(true))],branches),{tag:'Err',value:errors[0]},source);
    }
    const ctx=env('if (true) then 1 else 2');
    const bad=branch(5,6,number('1'));bad.read.next=5;
    assert.equal(parse(ctx,0,[operand(2,3,boolean(true)),operand(7,8,number('2'))],[bad]).value.code,'invalid_token_stream');
    assert.equal(parse(env('1'),0,[],[]).value.code,'invalid_token_stream');
  }
  // C4/C6.12n: contextual match and ordered handler blocks.
  {
    const env=source=>{const tokens=tokensOf(source);return {tokens,fallback:tokens[0],types:[],aliases:[]};};
    const scope={locals:[],globals:[],hostValues:[],hostCallables:[],pending:[]};
    const open=(ctx,start=0)=>read(ctx,start,'matchOpening');
    const parse=(ctx,start,input,visible=scope)=>read(ctx,{start,scope:visible,input},'matchExpression');
    const numeric=value=>({tag:'AstNumeric',value});
    const fixture=(start,limit,expression)=>({start,limit,read:{expression,next:limit,operators:[],provenance:[],sumMaps:[]}});
    const none={tag:'None'};
    for(const source of ['match: 1','match: {x: 1}','match: 1, {some: {| 2}}','match (1) {some: {| 2}}','"match": 1 {some: {| 2}}']) assert.deepEqual(open(env(source)),none,source);
    for(const source of ['match: 1 {some: {x | x}, none: {| 0}}','match: (1 + 2) {some: {x | x + 1}, none: {| 0}}','match: 1 {some value: {x | x}, "other Value": {| 0}}']){
      const ctx=env(source), opening=open(ctx).value;
      assert.equal(ctx.tokens[opening].value,'{',source);
      const legacy=bridge.parseBodies('result = '+source+';');
      assert.deepEqual(plain(legacy.errors),[],source);
      const ast=plain(legacy.projection.bodies[0].body);
      const actual=parse(ctx,0,fixture(2,opening,ast.value.input));
      assert.equal(actual.tag,'Ok',JSON.stringify(actual));
      assert.deepEqual(actual.value.expression,ast,source);
      assert.equal(actual.value.next,ctx.tokens.length-1);
      assert.deepEqual(actual.value.operators.at(-1),{anchor:ctx.tokens[0],first:0,next:ctx.tokens.length-1,path:[]});
    }
    const offset=env('before match: {x: 1} {some: {x | x}}');
    assert.deepEqual(open(offset,1),{tag:'Some',value:8});
    for(const source of ['match: 1 {}','match: 1 {Some: {| 1}}','match: 1 {"bad  key": {| 1}}','match: 1 {some: {| 1}, some: {| 2}}','match: 1 {some 2}','match: 1 {some: 2}','match: 1 {some: {x: 2}}','match: 1 {some: {| 1},}']){
      const full='result = '+source+';', ctx=env(full), start=2, opening=open(ctx,start).value;
      const errors=plain(bridge.parseBodies(full).errors);
      assert.equal(errors.length,1,source);
      assert.deepEqual(parse(ctx,start,fixture(start+2,opening,numeric('1'))),{tag:'Err',value:errors[0]},source);
    }
    const bad=env('match: 1 {some: {| 2}}'), opening=open(bad).value;
    const input=fixture(2,opening,numeric('1'));input.read.next=2;
    assert.equal(parse(bad,0,input).value.code,'invalid_token_stream');
    assert.equal(parse(env('1'),0,fixture(0,1,numeric('1'))).value.code,'invalid_token_stream');
  }
  // C4/C6.12o1: validation prefix; type/handler semantics are a later pass.
  {
    const env=source=>{const tokens=tokensOf(source);return {tokens,fallback:tokens[0],types:[],aliases:[]};};
    const starts=(ctx,start=0)=>read(ctx,start,'validationStarts');
    const parse=(ctx,start,operands)=>read(ctx,{start,operands},'validationPrefix');
    const operand=(start,next,expression)=>({start,read:{expression,next,operators:[],provenance:[],sumMaps:[]}});
    const number={tag:'AstNumeric',value:'1'};
    for(const source of ['validate','validate (1)','"validate": (1)','other: (1)']) assert.equal(starts(env(source)),false,source);
    for(const [suffix,longForm] of [['',false],[', then: {n | n}, else: {e | 0}',true],[', other: 2',false],[', then 2',false]]){
      const ctx=env('validate: (1), as: (Integer)'+suffix);
      assert.equal(starts(ctx),true);
      assert.deepEqual(parse(ctx,0,[operand(3,4,number)]),{tag:'Ok',value:{
        input:{expression:number,next:4,operators:[],provenance:[],sumMaps:[]},
        typeSpan:{start:9,limit:10,anchor:ctx.tokens[8]},next:11,longForm
      }});
    }
    const nested=env('before validate: (1), as: (Outer (Inner (Integer)))');
    assert.equal(starts(nested,1),true);
    const actual=parse(nested,1,[operand(4,5,number)]);
    assert.equal(actual.tag,'Ok');
    assert.equal(actual.value.typeSpan.start,10);
    assert.deepEqual(nested.tokens.slice(actual.value.typeSpan.start,actual.value.typeSpan.limit).map(t=>t.value),['Outer','(','Inner','(','Integer',')',')']);
    assert.equal(actual.value.next,nested.tokens.length-1);
    // Compare the parsed input with a real bootstrap AST for the long form.
    const source='validate: (1), as: (Integer), then: {n | n}, else: {e | 0}';
    const legacy=bridge.parseBodies('result = '+source+';');
    assert.deepEqual(plain(legacy.errors),[]);
    assert.deepEqual(parse(env(source),0,[operand(3,4,number)]).value.input.expression,plain(legacy.projection.bodies[0].body).value.input);
    for(const [source,message] of [
      ['validate: 1','validate requires a parenthesized expression'],
      ['validate: (1) as: (Integer)','Expected ,'],
      ['validate: (1), wrong: (Integer)','Expected as branch'],
      ['validate: (1), as (Integer)','Expected :'],
      ['validate: (1), as: Integer','Expected ('],
      ['validate: (1), as: (Integer','Unclosed validation type']
    ]){
      const actual=parse(env(source),0,[operand(3,4,number)]);
      assert.equal(actual.tag,'Err',source);
      assert.equal(actual.value.message,message,source);
    }
    assert.equal(parse(env('1'),0,[]).value.code,'invalid_token_stream');
    assert.equal(parse(env('validate: (1), as: (Integer)'),0,[operand(3,3,number)]).value.code,'invalid_token_stream');
  }
  // C4/C6.12o2: the required type uses the real annotation reader.
  {
    const number={tag:'AstNumeric',value:'1'};
    const operand=(start,next)=>({start,read:{expression:number,next,operators:[],provenance:[],sumMaps:[]}});
    const parse=(source,types=[],aliases=[])=>{
      const tokens=tokensOf(source), start=tokens.findIndex(t=>t.value==='validate');
      const env={tokens,fallback:tokens[0],types,aliases};
      return read(env,{start,operands:[operand(start+3,start+4)]},'validationRequired');
    };
    const full=annotation=>'result = validate: (1), as: ('+annotation+'), then: {n | n}, else: {e | 0};';
    const legacy=source=>{
      const result=plain(bridge.parseBodies(source));
      assert.deepEqual(result.errors,[],source);
      return result.projection.bodies.find(b=>b.name==='result').body.value.required;
    };
    for(const annotation of ['Number','Integer','Number where _ >= 0','Integer where _ < 5','Text where _ == "a" OR _ == "b"','[Number] where (length of: _) >= 1']){
      const source=full(annotation);
      assert.deepEqual(parse(source),{tag:'Ok',value:legacy(source)},source);
    }
    for(const [declaration,name] of [
      ['Positive :: Number where _ > 0;','Positive'],
      ['Choice :: Text where _ == "a";','Choice'],
      ['Small :: [Number] where (length of: _) <= 3;','Small']
    ]){
      const source=full(name), required=legacy(declaration+' '+source);
      assert.deepEqual(parse(source,[{name,type:required}]),{tag:'Ok',value:required},name);
      const alias={name:'Alias',arity:0,body:required};
      assert.deepEqual(parse(full('Alias'),[],[alias]),{tag:'Ok',value:required},name);
    }
    const grammarSource=bridge.grammarSource()+'\n'+'digit = character in: "0123456789"; digits = one or more of: digit; Digits :: Text where matches: _, grammar: digits; '+full('Digits');
    const grammar=legacy(grammarSource);
    assert.deepEqual(parse(full('Digits'),[{name:'Digits',type:grammar}]),{tag:'Ok',value:grammar});
    for(const annotation of ['Text','Boolean','[Number]','{x: Number}','Number -> Number','Missing','','Number where _ >','Text where matches: _, grammar: digits']){
      const source=full(annotation), errors=plain(bridge.parseBodies(source).errors);
      assert.equal(errors.length,1,source);
      assert.deepEqual(parse(source),{tag:'Err',value:errors[0]},source);
    }
  }
  // C4/C6.12o3: specialize the visible nominal Result, not a hardcoded sum.
  {
    const variable=value=>({tag:'CtVariable',value});
    const number={tag:'AstNumeric',value:'1'};
    const ct={tag:'CtText'}, ci={tag:'CtInteger'}, cn={tag:'CtNumber'};
    const make=(a=-1,b=-2,name='Result',declaration='template:Result')=>({tag:'CtSum',value:{
      name,declaration,arguments:[variable(a),variable(b)],nullary:[],
      payloads:[{tag:'Err',type:variable(b)},{tag:'Ok',type:variable(a)}]
    }});
    const parse=(source,types=[],key='instance:1',aliases=[])=>{
      const tokens=tokensOf(source),start=tokens.findIndex(t=>t.value==='validate');
      const env={tokens,fallback:tokens[0],types,aliases};
      return read(env,{start,key,operands:[{start:start+3,read:{expression:number,next:start+4,operators:[],provenance:[],sumMaps:[]}}]},'validationResult');
    };
    const source=annotation=>'result = validate: (1), as: ('+annotation+');';
    const entry=type=>({name:'Result',type});
    const expected=(template,required,key)=>({
      tag:'Ok',value:{type:{tag:'CtSum',value:{name:template.value.name,declaration:key,arguments:[required,ct],nullary:[],
        payloads:template.value.payloads.map(p=>({tag:p.tag,type:p.tag==='Ok'?required:ct}))}},
        registry:{key,name:template.value.name,nullary:[],payloads:template.value.payloads.map(p=>({tag:p.tag,type:p.tag==='Ok'?required:ct}))}}
    });
    const template=make();
    for(const [annotation,required,key] of [['Integer',ci,'instance:1'],['Number',cn,'instance:2']]){
      const actual=parse(source(annotation),[entry(template)],key);
      assert.deepEqual(actual,expected(template,required,key));
      const legacy=plain(bridge.parseBodies('Result (T, E) :: Ok (T) | Err (E); '+source(annotation)));
      assert.deepEqual(legacy.errors,[]);
      const ast=legacy.projection.bodies.find(b=>b.name==='result').body;
      assert.equal(ast.tag,'AstValidateResult');
      assert.deepEqual(actual.value.type,{...ast.value.result,value:{...ast.value.result.value,declaration:key}});
      const map=legacy.projection.sumMaps.find(m=>m.key===ast.value.result.value.declaration);
      assert.deepEqual(actual.value.registry,{...map,key});
    }
    const qualified=make(-7,-3,'Data / Outcome / Result','module:Result');
    qualified.value.payloads.reverse();
    assert.deepEqual(parse(source('Integer'),[entry(qualified)]),expected(qualified,ci,'instance:1'));
    // Reuse the actual migrated declaration parser to build the template.
    const declarationTokens=tokensOf('Result (T, E) :: Ok (T) | Err (E);');
    const unit=read({tokens:declarationTokens,fallback:declarationTokens[0],types:[],aliases:[]},
      {identity:{modulePath:{tag:'None'},overrides:[]},keyPrefix:'validation'},'compilationUnit');
    assert.equal(unit.tag,'Ok',JSON.stringify(unit));
    const realTemplate=unit.value.context.types.find(t=>t.name==='Result').type;
    assert.deepEqual(parse(source('Integer'),unit.value.context.types),expected(realTemplate,ci,'instance:1'));
    // Verify source diagnostics, including precedence before Result lookup.
    for(const declaration of ['', 'Result (T, E) :: Ok (E) | Err (T);', 'Result (T, E) :: Ok (T) | Err (E) | Other;']){
      let types=[];
      if(declaration){
        const tokens=tokensOf(declaration);
        const unit=read({tokens,fallback:tokens[0],types:[],aliases:[]},
          {identity:{modulePath:{tag:'None'},overrides:[]},keyPrefix:'bad'},'compilationUnit');
        assert.equal(unit.tag,'Ok',JSON.stringify(unit));
        types=unit.value.context.types;
      }
      const full=declaration?declaration+' '+source('Integer'):source('Integer');
      const errors=plain(bridge.parseBodies(full).errors);
      assert.equal(errors.length,1,full);
      assert.deepEqual(parse(full,types),{tag:'Err',value:errors[0]},full);
    }
    const missing=plain(bridge.parseBodies(source('Integer')).errors)[0];
    const badTypes=[cn,make(-1,-1),make(1,-2),{...template,value:{...template.value,arguments:[variable(-1)]}},
      {...template,value:{...template.value,payloads:[{tag:'Ok',type:variable(-1)},{tag:'Ok',type:variable(-2)}]}},
      {...template,value:{...template.value,payloads:[{tag:'Ok',type:ci},{tag:'Err',type:variable(-2)}]}}];
    for(const bad of badTypes) assert.deepEqual(parse(source('Integer'),[entry(bad)]),{tag:'Err',value:missing});
    assert.deepEqual(parse(source('Integer'),[],'instance:1',[{name:'Result',arity:2,body:template}]),{tag:'Err',value:missing});
    assert.deepEqual(parse(source('Boolean')), {tag:'Err',value:plain(bridge.parseBodies(source('Boolean')).errors)[0]});
    for(const key of ['',template.value.declaration]) assert.equal(parse(source('Integer'),[entry(template)],key).value.code,'invalid_token_stream');
    assert.deepEqual(template,make());
  }
  // C4/C6.12o4: real block bodies, unary handlers and lexical isolation.
  {
    const scope={locals:[],globals:[],hostValues:[],hostCallables:[],pending:[]};
    const number={tag:'AstNumeric',value:'1'};
    const parse=(source,visible=scope)=>{
      const tokens=tokensOf(source),start=tokens.findIndex(t=>t.value==='validate');
      return {tokens,start,actual:read({tokens,fallback:tokens[0],types:[],aliases:[]},
        {start,scope:visible,operands:[{start:start+3,read:{expression:number,next:start+4,operators:[],provenance:[],sumMaps:[]}}]},'validationHandlers')};
    };
    const source=(handlers,annotation='Integer')=>'result = validate: (1), as: ('+annotation+'), '+handlers+';';
    for(const handlers of [
      'then: {n | n}, else: {e | 0}',
      'then: {n | n + 2}, else: {e | 0}',
      'then: {n | value = n + 1; value}, else: {e | value = 0; value}',
      'then: {n | {x | n + x}}, else: {e | {x | x}}',
      'then: {n (Integer) | n;}, else: {e (Text) | 0}',
      'then: {_ | _}, else: {_ | 0}'
    ]){
      const full=source(handlers),{tokens,actual}=parse(full);
      const legacy=plain(bridge.parseBodies(full));
      assert.deepEqual(legacy.errors,[],full);
      assert.equal(actual.tag,'Ok',JSON.stringify(actual));
      const ast=legacy.projection.bodies[0].body;
      assert.equal(ast.tag,'AstValidate');
      assert.deepEqual(actual.value.success.read.expression,ast.value.success,full);
      assert.deepEqual(actual.value.failure.read.expression,ast.value.failure,full);
      assert.equal(actual.value.next,tokens.length-2,full);
      for(const block of [actual.value.success,actual.value.failure]){
        assert.equal(block.parameters.length,1);
        assert.equal(block.read.operators.at(-1).next,block.read.next);
      }
    }
    const local=parse(source('then: {n (Integer) | first (Number) = n; first}, else: {e (Text) | first = 0; first}')).actual.value;
    assert.deepEqual(local.success.parameters[0].annotation,{tag:'Some',value:{tag:'CtInteger'}});
    assert.deepEqual(local.failure.parameters[0].annotation,{tag:'Some',value:{tag:'CtText'}});
    assert.equal(local.success.locals[0].binding.name,'first');
    assert.equal(local.failure.locals[0].binding.name,'first');
    const outer={...scope,locals:[{name:'outside',binding:{tag:'None'}}]};
    assert.equal(parse(source('then: {n | outside + n}, else: {e | outside}'),outer).actual.tag,'Ok');
    assert.deepEqual(outer.locals,[{name:'outside',binding:{tag:'None'}}]);
    // Preserve the delimiter after the long form for the enclosing reader.
    const extra=parse(source('then: {n | n}, else: {e | 0}, other: 2'));
    assert.equal(extra.actual.tag,'Ok',JSON.stringify(extra.actual));
    assert.equal(extra.tokens[extra.actual.value.next].value,',');
    for(const handlers of [
      'then: 1, else: {e | 0}',
      'then: {x: 1}, else: {e | 0}',
      'then: {| 1}, else: {e | 0}',
      'then: {x, y | x}, else: {e | 0}',
      'then: {n | n}, else: 0',
      'then: {n | n}, else: {| 0}',
      'then: {n | n}, else: {x, y | x}',
      'then: {n | n} else: {e | 0}',
      'then: {n | n}, wrong: {e | 0}',
      'then: {n | n}, else {e | 0}',
      'then: {n | n}, else: {e | n}',
      'then: {n | inside = n; inside}, else: {e | inside}',
      'then: {| later; later = 1; later}, else: {e | 0}'
    ]){
      const full=source(handlers),errors=plain(bridge.parseBodies(full).errors);
      assert.equal(errors.length,1,full);
      assert.deepEqual(parse(full).actual,{tag:'Err',value:errors[0]},full);
    }
    const invalid=source('then: 1, else: 2','Boolean');
    assert.deepEqual(parse(invalid).actual,{tag:'Err',value:plain(bridge.parseBodies(invalid).errors)[0]});
  }
  // C4/C6.12o5: one reader composes prefix, annotation and both forms.
  {
    const none={tag:'None'}, some=value=>({tag:'Some',value});
    const scope={locals:[],globals:[],hostValues:[],hostCallables:[],pending:[]};
    const parse=(source,types=[],key='validation:1',visible=scope)=>{
      const tokens=tokensOf(source),start=tokens.findIndex(t=>t.value==='validate');
      const actual=read({tokens,fallback:tokens[0],types,aliases:[]},{start,scope:visible,key},'validationExpression');
      return {tokens,start,actual};
    };
    const declaration='Result (T, E) :: Ok (T) | Err (E);';
    const tokens=tokensOf(declaration);
    const unit=read({tokens,fallback:tokens[0],types:[],aliases:[]},{identity:{modulePath:none,overrides:[]},keyPrefix:'validation'},'compilationUnit');
    assert.equal(unit.tag,'Ok',JSON.stringify(unit));
    const types=unit.value.context.types;
    const source=(input,annotation,suffix='')=>'result = validate: ('+input+'), as: ('+annotation+')'+suffix+';';
    const legacy=full=>{
      const parsed=plain(bridge.parseBodies(full));
      assert.deepEqual(parsed.errors,[],full);
      return parsed.projection;
    };
    for(const [input,annotation,suffix] of [
      ['1 + 2','Integer',', then: {n | n + 3}, else: {e | 0}'],
      ['1','Number where _ >= 0',', then: {n | doubled = n * 2; doubled}, else: {e | 0}'],
      ['"a"','Text where _ == "a"',', then: {n | n}, else: {e | ""}']
    ]){
      const full=source(input,annotation,suffix), {tokens,start,actual}=parse(full,[],'');
      assert.equal(actual.tag,'Ok',JSON.stringify(actual));
      const expected=legacy(full).bodies[0].body;
      const result=actual.value;
      assert.deepEqual(result.read.expression,expected,full);
      assert.equal(result.read.next,tokens.length-2,full);
      assert.deepEqual(result.read.operators.at(-1),{anchor:tokens[start],first:start,next:result.read.next,path:[]});
      assert.deepEqual(result.registry,none);
      assert.equal(result.handlers.tag,'Some');
      assert.deepEqual(result.handlers.value.success.read.expression,expected.value.success);
      assert.deepEqual(result.handlers.value.failure.read.expression,expected.value.failure);
      assert.equal(tokens[result.typeSpan.start-1].value,'(');
      assert.equal(tokens[result.typeSpan.limit].value,')');
      assert.deepEqual(result.typeSpan.anchor,tokens[result.typeSpan.start-1]);
    }
    const full=source('1 + 2','Integer',', then: {n | n + 3}, else: {e | 0}');
    const readLong=parse(full).actual.value.read;
    assert.deepEqual(readLong.operators.map(s=>s.anchor.value),['+','+','{','{','validate']);
    for(const [annotation,key] of [['Integer','validation:1'],['Number where _ >= 0','validation:2']]){
      const expression=source('1 + 2',annotation);
      const full=declaration+' '+expression;
      const {tokens,start,actual}=parse(full,types,key);
      assert.equal(actual.tag,'Ok',JSON.stringify(actual));
      const projection=legacy(full), ast=projection.bodies.find(b=>b.name==='result').body;
      const result=actual.value, oldMap=projection.sumMaps.find(m=>m.key===ast.value.result.value.declaration);
      // Mira keeps source order; the bootstrap projection sorts map keys.
      // Compare both orders explicitly, without changing the compiler representation.
      const sourceOrder=types.find(t=>t.name==='Result').type.value.payloads.map(p=>p.tag);
      const payloads=result.read.expression.value.result.value.payloads;
      assert.deepEqual(sourceOrder,['Ok','Err']);
      assert.deepEqual(payloads.map(p=>p.tag),sourceOrder);
      assert.deepEqual(result.registry.value.payloads,payloads);
      const canonicalPayloads=items=>[...items].sort((a,b)=>a.tag<b.tag?-1:a.tag>b.tag?1:0);
      assert.deepEqual({...result.read.expression,value:{...result.read.expression.value,result:{...result.read.expression.value.result,value:{...result.read.expression.value.result.value,payloads:canonicalPayloads(payloads)}}}},
        {...ast,value:{...ast.value,result:{...ast.value.result,value:{...ast.value.result.value,declaration:key}}}});
      assert.deepEqual(some({...result.registry.value,payloads:canonicalPayloads(result.registry.value.payloads)}),some({...oldMap,key}));
      assert.deepEqual(result.handlers,none);
      assert.equal(result.read.next,tokens.length-2);
      assert.deepEqual(result.read.operators.map(s=>s.anchor.value),['+','validate']);
      assert.deepEqual(result.read.operators.at(-1),{anchor:tokens[start],first:start,next:result.read.next,path:[]});
    }
    // A following selector comma is not owned by short validation.
    const extra=parse(source('1','Integer',', other: 2'),types);
    assert.equal(extra.actual.tag,'Ok',JSON.stringify(extra.actual));
    assert.equal(extra.tokens[extra.actual.value.read.next].value,',');
    const longExtra=parse(source('1','Integer',', then: {n | n}, else: {e | 0}, other: 2'));
    assert.equal(longExtra.actual.tag,'Ok',JSON.stringify(longExtra.actual));
    assert.equal(longExtra.tokens[longExtra.actual.value.read.next].value,',');
    const outer={...scope,locals:[{name:'outside',binding:{tag:'None'}}]};
    const visible=parse(source('outside + 1','Integer',', then: {n | outside + n}, else: {e | outside}'),[],'',outer);
    assert.equal(visible.actual.tag,'Ok',JSON.stringify(visible.actual));
    assert.deepEqual(outer.locals,[{name:'outside',binding:{tag:'None'}}]);
    // Type errors precede handler errors; short form requires Result.
    for(const full of [
      source('1','Boolean',', then: 0, else: 0'),
      source('1','Integer'),
      source('1','Integer',', then: {| 0}, else: {e | 0}'),
      source('1','Integer',', then: {n | n}, else: {e | n}'),
      source('1','Missing'),
      'result = validate: 1, as: (Integer);'
    ]){
      const errors=plain(bridge.parseBodies(full).errors);
      assert.equal(errors.length,1,full);
      assert.deepEqual(parse(full).actual,{tag:'Err',value:errors[0]},full);
    }
  }
  // C4/C6.13a: recursive coordinator uses real primary, name, field
  // and precedence readers; no supplied AST fixtures.
  {
    const empty={locals:[],globals:[],hostValues:[],hostCallables:[],pending:[]};
    const scope={...empty,globals:[{name:'double',canonical:'double'},{name:'record value',canonical:'record value'}]};
    const prefix='double = {x | x + x}; record value = {hours: 2}; ';
    const parse=(source,visible=empty,start=0,allowPlaceholder=false)=>{
      const tokens=tokensOf(source);
      return {tokens,actual:read({tokens,fallback:tokens[0],types:[],aliases:[]},{start,scope:visible,allowPlaceholder,operatorArgument:false,selectors:[],keyPrefix:'parser'},'expressionParser')};
    };
    const legacy=(source,definitions='',names={values:[],callables:[],selectors:[]})=>{
      const parsed=bridge.parseBodies(definitions+'result = '+source+';',names);
      assert.deepEqual(plain(parsed.errors),[],source);
      return plain(parsed.projection.bodies.at(-1).body);
    };
    for(const source of [
      '1','2.50','"hello"','true','1 + 2 * 3','1 + (2 * 3)',
      '((1 + 2) * (3 + 4))','NOT false AND true OR false','(+)','(_ + 2)','(_ ~ hours)','field "hours"',
      '2 >> (_ + 3)'
    ]){
      const {tokens,actual}=parse(source);
      assert.equal(actual.tag,'Ok',JSON.stringify(actual));
      assert.deepEqual(actual.value.expression,legacy(source),source);
      assert.equal(actual.value.next,tokens.length-1,source);
    }
    for(const source of ['double 2','double (1 + 2)','double (double 2)','record value ~ hours','double 2 + record value ~ hours','2 >> double']){
      const {tokens,actual}=parse(source,scope);
      assert.equal(actual.tag,'Ok',JSON.stringify(actual));
      assert.deepEqual(actual.value.expression,legacy(source,prefix),source);
      assert.equal(actual.value.next,tokens.length-1,source);
    }
    const host={...empty,hostCallables:['probe']};
    assert.deepEqual(parse('probe 2',host).actual.value.expression,legacy('probe 2','',{values:[],callables:['probe'],selectors:[]}));
    const local={...empty,locals:[{name:'_',binding:{tag:'None'}}]};
    assert.deepEqual(parse('(_ + 2)',local).actual.value.expression,legacy('{_ | (_ + 2)}').value.body);
    const offset=parse('result = (1 + 2) * 3;',empty,2);
    assert.equal(offset.actual.tag,'Ok',JSON.stringify(offset.actual));
    assert.equal(offset.tokens[offset.actual.value.next].value,';');
    assert.deepEqual(offset.actual.value.operators.map(s=>s.anchor.value),['+','*']);
    assert.deepEqual(offset.actual.value.operators.at(-1),{anchor:offset.tokens.find(t=>t.value==='*'),first:2,next:offset.actual.value.next,path:[]});
    for(const source of ['missing','_','()','(1 2)','(_)','(_ ~ hours + 1)']){
      const full='result = '+source+';',errors=plain(bridge.parseBodies(full).errors);
      assert.equal(errors.length,1,source);
      // parseBodies passes the definition body without its semicolon to
      // ExpressionParser, which appends End at the final token's start.
      const body=tokensOf(full).slice(2,-2),last=body.at(-1);
      const tokens=[...body,{kind:'End',value:'',line:last.line,column:last.column,endLine:last.line,endColumn:last.column}];
      assert.deepEqual(read({tokens,fallback:tokens[0],types:[],aliases:[]},
        {start:0,scope:empty,allowPlaceholder:false,operatorArgument:false,selectors:[],keyPrefix:'parser'},'expressionParser'),{tag:'Err',value:errors[0]},source);
    }
    // A cursor reader embedded in the whole stream sees the actual next
    // token instead of a synthetic End. Preserve that diagnostic anchor.
    const embedded=parse('result = (_);',empty,2);
    const delimiter=embedded.tokens.find(t=>t.value===';');
    assert.deepEqual(embedded.actual,{tag:'Err',value:{code:'source_error',
      message:"Placeholder '_' requires an operator section",
      locations:[{line:delimiter.line,column:delimiter.column,endLine:delimiter.endLine,endColumn:delimiter.endColumn}]}});
    // C4/C6.13b: aggregates recurse into the real expression parser.
    for(const source of [
      '[]','{}','[1]','{x: 1}',
      '[1 + 2 * 3, (4 + 5), NOT false]',
      '[{hours: 2, rate: 30}, {hours: 1 + 0.5, rate: 25}]',
      '{items: [1, {nested: [2, 3]}], "tax rate": 3}',
      '{long key: 1, "AND": false, "": []}',
      '{z: 1, a: 2}',
      '({hours: 2} ~ hours) + 1',
      '{a: {b: 2}} ~ a ~ b',
      '[(_ + 2), (_ ~ hours)]',
      '[[[]], {empty: {}}]'
    ]){
      const {tokens,actual}=parse(source);
      assert.equal(actual.tag,'Ok',JSON.stringify(actual));
      assert.deepEqual(actual.value.expression,legacy(source),source);
      assert.equal(actual.value.next,tokens.length-1,source);
    }
    for(const source of [
      '[double 2, record value ~ hours]',
      '{total: double (1 + 2), rates: [record value ~ hours]}',
      'double [{hours: 2}]'
    ]){
      const {tokens,actual}=parse(source,scope);
      assert.equal(actual.tag,'Ok',JSON.stringify(actual));
      assert.deepEqual(actual.value.expression,legacy(source,prefix),source);
      assert.equal(actual.value.next,tokens.length-1,source);
    }
    const nested=parse('result = [{hours: 1 + 2}, 3];',empty,2);
    assert.equal(nested.actual.tag,'Ok',JSON.stringify(nested.actual));
    const sites=nested.actual.value.operators;
    assert.deepEqual(sites.map(s=>s.anchor.value),['+','{','[']);
    assert.equal(nested.tokens[nested.actual.value.next].value,';');
    assert.deepEqual(sites.at(-1),{anchor:nested.tokens[2],first:2,next:nested.actual.value.next,path:[]});
    assert.equal(sites[1].first,3);
    assert.equal(nested.tokens[sites[1].next].value,',');
    // C4/C6.13c: block bodies recurse using the scope of each step.
    for(const source of [
      '{| 1}','{| 1;}','{x (Number) | x}','{_ | _}',
      '{x, y | x + y}','{x | {y | x + y}}','{x | {x | x}}',
      '{| x (Number) = 2; y = x + 3; y}',
      '{| x = 1; {| y = x + 2; y}; x}',
      '{x | [x, {callback: {y | x + y}}]}',
      '[{x | x}]','{callback: {| 1}}',
      '{| record value = {hours: 2}; record value ~ hours}',
      '{| values = [1, 2]; values}',
      '{| f = {x | x * 2}; f (1 + 2)}',
      '() >> {| 1 + 2}',
      '2 >> {x | x + 1}',
      '{x | x + 1} 2',
      '({_ | (_ + 2)})',
      '{x | (_ + x)}',
      '{| x = 1; {y | x + y}}'
    ]){
      const {tokens,actual}=parse(source);
      assert.equal(actual.tag,'Ok',JSON.stringify(actual));
      assert.deepEqual(actual.value.expression,legacy(source),source);
      assert.equal(actual.value.next,tokens.length-1,source);
    }
    const captured=parse('{x | [double x, record value ~ hours]}',scope);
    assert.equal(captured.actual.tag,'Ok',JSON.stringify(captured.actual));
    assert.deepEqual(captured.actual.value.expression,legacy('{x | [double x, record value ~ hours]}',prefix));
    const outer={...empty,locals:[{name:'outside',binding:{tag:'None'}}]};
    const outerBefore=JSON.stringify(outer);
    const closure=parse('{x | {y | outside + x + y}}',outer);
    assert.equal(closure.actual.tag,'Ok',JSON.stringify(closure.actual));
    assert.deepEqual(closure.actual.value.expression,legacy('{outside | {x | {y | outside + x + y}}}').value.body);
    assert.equal(JSON.stringify(outer),outerBefore);
    const blockOffset=parse('result = {x | [x + 1, {y | x + y}]};',empty,2);
    assert.equal(blockOffset.actual.tag,'Ok',JSON.stringify(blockOffset.actual));
    const blockSites=blockOffset.actual.value.operators;
    assert.deepEqual(blockSites.map(s=>s.anchor.value),['+','+','{','[','{']);
    assert.deepEqual(blockSites.at(-1),{anchor:blockOffset.tokens[2],first:2,next:blockOffset.actual.value.next,path:[]});
    assert.equal(blockOffset.tokens[blockOffset.actual.value.next].value,';');
    for(const source of [
      '{|}','{| x = 1;}','{| x = x; x}',
      '{| later; later = 1; later}',
      '{| x = 1; x = 2; x}',
      '{| {| child = 1; child}; child}',
      '{| {| later}; later = 1; later}',
      '{x | x = 2; x}','{x, x | x}',
      '{| 1 2}','{| 1;;}',
      '[{x | x}, x]','{first: {x | x}, second: x}',
      '({| 1}) 2'
    ]){
      const full='result = '+source+';',errors=plain(bridge.parseBodies(full).errors);
      assert.equal(errors.length,1,source);
      const body=tokensOf(full).slice(2,-2),last=body.at(-1);
      const tokens=[...body,{kind:'End',value:'',line:last.line,column:last.column,endLine:last.line,endColumn:last.column}];
      assert.deepEqual(read({tokens,fallback:tokens[0],types:[],aliases:[]},
        {start:0,scope:empty,allowPlaceholder:false,operatorArgument:false,selectors:[],keyPrefix:'parser'},'expressionParser'),{tag:'Err',value:errors[0]},source);
    }
    for(const source of [
      '[1,]','[1 2]','{x: 1,}','{x 1}','{2: 1}',
      '{x: 1, x: 2}','{long key: 1, "long key": 2}',
      '{x: 1 y: 2}','{x: +}','[1, +]',
      '[{x: 1, x: 2}]','{items: [1,]}','[missing]','{x: (_)}'
    ]){
      const full='result = '+source+';',errors=plain(bridge.parseBodies(full).errors);
      assert.equal(errors.length,1,source);
      const body=tokensOf(full).slice(2,-2),last=body.at(-1);
      const tokens=[...body,{kind:'End',value:'',line:last.line,column:last.column,endLine:last.line,endColumn:last.column}];
      assert.deepEqual(read({tokens,fallback:tokens[0],types:[],aliases:[]},
        {start:0,scope:empty,allowPlaceholder:false,operatorArgument:false,selectors:[],keyPrefix:'parser'},'expressionParser'),{tag:'Err',value:errors[0]},source);
    }
  }
  // C4/C6.13d: selector resolution and application through recursive
  // argument slices, including operator sections and direct selector holes.
  {
    const empty={locals:[],globals:[],hostValues:[],hostCallables:[],pending:[]};
    const entry=(labels,canonical=labels.join(':')+':',host=false)=>({candidate:{selector:labels.join(':')+':',labels},target:{canonical,host}});
    const add=entry(['add','and']), apply=entry(['apply','to']), take=entry(['take']);
    const prefix='add: x, and: y = x + y; apply: f, to: x = f x; take: x = x; ';
    const parse=(source,selectors=[add,apply,take],scope=empty,start=0)=>{
      const tokens=tokensOf(source);
      return {tokens,actual:read({tokens,fallback:tokens[0],types:[],aliases:[]},
        {start,scope,allowPlaceholder:false,operatorArgument:false,selectors,keyPrefix:'parser'},'expressionParser')};
    };
    const legacy=(source,definitions=prefix,names={values:[],callables:[],selectors:[]})=>{
      const parsed=bridge.parseBodies(definitions+'result = '+source+';',names);
      assert.deepEqual(plain(parsed.errors),[],source);
      return plain(parsed.projection.bodies.at(-1).body);
    };
    for(const source of [
      'add: 2, and: 3','add 2 and 3','add: (1 + 2), and: (3 * 4)',
      'add: _, and: 3','add: 2, and: _','add: _, and: _',
      'add: (_), and: _','add: "_", and: 3',
      'apply: (_ + 2), to: 3','apply: (+), to: 3',
      'apply: (_ ~ hours), to: {hours: 2}',
      'add: (add 1 and 2), and: 3',
      '[add 1 and 2, {value: add 3 and 4}]',
      '{x | add: x, and: 2}',
      '{_ | add: _, and: 2}',
      '{_ | add: (_ + 2), and: 3}',
      '2 >> (add: _, and: 3)',
      'add 1 and 2 + 3'
    ]){
      const {tokens,actual}=parse(source);
      assert.equal(actual.tag,'Ok',JSON.stringify(actual));
      assert.deepEqual(actual.value.expression,legacy(source),source);
      assert.equal(actual.value.next,tokens.length-1,source);
    }
    const host=entry(['add','and'],'ignored',true);
    for(const source of ['add 2 and 3','add: _, and: 3']){
      const {actual}=parse(source,[host]);
      assert.equal(actual.tag,'Ok',JSON.stringify(actual));
      assert.deepEqual(actual.value.expression,legacy(source,'',{values:[],callables:[],selectors:['add:and:']}));
    }
    const qualified=entry(['add','and'],'Math / add:and:');
    const qualifiedRead=parse('add 2 and 3',[qualified]).actual;
    assert.equal(qualifiedRead.tag,'Ok');
    assert.equal(qualifiedRead.value.expression.value.selector,'Math / add:and:');
    const shadow={...empty,locals:[{name:'add',binding:{tag:'None'}}]};
    const shadowRead=parse('add 2 and 3',[add],shadow).actual;
    assert.equal(shadowRead.tag,'Ok');
    assert.deepEqual(shadowRead.value.expression,legacy('{add | add 2 and 3}').value.body);
    for(const candidates of [[entry(['add']),add],[add,entry(['add'])]])
      assert.deepEqual(parse('add 2 and 3',candidates).actual.value.expression,legacy('add 2 and 3'));
    const offset=parse('result = add 2 and 3;', [add],empty,2);
    assert.equal(offset.actual.tag,'Ok');
    assert.deepEqual(offset.actual.value.operators.at(-1),{anchor:offset.tokens[2],first:2,next:offset.actual.value.next,path:[]});
    assert.equal(offset.tokens[offset.actual.value.next].value,';');
    for(const source of ['add: missing, and: 3','add: 1','apply: (1 2), to: 3','apply: (_ ~ hours + 1), to: 3']){
      const full=prefix+'result = '+source+';';
      const errors=plain(bridge.parseBodies(full).errors);
      assert.equal(errors.length,1,source);
      const tokens=tokensOf(full),start=tokens.findIndex(t=>t.value==='result')+2;
      assert.deepEqual(parse(full,[add,apply,take],empty,start).actual,{tag:'Err',value:errors[0]},source);
    }
    // C4/C6.13f1: selector child sites are in the original stream, even
    // through nested selector slices, conditional slices and block bodies.
    for(const [source,anchors] of [
      ['add: (1 + 2), and: (3 * 4)',['+','*','add']],
      ['add: (add: (1 + 2), and: 3), and: (4 * 5)',['+','add','*','add']],
      ['apply: {x | x + 1}, to: 2',['+','{','apply']],
      ['add: _, and: (1 + 2)',['+','add']],
      ['take: (if (true) then (1 + 2) else (3 * 4))',['+','*','if','take']]
    ]){
      const full='result = '+source+';', {tokens,actual}=parse(full,[add,apply,take],empty,2);
      assert.equal(actual.tag,'Ok',JSON.stringify(actual));
      assert.deepEqual(actual.value.expression,legacy(source),source);
      const sites=actual.value.operators;
      assert.deepEqual(sites.map(s=>s.anchor.value),anchors,source);
      for(const site of sites){
        assert.ok(site.first>=2 && site.first<site.next && site.next<=actual.value.next,source);
        assert.ok(tokens.slice(site.first,site.next).some(t=>JSON.stringify(t)===JSON.stringify(site.anchor)),source);
      }
      assert.equal(tokens[actual.value.next].value,';');
    }
    const remapped=parse('result = add: (1 + 2), and: (3 * 4);',[add],empty,2);
    assert.deepEqual(remapped.actual.value.operators.map(s=>[s.first,s.next]),[[5,8],[13,16],[2,17]]);
    // C4/C6.13f2: atom/reference/selector provenance follows all reader boundaries.
    const source='result = {x | add: (x + 2), and: (take: [3, {value: 4}])};';
    const {tokens,actual}=parse(source,[add,apply,take],empty,2);
    assert.equal(actual.tag,'Ok',JSON.stringify(actual));
    assert.deepEqual(actual.value.expression,legacy(source.slice(9,-1)));
    const provenance=actual.value.provenance;
    assert.deepEqual(provenance.map(s=>[s.role,s.anchor.value]),[
      ['parameterDeclaration','x'],['localReference','x'],['atom','2'],['atom','3'],['atom','4'],['selector','take'],['selector','add']
    ]);
    for(const site of provenance){
      assert.ok(site.first>=2 && site.first<site.next && site.next<=actual.value.next);
      assert.ok(tokens.slice(site.first,site.next).some(t=>JSON.stringify(t)===JSON.stringify(site.anchor)));
      for(const label of site.labels) assert.ok(tokens.slice(site.first,site.next).some(t=>JSON.stringify(t)===JSON.stringify(label)));
    }
    assert.deepEqual(provenance.at(-1).labels.map(t=>t.value),['add',':','and',':']);
    assert.deepEqual(provenance.at(-2).labels.map(t=>t.value),['take',':']);
    const holes=parse('add: _, and: (2 + 3)',[add]).actual.value.provenance;
    assert.deepEqual(holes.map(s=>[s.role,s.anchor.value]),[['placeholder','_'],['atom','2'],['atom','3'],['selector','add']]);
    const globals={...empty,globals:[{name:'total hours',canonical:'Math / total hours'}],hostValues:['outside']};
    const references=parse('[total hours, outside, true, "text"]',[],globals).actual.value.provenance;
    assert.deepEqual(references.map(s=>s.role),['globalReference','hostReference','atom','atom']);
    assert.equal(references[0].next-references[0].first,2);
    const hostSite=parse('add 1 and 2',[host]).actual.value.provenance.at(-1);
    assert.equal(hostSite.role,'hostSelector');
    for(const [text,expected] of [
      ['if (true) then (1 + 2) else 3',['true','1','2','3']],
      ['match: 1 {some: {x | x}, none: {| 0}}',['1','x','x','0']],
      ['validate: (1), as: (Integer), then: {n | n}, else: {e | 0}',['1','n','n','e','0']],
      ['{| local = 1; local}',['1','local','local']],
      ['(_ + 2)',['_','2']],
      ['take: (+)',['+','take']]
    ]){
      const value=parse(text,[add,apply,take]).actual;
      assert.equal(value.tag,'Ok',JSON.stringify(value));
      assert.deepEqual(value.value.provenance.map(s=>s.anchor.value),expected,text);
    }
    // C4/C6.13f3: identity is the actual declaration token, not spelling.
    const lexicalSource='result = {total hours (Number) | saved (Number) = total hours + 1; [{total hours (Integer) | add: total hours, and: saved}, total hours, saved]};';
    const lexical=parse(lexicalSource,[add,apply,take],empty,2);
    assert.equal(lexical.actual.tag,'Ok',JSON.stringify(lexical.actual));
    const lexicalSites=lexical.actual.value.provenance;
    const declarations=lexicalSites.filter(s=>s.role==='parameterDeclaration'||s.role==='localDeclaration');
    const uses=lexicalSites.filter(s=>s.role==='localReference');
    assert.deepEqual(declarations.map(s=>s.binding.value.kind),['parameter','local','parameter']);
    assert.deepEqual(declarations.map(s=>s.binding.value.annotation.value.tag),['CtNumber','CtNumber','CtInteger']);
    assert.deepEqual(uses.map(s=>s.binding.value.origin),[declarations[0],declarations[2],declarations[1],declarations[0],declarations[1]].map(s=>s.anchor));
    for(const s of [...declarations,...uses]){
      assert.equal(s.binding.tag,'Some');
      assert.deepEqual(s.binding.value,declarations.find(d=>JSON.stringify(d.anchor)===JSON.stringify(s.binding.value.origin)).binding.value);
      assert.deepEqual(lexical.tokens.slice(s.first,s.next).map(t=>t.value),s.binding.value.nameTokens.map(t=>t.value));
    }
    const explicit=parse('{_ (Number) | (_ + 2)}',[add]).actual.value.provenance;
    assert.equal(explicit[0].role,'parameterDeclaration');
    assert.equal(explicit[1].role,'localReference');
    assert.deepEqual(explicit[0].binding,explicit[1].binding);
    const bounded=parse('take: ({x (Integer) | if (true) then x else x})',[take]).actual;
    assert.equal(bounded.tag,'Ok',JSON.stringify(bounded));
    const trackedSites=bounded.value.provenance.filter(s=>s.binding.tag==='Some');
    assert.equal(trackedSites.length,3);
    assert.deepEqual(trackedSites.map(s=>s.binding),[trackedSites[0].binding,trackedSites[0].binding,trackedSites[0].binding]);
    const externalScope={...empty,locals:[{name:'outside',binding:{tag:'None'}}]};
    const untracked=parse('outside',[],externalScope).actual.value.provenance[0];
    assert.equal(untracked.role,'localReference');
    assert.deepEqual(untracked.binding,{tag:'None'});
    assert.deepEqual(externalScope.locals,[{name:'outside',binding:{tag:'None'}}]);
    // Handlers in different alternatives cannot acquire each other's identity.
    const handlers=parse('validate: (1), as: (Integer), then: {n (Integer) | n}, else: {n (Text) | n}',[]).actual;
    assert.equal(handlers.tag,'Ok',JSON.stringify(handlers));
    const handlerSites=handlers.value.provenance.filter(s=>s.binding.tag==='Some');
    assert.equal(handlerSites.length,4);
    assert.deepEqual(handlerSites[0].binding,handlerSites[1].binding);
    assert.deepEqual(handlerSites[2].binding,handlerSites[3].binding);
    assert.notDeepEqual(handlerSites[0].binding.value.origin,handlerSites[2].binding.value.origin);
    // C4/C6.13f5: paths follow AST child order, not token order.
    for(const [source,expected] of [
      ['1 + 2 * 3',[[0,0],[0,1],[1]]],
      ['2 >> {x | x + 1}',[[1],[0],[0,0,0],[0,0,1]]],
      ['{| saved = 1; saved}',[[0,0,0],[0,0],[0,1]]],
      ['{x | x}',[[],[0]]],
      ['add: (1 + 2), and: (take: 3)',[[0,0],[0,1],[1,0],[1],[]]],
      ['(_ ~ hours)',[[]]],
      ['(_ + 2)',[[0],[1]]],
      ['add: _, and: 2',[[0],[1],[]]],
      ['if (true) then 1 else 2',[[0],[1],[2]]],
      ['match: 1 {some: {x | x}, none: {| 0}}',[[0],[1],[1,0],[2,0]]],
      ['validate: (1), as: (Integer), then: {n | n}, else: {e | 0}',[[0],[1],[1,0],[2],[2,0]]]
    ]){
      const result=parse(source,[add,apply,take]).actual;
      assert.equal(result.tag,'Ok',JSON.stringify(result));
      assert.deepEqual(result.value.provenance.map(s=>s.path),expected,source);
      const children=node=>{
        const v=node.value;
        switch(node.tag){
          case 'AstBinary':case 'AstOperatorSection':return [v.left,v.right];
          case 'AstApply':return [v.callee,v.argument];
          case 'AstBlock':return [v.body];
          case 'AstLocal':return [v.value];
          case 'AstSequence':case 'AstSteps':return v;
          case 'AstRecord':return v.map(f=>f.value);
          case 'AstCall':case 'AstSection':case 'AstHostCall':case 'AstHostSection':return v.arguments;
          case 'AstConditional':return [v.condition,v.whenTrue,v.whenFalse];
          case 'AstMatch':return [v.input,...v.alternatives.map(a=>a.handler)];
          case 'AstValidate':return [v.input,v.success,v.failure];
          case 'AstValidateResult':return [v.input];
          case 'AstApplyNullary':return [v];
          case 'AstFieldGet':case 'AstOptionalFieldGet':return [v.record];
          default:return [];
        }
      };
      for(const s of [...result.value.provenance,...result.value.operators]){
        const node=s.path.reduce((n,i)=>children(n)[i],result.value.expression);
        assert.ok(node,source+' '+JSON.stringify(s));
        if(s.role==='parameterDeclaration')assert.equal(node.tag,'AstBlock',source);
        if(s.role==='localDeclaration')assert.equal(node.tag,'AstLocal',source);
        if(s.role==='localReference')assert.equal(node.tag,'AstName',source);
      }
    }
    const pipeline=parse('2 >> {x | x + 1}').actual.value;
    assert.deepEqual(pipeline.operators.map(s=>s.path),[[0,0],[0],[]]);
    const ambiguous='result = take: x b c: y;';
    const a=entry(['take','c']),b=entry(['take','b c']);
    const errors=plain(bridge.parseBodies(ambiguous,{values:[],callables:[],selectors:[a.candidate.selector,b.candidate.selector]}).errors);
    assert.equal(errors.length,1);
    assert.deepEqual(parse(ambiguous,[a,b],empty,2).actual,{tag:'Err',value:errors[0]});
  }
  // C4/C6.13e: contextual control forms use the recursive parser, not fixtures.
  {
    const scope={locals:[],globals:[],hostValues:[],hostCallables:[],pending:[]};
    const selectors=[
      {candidate:{selector:'match:',labels:['match']},target:{canonical:'match:',host:false}},
      {candidate:{selector:'take:',labels:['take']},target:{canonical:'take:',host:false}}
    ];
    const prefix='match: x = x; take: x = x; ';
    const parse=(source,types=[],start=0,bodySlice=false)=>{
      let tokens=tokensOf(source);
      if(bodySlice){
        const body=tokens.slice(start,-2),last=body.at(-1);
        tokens=[...body,{kind:'End',value:'',line:last.line,column:last.column,endLine:last.line,endColumn:last.column}];
        start=0;
      }
      return {tokens,actual:read({tokens,fallback:tokens[0],types,aliases:[]},
        {start,scope,allowPlaceholder:false,operatorArgument:false,selectors,keyPrefix:'control'},'expressionParser')};
    };
    const legacy=source=>{
      const parsed=plain(bridge.parseBodies(prefix+'result = '+source+';'));
      assert.deepEqual(parsed.errors,[],source);
      return parsed.projection.bodies.at(-1).body;
    };
    for(const source of [
      'if (true) then 1 + 2 else 3 * 4',
      'if: (true), then: [1,2], else: [3]',
      'if (false) then (if (true) then 1 else 2) else 3',
      '{x | if (x > 0) then x else 0}',
      'take: (if (true) then (_ + 2) else (_ + 3))',
      'match: 1 {some: {x | x + 1}, none: {| 0}}',
      'match: ({value: 1} ~ value) {some: {x | x}, none: {| 0}}',
      '{x | match: x {some: {y | y + x}, none: {| x}}}',
      'match: 1',
      'validate: (1 + 2), as: (Integer), then: {n | n * 2}, else: {e | 0}',
      'validate: (1), as: (Number where _ >= 0), then: {n | value = n + 1; value}, else: {e | 0}',
      '[if (true) then 1 else 2, validate: (2), as: (Integer), then: {n | n}, else: {e | 0}]',
      'if (true) then (match: 1 {some: {x | x}, none: {| 0}}) else 0',
      '{x | validate: (x), as: (Integer), then: {n | n + x}, else: {e | x}}'
    ]){
      const {tokens,actual}=parse(source);
      assert.equal(actual.tag,'Ok',JSON.stringify(actual));
      assert.deepEqual(actual.value.expression,legacy(source),source);
      assert.equal(actual.value.next,tokens.length-1,source);
    }
    const offset=parse('result = if (true) then 1 + 2 else 3 * 4;',[],2);
    assert.equal(offset.actual.tag,'Ok',JSON.stringify(offset.actual));
    const sites=offset.actual.value.operators;
    assert.deepEqual(sites.map(s=>s.anchor.value),['+','*','if']);
    assert.equal(sites[0].first,offset.tokens.findIndex(t=>t.value==='1'));
    assert.equal(offset.tokens[sites[0].next].value,'else');
    assert.equal(offset.tokens[offset.actual.value.next].value,';');
    const template={name:'Result',type:{tag:'CtSum',value:{name:'Result',declaration:'template:Result',
      arguments:[{tag:'CtVariable',value:-1},{tag:'CtVariable',value:-2}],nullary:[],
      payloads:[{tag:'Err',type:{tag:'CtVariable',value:-2}},{tag:'Ok',type:{tag:'CtVariable',value:-1}}]}}};
    const shortSource='result = [validate: (1), as: (Integer), validate: (2), as: (Number)];';
    const short=parse(shortSource,[template],2);
    assert.equal(short.actual.tag,'Ok',JSON.stringify(short.actual));
    const values=short.actual.value.expression.value;
    assert.equal(values.length,2);
    const keys=values.map(v=>v.value.result.value.declaration);
    assert.equal(new Set(keys).size,2);
    assert.deepEqual(keys,short.tokens.filter(t=>t.value==='validate').map(t=>'control:validate:'+t.line+':'+t.column));
    // C4/C6.13f4: every short validation contributes exactly its own map.
    assert.deepEqual(short.actual.value.sumMaps,values.map(v=>{
      const t=v.value.result.value;
      return {key:t.declaration,name:t.name,nullary:t.nullary,payloads:t.payloads};
    }));
    const registered=source=>{
      const full='result = '+source+';', parsed=parse(full,[template],2);
      assert.equal(parsed.actual.tag,'Ok',JSON.stringify(parsed.actual));
      const result=parsed.actual.value, maps=result.sumMaps;
      // Independent AST walk: the registry must agree with every
      // specialized node, not merely with the count of validate tokens.
      const instances=[];
      const visit=node=>{
        if(!node || typeof node!=='object')return;
        if(node.tag==='AstValidateResult')instances.push(node.value.result.value);
        for(const child of Object.values(node))visit(child);
      };
      visit(result.expression);
      assert.equal(maps.length,instances.length,source);
      assert.equal(new Set(maps.map(m=>m.key)).size,maps.length,source);
      for(const instance of instances)assert.deepEqual(maps.find(m=>m.key===instance.declaration),
        {key:instance.declaration,name:instance.name,nullary:instance.nullary,payloads:instance.payloads},source);
      assert.equal(parsed.tokens[result.next].value,';',source);
      assert.deepEqual(parse(full,[template],2).actual,parsed.actual,source);
      return maps;
    };
    for(const [source,count] of [
      ['1',0],
      ['{value: validate: (1), as: (Integer)}',1],
      ['(validate: (1), as: (Integer)) + (validate: (2), as: (Number))',2],
      ['{x | x} (validate: (1), as: (Integer))',1],
      ['{| saved = validate: (1), as: (Integer); saved}',1],
      ['take: ([validate: (1), as: (Integer), take: (validate: (2), as: (Number))])',2],
      ['if (true) then (validate: (1), as: (Integer)) else (validate: (2), as: (Number))',2],
      ['match: (validate: (1), as: (Integer)) {ok: {x | validate: (x), as: (Integer)}, err: {e | validate: (2), as: (Number)}}',3],
      ['validate: (validate: (1), as: (Integer)), as: (Integer), then: {x | validate: (x), as: (Integer)}, else: {e | validate: (2), as: (Number)}',3],
      ['validate: (validate: (1), as: (Integer)), as: (Number)',2]
    ]){
      assert.equal(registered(source).length,count,source);
    }
    const nestedMaps=registered('validate: (validate: (1), as: (Integer)), as: (Number)');
    assert.deepEqual(nestedMaps.map(m=>m.payloads.find(p=>p.tag==='Ok').type.tag),['CtInteger','CtNumber']);
    assert.deepEqual(registered('1'),[]);
    const old=plain(bridge.parseBodies('Result (T, E) :: Ok (T) | Err (E); '+shortSource));
    assert.deepEqual(old.errors,[]);
    const oldValues=old.projection.bodies.find(b=>b.name==='result').body.value;
    assert.deepEqual(values,oldValues.map((v,i)=>({...v,value:{...v.value,result:{...v.value.result,value:{...v.value.result.value,declaration:keys[i]}}}})));
    for(const source of [
      'if (true) then else 0','if (true) then 1','if (true) then 1 2 else 0',
      'if (true) then 1 else','match: 1 {some: 2}',
      'match: 1 {some: {x | x}, some: {y | y}}',
      'validate: (1), as: (Boolean), then: 0, else: 0',
      'validate: (1), as: (Integer)','validate: (1), as: (Integer), then: {| 0}, else: {e | 0}'
    ]){
      const full=prefix+'result = '+source+';',tokens=tokensOf(full),start=tokens.findIndex(t=>t.value==='result')+2;
      const errors=plain(bridge.parseBodies(full).errors);
      assert.equal(errors.length,1,source);
      assert.deepEqual(parse(full,[],start,true).actual,{tag:'Err',value:errors[0]},source);
    }
  }
  // C4/C6.13g1: differential integration corpus. The existing transitional
  // JS harness compares both generated targets to the independent bootstrap
  // projection, not to handcrafted AST or reader fixtures.
  {
    const prefix='Result (T, E) :: Ok (T) | Err (E); add: x, and: y = x + y; take: x = x; global value = 2; ';
    const hostNames={values:['external value'],callables:['probe'],selectors:['emit:with:']};
    const scope={locals:[],globals:[{name:'global value',canonical:'global value'}],hostValues:hostNames.values,hostCallables:hostNames.callables,pending:[]};
    const selectors=[['add','and'],['take']].map(labels=>{
      const selector=labels.join(':')+':';
      return {candidate:{selector,labels},target:{canonical:selector,host:false}};
    }).concat([{candidate:{selector:'emit:with:',labels:['emit','with']},target:{canonical:'emit:with:',host:true}}]);
    const types=[{name:'Result',type:{tag:'CtSum',value:{name:'Result',declaration:'template:Result',
      arguments:[{tag:'CtVariable',value:-1},{tag:'CtVariable',value:-2}],nullary:[],
      payloads:[{tag:'Err',type:{tag:'CtVariable',value:-2}},{tag:'Ok',type:{tag:'CtVariable',value:-1}}]}}}];
    const anchor=t=>({line:t.line,column:t.column,endLine:t.endLine,endColumn:t.endColumn});
    const ordered=items=>items.slice().sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
    const same=(actual,expected,source,dimension)=>assert.deepEqual(actual,expected,dimension+': '+source);
    const keyOf=path=>JSON.stringify(path);
    const readBody=source=>{
      const full=prefix+'result = '+source+';', stream=tokensOf(full);
      const start=stream.findIndex(t=>t.value==='result')+2;
      const body=stream.slice(start,-2),last=body.at(-1);
      const tokens=[...body,{kind:'End',value:'',line:last.line,column:last.column,endLine:last.line,endColumn:last.column}];
      const actual=read({tokens,fallback:tokens[0],types,aliases:[]},
        {start:0,scope,allowPlaceholder:false,operatorArgument:false,selectors,keyPrefix:'differential'},'expressionParser');
      return {full,tokens,actual,bootstrap:plain(bridge.parseBodies(full,hostNames))};
    };
    // Only keys belonging to concrete short validation nodes are normalized.
    // The independently parsed bootstrap also contains the Result template.
    const normalize=(expression,maps,source)=>{
      const keys=[];
      const visit=node=>{
        if(!node||typeof node!=='object')return;
        if(node.tag==='AstValidateResult')keys.push(node.value.result.value.declaration);
        for(const child of Object.values(node))visit(child);
      };
      visit(expression);
      assert.equal(new Set(keys).size,keys.length,source);
      const ids=new Map(keys.map((key,i)=>[key,'instance:'+i]));
      const ast=JSON.parse(JSON.stringify(expression,(key,value)=>
        key==='declaration'&&ids.has(value)?ids.get(value):value));
      const registry=keys.map(key=>{
        const entries=maps.filter(m=>m.key===key);
        assert.equal(entries.length,1,source);
        const entry=entries[0];
        return {...entry,key:ids.get(key),payloads:entry.payloads.slice().sort((a,b)=>a.tag.localeCompare(b.tag))};
      });
      return {ast,registry};
    };
    // C4/C6.13g2: the old projection stores a distinct extent only
    // when rememberRange differs from the anchor. Handler roots use
    // remember instead. Mira deliberately retains their full token range.
    const expectedExtent=(tokens,site)=>{
      const first=tokens[site.first],last=tokens[site.next-1],a=site.anchor;
      assert.ok(first&&last&&site.first<site.next,JSON.stringify(site));
      const range={line:first.line,column:first.column,endLine:last.endLine,endColumn:last.endColumn};
      return JSON.stringify(range)===JSON.stringify(anchor(a))?[]:[range];
    };
    const handlerRoots=(root,path=[],out=new Set())=>{
      const v=root.value;
      let children=[];
      switch(root.tag){
        case 'AstMatch':
          children=[v.input,...v.alternatives.map(a=>a.handler)];
          for(let i=1;i<children.length;i++)out.add(keyOf([...path,i]));
          break;
        case 'AstValidate':
          children=[v.input,v.success,v.failure];
          out.add(keyOf([...path,1]));out.add(keyOf([...path,2]));
          break;
        case 'AstValidateResult': children=[v.input];break;
        case 'AstBinary':case 'AstOperatorSection':children=[v.left,v.right];break;
        case 'AstApply':children=[v.callee,v.argument];break;
        case 'AstBlock':children=[v.body];break;
        case 'AstLocal':children=[v.value];break;
        case 'AstSequence':case 'AstSteps':children=v;break;
        case 'AstRecord':children=v.map(f=>f.value);break;
        case 'AstCall':case 'AstSection':case 'AstHostCall':case 'AstHostSection':children=v.arguments;break;
        case 'AstConditional':children=[v.condition,v.whenTrue,v.whenFalse];break;
        case 'AstApplyNullary':children=[v];break;
        case 'AstFieldGet':case 'AstOptionalFieldGet':children=[v.record];break;
        case 'AstVariant':children=[v.payload];break;
      }
      children.forEach((child,i)=>handlerRoots(child,[...path,i],out));
      return out;
    };
    const positives=[
      '1 + 2 * 3',
      'NOT true AND false OR true',
      '[[7,7], {z: 1, a: 2}]',
      '{hours: 2} ~ hours',
      '2 >> {x | x + global value}',
      '() >> {| 7}',
      '{x (Number), unused | saved (Number) = x + 1; [saved, x]}',
      '{total hours (Number) | {total hours (Integer) | total hours}}',
      '{x | [x, {x | x}, x]}',
      '{_ (Number) | (_ + 2)}',
      'add: (1 + 2), and: (take: 3)',
      '{x | add: x, and: global value}',
      'add: _, and: 2',
      '(_ + 2)',
      '(_ ~ hours)',
      'if (true) then (1 + 2) else (3 * 4)',
      'match: 1 {some: {x (Number) | x}, none: {| 0}}',
      'validate: (1), as: (Integer), then: {n (Integer) | n}, else: {e (Text) | 0}',
      '[validate: (1), as: (Integer), validate: (2), as: (Number)]',
      'take: (validate: (validate: (1), as: (Integer)), as: (Number))',
      '{| saved = validate: (1), as: (Integer); if (true) then saved else (validate: (2), as: (Integer))}',
      // New g2 cases: source extent, repeated spellings, synthetic nodes,
      // omitted label punctuation and host references.
      'field "hours"',
      '(+)',
      '(NOT)',
      'take: (+)',
      'take: (NOT)',
      'add 2 and 3',
      'add: (_), and: _',
      '{_ | add: _, and: (_ + 2)}',
      '[[7,7],\n # repeated\n [7,7]]',
      '{x (Number) |\n saved (Number) = x;\n saved + x;}',
      'take: (match: 1 {some: {x | x + 1}, none: {| 0}})',
      'probe external value',
      'emit: external value, with: (probe 2)',
      'emit: _, with: (2 + 3)',
      '{external value | emit: external value, with: (probe 2)}'
    ];
    for(const source of positives){
      const {tokens,actual,bootstrap}=readBody(source);
      same(bootstrap.errors,[],source,'bootstrap diagnostics');
      assert.equal(actual.tag,'Ok',source+': '+JSON.stringify(actual));
      const item=actual.value, projection=bootstrap.projection;
      const bodyIndex=projection.bodies.findIndex(b=>b.name==='result');
      assert.ok(bodyIndex>=0,source);
      const reference=projection.bodies[bodyIndex].body;
      same(item.next,tokens.length-1,source,'complete cursor');
      const left=normalize(item.expression,item.sumMaps,source);
      const right=normalize(reference,projection.sumMaps,source);
      same(left.ast,right.ast,source,'AST');
      same(left.registry,right.registry,source,'sum maps');
      same(item.sumMaps.length,left.registry.length,source,'no orphan sum maps');
      const origins=new Map(projection.origins.filter(o=>o.bodyIndex===bodyIndex).map(o=>[keyOf(o.path),o]));
      const handlerPaths=handlerRoots(reference);
      const oldSites=projection.bindingSites.filter(s=>s.bodyIndex===bodyIndex);
      const oldIds=new Set(oldSites.map(s=>s.bindingId));
      const oldBindings=projection.bindings.filter(b=>oldIds.has(b.id));
      const decls=item.provenance.filter(s=>s.role==='parameterDeclaration'||s.role==='localDeclaration');
      const uses=item.provenance.filter(s=>s.role==='localReference');
      const matchingBinding=s=>oldBindings.find(b=>JSON.stringify(b.anchor)===JSON.stringify(anchor(s.binding.value.origin)));
      same(ordered(decls.map(s=>({name:s.binding.value.nameTokens.map(t=>t.value).join(' '),
        kind:s.binding.value.kind,anchor:anchor(s.binding.value.origin)}))),
        ordered(oldBindings.map(({name,kind,anchor})=>({name,kind,anchor}))),source,'declarations');
      const occurrences=[];
      for(const s of [...decls,...uses]){
        assert.equal(s.binding.tag,'Some',source);
        const binding=matchingBinding(s);
        assert.ok(binding,source+' missing bootstrap binding');
        const declaration=s.role!=='localReference';
        occurrences.push({bindingId:binding.id,declaration,tokens:tokens.slice(s.first,s.next).map(anchor)});
        if(declaration){
          const site=oldSites.find(o=>o.bindingId===binding.id);
          same(s.path,site.path,source,'binding declaration path');
          same(site.kind,s.role==='parameterDeclaration'?'BlockParameter':'Local',source,'binding kind');
          if(s.role==='localDeclaration'){
            const origin=origins.get(keyOf(s.path));
            const typeOrigin=s.binding.value.typeOrigin;
            same(origin.anchor,[anchor(typeOrigin.tag==='Some'?typeOrigin.value:s.anchor)],source,'local declaration diagnostic anchor');
            same(origin.extent,[],source,'bootstrap local declaration extent');
          }
        }else{
          const origin=origins.get(keyOf(s.path));
          assert.ok(origin,source+' missing reference origin');
          same(origin.bindingId,[binding.id],source,'resolved reference identity');
        }
      }
      same(ordered(occurrences),ordered(projection.bindingOccurrences.filter(o=>oldIds.has(o.bindingId))),source,'binding occurrences');
      const annotationGroups=new Map();
      for(const s of decls){
        const site=oldSites.find(o=>o.bindingId===matchingBinding(s).id);
        const path=keyOf(s.path);
        const group=annotationGroups.get(path)??[];
        const type=s.binding.value.annotation;
        group[site.slot]=type.tag==='Some'?[type.value]:[];
        annotationGroups.set(path,group);
      }
      const annotations=[...annotationGroups.entries()].filter(([,types])=>types.some(t=>t.length))
        .map(([path,types])=>({path:JSON.parse(path),types}));
      same(ordered(annotations),ordered(projection.expressionAnnotations.filter(a=>a.bodyIndex===bodyIndex)
        .map(({path,types})=>({path,types}))),source,'written annotations');
      // Compare range policy explicitly, including the deliberate exceptions.
      const covered=new Set();
      for(const s of item.provenance){
        assert.ok(s.first>=0&&s.first<s.next&&s.next<=item.next,source);
        assert.ok(tokens.slice(s.first,s.next).some(t=>JSON.stringify(t)===JSON.stringify(s.anchor)),source);
        if(s.role==='parameterDeclaration')continue;
        const path=keyOf(s.path),origin=origins.get(path);
        assert.ok(origin,source+' missing origin '+JSON.stringify(s));
        if(s.role==='placeholder'){
          // A complete explicit hole has no bootstrap anchor; a field
          // section instead preserves the field operator at the same path.
          same(s.anchor.value,'_',source,'explicit hole token');
          if(!item.operators.some(op=>keyOf(op.path)===path)){
            same(origin.anchor,[],source,'bootstrap hole anchor');
            same(origin.extent,[],source,'bootstrap hole extent');
          }
          same(s.binding,{tag:'None'},source,'hole is not a lexical binding');
          continue;
        }
        covered.add(path);
        if(s.role==='localDeclaration')continue;
        same(origin.anchor,[anchor(s.anchor)],source,'source anchor');
        same(origin.extent,s.role==='operatorValue'?[]:expectedExtent(tokens,s),source,'source extent');
        if(s.role==='selector'||s.role==='hostSelector')same(origin.selectorLabels,s.labels.map(anchor),source,'selector labels');
      }
      for(const s of item.operators){
        const path=keyOf(s.path),origin=origins.get(path);
        assert.ok(origin,source+' missing operator origin');
        covered.add(path);
        same(origin.anchor,[anchor(s.anchor)],source,'operator anchor');
        same(origin.extent,handlerPaths.has(path)?[]:expectedExtent(tokens,s),source,'operator extent');
      }
      // Reverse coverage: every explicitly anchored bootstrap node must
      // have a real Mira source/operator site, not just the other way round.
      for(const [path,origin] of origins){
        if(origin.anchor.length)assert.ok(covered.has(path),source+' unrepresented origin '+path);
        else {
          same(origin.extent,[],source,'unanchored extent');
          assert.ok(!covered.has(path),source+' fabricated anchor '+path);
        }
      }
      const globals=item.provenance.filter(s=>s.role==='globalReference').map(s=>({
        name:tokens.slice(s.first,s.next).map(t=>t.value).join(' '),tokens:tokens.slice(s.first,s.next).map(anchor)}));
      same(ordered(globals),ordered(projection.globalReferences),source,'global references');
    }
    const negatives=[
      'missing','_','(1 2)','(_)','(_ ~ hours + 1)',
      '[1,]','{x: 1, x: 2}','{| x = x; x}',
      '{x, x | x}','{| x = 1; x = 2; x}',
      'if (true) then 1','match: 1 {some: 2}',
      'validate: (1), as: (Integer), then: {| 0}, else: {e | 0}',
      'take: (1 2)',
      'add: 1',
      '{x | x = 1; x}',
      'match: 1 {some: {x | x}, some: {y | y}}',
      'validate: (1), as: (Boolean), then: {x | x}, else: {e | 0}',
      'emit: missing, with: 2'
    ];
    for(const source of negatives){
      const {actual,bootstrap}=readBody(source);
      same(bootstrap.errors.length,1,source,'bootstrap diagnostic count');
      same(actual,{tag:'Err',value:bootstrap.errors[0]},source,'diagnostic');
    }
  }
  // C4/C6.13g3: declaration and expression readers composed in Mira.
  {
    const none={tag:'None'}, host={values:[],callables:[],selectors:[]};
    const run=(source,keyPrefix='unit-a',priorMaps=[])=>{
      const tokens=tokensOf(source);
      const unit=read({tokens,fallback:tokens[0],types:[],aliases:[]},
        {identity:{modulePath:none,overrides:[]},keyPrefix},'compilationUnit');
      assert.equal(unit.tag,'Ok',JSON.stringify(unit));
      return read(unit.value,{keyPrefix,host,priorMaps},'compilationBodies');
    };
    const source='Count := Number; Result (T, E) :: Ok (T) | Err (E); '+
      'double: :: (Count) -> Count; double: x = {| saved (Count) = x + x; saved}; '+
      'identity (T): value (T) -> T = {| saved = value; saved}; '+
      'first = double: later; later = 2; '+
      'check: n (Integer) = validate: (n), as: (Integer); '+
      'other = validate: (2), as: (Number);';
    const result=run(source);
    assert.equal(result.tag,'Ok',JSON.stringify(result));
    const {bodies,sumMaps}=result.value;
    const legacy=plain(bridge.parseBodies(source));
    assert.deepEqual(legacy.errors,[]);
    const projection=legacy.projection;
    assert.deepEqual(bodies.map(b=>b.definition.header.value.name),projection.bodies.map(b=>b.name));
    assert.equal(new Set(bodies.map(b=>b.namespace)).size,bodies.length);
    assert.deepEqual(bodies.map(b=>b.definition.body.tag),['UnitSynthesized','UnitSynthesized',...Array(6).fill('UnitTokens')]);
    assert.equal(sumMaps.length,3);
    assert.equal(new Set(sumMaps.map(m=>m.key)).size,3);
    const anchor=t=>({line:t.line,column:t.column,endLine:t.endLine,endColumn:t.endColumn});
    for(const [i,b] of bodies.entries()){
      if(b.read.tag==='None')continue;
      const item=b.read.value,header=b.definition.header.value;
      const ref=projection.bodies[i];
      const annotation=projection.declarationAnnotations.find(a=>a.bodyIndex===i);
      assert.deepEqual(header.parameters.map(p=>p.annotation.tag==='Some'?[p.annotation.value]:[]),annotation.parameterTypes);
      assert.deepEqual(header.result.tag==='Some'?[header.result.value]:[],annotation.resultType);
      assert.equal(item.next,b.definition.body.value.length);
      const normalize=node=>{
        if(node.tag!=='AstValidateResult')return node;
        const result=node.value.result;
        // TypeProjection.hx enumerates sum tags alphabetically; the Mira
        // declaration reader preserves source order. Only canonicalize
        // these named alternatives and the context-local instance key.
        const payloads=result.value.payloads.slice().sort((a,b)=>a.tag.localeCompare(b.tag));
        const nullary=result.value.nullary.slice().sort();
        return {...node,value:{...node.value,result:{...result,value:{...result.value,declaration:'instance',payloads,nullary}}}};
      };
      assert.deepEqual(normalize(item.expression),normalize(ref.body),header.name);
      assert.deepEqual(header.typeParameters,annotation.typeParameters);
      assert.deepEqual(header.parameters.map(p=>anchor(p.origin)),annotation.parameterAnchors);
      const oldLocals=projection.bindingSites.filter(s=>s.bodyIndex===i&&s.kind==='Local');
      for(const local of oldLocals){
        const declaration=item.provenance.find(s=>s.role==='localDeclaration'&&JSON.stringify(s.path)===JSON.stringify(local.path));
        assert.ok(declaration,header.name);
        const binding=projection.bindings.find(b=>b.id===local.bindingId);
        assert.deepEqual(anchor(declaration.binding.value.origin),binding.anchor);
        const written=projection.expressionAnnotations.find(a=>a.bodyIndex===i&&JSON.stringify(a.path)===JSON.stringify(local.path));
        const type=declaration.binding.value.annotation;
        assert.deepEqual(type.tag==='Some'?[type.value]:[],written?.types[0]??[]);
      }
      const headerBindings=projection.bindingSites.filter(s=>s.bodyIndex===i&&s.kind==='FunctionParameter');
      for(const site of headerBindings){
        const parameter=header.parameters[site.slot];
        const old=projection.bindings.find(b=>b.id===site.bindingId);
        assert.equal(old.name,parameter.name);
        for(const origin of projection.origins.filter(o=>o.bodyIndex===i&&o.bindingId.includes(site.bindingId))){
          const use=item.provenance.find(s=>s.role==='localReference'&&JSON.stringify(s.path)===JSON.stringify(origin.path));
          assert.ok(use,header.name);
          assert.deepEqual(anchor(use.binding.value.origin),old.anchor);
          assert.deepEqual(use.binding.value.annotation,parameter.annotation);
          assert.deepEqual(use.binding.value.nameTokens,b.definition.parameterTokens[site.slot]);
        }
      }
      for(const map of item.sumMaps){
        const old=projection.sumMaps.find(m=>m.key===ref.body.value.result.value.declaration);
        assert.ok(old,header.name);
        const shape=m=>({...m,key:'key',payloads:m.payloads.slice().sort((a,b)=>a.tag.localeCompare(b.tag))});
        assert.deepEqual(shape(map),shape(old));
        assert.ok(map.key.startsWith(b.namespace+':validate:'));
      }
    }
    const identity=bodies.find(b=>b.definition.header.value.name==='identity:');
    assert.deepEqual(identity.read.value.provenance.find(s=>s.role==='localReference').binding.value.annotation,
      {tag:'Some',value:{tag:'CtVariable',value:-1}});
    // Deliberate, separately tested candidate behavior: Compiler.hx passes
    // module-level types to ExpressionParser, not the header generic scope.
    // The Mira reader binds header type parameters in its body environment.
    // Do not count this case as bootstrap parity or weaken the reference.
    const genericLocal='identity (T): value (T) -> T = {| saved (T) = value; saved};';
    const extended=run(genericLocal);
    assert.equal(extended.tag,'Ok',JSON.stringify(extended));
    assert.deepEqual(extended.value.bodies[0].read.value.provenance.find(s=>s.role==='localDeclaration').binding.value.annotation,
      {tag:'Some',value:{tag:'CtVariable',value:-1}});
    const genericToken=tokensOf(genericLocal).filter(t=>t.value==='T').at(-1);
    assert.deepEqual(plain(bridge.parseBodies(genericLocal).errors),
      [{code:'source_error',message:'Unknown annotation type T',locations:[anchor(genericToken)]}]);
    // Same exact source positions in independent units are not identities.
    const other=run(source,'unit-b',sumMaps);
    assert.equal(other.tag,'Ok',JSON.stringify(other));
    assert.equal(other.value.sumMaps.length,6);
    assert.equal(new Set(other.value.sumMaps.map(m=>m.key)).size,6);
    assert.deepEqual(other.value.sumMaps.slice(0,3),sumMaps);
    assert.notEqual(other.value.bodies[2].namespace,bodies[2].namespace);
    const firstUse=bodies[2].read.value.provenance.find(s=>s.role==='localReference');
    const otherUse=other.value.bodies[2].read.value.provenance.find(s=>s.role==='localReference');
    assert.deepEqual(firstUse.binding,otherUse.binding);
    assert.notDeepEqual([bodies[2].namespace,firstUse.binding.value.origin],
      [other.value.bodies[2].namespace,otherUse.binding.value.origin]);
    const duplicate=run(source,'unit-a',sumMaps);
    assert.equal(duplicate.tag,'Err');
    assert.match(duplicate.value.message,/Duplicate sum registry key/);
    const invalid=run('bad: x = missing;');
    assert.equal(invalid.tag,'Err');
    assert.deepEqual(invalid.value,plain(bridge.parseBodies('bad: x = missing;').errors)[0]);
    const trailing=run('result = 1 2;');
    assert.equal(trailing.tag,'Err');
    assert.deepEqual(trailing.value,plain(bridge.parseBodies('result = 1 2;').errors)[0]);
  }
  // C4/C6.13g4: actual module syntax supplies selective/wildcard links.
  {
    const none={tag:'None'}, some=value=>({tag:'Some',value});
    const host={values:['external value'],callables:['probe'],selectors:['emit:with:']};
    const catalog=[
      {path:'Math',name:'rate',canonical:'Math / rate'},
      {path:'Math',name:'add:and:',canonical:'Math / add:and:'},
      {path:'Facade',name:'total',canonical:'Math / rate'}
    ];
    const run=(source,exports=catalog)=>{
      const tokens=tokensOf(source);
      const syntax=read(tokens,0,'syntax');
      assert.equal(syntax.tag,'Ok',JSON.stringify(syntax));
      const body=tokens.slice(syntax.value.bodyOffset);
      const unit=read({tokens:body,fallback:body[0],types:[],aliases:[]},
        {identity:{modulePath:some('Client'),overrides:[]},keyPrefix:'client'},'compilationUnit');
      assert.equal(unit.tag,'Ok',JSON.stringify(unit));
      return read(unit.value,{settings:{keyPrefix:'client',host,priorMaps:[]},
        links:{modulePath:some('Client'),directives:[...syntax.value.publicDirectives,...syntax.value.privateDirectives],exports}},'linkedBodies');
    };
    const source='module Client; import Math {rate => price; add:and: => sum:with:;}; import Facade { *; }; '+
      'local value = price; read: total hours (Number) = sum: total hours, with: total; '+
      'result = emit: external value, with: (probe local value);';
    const result=run(source);
    assert.equal(result.tag,'Ok',JSON.stringify(result));
    const [value,fn,last]=result.value.bodies.map(b=>b.read.value);
    assert.deepEqual(value.expression,{tag:'AstName',value:'Math / rate'});
    assert.equal(fn.expression.tag,'AstCall');
    assert.equal(fn.expression.value.selector,'Math / add:and:');
    assert.equal(fn.expression.value.arguments[1].value,'Math / rate');
    assert.equal(last.expression.tag,'AstHostCall');
    const use=fn.provenance.find(s=>s.role==='localReference');
    assert.deepEqual(use.binding.value.annotation,some({tag:'CtNumber'}));
    assert.deepEqual(use.binding.value.typeOrigin,some(tokensOf(source).find(t=>t.value==='Number')));
    assert.deepEqual(last.provenance.filter(s=>s.role==='hostReference').map(s=>s.anchor.value),['external','probe']);
    assert.equal(last.provenance.find(s=>s.role==='globalReference').anchor.value,'local');
    const inherited=run('module Client; f: :: (Number) -> Number; f: x = x;');
    assert.equal(inherited.tag,'Ok',JSON.stringify(inherited));
    assert.deepEqual(inherited.value.bodies[0].read.value.provenance[0].binding.value.typeOrigin,none);
    for(const [text,diagnostic] of [
      ['module Client; import Math {missing;}; result = 1;','Missing or ambiguous exported name missing'],
      ['module Client; import Math {rate => value;}; value = 2;','Duplicate or conflicting imported value value'],
      ['module Client; import Math {add:and: => emit:with:;}; result = 1;','Duplicate or conflicting imported selector emit:with:'],
      ['module Client; import Absent {*;}; result = 1;','No value or selector exports for module Absent']
    ]){
      const error=run(text);
      assert.equal(error.tag,'Err',text);
      assert.equal(error.value.message,diagnostic,text);
    }
    // C4/C6.13g5: re-exports introduce local bindings as well as a public
    // forwarding edge. Compare the real bootstrap on both targets.
    const realModules=JSON.stringify({
      Math:'module Math; interface rate; add: and:; implementation rate = 7; add: x, and: y = x + y;',
      Facade:'module Facade; interface export Math {rate => total;}; implementation'
    });
    const resultBinding='__miraModule_v_'+Buffer.from('Client / result').toString('hex').toUpperCase();
    for(const [directives,expression,selector,argument,expected] of [
      ['export Math {rate => price; add: and: => sum: with:;};','sum: price, with: 2','Math / add:and:','Math / rate',9],
      ['export Math {*;};','add: rate, and: 3','Math / add:and:','Math / rate',10],
      ['export Facade {total => price;}; import Math {add: and:;};','add: price, and: 4','Math / add:and:','Math / rate',11]
    ]){
      const source='module Client; interface result; '+directives+' implementation result = '+expression+';';
      const candidate=run(source);
      assert.equal(candidate.tag,'Ok',JSON.stringify(candidate));
      const node=candidate.value.bodies[0].read.value.expression;
      assert.equal(node.tag,'AstCall');
      assert.equal(node.value.selector,selector);
      assert.deepEqual(node.value.arguments[0],{tag:'AstName',value:argument});
      for(const target of ['js','php']){
        const legacy=bridge.compile(source,target,'{}',false,realModules,true,false);
        assert.equal(legacy.ok,true,legacy.message);
        if(target==='js'){
          assert.equal(runInNewContext(legacy.output+'\n'+resultBinding,{}),expected);
        } else {
          const native=spawnSync('php',['-r',legacy.output.replace(/^<\?php/,'')+'\necho json_encode($'+resultBinding+', JSON_THROW_ON_ERROR);'],{encoding:'utf8'});
          assert.ifError(native.error);
          assert.equal(native.status,0,native.stderr);
          assert.equal(JSON.parse(native.stdout),expected);
        }
      }
    }
    const duplicateForward=run('module Client; interface result; export Math {rate => price;}; implementation import Facade {total => price;}; result = price;');
    assert.equal(duplicateForward.tag,'Err');
    assert.equal(duplicateForward.value.message,'Duplicate or conflicting imported value price');
    const missingForward=run('module Client; interface result; export Math {missing;}; implementation result = 1;');
    assert.equal(missingForward.tag,'Err');
    assert.equal(missingForward.value.message,'Missing or ambiguous exported name missing');
    // C4/C6.13g6a: generate the local catalog from actual interface and
    // declaration tokens, then consume it without a hand-authored catalog.
    const localCatalog=source=>{
      const tokens=tokensOf(source);
      const syntax=read(tokens,0,'syntax');
      assert.equal(syntax.tag,'Ok',JSON.stringify(syntax));
      const body=tokens.slice(syntax.value.bodyOffset);
      const unit=read({tokens:body,fallback:body[0],types:[],aliases:[]},
        {identity:{modulePath:some('Math'),overrides:[]},keyPrefix:'math'},'compilationUnit');
      assert.equal(unit.tag,'Ok',JSON.stringify(unit));
      return read(unit.value,syntax.value,'localBodyExports');
    };
    const mathSource='module Math; interface rate; add: and:; implementation '+
      'hidden = 7; rate = hidden; add: x, and: y = x + y; secret: x = x;';
    const generated=localCatalog(mathSource);
    assert.deepEqual(generated,{tag:'Ok',value:catalog.slice(0,2)});
    const consumer='module Client; interface result; implementation import Math {*;}; result = add: rate, and: 2;';
    const linked=run(consumer,generated.value);
    assert.equal(linked.tag,'Ok',JSON.stringify(linked));
    assert.deepEqual(linked.value.bodies[0].read.value.expression,{tag:'AstCall',value:{
      selector:'Math / add:and:',arguments:[{tag:'AstName',value:'Math / rate'},{tag:'AstNumeric',value:'2'}]
    }});
    const modules=JSON.stringify({Math:mathSource});
    for(const target of ['js','php']){
      const compiled=bridge.compile(consumer,target,'{}',false,modules,true,false);
      assert.equal(compiled.ok,true,compiled.message);
      if(target==='js'){
        assert.equal(runInNewContext(compiled.output+'\n'+resultBinding,{}),9);
      } else {
        const native=spawnSync('php',['-r',compiled.output.replace(/^<\?php/,'')+'\necho json_encode($'+resultBinding+', JSON_THROW_ON_ERROR);'],{encoding:'utf8'});
        assert.ifError(native.error);
        assert.equal(native.status,0,native.stderr);
        assert.equal(JSON.parse(native.stdout),9);
      }
      for(const name of ['hidden','secret:']){
        const privateConsumer='module Client; interface result; implementation import Math {'+name+';}; result = 1;';
        assert.equal(run(privateConsumer,generated.value).tag,'Err');
        const rejected=bridge.compile(privateConsumer,target,'{}',false,modules,true,false);
        assert.equal(rejected.ok,false,privateConsumer);
      }
      const invalid='module Math; interface missing; implementation rate = 7;';
      const rejected=bridge.compile(invalid,target,'{}',false,undefined,true,false);
      assert.equal(rejected.ok,false,invalid);
      const {code,message,line,column,endLine,endColumn}=rejected.diagnostic;
      assert.deepEqual(localCatalog(invalid),{tag:'Err',value:{code,message,locations:[{line,column,endLine,endColumn}]}});
    }
    const empty='module Math; interface implementation hidden = 7;';
    assert.deepEqual(localCatalog(empty),{tag:'Ok',value:[]});
    for(const unsupported of [
      'module Math; interface Count :: Number; implementation rate = 7;',
      'module Math; interface Count; implementation Count :: Number; rate = 7;',
      'module Math; rate = 7;'
    ]){
      const rejected=localCatalog(unsupported);
      assert.equal(rejected.tag,'Err',unsupported);
      assert.equal(rejected.value.code,'unsupported_body_export_catalog',unsupported);
    }
    // C4/C6.13g6b: signatures elaborate the actual implementation unit.
    const elaborate=(source,types=[],aliases=[])=>{
      const tokens=tokensOf(source);
      const syntax=read(tokens,0,'syntax');
      assert.equal(syntax.tag,'Ok',JSON.stringify(syntax));
      const body=tokens.slice(syntax.value.bodyOffset);
      const unit=read({tokens:body,fallback:body[0],types,aliases},
        {identity:{modulePath:some('Math'),overrides:[]},keyPrefix:'math'},'compilationUnit');
      assert.equal(unit.tag,'Ok',JSON.stringify(unit));
      const before=JSON.stringify(unit);
      const result=read(unit.value,{syntax:syntax.value,env:{tokens:[],fallback:tokens[0],types,aliases}},'elaboratedBodyExports');
      assert.equal(JSON.stringify(unit),before);
      return result;
    };
    const signedSource='module Math; interface rate (Number); add: and: :: (Number, Number) -> Number; identity (T): :: (T) -> T; implementation '+
      'rate = 7; add: x, and: y = x + y; identity: value = value; hidden = 8;';
    const signed=elaborate(signedSource);
    assert.equal(signed.tag,'Ok',JSON.stringify(signed));
    assert.deepEqual(signed.value.exports,[...catalog.slice(0,2),{path:'Math',name:'identity:',canonical:'Math / identity:'}]);
    const headers=signed.value.unit.definitions.map(d=>d.header.value);
    assert.deepEqual(headers.map(h=>h.publicSignature),[true,true,true,false]);
    assert.deepEqual(headers[0].result,some({tag:'CtNumber'}));
    assert.deepEqual(headers[1].parameters.map(p=>p.annotation),[some({tag:'CtNumber'}),some({tag:'CtNumber'})]);
    assert.deepEqual(headers[1].parameters.map(p=>p.typeOrigin),[none,none]);
    assert.deepEqual(headers[2].typeParameters,['T']);
    assert.deepEqual(headers[2].result,some({tag:'CtVariable',value:-1}));
    const signedBodies=read(signed.value.unit,{settings:{keyPrefix:'math',host:{values:[],callables:[],selectors:[]},priorMaps:[]},
      links:{modulePath:some('Math'),directives:[],exports:[]}},'linkedBodies');
    assert.equal(signedBodies.tag,'Ok',JSON.stringify(signedBodies));
    assert.deepEqual(signedBodies.value.bodies[1].read.value.provenance.find(s=>s.role==='localReference').binding.value.annotation,some({tag:'CtNumber'}));
    assert.deepEqual(localCatalog(signedSource),{tag:'Ok',value:signed.value.exports});
    const signedConsumer='module Client; interface result; implementation import Math {*;}; result = identity: (add: rate, and: 2);';
    assert.equal(run(signedConsumer,signed.value.exports).tag,'Ok');
    for(const target of ['js','php']){
      const compiled=bridge.compile(signedConsumer,target,'{}',false,JSON.stringify({Math:signedSource}),true,false);
      assert.equal(compiled.ok,true,compiled.message);
      if(target==='js'){
        assert.equal(runInNewContext(compiled.output+'\n'+resultBinding,{}),9);
      } else {
        const native=spawnSync('php',['-r',compiled.output.replace(/^<\?php/,'')+'\necho json_encode($'+resultBinding+', JSON_THROW_ON_ERROR);'],{encoding:'utf8'});
        assert.ifError(native.error);
        assert.equal(native.status,0,native.stderr);
        assert.equal(JSON.parse(native.stdout),9);
      }
      for(const invalid of [
        'module Math; interface missing (Number); implementation rate = 7;',
        'module Math; interface rate; rate (Number); implementation rate = 7;',
        'module Math; interface rate (Number); rate (Number); implementation rate = 7;',
        'module Math; interface add: :: (Number) -> Number; implementation add: x (Text) = x;'
      ]){
        const rejected=bridge.compile(invalid,target,'{}',false,undefined,true,false);
        assert.equal(rejected.ok,false,invalid);
        const {code,message,line,column,endLine,endColumn}=rejected.diagnostic;
        assert.deepEqual(elaborate(invalid),{tag:'Err',value:{code,message,locations:[{line,column,endLine,endColumn}]}},invalid);
      }
      const privateType='module Math; interface rate (Hidden); implementation Hidden := Number; rate = 7;';
      assert.equal(elaborate(privateType).tag,'Err');
      assert.equal(bridge.compile(privateType,target,'{}',false,undefined,true,false).ok,false);
    }
    // C4/C6.13g6c: generate a multi-hop forwarding catalog without
    // constructing forwarding entries by hand. Only dependency order is
    // supplied by the transitional comparison harness.
    const linkedCatalog=(path,source,dependencies)=>{
      const tokens=tokensOf(source);
      const syntax=read(tokens,0,'syntax');
      assert.equal(syntax.tag,'Ok',JSON.stringify(syntax));
      const body=tokens.slice(syntax.value.bodyOffset);
      const env={tokens:body,fallback:body[0],types:[],aliases:[]};
      const unit=read(env,{identity:{modulePath:some(path),overrides:[]},keyPrefix:path},'compilationUnit');
      assert.equal(unit.tag,'Ok',JSON.stringify(unit));
      const options={syntax:syntax.value,env:{...env,tokens:[]},dependencies};
      const before=JSON.stringify([unit,options]);
      const result=read(unit.value,options,'linkedBodyExports');
      assert.equal(JSON.stringify([unit,options]),before);
      return result;
    };
    const math=linkedCatalog('Math',signedSource,[]);
    assert.equal(math.tag,'Ok',JSON.stringify(math));
    assert.deepEqual(math.value.exports,signed.value.exports);
    // g6e.3m: concatenating public/private directives must keep empty
    // sides neutral; private imports are never published by forwarding.
    const onlyPublic=linkedCatalog('Facade','module Facade; interface export Math {rate => price;}; implementation hidden = 1;',math.value.exports);
    assert.equal(onlyPublic.tag,'Ok',JSON.stringify(onlyPublic));
    assert.deepEqual(onlyPublic.value.exports,[{path:'Facade',name:'price',canonical:'Math / rate'}]);
    const onlyPrivate=linkedCatalog('Facade','module Facade; interface shown; implementation import Math {rate;}; shown = rate;',math.value.exports);
    assert.equal(onlyPrivate.tag,'Ok',JSON.stringify(onlyPrivate));
    assert.deepEqual(onlyPrivate.value.exports,[{path:'Facade',name:'shown',canonical:'Facade / shown'}]);
    const facadeSource='module Facade; interface shown; export Math {rate => price; add: and: => sum: with:;}; '+
      'implementation import Math {identity:;}; shown = identity: price; hidden = 8;';
    const facade=linkedCatalog('Facade',facadeSource,math.value.exports);
    assert.deepEqual(facade.tag,'Ok',JSON.stringify(facade));
    assert.deepEqual(facade.value.exports,[
      {path:'Facade',name:'shown',canonical:'Facade / shown'},
      {path:'Facade',name:'price',canonical:'Math / rate'},
      {path:'Facade',name:'sum:with:',canonical:'Math / add:and:'}
    ]);
    const relaySource='module Relay; interface export Facade {*;}; implementation hidden = 1;';
    const relay=linkedCatalog('Relay',relaySource,[...math.value.exports,...facade.value.exports]);
    assert.equal(relay.tag,'Ok',JSON.stringify(relay));
    assert.deepEqual(relay.value.exports,[...facade.value.exports].sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0).map(item=>({...item,path:'Relay'})));
    const consumerSource='module Client; interface result; implementation import Relay {price => cost; sum: with: => plus: and:; shown;}; result = plus: cost, and: shown;';
    const all=[...math.value.exports,...facade.value.exports,...relay.value.exports];
    const resolved=run(consumerSource,all);
    assert.equal(resolved.tag,'Ok',JSON.stringify(resolved));
    assert.deepEqual(resolved.value.bodies[0].read.value.expression,{tag:'AstCall',value:{
      selector:'Math / add:and:',arguments:[{tag:'AstName',value:'Math / rate'},{tag:'AstName',value:'Facade / shown'}]
    }});
    const chainModules=JSON.stringify({Math:signedSource,Facade:facadeSource,Relay:relaySource});
    for(const target of ['js','php']){
      const compiled=bridge.compile(consumerSource,target,'{}',false,chainModules,true,false);
      assert.equal(compiled.ok,true,compiled.message);
      if(target==='js'){
        assert.equal(runInNewContext(compiled.output+'\n'+resultBinding,{}),14);
      } else {
        const native=spawnSync('php',['-r',compiled.output.replace(/^<\?php/,'')+'\necho json_encode($'+resultBinding+', JSON_THROW_ON_ERROR);'],{encoding:'utf8'});
        assert.ifError(native.error);
        assert.equal(native.status,0,native.stderr);
        assert.equal(JSON.parse(native.stdout),14);
      }
      for(const [invalid,message] of [
        ['export Math {missing;}; implementation hidden = 1;','Missing or ambiguous exported name missing'],
        ['export Math {rate => price;}; implementation price = 1;','Duplicate or conflicting imported value price'],
        ['export Math {rate => price;}; implementation import Math {rate => price;}; hidden = 1;','Duplicate or conflicting imported value price'],
        ['export Math {add: and: => sum: with:;}; implementation sum: x, with: y = x;','Duplicate or conflicting imported selector sum:with:']
      ]){
        const source='module Facade; interface '+invalid;
        const candidate=linkedCatalog('Facade',source,math.value.exports);
        assert.equal(candidate.tag,'Err',source);
        assert.equal(candidate.value.message,message,source);
        const rejected=bridge.compile(source,target,'{}',false,JSON.stringify({Math:signedSource}),true,false);
        assert.equal(rejected.ok,false,source);
      }
      for(const name of ['identity:','hidden']){
        const privateConsumer='module Client; interface result; implementation import Relay {'+name+';}; result = 1;';
        assert.equal(run(privateConsumer,all).tag,'Err');
        assert.equal(bridge.compile(privateConsumer,target,'{}',false,chainModules,true,false).ok,false);
      }
    }
    // C4/C6.13g6d1: type views/reveal for resolved types, with a real
    // opaque-module bootstrap sentinel. Metadata is still collector input.
    const vaultSource='module Vault; interface Secret; sample (Secret); read: :: (Secret) -> Number; implementation '+
      'Secret :: {value: Number}; sample (Secret) = {value: 7}; read: x = x ~ value;';
    const vt=tokensOf(vaultSource);
    const vs=read(vt,0,'syntax');
    assert.equal(vs.tag,'Ok',JSON.stringify(vs));
    const vb=vt.slice(vs.value.bodyOffset);
    const vu=read({tokens:vb,fallback:vb[0],types:[],aliases:[]},
      {identity:{modulePath:some('Vault'),overrides:[]},keyPrefix:'vault'},'compilationUnit');
    assert.equal(vu.tag,'Ok',JSON.stringify(vu));
    const secret=vu.value.context.types.find(t=>t.name==='Secret').type;
    const opaqueSecret={tag:'CtOpaque',value:{name:'Vault / Secret',arguments:[]}};
    const boxTemplate={tag:'CtParametricNamed',value:{name:'Contract / Box',base:{tag:'CtList',value:{tag:'CtVariable',value:-1}},arguments:[{tag:'CtVariable',value:-1}]}};
    const box={tag:'CtParametricNamed',value:{name:'Contract / Box',base:{tag:'CtList',value:secret},arguments:[secret]}};
    const opaqueBox={tag:'CtOpaque',value:{name:'Contract / Box',arguments:[opaqueSecret]}};
    const refType={tag:'CtSumReference',value:{name:'Vault / Tree',declaration:'vault:tree',arguments:[secret]}};
    const opaqueRef={tag:'CtOpaque',value:{name:'Vault / Tree',arguments:[opaqueSecret]}};
    const entries=[
      {name:'Vault / Secret',owner:'Vault',representation:some(secret)},
      {name:'Contract / Box',owner:'Provider',representation:some(boxTemplate)},
      {name:'Vault / Tree',owner:'Vault',representation:none}
    ];
    const ctx=observer=>({observer:observer===null?none:some(observer),opaque:entries});
    const view=(type,observer)=>read(type,ctx(observer),'typeView');
    const reveal=(type,observer)=>read(type,ctx(observer),'revealType');
    const saved=JSON.stringify(entries);
    assert.deepEqual(view(secret,'Vault'),secret);
    assert.deepEqual(view(secret,'Client'),opaqueSecret);
    assert.deepEqual(view(secret,null),opaqueSecret);
    assert.deepEqual(view(box,'Client'),opaqueBox);
    assert.deepEqual(view(box,'Contract'),opaqueBox);
    assert.deepEqual(view(box,'Provider'),{...box,value:{...box.value,base:{tag:'CtList',value:opaqueSecret},arguments:[opaqueSecret]}});
    assert.deepEqual(view(refType,'Client'),opaqueRef);
    assert.deepEqual(view(refType,'Vault'),refType);
    const nested={tag:'CtFunction',value:{parameters:[{tag:'CtList',value:secret}],result:{tag:'CtClosedRecord',value:[{key:'box',type:box},{key:'tree',type:refType}]}}};
    const hiddenNested={tag:'CtFunction',value:{parameters:[{tag:'CtList',value:opaqueSecret}],result:{tag:'CtClosedRecord',value:[{key:'box',type:opaqueBox},{key:'tree',type:opaqueRef}]}}};
    assert.deepEqual(view(nested,'Client'),hiddenNested);
    assert.deepEqual(view(hiddenNested,'Client'),hiddenNested);
    assert.deepEqual(reveal(opaqueSecret,'Vault'),{tag:'Ok',value:secret});
    assert.deepEqual(reveal(opaqueSecret,'Client'),{tag:'Ok',value:opaqueSecret});
    assert.deepEqual(reveal(opaqueBox,'Contract'),{tag:'Ok',value:opaqueBox});
    assert.deepEqual(reveal(opaqueBox,'Provider'),{tag:'Ok',value:{...box,value:{...box.value,base:{tag:'CtList',value:opaqueSecret},arguments:[opaqueSecret]}}});
    assert.deepEqual(reveal(opaqueRef,'Vault'),{tag:'Ok',value:opaqueRef});
    assert.deepEqual(reveal(hiddenNested,'Vault'),{tag:'Ok',value:hiddenNested});
    assert.equal(JSON.stringify(entries),saved);
    const vaultModules=JSON.stringify({Vault:vaultSource});
    const vaultClient='module Client; interface result; implementation import Vault {sample; read:;}; result = read: sample;';
    for(const target of ['js','php']){
      const compiled=bridge.compile(vaultClient,target,'{}',false,vaultModules,true,false);
      assert.equal(compiled.ok,true,compiled.message);
      if(target==='js'){
        assert.equal(runInNewContext(compiled.output+'\n'+resultBinding,{}),7);
      } else {
        const native=spawnSync('php',['-r',compiled.output.replace(/^<\?php/,'')+'\necho json_encode($'+resultBinding+', JSON_THROW_ON_ERROR);'],{encoding:'utf8'});
        assert.ifError(native.error);
        assert.equal(native.status,0,native.stderr);
        assert.equal(JSON.parse(native.stdout),7);
      }
      const foreign='module Client; interface result; implementation import Vault {sample;}; result = sample ~ value;';
      assert.equal(bridge.compile(foreign,target,'{}',false,vaultModules,true,false).ok,false);
    }
    // C4/C6.13g6d2: validate already-resolved public contracts. Do not
    // expand the representation hidden behind a public opaque identity.
    const hiddenType={tag:'CtNamed',value:{name:'Vault / Hidden',base:{tag:'CtNumber'}}};
    const hiddenOpaque={tag:'CtOpaque',value:{name:'Vault / Hidden',arguments:[]}};
    const privateSecret={...secret,value:{...secret.value,base:{tag:'CtClosedRecord',value:[{key:'value',type:hiddenType}]}}};
    const publicContext={privateNames:['Vault / Hidden'],opaque:entries};
    const origin=vt.find(t=>t.value==='Secret');
    const checkPublic=(root,context=publicContext)=>read(root,{context,origin},'requirePublicType');
    const accepted={tag:'Ok',value:true};
    const diagnostic=(prefix,name)=>({tag:'Err',value:{code:'type_error',message:prefix+name,locations:[{line:origin.line,column:origin.column,endLine:origin.endLine,endColumn:origin.endColumn}]}});
    const privateError=diagnostic('Public signature exposes private type ','Vault / Hidden');
    assert.deepEqual(checkPublic(privateSecret),accepted);
    assert.deepEqual(checkPublic(opaqueSecret),accepted);
    assert.deepEqual(checkPublic(hiddenType),privateError);
    assert.deepEqual(checkPublic(hiddenOpaque),privateError);
    assert.deepEqual(checkPublic({...box,value:{...box.value,base:hiddenType}}),accepted);
    assert.deepEqual(checkPublic({...box,value:{...box.value,arguments:[hiddenType]}}),privateError);
    assert.deepEqual(checkPublic({...opaqueBox,value:{...opaqueBox.value,arguments:[hiddenType]}}),privateError);
    const recursive={tag:'CtSum',value:{name:'Vault / Tree',declaration:'vault:tree',arguments:[],nullary:['Empty'],payloads:[{tag:'Branch',type:refType},{tag:'Hidden',type:hiddenType}]}};
    assert.deepEqual(checkPublic(recursive),accepted);
    assert.deepEqual(checkPublic({...recursive,value:{...recursive.value,name:'Public / Tree'}}),privateError);
    assert.deepEqual(checkPublic({...refType,value:{...refType.value,arguments:[hiddenType]}}),privateError);
    assert.deepEqual(checkPublic({tag:'CtStructural',value:{name:'Vault / Secret',fields:[]}}),diagnostic('Public signature exposes opaque representation ','Vault / Secret'));
    const interval={low:{tag:'FiniteBound',value:0},high:{tag:'AboveAll'},lowClosed:true,highClosed:false};
    for(const refinement of [{tag:'CtRefined',value:{base:secret,range:interval}},{tag:'CtTextRefined',value:{base:opaqueSecret,choices:['x']}}]){
      assert.deepEqual(checkPublic(refinement),diagnostic('Public signature exposes opaque refinement ','Vault / Secret'));
    }
    const field={key:'hidden',type:hiddenType};
    for(const aggregate of [
      {tag:'CtList',value:hiddenType},
      {tag:'CtListRefined',value:{base:{tag:'CtList',value:hiddenType},length:interval}},
      {tag:'CtFunction',value:{parameters:[opaqueSecret],result:hiddenType}},
      {tag:'CtClosedRecord',value:[field]},
      {tag:'CtOpenRecord',value:{fields:[],tail:hiddenType}},
      {tag:'CtOptionalRecord',value:{required:[],optional:[field]}},
      {tag:'CtStructural',value:{name:'Public / Record',fields:[field]}}
    ])assert.deepEqual(checkPublic(aggregate),privateError);
    const beforePublic=JSON.stringify(publicContext);
    assert.deepEqual(checkPublic({tag:'CtFunction',value:{parameters:[hiddenType],result:{tag:'CtStructural',value:{name:'Vault / Secret',fields:[]}}}}),privateError);
    assert.deepEqual(checkPublic(hiddenType,{privateNames:[],opaque:[]}),accepted);
    assert.equal(JSON.stringify(publicContext),beforePublic);
    // Compare real module contracts against the bootstrap on both targets.
    // The existing Vault sentinel exercises legal opaque use. An inferred
    // public value carrying a private nominal type must not escape.
    const leaking='module Vault; interface sample; implementation Hidden :: {value: Number}; sample (Hidden) = {value: 7};';
    for(const target of ['js','php']){
      const rejected=bridge.compile(leaking,target,'{}',false,undefined,true,false);
      assert.equal(rejected.ok,false,leaking);
      assert.equal(rejected.diagnostic.code,'type_error');
      assert.equal(rejected.diagnostic.message,privateError.value.message);
    }
    // C4/C6.13g6d3: construct visibility metadata, instead of supplying
    // the entries by hand. A forward declaration precedes its real body.
    const emptyRegistry=read(0,0,'emptyTypeRegistry');
    assert.deepEqual(emptyRegistry,{privateNames:[],declarations:[]});
    const reserve=(registry,name,arity,path,owner)=>read(registry,{header:{name,arity,origin},identity:{modulePath:some(path),overrides:[]},owner},'reserveOpaque');
    const define=(registry,name,root,owner)=>read(registry,{name,root,owner,origin},'defineOpaque');
    const finish=(registry,owner)=>read(registry,owner,'finishOpaque');
    const registryView=(registry,observer)=>read(registry,observer===null?none:some(observer),'registryView');
    const registryError=(result,message,code='source_error')=>{
      assert.equal(result.tag,'Err',JSON.stringify(result));
      assert.equal(result.value.message,message);
      assert.equal(result.value.code,code);
    };
    const forward=reserve(emptyRegistry,'Secret',0,'Vault','Vault');
    assert.equal(forward.tag,'Ok',JSON.stringify(forward));
    assert.deepEqual(emptyRegistry,{privateNames:[],declarations:[]});
    const forwardState=forward.value;
    assert.deepEqual(read(forwardState.declarations[0],0,'opaqueBinding'),{name:'Secret',type:opaqueSecret});
    assert.deepEqual(read(opaqueSecret,registryView(forwardState,'Vault'),'revealType'),{tag:'Ok',value:opaqueSecret});
    registryError(finish(forwardState,'Vault'),'Missing opaque type implementation Secret');
    assert.deepEqual(finish(forwardState,'Other'),{tag:'Ok',value:forwardState});
    registryError(reserve(forwardState,'Secret',0,'Vault','Vault'),'Duplicate or conflicting opaque type Secret');
    registryError(reserve(forwardState,'Secret',0,'Vault','Other'),'Conflicting representation owner for Vault / Secret');
    registryError(define(forwardState,'Vault / Secret',secret,'Other'),'Conflicting representation owner for Vault / Secret');
    registryError(define(forwardState,'Vault / Secret',opaqueSecret,'Vault'),'Expected nominal opaque type implementation Secret');
    registryError(define(forwardState,'Vault / Secret',hiddenType,'Vault'),'Opaque type identity or parameter count mismatch for Secret');
    const defined=define(forwardState,'Vault / Secret',secret,'Vault');
    assert.equal(defined.tag,'Ok',JSON.stringify(defined));
    assert.deepEqual(forwardState.declarations[0].entry.representation,none);
    assert.deepEqual(finish(defined.value,'Vault'),defined);
    assert.deepEqual(read(opaqueSecret,registryView(defined.value,'Vault'),'revealType'),{tag:'Ok',value:secret});
    assert.deepEqual(read(secret,registryView(defined.value,'Client'),'typeView'),opaqueSecret);
    registryError(define(defined.value,'Vault / Secret',secret,'Vault'),'Duplicate opaque type implementation Secret');
    const generic=reserve(defined.value,'Box',1,'Contract','Provider');
    assert.equal(generic.tag,'Ok',JSON.stringify(generic));
    assert.deepEqual(read(generic.value.declarations[1],0,'opaqueBinding'),{name:'Box',type:{tag:'CtOpaque',value:{name:'Contract / Box',arguments:[{tag:'CtVariable',value:-1}]}}});
    registryError(define(generic.value,'Contract / Box',box,'Provider'),'Opaque type identity or parameter count mismatch for Box');
    const genericDefined=define(generic.value,'Contract / Box',boxTemplate,'Provider');
    assert.equal(genericDefined.tag,'Ok',JSON.stringify(genericDefined));
    assert.deepEqual(read(opaqueBox,registryView(genericDefined.value,'Provider'),'revealType'),reveal(opaqueBox,'Provider'));
    assert.deepEqual(read(opaqueBox,registryView(genericDefined.value,'Contract'),'revealType'),{tag:'Ok',value:opaqueBox});
    const registeredPrivate=read(genericDefined.value,{name:'Vault / Hidden',origin},'registerPrivateType');
    assert.equal(registeredPrivate.tag,'Ok',JSON.stringify(registeredPrivate));
    assert.deepEqual(read(hiddenType,{context:read(registeredPrivate.value,0,'registryPublic'),origin},'requirePublicType'),privateError);
    registryError(read(registeredPrivate.value,{name:'Vault / Secret',origin},'registerPrivateType'),'Public opaque type cannot be private Vault / Secret');
    registryError(reserve(registeredPrivate.value,'Hidden',0,'Vault','Vault'),'Duplicate or conflicting opaque type Hidden');
    assert.deepEqual(read(registeredPrivate.value,{name:'Vault / Hidden',origin},'registerPrivateType'),registeredPrivate);
    // Compare the bootstrap's source-level arity rejection on both targets.
    // The existing Vault sentinel is the corresponding real success case.
    const badArity='module Vault; interface Secret; implementation Secret (T) :: {value: T};';
    for(const target of ['js','php']){
      const rejected=bridge.compile(badArity,target,'{}',false,undefined,true,false);
      assert.equal(rejected.ok,false,badArity);
      assert.equal(rejected.diagnostic.message,'Opaque type parameter count mismatch for Secret');
    }
    // C4/C6.13g6d4a: build the public scope from a real independent
    // contract, reserve opaque types before parsing declared public types.
    const buildPublic=(source,types=[],aliases=[],registry=emptyRegistry)=>{
      const tokens=tokensOf(source);
      const contract=read(tokens,'Contract','contract');
      assert.equal(contract.tag,'Ok',JSON.stringify(contract));
      const options={environment:{tokens:[],fallback:tokens[0],types,aliases},identity:{modulePath:some('Contract'),overrides:[]},owner:'Provider',keyPrefix:'contract',registry};
      const saved=JSON.stringify(options);
      const result=read(contract.value,options,'publicTypeEnvironment');
      assert.equal(JSON.stringify(options),saved);
      return result;
    };
    const contractSource='module Contract; interface Secret; Box (T); Count := Number; Envelope :: {secret: Secret}; sample (Secret); pack: :: (Number) -> Box (Number); result (Count);';
    const publicBuilt=buildPublic(contractSource);
    assert.equal(publicBuilt.tag,'Ok',JSON.stringify(publicBuilt));
    const contractSecret={tag:'CtOpaque',value:{name:'Contract / Secret',arguments:[]}};
    const contractBox={tag:'CtOpaque',value:{name:'Contract / Box',arguments:[{tag:'CtNumber'}]}};
    const scope=publicBuilt.value.unit.context;
    assert.deepEqual(scope.types.find(t=>t.name==='Secret').type,contractSecret);
    assert.deepEqual(scope.types.find(t=>t.name==='Envelope').type,{tag:'CtNamed',value:{name:'Contract / Envelope',base:{tag:'CtClosedRecord',value:[{key:'secret',type:contractSecret}]}}});
    assert.deepEqual(scope.aliases,[{name:'Count',arity:0,body:{tag:'CtNumber'}}]);
    assert.deepEqual(publicBuilt.value.signatures.map(s=>[s.name,s.result]),[['sample',contractSecret],['pack:',contractBox],['result',{tag:'CtNumber'}]]);
    assert.deepEqual(publicBuilt.value.registry.declarations.map(d=>[d.entry.name,d.entry.owner,d.arity,d.entry.representation]),[['Contract / Secret','Provider',0,none],['Contract / Box','Provider',1,none]]);
    assert.deepEqual(read(contractSecret,registryView(publicBuilt.value.registry,'Provider'),'revealType'),{tag:'Ok',value:contractSecret});
    const implementation='module Provider; implements Contract; implementation Secret :: {value: Number}; Box (T) :: {value: T}; sample (Secret) = {value: 7}; pack: x = {value: x}; result = 7;';
    for(const target of ['js','php']){
      const compiled=bridge.compile(implementation,target,'{}',false,JSON.stringify({Contract:contractSource}),true,false);
      assert.equal(compiled.ok,true,compiled.message);
    }
    const clash=buildPublic(contractSource,[{name:'Secret',type:{tag:'CtNumber'}}]);
    registryError(clash,'Duplicate or conflicting opaque type Secret');
    const invalidContract='module Contract; interface result (Hidden);';
    const invalid=buildPublic(invalidContract);
    assert.equal(invalid.tag,'Err',JSON.stringify(invalid));
    assert.equal(invalid.value.message,'Unknown annotation type Hidden');
    for(const target of ['js','php']){
      const rejected=bridge.compile('module Provider; implements Contract; implementation result = 7;',target,'{}',false,JSON.stringify({Contract:invalidContract}),true,false);
      assert.equal(rejected.ok,false,invalidContract);
      assert.equal(rejected.diagnostic.message,invalid.value.message);
    }
    assert.equal(buildPublic('module Contract; interface result (Hidden);',[{name:'Hidden',type:hiddenType}],[],registeredPrivate.value).value.message,privateError.value.message);
    // C4/C6.13g6d4b: finish the actual provider's representations,
    // re-read the signatures against its completed public-only scope,
    // and apply them to its local definitions.
    const buildImplementation=(snapshot,source,owner='Provider')=>{
      const tokens=tokensOf(source);
      const syntax=read(tokens,0,'syntax');
      assert.equal(syntax.tag,'Ok',JSON.stringify(syntax));
      const options={owner,tokens:tokens.slice(syntax.value.bodyOffset),keyPrefix:'provider'};
      const saved=JSON.stringify(snapshot);
      const result=read(snapshot,options,'contractImplementation');
      assert.equal(JSON.stringify(snapshot),saved);
      return result;
    };
    const implemented=buildImplementation(publicBuilt.value,implementation);
    assert.equal(implemented.tag,'Ok',JSON.stringify(implemented));
    const completed=implemented.value;
    assert.deepEqual(completed.publicEnvironment,publicBuilt.value);
    const concreteSecret={tag:'CtNamed',value:{name:'Contract / Secret',base:{tag:'CtClosedRecord',value:[{key:'value',type:{tag:'CtNumber'}}]}}};
    assert.deepEqual(completed.registry.declarations[0].entry.representation,some(concreteSecret));
    assert.deepEqual(completed.registry.declarations[1].entry.representation.value.value.name,'Contract / Box');
    assert.deepEqual(read(concreteSecret,registryView(completed.registry,'Client'),'typeView'),contractSecret);
    assert.deepEqual(read(contractSecret,registryView(completed.registry,'Provider'),'revealType'),{tag:'Ok',value:concreteSecret});
    assert.deepEqual(completed.body.exports.map(e=>[e.name,e.canonical]),[['sample','Provider / sample'],['pack:','Provider / pack:'],['result','Provider / result']]);
    const completedHeaders=completed.body.unit.definitions.map(d=>d.header.value);
    assert.deepEqual(completedHeaders.map(h=>h.publicSignature),[true,true,true]);
    assert.deepEqual(completedHeaders[0].result,some(concreteSecret));
    assert.deepEqual(completedHeaders[1].result.value.value.name,'Contract / Box');
    const withPrivate=buildImplementation(publicBuilt.value,implementation+' Hidden :: Number; hidden (Hidden) = 2;');
    assert.equal(withPrivate.tag,'Ok',JSON.stringify(withPrivate));
    assert.deepEqual(withPrivate.value.registry.privateNames,['Provider / Hidden']);
    assert.equal(withPrivate.value.body.exports.length,3);
    const providerConsumer='module Client; interface result; implementation import Provider {result => answer;}; result = answer;';
    assert.equal(run(providerConsumer,completed.body.exports).tag,'Ok');
    for(const target of ['js','php']){
      const modules=JSON.stringify({Contract:contractSource,Provider:implementation});
      const compiled=bridge.compile(providerConsumer,target,'{}',false,modules,true,false);
      assert.equal(compiled.ok,true,compiled.message);
      if(target==='js'){
        assert.equal(runInNewContext(compiled.output+'\n'+resultBinding,{}),7);
      } else {
        const native=spawnSync('php',['-r',compiled.output.replace(/^<\?php/,'')+'\necho json_encode($'+resultBinding+', JSON_THROW_ON_ERROR);'],{encoding:'utf8'});
        assert.ifError(native.error);
        assert.equal(native.status,0,native.stderr);
        assert.equal(JSON.parse(native.stdout),7);
      }
      for(const invalid of [
        implementation.replace('Box (T) :: {value: T};',''),
        implementation.replace('Box (T) :: {value: T};','Box :: {value: Number};'),
        implementation.replace('result = 7;',''),
        implementation.replace('result = 7;','result (Text) = "bad";')
      ]){
        const candidate=buildImplementation(publicBuilt.value,invalid);
        assert.equal(candidate.tag,'Err',invalid);
        assert.equal(bridge.compile(invalid,target,'{}',false,JSON.stringify({Contract:contractSource}),true,false).ok,false,invalid);
      }
    }
    registryError(buildImplementation(publicBuilt.value,implementation,'Other'),'Contract representation owner mismatch');
    // C4/C6.13g6d4c1: typed-only catalogs and selective/wildcard links.
    // The exported names are explicit collector input; the types are real
    // parsed declarations, not fabricated catalog entries.
    const typeCatalog=(path,names,environment,visibility)=>read(names.map(name=>({name,origin})),{environment,settings:{path,visibility}},'collectTypeExports');
    const publicVisibility=read(publicBuilt.value.registry,0,'registryPublic');
    const contractCatalog=typeCatalog('Contract',['Secret','Box','Count','Envelope'],scope,publicVisibility);
    assert.equal(contractCatalog.tag,'Ok',JSON.stringify(contractCatalog));
    assert.deepEqual(contractCatalog.value.map(e=>[e.name,e.canonical,e.binding.tag]),[
      ['Secret','Contract / Secret','AnnotationDeclared'],['Box','Contract / Box','AnnotationDeclared'],
      ['Count','Contract / Count','AnnotationAlias'],['Envelope','Contract / Envelope','AnnotationDeclared']
    ]);
    const emptyEnv={tokens:[],fallback:origin,types:[],aliases:[]};
    const linkTypes=(source,path,catalog,environment=emptyEnv,visibility=publicVisibility)=>{
      const syntax=read(tokensOf(source),0,'syntax');
      assert.equal(syntax.tag,'Ok',JSON.stringify(syntax));
      const site=[...syntax.value.publicDirectives,...syntax.value.privateDirectives][0];
      const options={origin:site.origin,catalog,environment,settings:{path,forwarding:site.directive.tag==='LogicalExport',visibility}};
      const before=JSON.stringify(options);
      const result=read(site.directive.value,options,'resolveTypeImport');
      assert.equal(JSON.stringify(options),before);
      return result;
    };
    const forwardingTypes=linkTypes('module Facade; interface export Contract {Secret => Key; Box => Container; Count => Amount; Envelope;}; implementation','Facade',contractCatalog.value);
    assert.equal(forwardingTypes.tag,'Ok',JSON.stringify(forwardingTypes));
    assert.deepEqual(forwardingTypes.value.exports.map(e=>[e.path,e.name,e.canonical]),[
      ['Facade','Key','Contract / Secret'],['Facade','Container','Contract / Box'],['Facade','Amount','Contract / Count'],['Facade','Envelope','Contract / Envelope']
    ]);
    const importedTypes=linkTypes('module Client; interface result; implementation import Facade {*;}; result = 1;','Client',forwardingTypes.value.exports);
    assert.equal(importedTypes.tag,'Ok',JSON.stringify(importedTypes));
    assert.deepEqual(importedTypes.value.exports,[]);
    const importedEnv=importedTypes.value.environment;
    assert.deepEqual(importedEnv.types.find(e=>e.name==='Key').type,contractSecret);
    assert.deepEqual(importedEnv.aliases,[{name:'Amount',arity:0,body:{tag:'CtNumber'}}]);
    const clientTypeTokens=tokensOf('result (Amount) = 7;');
    const clientTypeUnit=read({...importedEnv,tokens:clientTypeTokens,fallback:clientTypeTokens[0]},{identity:{modulePath:some('Client'),overrides:[]},keyPrefix:'typed-client'},'compilationUnit');
    assert.equal(clientTypeUnit.tag,'Ok',JSON.stringify(clientTypeUnit));
    assert.deepEqual(clientTypeUnit.value.definitions[0].header.value.result,some({tag:'CtNumber'}));
    assert.equal(typeCatalog('Contract',['Missing'],scope,publicVisibility).tag,'Err');
    assert.equal(typeCatalog('Contract',['Secret','Secret'],scope,publicVisibility).tag,'Err');
    assert.equal(typeCatalog('Vault',['Hidden'],{...emptyEnv,types:[{name:'Hidden',type:hiddenType}]},publicContext).tag,'Err');
    for(const [spec,message] of [
      ['Secret => Number;','Reserved imported type name Number'],
      ['Secret => Key; Box => Key;','Duplicate imported name Key'],
      ['Missing;','Symbol not exported by Contract: Missing']
    ]){
      const invalid='module Client; interface result; implementation import Contract {'+spec+'}; result = 1;';
      registryError(linkTypes(invalid,'Client',contractCatalog.value),message);
    }
    // Real bootstrap fixture with a transparent alias, public nominal and
    // opaque type, forwarding across a concrete facade.
    const sourceTypes='module Types; interface Count := Number; Public Box :: {value: Count}; Secret; implementation Secret :: {value: Count}; Hidden :: Number;';
    const typeFacade='module Type Facade; interface export Types {Count => Amount; Public Box => Box; Secret => Key;}; implementation';
    const typeClient='module Client; interface result; implementation import Type Facade {*;}; box (Box) = {value: 7}; result (Amount) = box ~ value;';
    for(const target of ['js','php']){
      const modules=JSON.stringify({Types:sourceTypes,'Type Facade':typeFacade});
      const compiled=bridge.compile(typeClient,target,'{}',false,modules,true,false);
      assert.equal(compiled.ok,true,compiled.message);
      if(target==='js'){
        assert.equal(runInNewContext(compiled.output+'\n'+resultBinding,{}),7);
      } else {
        const native=spawnSync('php',['-r',compiled.output.replace(/^<\?php/,'')+'\necho json_encode($'+resultBinding+', JSON_THROW_ON_ERROR);'],{encoding:'utf8'});
        assert.ifError(native.error);
        assert.equal(native.status,0,native.stderr);
        assert.equal(JSON.parse(native.stdout),7);
      }
      const invalid='module Client; interface result; implementation import Types {Hidden;}; result = 1;';
      const rejected=bridge.compile(invalid,target,'{}',false,modules,true,false);
      assert.equal(rejected.ok,false,invalid);
      assert.equal(rejected.diagnostic.message,'Symbol not exported by Types: Hidden');
    }
    {
      // C4/C6.13g6d4c2: a mixed namespace, one selection, specialized
      // binders. Exercise the same parsed directives on JS and PHP.
      const mixedSource='module Mixed; interface export Contract {Secret => Key; Count => Amount; sample => example; pack: => wrap:;}; implementation import Contract {Box => Private Box; result => private answer;};';
      const mixedBodies=completed.body.exports.map(e=>({...e,path:'Contract'}));
      const emptyUnit={context:emptyEnv,definitions:[],signatures:[],sumMaps:[]};
      const mixedHost={values:[],callables:[],selectors:[]};
      const linkMixed=(source,path,typeEntries,bodyEntries,unit=emptyUnit)=>{
        const syntax=read(tokensOf(source),0,'syntax');
        assert.equal(syntax.tag,'Ok',JSON.stringify(syntax));
        const options={path,syntax:syntax.value,types:typeEntries,bodies:bodyEntries,host:mixedHost,visibility:publicVisibility};
        const saved=JSON.stringify([unit,options]);
        const result=read(unit,options,'resolveModuleLinks');
        assert.equal(JSON.stringify([unit,options]),saved);
        return result;
      };
      const mixed=linkMixed(mixedSource,'Mixed',contractCatalog.value,mixedBodies);
      assert.equal(mixed.tag,'Ok',JSON.stringify(mixed));
      assert.deepEqual(mixed.value.typeExports.map(e=>[e.name,e.canonical]),[['Key','Contract / Secret'],['Amount','Contract / Count']]);
      assert.deepEqual(mixed.value.bodyExports.map(e=>[e.name,e.canonical]),[['example','Provider / sample'],['wrap:','Provider / pack:']]);
      assert.deepEqual(mixed.value.publicEnvironment.types.map(e=>e.name),['Key']);
      assert.deepEqual(mixed.value.environment.types.map(e=>e.name),['Key','Private Box']);
      assert.deepEqual(mixed.value.symbols.globals.map(e=>[e.name,e.canonical]),[['example','Provider / sample'],['private answer','Provider / result']]);
      assert.deepEqual(mixed.value.symbols.selectors.map(e=>[e.candidate.selector,e.target.canonical]),[['wrap:','Provider / pack:']]);
      assert.deepEqual(mixed.value.imports.map(e=>[e.requested.alias,e.body]),[['Key',false],['Amount',false],['example',true],['wrap:',true],['Private Box',false],['private answer',true]]);
      const relay=linkMixed('module Relay; interface export Mixed {*;}; implementation','Relay',mixed.value.typeExports,mixed.value.bodyExports);
      assert.equal(relay.tag,'Ok',JSON.stringify(relay));
      assert.deepEqual(relay.value.typeExports.map(e=>e.canonical),['Contract / Count','Contract / Secret']);
      assert.deepEqual(relay.value.bodyExports.map(e=>e.canonical),['Provider / sample','Provider / pack:']);
      assert.deepEqual(relay.value.environment.types[0].type,contractSecret);
      // g6e.3e: catalog permutations cannot affect wildcard selection,
      // including the cross-category order and the first binding failure.
      const reverseRelay=linkMixed('module Relay; interface export Mixed {*;}; implementation','Relay',[...mixed.value.typeExports].reverse(),[...mixed.value.bodyExports].reverse());
      assert.deepEqual(reverseRelay,relay);
      assert.deepEqual(relay.value.imports.map(site=>site.requested.alias),['Amount','Key','example','wrap:']);
      // g6e.3f: isolated ordering, informational timings, no time threshold.
      for(const size of [16,64,256]){
        const entries=Array.from({length:size},(_,i)=>({name:'Entry '+String(size-i).padStart(4,'0'),alias:'Entry '+String(size-i).padStart(4,'0'),origin}));
        const args=[entries,origin], repeats=3;
        const expected={tag:'Ok',value:[...entries].reverse()};
        assert.deepEqual(plain(app.wildcardOrder(...args)),expected);
        const start=performance.now();
        let ordered;
        for(let i=0;i<(measure?repeats:1);i++)ordered=app.wildcardOrder(...args);
        const jsMs=(performance.now()-start)/(measure?repeats:1);
        assert.deepEqual(plain(ordered),expected);
        const native=spawnSync('php',[profileFile],{encoding:'utf8',input:JSON.stringify({member:'wildcardOrder',args,repeats:measure?repeats:1})});
        assert.ifError(native.error);
        assert.equal(native.status,0,native.stderr);
        const profile=JSON.parse(native.stdout);
        assert.deepEqual(profile.result,expected);
        if(measure)t.diagnostic(JSON.stringify({scope:'wildcard ordering only, ms/call, exploratory',size,repeats,jsMs,phpMs:profile.ms}));
      }
      // g6e.3g: compare the production sorter and a reusable indexed
      // candidate, preserving the production linker unchanged.
      {
        const profile=(member,args,expected,repeats,meta)=>{
          const before=JSON.stringify(args);
          assert.deepEqual(plain(app[member](...args)),expected,member+' warmup');
          const start=performance.now();
          let result;
          for(let i=0;i<(measure?repeats:1);i++)result=app[member](...args);
          const jsMs=(performance.now()-start)/(measure?repeats:1);
          assert.deepEqual(plain(result),expected,member);
          assert.equal(JSON.stringify(args),before,member+' input immutable');
          const native=spawnSync('php',[profileFile],{encoding:'utf8',input:JSON.stringify({member,args,repeats:measure?repeats:1})});
          assert.ifError(native.error);
          assert.equal(native.status,0,native.stderr);
          const measured=JSON.parse(native.stdout);
          assert.deepEqual(measured.result,expected,member+' PHP');
          if(measure)t.diagnostic(JSON.stringify({scope:'g6e.3g comparative, ms/call',member,...meta,repeats,jsMs,phpMs:measured.ms}));
        };
        // Same input size and callback count for the scalar fold and
        // repeated append. collect: identity is the list-building control.
        for(const size of [64,256,1024,4096]){
          const items=Array.from({length:size},(_,i)=>i);
          const args=[items,0], meta={size,corpus:'numbers'};
          profile('profileSelect',args,items,20,meta);
          profile('profileFold',args,size*(size-1)/2,20,meta);
          profile('profileAppend',args,[...items,0],20,meta);
          profile('profileFoldAppend',args,items,20,meta);
          profile('profileCollect',args,items,20,meta);
        }
        // Prefix relationships, exact duplicate keys with different aliases,
        // case, digits and selectors. Oracle uses ASCII code-unit order.
        const entry=(name,alias=name)=>({name,alias,origin});
        const corpus=[entry('A:'),entry('A'),entry('a'),entry('A B'),entry('A1'),entry('A_'),entry('a:', 'first'),entry('a:', 'second'),entry(''),entry('B')];
        for(const items of [[],[entry('Z')],corpus,[...corpus].reverse()]){
          const baseline=read(items,origin,'wildcardOrder');
          const expected=[...items].sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0);
          assert.deepEqual(baseline,{tag:'Ok',value:expected});
          assert.deepEqual(read(items,origin,'wildcardIndexed'),some(expected));
        }
        for(const invalid of ['é','A/','A-']){
          assert.equal(read([entry(invalid)],origin,'wildcardOrder').tag,'Err');
          assert.deepEqual(read([entry(invalid)],origin,'wildcardIndexed'),none);
        }
        const keys=[{key:['b'],id:1},{key:[],id:2},{key:['a','b'],id:3},{key:['a'],id:4},{key:['b'],id:5}];
        assert.deepEqual(read(keys,['b','a'],'alphabetOrder'),some([keys[1],keys[0],keys[4],keys[3],keys[2]]));
        for(const alphabet of [['a'],['a','b','a'],['','a','b']]){
          assert.deepEqual(read(keys,alphabet,'alphabetOrder'),none);
        }
        for(const size of [16,64,256]){
          for(const [label,prefix] of [['shared','Entry '],['long','A very long shared name ']]){
            const items=Array.from({length:size},(_,i)=>entry(prefix+String(size-i).padStart(4,'0')));
            const expected=[...items].reverse();
            profile('wildcardOrder',[items,origin],{tag:'Ok',value:expected},3,{size,corpus:label});
            profile('wildcardIndexed',[items,origin],some(expected),3,{size,corpus:label});
          }
        }
        // Distinct leading symbols and deterministic permuted suffixes.
        const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
        const diverse=Array.from({length:256},(_,i)=>entry(alphabet[i%alphabet.length]+String((i*73)%256).padStart(4,'0')));
        const expected=[...diverse].sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0);
        profile('wildcardOrder',[diverse,origin],{tag:'Ok',value:expected},3,{size:diverse.length,corpus:'diverse'});
        profile('wildcardIndexed',[diverse,origin],some(expected),3,{size:diverse.length,corpus:'diverse'});
      }
      // g6e.3h: explicit source-level equivalences on pure callbacks;
      // keep old sorter, parser and emitter unchanged.
      {
        const profile=(member,args,expected,repeats,meta)=>{
          const before=JSON.stringify(args);
          assert.deepEqual(plain(app[member](...args)),expected,member+' warmup');
          const start=performance.now();
          let result;
          for(let i=0;i<(measure?repeats:1);i++)result=app[member](...args);
          const jsMs=(performance.now()-start)/(measure?repeats:1);
          assert.deepEqual(plain(result),expected,member);
          assert.equal(JSON.stringify(args),before,member+' input immutable');
          const native=spawnSync('php',[profileFile],{encoding:'utf8',input:JSON.stringify({member,args,repeats:measure?repeats:1})});
          assert.ifError(native.error);
          assert.equal(native.status,0,native.stderr);
          const measured=JSON.parse(native.stdout);
          assert.deepEqual(measured.result,expected,member+' PHP');
          if(measure)t.diagnostic(JSON.stringify({scope:'g6e.3h composition, ms/call',member,...meta,repeats,jsMs,phpMs:measured.ms}));
        };
        // Exact JS/PHP parity: empty, singleton, duplicates, negatives,
        // select none/all/partial. Retain the original order of each list.
        for(const items of [[],[5],[-3,0,2,2,-1,8,2]]){
          const expected=items.map(x=>x*2+1);
          for(const member of ['profileProjectFold','profileProjectCollect'])
            assert.deepEqual(read(items,0,member),expected);
          for(const threshold of [-100,2,100]){
            const kept=items.filter(x=>x>=threshold);
            for(const member of ['profileFilterFold','profileFilterSelect'])
              assert.deepEqual(read(items,threshold,member),kept);
            for(const member of ['profileFilterProjectFold','profileFilterProjectSelect'])
              assert.deepEqual(read(items,threshold,member),kept.map(x=>x*2+1));
          }
        }
        // Fold chunks must use the final left accumulator as right seed;
        // folding both chunks independently would change this trace.
        for(const [left,right] of [[[],[]],[[1,2],[]],[[],[3,4]],[[1,0,2],[3,4]]]){
          const merged=[...left,...right];
          assert.deepEqual(read(left,right,'profileSeededAppend'),merged);
          for(const member of ['profileMergeThenTrace','profileTraceChunks'])
            assert.equal(read(left,right,member),merged.reduce((acc,item)=>acc*10+item,0));
        }
        for(const size of [64,256,1024,4096]){
          const items=Array.from({length:size},(_,i)=>i);
          const threshold=size/2, args=[items,threshold], meta={size,corpus:'numeric projection'};
          const expected=items.map(x=>x*2+1);
          for(const member of ['profileProjectFold','profileProjectCollect'])
            profile(member,args,expected,20,meta);
          const kept=items.filter(x=>x>=threshold);
          for(const member of ['profileFilterFold','profileFilterSelect'])
            profile(member,args,kept,20,{size,corpus:'numeric filter 50%'});
          for(const member of ['profileFilterProjectFold','profileFilterProjectSelect'])
            profile(member,args,kept.map(x=>x*2+1),20,{size,corpus:'numeric filter-project 50%'});
          const left=items.slice(0,threshold),right=items.slice(threshold);
          const total=size*(size-1)/2;
          for(const member of ['profileMergeThenFold','profileFoldChunks'])
            profile(member,[left,right],total,20,{size,corpus:'two equal chunks'});
          // Isolate how a nonempty seed increases the append work.
          for(const leftSize of [0,size/2,size]){
            const seed=items.slice(0,leftSize);
            profile('profileSeededAppend',[seed,items],[...seed,...items],20,{size,leftSize,corpus:'seeded append'});
          }
        }
      }
      // g6e.3i: native API controls and immutable logical chunk trees.
      {
        const profile=(member,args,expected,repeats,meta)=>{
          const before=JSON.stringify(args);
          assert.deepEqual(plain(app[member](...args)),expected,member+' warmup');
          const start=performance.now();
          let result;
          for(let i=0;i<(measure?repeats:1);i++)result=app[member](...args);
          const jsMs=(performance.now()-start)/(measure?repeats:1);
          assert.deepEqual(plain(result),expected,member);
          assert.equal(JSON.stringify(args),before,member+' input immutable');
          const native=spawnSync('php',[profileFile],{encoding:'utf8',input:JSON.stringify({member,args,repeats:measure?repeats:1})});
          assert.ifError(native.error);
          assert.equal(native.status,0,native.stderr);
          const measured=JSON.parse(native.stdout);
          assert.deepEqual(measured.result,expected,member+' PHP');
          if(measure)t.diagnostic(JSON.stringify({scope:'g6e.3i concatenation, ms/call',member,...meta,repeats,jsMs,phpMs:measured.ms}));
        };
        for(const chunks of [[],[[]],[[1]],[[1,0],[],[2,2],[-3,4]]]){
          const expected=chunks.flat();
          for(const member of ['profileChunkFlatFold','profileChunkFlatNative','profileTreeFlatFold','profileTreeFlatNative'])
            assert.deepEqual(read(chunks,0,member),expected);
          for(const member of ['profileChunkFlatSum','profileNativeFlatSum','profileChunkSum','profileTreeSum'])
            assert.equal(read(chunks,0,member),expected.reduce((a,b)=>a+b,0));
          assert.equal(read(chunks,0,'profileTreeTrace'),expected.reduce((a,b)=>a*10+b,0));
        }
        for(const [left,right] of [[[],[]],[[1],[]],[[],[2]],[[1,2,2],[0,-3]],[[1,2],[1,2]]]){
          assert.deepEqual(read(left,right,'profileNativeConcat'),[...left,...right]);
          assert.deepEqual(read(left,right,'profileTreeReuse'),{before:left,after:[...left,...right],again:left});
        }
        // Check alias preservation on the same JS input references. The
        // native results are not allowed to mutate either source array.
        const shared=[1,2,2], before=JSON.stringify(shared);
        assert.deepEqual(plain(app.profileNativeConcat(shared,shared)),[1,2,2,1,2,2]);
        assert.deepEqual(plain(app.profileTreeReuse(shared,shared)),{before:shared,after:[...shared,...shared],again:shared});
        assert.equal(JSON.stringify(shared),before);
        for(const size of [256,1024,4096]){
          const items=Array.from({length:size},(_,i)=>i);
          const left=items.slice(0,size/2),right=items.slice(size/2);
          for(const member of ['profileSeededAppend','profileNativeConcat'])
            profile(member,[left,right],items,10,{size,corpus:'two equal lists'});
          for(const count of [2,16,64]){
            const chunks=Array.from({length:count},(_,i)=>items.slice(i*size/count,(i+1)*size/count));
            const meta={size,count,corpus:'equal chunks'};
            for(const member of ['profileChunkFlatFold','profileChunkFlatNative','profileTreeFlatFold','profileTreeFlatNative'])
              profile(member,[chunks,0],items,10,meta);
            const sum=size*(size-1)/2;
            for(const member of ['profileChunkFlatSum','profileNativeFlatSum','profileChunkSum','profileTreeSum'])
              profile(member,[chunks,0],sum,10,meta);
          }
        }
      }
      // g6e.3j: portable generic Soil reference vs native Number control.
      {
        // The checked numeric extern contract deliberately accepts ordinary
        // arrays in its own realm. Keep the existing isolated VM for the
        // compiler tests, but run this entire comparison in the caller realm.
        const localApp=new Function(d.js+'\nreturn '+name+';')();
        const readLocal=(left,right,member)=>{
          const args=[left,right];
          const actual=plain(localApp[member](...args));
          const native=spawnSync('php',[phpFile],{encoding:'utf8',input:JSON.stringify({member,args})});
          assert.ifError(native.error);
          assert.equal(native.status,0,native.stderr);
          assert.deepEqual(JSON.parse(native.stdout),actual);
          return actual;
        };
        assert.throws(()=>app.profileCheckedConcat([1],[]),/Expected dense Number list/);
        assert.throws(()=>app.profileCheckedFlatten([[1]],0),/Expected dense list/);
        const profile=(member,args,expected,meta)=>{
          const before=JSON.stringify(args),repeats=20;
          assert.deepEqual(plain(localApp[member](...args)),expected);
          const start=performance.now();
          let result;
          for(let i=0;i<(measure?repeats:1);i++)result=localApp[member](...args);
          const jsMs=(performance.now()-start)/(measure?repeats:1);
          assert.deepEqual(plain(result),expected);
          assert.equal(JSON.stringify(args),before);
          const native=spawnSync('php',[profileFile],{encoding:'utf8',input:JSON.stringify({member,args,repeats:measure?repeats:1})});
          assert.ifError(native.error);
          assert.equal(native.status,0,native.stderr);
          const measured=JSON.parse(native.stdout);
          assert.deepEqual(measured.result,expected);
          if(measure)t.diagnostic(JSON.stringify({scope:'g6e.3j soil lists, ms/call',member,...meta,repeats,jsMs,phpMs:measured.ms}));
        };
        for(const [left,right] of [[[],[]],[[1],[]],[[],[2]],[[1,2,2],[0,-3]]]){
          const merged=[...left,...right];
          for(const member of ['profileSoilConcat','profileCheckedConcat'])
            assert.deepEqual(readLocal(left,right,member),merged);
          assert.deepEqual(readLocal(left,right,'soilListReuse'),{left,right,merged,extended:[...merged,9],again:merged});
        }
        for(const chunks of [[],[[]],[[1]],[[1,0],[],[2,2],[-3,4]]]){
          for(const member of ['profileSoilFlatten','profileCheckedFlatten'])
            assert.deepEqual(readLocal(chunks,0,member),chunks.flat());
        }
        const same=[1,2,2], snapshot=JSON.stringify(same);
        for(const member of ['profileSoilConcat','profileCheckedConcat']){
          assert.deepEqual(plain(localApp[member](same,same)),[1,2,2,1,2,2]);
          assert.equal(JSON.stringify(same),snapshot);
        }
        // Numeric controls explicitly reject malformed host arguments,
        // even empty-right concat and malformed empty/inner chunks.
        const sparse=Array(2);sparse[1]=1;
        const spreadable=[1];spreadable[Symbol.isConcatSpreadable]=false;
        const getter=[1];Object.defineProperty(getter,0,{get(){throw Error('getter executed')}});
        for(const invalid of [{},'bad',sparse,[1,'a'],[Infinity],spreadable,getter]){
          assert.throws(()=>localApp.profileCheckedConcat(invalid,[]),/Expected dense Number list/);
          assert.throws(()=>localApp.profileCheckedConcat([],invalid),/Expected dense Number list/);
          assert.throws(()=>localApp.profileCheckedFlatten([invalid],0),/Expected dense/);
        }
        assert.throws(()=>localApp.profileCheckedFlatten(sparse,0),/Expected dense list/);
        // Existing PHP driver accepts JSON, including associative arrays
        // via objects. PHP non-finite numbers are not JSON inputs.
        for(const [member,args] of [
          ['profileCheckedConcat',[{bad:1},[]]],
          ['profileCheckedConcat',[[],[1,'a']]],
          ['profileCheckedFlatten',[[{bad:1}],0]],
          ['profileCheckedFlatten',[[[1,'a']],0]],
          ['profileCheckedFlatten',[{bad:[1]},0]]
        ]){
          const native=spawnSync('php',[phpFile],{encoding:'utf8',input:JSON.stringify({member,args})});
          assert.ifError(native.error);
          assert.notEqual(native.status,0);
          assert.match(native.stderr,/Expected dense/);
        }
        for(const size of [256,1024,4096]){
          const items=Array.from({length:size},(_,i)=>i);
          const left=items.slice(0,size/2),right=items.slice(size/2);
          for(const member of ['profileSoilConcat','profileNativeConcat','profileCheckedConcat'])
            profile(member,[left,right],items,{size,corpus:'two equal lists'});
          for(const count of [2,16,64]){
            const chunks=Array.from({length:count},(_,i)=>items.slice(i*size/count,(i+1)*size/count));
            for(const member of ['profileSoilFlatten','profileChunkFlatNative','profileCheckedFlatten'])
              profile(member,[chunks,0],items,{size,count,corpus:'equal chunks'});
          }
        }
      }
      const wildcardDeps='module Wild; interface Zed := Number; Alpha; implementation Alpha = 1;';
      const wildcardClient='module Client; interface result; implementation import Wild {Zed; Alpha;}; import Wild {*;}; result = 1;';
      const wildcardCatalog=[{...contractCatalog.value.find(e=>e.name==='Count'),path:'Wild',name:'Zed'}];
      const wildcardBodies=[{path:'Wild',name:'Alpha',canonical:'Wild / Alpha'}];
      const wildcardFailure=linkMixed(wildcardClient,'Client',wildcardCatalog,wildcardBodies);
      registryError(wildcardFailure,'Duplicate imported name Alpha');
      for(const target of ['js','php']){
        const bootstrap=bridge.compile(wildcardClient,target,'{}',false,JSON.stringify({Wild:wildcardDeps}),true,false);
        assert.equal(bootstrap.ok,false,wildcardClient);
        const {code,message,line,column,endLine,endColumn}=bootstrap.diagnostic;
        assert.deepEqual(wildcardFailure,{tag:'Err',value:{code,message,locations:[{line,column,endLine,endColumn}]}},wildcardClient);
      }
      for(const [spec,message] of [
        ['Secret => Key; sample => Key;','Duplicate imported name Key'],
        ['sample => Key; Secret => Key;','Duplicate imported name Key'],
        ['Missing;','Symbol not exported by Contract: Missing']
      ]){
        registryError(linkMixed('module Client; interface result; implementation import Contract {'+spec+'}; result = 1;','Client',contractCatalog.value,mixedBodies),message);
      }
      registryError(read(tokensOf('module Client; interface result; implementation import Contract {pack: => value;}; result = 1;'),0,'syntax'),'Import alias must preserve selector arity');
      registryError(linkMixed('module Client; interface result; implementation import Contract {Secret;}; result = 1;','Client',contractCatalog.value,[...mixedBodies,{path:'Contract',name:'Secret',canonical:'Contract / Secret'}]),'Ambiguous imported symbol Secret');
      registryError(linkMixed('module Client; interface result (Number); import Contract {sample;};','Client',contractCatalog.value,mixedBodies),'Independent contract imports types only: sample');
      // g6e.1: all three adapters use the same selection algorithm;
      // retain their binder diagnostics, origins and first-failure order.
      const sharedTypeOnly='module Client; interface result; implementation import Contract {Secret => Key; Count => Amount;}; result = 1;';
      const typed=linkTypes(sharedTypeOnly,'Client',contractCatalog.value);
      const unified=linkMixed(sharedTypeOnly,'Client',contractCatalog.value,[]);
      assert.equal(typed.tag,'Ok');
      assert.equal(unified.tag,'Ok');
      assert.deepEqual(unified.value.environment,typed.value.environment);
      const sharedBodyOnly='module Client; interface result; implementation import Math {rate => price; add: and: => sum: with:;}; result = sum: price, with: 2;';
      const bodyUnified=linkMixed(sharedBodyOnly,'Client',[],catalog);
      assert.equal(bodyUnified.tag,'Ok',JSON.stringify(bodyUnified));
      assert.deepEqual(bodyUnified.value.symbols.globals.map(e=>[e.name,e.canonical]),[['price','Math / rate']]);
      assert.deepEqual(bodyUnified.value.symbols.selectors.map(e=>[e.candidate.selector,e.target.canonical]),[['sum:with:','Math / add:and:']]);
      assert.equal(run(sharedBodyOnly,catalog).tag,'Ok');
      const earlyFailure='module Client; interface result; implementation import Contract {Secret => Number; Missing;}; result = 1;';
      registryError(linkTypes(earlyFailure,'Client',contractCatalog.value),'Reserved imported type name Number');
      registryError(linkMixed(earlyFailure,'Client',contractCatalog.value,[]),'Reserved imported type name Number');
      const ambiguousCatalog=[...contractCatalog.value,contractCatalog.value[0]];
      const ambiguousWildcard='module Client; interface result; implementation import Contract {*;}; result = 1;';
      registryError(linkTypes(ambiguousWildcard,'Client',ambiguousCatalog),'Symbol not exported by Contract: Secret');
      registryError(linkMixed(ambiguousWildcard,'Client',ambiguousCatalog,[]),'Ambiguous imported symbol Secret');
      const concreteMixedSource='module Mixed Source; interface Count := Number; Secret; amount; add:; implementation Secret :: {value: Number}; amount = 5; add: n = n + 2;';
      const concreteMixedFacade='module Mixed Facade; interface export Mixed Source {Count => Amount; Secret => Key; amount => base; add: => plus:;}; implementation';
      const concreteMixedClient='module Client; interface result; implementation import Mixed Facade {*;}; result (Amount) = plus: base;';
      for(const target of ['js','php']){
        const modules=JSON.stringify({'Mixed Source':concreteMixedSource,'Mixed Facade':concreteMixedFacade});
        const compiled=bridge.compile(concreteMixedClient,target,'{}',false,modules,true,false);
        assert.equal(compiled.ok,true,compiled.message);
        if(target==='js'){
          assert.equal(runInNewContext(compiled.output+'\n'+resultBinding,{}),7);
        } else {
          const native=spawnSync('php',['-r',compiled.output.replace(/^<\?php/,'')+'\necho json_encode($'+resultBinding+', JSON_THROW_ON_ERROR);'],{encoding:'utf8'});
          assert.ifError(native.error);
          assert.equal(native.status,0,native.stderr);
          assert.equal(JSON.parse(native.stdout),7);
        }
        const invalid='module Client; interface result; implementation import Mixed Source {Count => Key; amount => Key;}; result = 1;';
        const rejected=bridge.compile(invalid,target,'{}',false,modules,true,false);
        assert.equal(rejected.ok,false,invalid);
        assert.equal(rejected.diagnostic.message,'Duplicate imported name Key');
      }
    }
    {
      // g6e.2a: integrate syntax, mixed links, declarations, public
      // signatures and bodies from one token stream, without relinking.
      const front=(source,typeEntries=contractCatalog.value,bodyEntries=catalog,visibility=publicVisibility)=>{
        const tokens=tokensOf(source);
        const options={environment:{...emptyEnv,fallback:tokens[0]},types:typeEntries,bodies:bodyEntries,visibility,settings:{keyPrefix:'integrated',host:{values:[],callables:[],selectors:[]},priorMaps:[]}};
        const before=JSON.stringify(options);
        const result=read(tokens,options,'moduleFrontend');
        assert.equal(JSON.stringify(options),before);
        return result;
      };
      const source='module Client; interface result (Amount); export Contract {Count => Amount;}; import Math {rate => price;}; implementation import Math {add: and: => sum: with:;}; local (Amount) = price; result = sum: local, with: 2;';
      const integrated=front(source);
      assert.equal(integrated.tag,'Ok',JSON.stringify(integrated));
      const output=integrated.value;
      assert.deepEqual(output.links.typeExports.map(e=>[e.name,e.canonical]),[['Amount','Contract / Count']]);
      assert.deepEqual(output.links.bodyExports.map(e=>[e.name,e.canonical]),[['result','Client / result']]);
      assert.deepEqual(output.links.publicEnvironment.aliases.map(e=>e.name),['Amount']);
      assert.deepEqual(output.unit.definitions[1].header.value.result,some({tag:'CtNumber'}));
      assert.equal(output.unit.definitions[1].header.value.publicSignature,true);
      assert.deepEqual(output.parsed.bodies[0].read.value.expression,{tag:'AstName',value:'Math / rate'});
      assert.equal(output.parsed.bodies[1].read.value.expression.value.selector,'Math / add:and:');
      assert.deepEqual(output.parsed.bodies[1].read.value.expression.value.arguments[0],{tag:'AstName',value:'Client / local'});
      for(const [invalid,message] of [
        ['module Client; interface result (Amount); implementation import Contract {Count => Amount;}; result = 1;','Unknown annotation type Amount'],
        ['module Client; interface result; implementation import Math {rate => price;}; price = 2; result = 1;','Imported name conflicts with local declaration price'],
        ['module Client; interface result; implementation import Math {rate => Local;}; Local :: Number; result = 1;','Imported name conflicts with local type Local'],
        ['module Client; interface result; implementation result = missing;','Unknown identifier or incomplete selector; register host names explicitly']
      ])registryError(front(invalid),message);
      // g6e.3b: source-anchored declaration and type collisions. The
      // bootstrap reports a declaration before an imported-body/type conflict.
      const collisionModules=JSON.stringify({Math:'module Math; interface rate; add: and:; implementation rate = 7; add: x, and: y = x + y;'});
      for(const [invalid,message] of [
        ['module Client; interface result; implementation\nimport Math {rate => price;};\nprice = 2; result = 1;','Imported name conflicts with local declaration price'],
        ['module Client; interface result; implementation\nimport Math {rate => Local;};\nLocal :: Number; result = 1;','Imported name conflicts with local type Local'],
        ['module Client; interface result; implementation\nimport Math {rate => Local;};\nLocal := Number; result = 1;','Imported name conflicts with local type Local'],
        ['module Client; interface result; implementation\nimport Math {rate => Local; add: and: => sum: with:;};\nLocal :: Number; sum: x, with: y = x; result = 1;','Imported name conflicts with local declaration sum:with:']
      ]){
        const candidate=front(invalid);
        registryError(candidate,message);
        for(const target of ['js','php']){
          const bootstrap=bridge.compile(invalid,target,'{}',false,collisionModules,true,false);
          assert.equal(bootstrap.ok,false,invalid);
          const {code,message,line,column,endLine,endColumn}=bootstrap.diagnostic;
          assert.deepEqual(candidate,{tag:'Err',value:{code,message,locations:[{line,column,endLine,endColumn}]}},invalid);
        }
      }
      // g6e.3c: the integrated reader knows type provenance and checks
      // references before public signatures, including synthesized exports.
      const exportDependency='module Export Types; interface Count :: Number; Amount := Number; implementation';
      const exportCatalog=front(exportDependency,[],[]);
      assert.equal(exportCatalog.tag,'Ok',JSON.stringify(exportCatalog));
      const exportModules=JSON.stringify({'Export Types':exportDependency});
      for(const [invalid,message] of [
        ['module Client; interface\nCount;\nimplementation Count := Number;','Type alias must be declared in interface, not exported by reference: Count'],
        ['module Client; interface\nCount;\nimport Export Types {Count;}; implementation','Cannot re-export imported type Count'],
        ['module Client; interface\nAmount;\nimplementation import Export Types {Amount;};','Type alias must be declared in interface, not exported by reference: Amount'],
        ['module Client; interface\nCount :: Number;\nCount; implementation','Duplicate interface export Count'],
        ['module Client; interface\nChoice :: Left (Number) | Right;\nLeft:; implementation','Duplicate interface export Left:'],
        ['module Client; interface\nCount :: Number;\nCount (Number); implementation','Ambiguous value or type export Count'],
        ['module Client; interface\nmissing;\nresult (Unknown); implementation result = 1;','Unknown interface export missing'],
        ['module Client; interface\nresult;\nresult (Number); implementation result = 1;','Duplicate interface export result']
      ]){
        const candidate=front(invalid,exportCatalog.value.links.typeExports,[]);
        registryError(candidate,message);
        for(const target of ['js','php']){
          const bootstrap=bridge.compile(invalid,target,'{}',false,exportModules,true,false);
          assert.equal(bootstrap.ok,false,invalid);
          const {code,message,line,column,endLine,endColumn}=bootstrap.diagnostic;
          assert.deepEqual(candidate,{tag:'Err',value:{code,message,locations:[{line,column,endLine,endColumn}]}},invalid);
        }
      }
      const exportValid='module Client; interface Choice :: Left (Number) | Right; result (Choice); implementation result = Left: 7;';
      const validExport=front(exportValid,[],[]);
      assert.equal(validExport.tag,'Ok',JSON.stringify(validExport));
      assert.deepEqual(validExport.value.links.bodyExports.map(e=>e.name),['Left:','Right','result']);
      // g6e.2b: local nominal types, transparent aliases and opaque
      // representations share canonical identities across the boundary.
      const opaqueOnly=front('module Client; interface Secret; implementation Secret :: Number;');
      assert.equal(opaqueOnly.tag,'Ok',JSON.stringify(opaqueOnly));
      assert.deepEqual(opaqueOnly.value.links.typeExports[0].binding,{tag:'AnnotationDeclared',value:{tag:'CtOpaque',value:{name:'Client / Secret',arguments:[]}}});
      const typedSource='module Client; interface Secret; Box (T); Count := Number; Envelope :: {secret: Secret}; result (Count); sample (Secret); pack: :: (Number) -> Box (Number); implementation Secret :: {value: Number}; Box (T) :: {value: T}; Hidden :: Number; result = 7; sample = {value: 7}; pack: n = {value: n};';
      const typedFrontend=front(typedSource);
      assert.equal(typedFrontend.tag,'Ok',JSON.stringify(typedFrontend));
      const exports=typedFrontend.value.links.typeExports;
      assert.deepEqual(exports.map(e=>e.name).sort(),['Box','Count','Envelope','Secret']);
      assert.deepEqual(exports.find(e=>e.name==='Count').binding,{tag:'AnnotationAlias',value:{arity:0,body:{tag:'CtNumber'}}});
      assert.deepEqual(exports.find(e=>e.name==='Box').binding.value,{tag:'CtOpaque',value:{name:'Client / Box',arguments:[{tag:'CtVariable',value:-1}]}});
      assert.deepEqual(exports.find(e=>e.name==='Envelope').binding.value.value.base.value[0].type,exports.find(e=>e.name==='Secret').binding.value);
      assert.equal(typedFrontend.value.unit.context.types.find(e=>e.name==='Secret').type.tag,'CtNamed');
      assert.equal(typedFrontend.value.visibility.privateNames.includes('Client / Hidden'),true);
      assert.equal(typedFrontend.value.links.publicEnvironment.types.some(e=>e.name==='Hidden'),false);
      assert.equal(typedFrontend.value.visibility.opaque.find(e=>e.name==='Client / Secret').representation.tag,'Some');
      // g6e.3a: the concrete path shares the same visibility merge as providers.
      // An existing forward reservation is replaced, not duplicated.
      const priorVisibility={privateNames:['Client / Hidden'],opaque:typedFrontend.value.visibility.opaque.map(entry=>entry.name.startsWith('Client / ')?{...entry,representation:none}:entry)};
      const completedVisibility=front(typedSource,contractCatalog.value,catalog,priorVisibility);
      assert.equal(completedVisibility.tag,'Ok',JSON.stringify(completedVisibility));
      assert.equal(completedVisibility.value.visibility.privateNames.filter(name=>name==='Client / Hidden').length,1);
      for(const identity of ['Client / Secret','Client / Box']){
        const entries=completedVisibility.value.visibility.opaque.filter(entry=>entry.name===identity);
        assert.equal(entries.length,1,identity);
        assert.equal(entries[0].representation.tag,'Some',identity);
      }
      registryError(front('module Client; interface Box (T); implementation Box :: Number;'),'Opaque type identity or parameter count mismatch for Box');
      registryError(front('module Client; interface Count := Number; implementation import Contract {Count;};'),'Imported type conflicts with public type Count');
      for(const target of ['js','php']){
        const compiled=bridge.compile(typedSource,target,'{}',false,'{}',true,false);
        assert.equal(compiled.ok,true,compiled.message);
      }
      // g6e.2b consolidation: public constructor AST and registry maps
      // come from the public unit, not a second synthesis pass.
      const sumSource='module Client; interface Choice :: Left (Number) | Right; result (Choice); implementation result = Left: 7;';
      const sumFrontend=front(sumSource);
      assert.equal(sumFrontend.tag,'Ok',JSON.stringify(sumFrontend));
      assert.deepEqual(sumFrontend.value.links.bodyExports.map(e=>e.name).sort(),['Left:','Right','result']);
      assert.equal(sumFrontend.value.unit.definitions.length,3);
      assert.equal(sumFrontend.value.parsed.sumMaps.length,1);
      assert.equal(sumFrontend.value.parsed.bodies.filter(b=>b.definition.body.tag==='UnitSynthesized').length,2);
      assert.equal(sumFrontend.value.parsed.bodies[2].read.value.expression.value.selector,'Client / Left:');
      const opaqueSum='module Client; interface Secret; sample (Secret); implementation Secret :: Hidden Left (Number) | Hidden Right; sample = Hidden Left: 7;';
      const hiddenSum=front(opaqueSum);
      assert.equal(hiddenSum.tag,'Ok',JSON.stringify(hiddenSum));
      assert.deepEqual(hiddenSum.value.links.bodyExports.map(e=>e.name),['sample']);
      // Keep structural export errors and type-visibility errors distinct,
      // as in the existing Type Visibility differential fixtures.
      for(const [invalid,message,code] of [
        ['module Client; interface Secret; Hidden Left:; implementation Secret :: Hidden Left (Number) | Hidden Right;','Cannot export constructor of opaque type Client / Secret','source_error'],
        ['module Client; interface result; implementation Hidden :: Number; result (Hidden) = 7;','Public signature exposes private type Client / Hidden','type_error'],
        ['module Client; interface get:; implementation Hidden :: Number; get: x (Hidden) = x;','Public signature exposes private type Client / Hidden','type_error']
      ])registryError(front(invalid),message,code);
      const directAlias='module Client; interface Secret; Public Alias :: Secret; implementation Secret :: Number;';
      assert.equal(front(directAlias).tag,'Err');
      for(const target of ['js','php']){
        for(const valid of [sumSource,opaqueSum]){
          const compiled=bridge.compile(valid,target,'{}',false,'{}',true,false);
          assert.equal(compiled.ok,true,compiled.message);
        }
        for(const invalid of ['module Client; interface Secret; Hidden Left:; implementation Secret :: Hidden Left (Number) | Hidden Right;',directAlias]){
          assert.equal(bridge.compile(invalid,target,'{}',false,'{}',true,false).ok,false,invalid);
        }
      }
      // g6e.2c.1: selected provider and immutable independent snapshot.
      const contractOptions={environment:emptyEnv,types:contractCatalog.value,bodies:catalog,visibility:{privateNames:[],opaque:[]},settings:{keyPrefix:'contract-frontend',host:{values:[],callables:[],selectors:[]},priorMaps:[]}};
      const independent=(source,owner='Provider')=>read(tokensOf(source),{owner,settings:contractOptions},'independentFrontend');
      // g6e.3a: compare complete diagnostics (including original coordinates)
      // of the integrated and standalone contract readers against bootstrap.
      for(const source of [
        'module A / B;\ninterface',
        'module A / B;\ninterface add: and:;',
        'module A / B;\ninterface result (Number); import Types { *; };',
        'module A / B;\ninterface result (Number); export Types { Count; };',
        'module A / B;\ninterface result (Number); import "legacy.mira";',
        'module A / B;\ninterface add: and:; import Types { *; };',
        'module A / B;\ninterface import Types { Count; };'
      ]){
        const candidate=independent(source);
        assert.equal(candidate.tag,'Err',source);
        assert.deepEqual(candidate,read(tokensOf(source),'A / B','contract'),source);
        for(const target of ['js','php']){
          const bootstrap=bridge.compile(contractConsumer,target,'{}',false,JSON.stringify({'A / B':source,Types:contractTypes}),true,false);
          assert.equal(bootstrap.ok,false,source);
          const {code,message,line,column,endLine,endColumn}=bootstrap.diagnostic;
          assert.deepEqual(candidate,{tag:'Err',value:{code,message,locations:[{line,column,endLine,endColumn}]}},source);
        }
      }
      // g6e.3b: category restriction precedes alias collisions, and a
      // missing name in a known nonempty module is also not a type.
      const categorySource='module Types; interface Count := Number; amount; implementation amount = 7;';
      const categoryCatalog=front(categorySource,[],[]);
      assert.equal(categoryCatalog.tag,'Ok',JSON.stringify(categoryCatalog));
      const categoryOptions={...contractOptions,types:categoryCatalog.value.links.typeExports,bodies:categoryCatalog.value.links.bodyExports};
      for(const [spec,message] of [
        ['amount;','Independent contract imports types only: amount'],
        ['Missing;','Independent contract imports types only: Missing'],
        ['Count => Key; amount => Key;','Independent contract imports types only: amount'],
        ['Count => Key; Missing => Key;','Independent contract imports types only: Missing'],
        ['Count => Key; Count => Key;','Duplicate imported name Key']
      ]){
        const source='module A / B;\ninterface result (Number);\nimport Types {'+spec+'};';
        const candidate=read(tokensOf(source),{owner:'Provider',settings:categoryOptions},'independentFrontend');
        registryError(candidate,message);
        for(const target of ['js','php']){
          const bootstrap=bridge.compile(contractConsumer,target,'{}',false,JSON.stringify({'A / B':source,Types:categorySource}),true,false);
          assert.equal(bootstrap.ok,false,source);
          const {code,message,line,column,endLine,endColumn}=bootstrap.diagnostic;
          assert.deepEqual(candidate,{tag:'Err',value:{code,message,locations:[{line,column,endLine,endColumn}]}},source);
        }
      }
      const snapshotResult=independent(contractSource);
      assert.equal(snapshotResult.tag,'Ok',JSON.stringify(snapshotResult));
      const snapshot=snapshotResult.value;
      assert.deepEqual(snapshot.snapshot.signatures.map(s=>s.name),['sample','pack:','result']);
      assert.deepEqual(snapshot.links.typeExports.map(e=>e.name).sort(),['Box','Count','Envelope','Secret']);
      assert.deepEqual(snapshot.links.bodyExports,[]);
      assert.equal(snapshot.visibility.opaque.every(e=>e.representation.tag==='None'),true);
      const providerOptions={...contractOptions,settings:{...contractOptions.settings,keyPrefix:'provider-frontend'}};
      const provider=(source,selected=snapshot)=>{
        const before=JSON.stringify(selected);
        const result=read(tokensOf(source),{contract:selected,settings:providerOptions},'providerFrontend');
        assert.equal(JSON.stringify(selected),before);
        return result;
      };
      const concreteProvider=provider(implementation);
      assert.equal(concreteProvider.tag,'Ok',JSON.stringify(concreteProvider));
      assert.deepEqual(concreteProvider.value.links.typeExports.map(e=>[e.path,e.canonical]),snapshot.links.typeExports.map(e=>['Provider',e.canonical]));
      assert.deepEqual(concreteProvider.value.links.bodyExports.map(e=>e.canonical),['Provider / sample','Provider / pack:','Provider / result']);
      assert.deepEqual(concreteProvider.value.links.publicEnvironment.types.find(e=>e.name==='Secret').type,contractSecret);
      assert.deepEqual(concreteProvider.value.unit.context.types.find(e=>e.name==='Secret').type,concreteSecret);
      assert.equal(concreteProvider.value.visibility.opaque.length,2);
      assert.equal(concreteProvider.value.visibility.opaque.every(e=>e.representation.tag==='Some'),true);
      assert.equal(concreteProvider.value.parsed.bodies.length,3);
      // g6e.2c.2: constructors come from the public unit exactly once.
      const sumContractSource='module Choices; interface Choice :: Left (Number) | Right; result (Number);';
      const sumContract=independent(sumContractSource);
      assert.equal(sumContract.tag,'Ok',JSON.stringify(sumContract));
      assert.equal(sumContract.value.snapshot.unit.definitions.length,2);
      assert.deepEqual(sumContract.value.links.bodyExports,[]);
      const sumProviderSource='module Provider; implements Choices; implementation choice (Choice) = Left: 7; result = match: choice {left: {n | n}, right: {| 0}};';
      const sumProvider=provider(sumProviderSource,sumContract.value);
      assert.equal(sumProvider.tag,'Ok',JSON.stringify(sumProvider));
      assert.deepEqual(sumProvider.value.links.bodyExports.map(e=>e.canonical),['Provider / Left:','Provider / Right','Provider / result']);
      assert.deepEqual(sumProvider.value.unit.definitions.slice(0,2),sumContract.value.snapshot.unit.definitions);
      assert.deepEqual(sumProvider.value.unit.sumMaps,sumContract.value.snapshot.unit.sumMaps);
      assert.equal(sumProvider.value.parsed.sumMaps.length,1);
      const serviceCatalog=read(sumProvider.value,0,'providerServiceCatalog');
      assert.equal(serviceCatalog.tag,'Ok',JSON.stringify(serviceCatalog));
      assert.deepEqual(serviceCatalog.value.types.map(e=>[e.path,e.canonical]),[['Choices','Choices / Choice']]);
      assert.deepEqual(serviceCatalog.value.bodies.map(e=>[e.path,e.canonical]),[['Choices','Provider / Left:'],['Choices','Provider / Right'],['Choices','Provider / result']]);
      const byService=front('module Client; interface result (Choice); import Choices {Choice;}; implementation import Choices {Left:;}; result = Left: 4;',serviceCatalog.value.types,serviceCatalog.value.bodies);
      assert.equal(byService.tag,'Ok',JSON.stringify(byService));
      assert.equal(byService.value.parsed.bodies[0].read.value.expression.value.selector,'Provider / Left:');
      const byProvider='module Client; interface result; implementation import Provider {result => answer;}; result = answer;';
      for(const target of ['js','php']){
        const compiled=bridge.compile(byProvider,target,'{}',false,JSON.stringify({Choices:sumContractSource,Provider:sumProviderSource}),true,false);
        assert.equal(compiled.ok,true,compiled.message);
        if(target==='js'){
          assert.equal(runInNewContext(compiled.output+'\n'+resultBinding,{}),7);
        } else {
          const native=spawnSync('php',['-r',compiled.output.replace(/^<\?php/,'')+'\necho json_encode($'+resultBinding+', JSON_THROW_ON_ERROR);'],{encoding:'utf8'});
          assert.ifError(native.error);
          assert.equal(native.status,0,native.stderr);
          assert.equal(JSON.parse(native.stdout),7);
        }
      }
      for(const [invalid,message] of [
        ['module Bad; interface','Empty independent contract'],
        ['module Bad; interface foo:;','Independent contract requires explicit selector signature foo:'],
        ['module Bad; interface result (Number); import Contract {*};','Independent contract requires explicit type names'],
        ['module Bad; interface result (Number); export Contract {Count;};','Independent contract requires selective logical type imports'],
        ['module Bad; interface Choice :: Left (Number) | Right; Right (Choice);','Duplicate or ambiguous contract symbol Right']
      ])registryError(independent(invalid),message);
      assert.equal(provider(sumProviderSource+' Right = 2;',sumContract.value).tag,'Err');
      const linkedContractSource='module Service; interface result (Amount); import Contract {Count => Amount;};';
      const linkedContract=independent(linkedContractSource);
      assert.equal(linkedContract.tag,'Ok',JSON.stringify(linkedContract));
      const linkedProviderSource='module Provider; implements Service; implementation import Math {rate => price;}; result = price;';
      const linkedProvider=provider(linkedProviderSource,linkedContract.value);
      assert.equal(linkedProvider.tag,'Ok',JSON.stringify(linkedProvider));
      assert.deepEqual(linkedProvider.value.parsed.bodies[0].read.value.expression,{tag:'AstName',value:'Math / rate'});
      assert.deepEqual(linkedProvider.value.unit.definitions[0].header.value.result,some({tag:'CtNumber'}));
      assert.deepEqual(linkedProvider.value.links.typeExports,[]);
      // g6e.3d: inherited provenance is retained in order, even when
      // the provider receives no catalog for the already bound import.
      assert.deepEqual(linkedProvider.value.links.imports.slice(0,1),linkedContract.value.links.imports);
      assert.deepEqual(linkedProvider.value.links.imports.map(site=>[site.requested.alias,site.body,site.source]),[['Amount',false,'Service'],['price',true,'Provider']]);
      const inheritedOnly=read(tokensOf(linkedProviderSource),{contract:linkedContract.value,settings:{...providerOptions,types:[]}},'providerFrontend');
      assert.deepEqual(inheritedOnly,linkedProvider);
      const inheritedModules=JSON.stringify({Service:linkedContractSource,Contract:'module Contract; interface Count := Number; implementation',Math:'module Math; interface rate; add: and:; implementation rate = 7; add: x, and: y = x + y;'});
      for(const [invalid,message] of [
        ['module Provider; implements Service; implementation\nAmount = 1; result = 7;','Imported name conflicts with local declaration Amount'],
        ['module Provider; implements Service; implementation\nimport Math {rate => Amount;}; result = 7;','Duplicate imported name Amount']
      ]){
        const candidate=provider(invalid,linkedContract.value);
        registryError(candidate,message);
        for(const target of ['js','php']){
          const bootstrap=bridge.compile(invalid,target,'{}',false,inheritedModules,true,false);
          assert.equal(bootstrap.ok,false,invalid);
          const {code,message,line,column,endLine,endColumn}=bootstrap.diagnostic;
          assert.deepEqual(candidate,{tag:'Err',value:{code,message,locations:[{line,column,endLine,endColumn}]}},invalid);
        }
      }
      // The contract token, not an annotation in the provider, owns
      // missing/incorrect nominal implementation header diagnostics.
      const opaqueSource='module Opaque Service;\ninterface\nSecret;\nBox (T);\npack: :: (Number) -> Box (Number);\nresult (Secret);';
      const opaqueSnapshot=independent(opaqueSource);
      assert.equal(opaqueSnapshot.tag,'Ok',JSON.stringify(opaqueSnapshot));
      for(const [body,message] of [
        ['Box (T) :: {value: T}; result (Secret) = 7; pack: n = {value: n};','Missing abstract type implementation Secret'],
        ['Secret := Number; Box (T) :: {value: T}; result = 7; pack: n = {value: n};','Missing abstract type implementation Secret'],
        ['Secret :: Number; Box :: Number; result = 7; pack: n = n;','Opaque type parameter count mismatch for Box']
      ]){
        const invalid='module Provider; implements Opaque Service; implementation '+body;
        const candidate=provider(invalid,opaqueSnapshot.value);
        registryError(candidate,message);
        for(const target of ['js','php']){
          const bootstrap=bridge.compile(invalid,target,'{}',false,JSON.stringify({'Opaque Service':opaqueSource}),true,false);
          assert.equal(bootstrap.ok,false,invalid);
          const {code,message,line,column,endLine,endColumn,file}=bootstrap.diagnostic;
          assert.equal(file,'Opaque Service',invalid);
          // The bootstrap retains the file; the stable Mira diagnostic ABI
          // currently retains only the original contract coordinates.
          assert.deepEqual(candidate,{tag:'Err',value:{code,message,locations:[{line,column,endLine,endColumn}]}},invalid);
        }
      }
      // g6e.3e: a pending reservation is not an already imported name.
      // Missing header beats collision; a collision beats wrong arity.
      const reserveModules=JSON.stringify({'Opaque Service':opaqueSource,Contract:'module Contract; interface Count := Number; implementation'});
      for(const [body,message] of [
        ['import Contract {Count => Secret;}; Box (T) :: {value: T}; result = 7; pack: n = {value: n};','Missing abstract type implementation Secret'],
        ['import Contract {Count => Secret;}; Secret :: Number; Box (T) :: {value: T}; result = 7; pack: n = {value: n};','Duplicate or conflicting opaque type Secret'],
        ['import Contract {Count => Box;}; Secret :: Number; Box :: Number; result = 7; pack: n = n;','Duplicate or conflicting opaque type Box']
      ]){
        const invalid='module Provider; implements Opaque Service; implementation '+body;
        const candidate=provider(invalid,opaqueSnapshot.value);
        registryError(candidate,message);
        for(const target of ['js','php']){
          const bootstrap=bridge.compile(invalid,target,'{}',false,reserveModules,true,false);
          assert.equal(bootstrap.ok,false,invalid);
          const {code,message,line,column,endLine,endColumn,file}=bootstrap.diagnostic;
          assert.equal(file,'Opaque Service',invalid);
          // The bootstrap retains the file; the stable Mira diagnostic ABI
          // currently retains only the original contract coordinates.
          assert.deepEqual(candidate,{tag:'Err',value:{code,message,locations:[{line,column,endLine,endColumn}]}},invalid);
        }
      }
      {
        // g6e.3f: closed diagnostic companion leaves earlier Result ABI intact.
        const collisionContract='module Public Service; interface Count := Number; Envelope :: {value: Number}; result (Count);';
        const collisionSnapshot=independent(collisionContract);
        assert.equal(collisionSnapshot.tag,'Ok',JSON.stringify(collisionSnapshot));
        const collisionDeps='module Types; interface Count := Number; Box :: Number; implementation';
        const collisionCatalog=front(collisionDeps,[],[]);
        assert.equal(collisionCatalog.tag,'Ok',JSON.stringify(collisionCatalog));
        const collisionSettings={...providerOptions,types:collisionCatalog.value.links.typeExports};
        const collisionModules=JSON.stringify({'Public Service':collisionContract,Types:collisionDeps});
        for(const [spec,message] of [
          ['Box => Count;','Imported type conflicts with local type Count'],
          ['Count => Envelope;','Imported type alias conflicts with local type Envelope']
        ]){
          const invalid='module Provider; implements Public Service; implementation import Types {'+spec+'};\nresult = 7;';
          const args={contract:collisionSnapshot.value,settings:collisionSettings};
          const candidate=read(tokensOf(invalid),args,'providerFrontend');
          registryError(candidate,message);
          const sourced=read(tokensOf(invalid),args,'sourcedProviderFrontend');
          assert.deepEqual(sourced,{tag:'Err',value:{diagnostic:candidate.value,source:some('Provider')}});
          for(const target of ['js','php']){
            const bootstrap=bridge.compile(invalid,target,'{}',false,collisionModules,true,false);
            assert.equal(bootstrap.ok,false,invalid);
            const {code,message,line,column,endLine,endColumn}=bootstrap.diagnostic;
            assert.deepEqual(candidate,{tag:'Err',value:{code,message,locations:[{line,column,endLine,endColumn}]}},invalid);
          }
        }
        const noSecret='module Provider; implements Opaque Service; implementation Box (T) :: {value: T}; result = 7; pack: n = {value: n};';
        const missing=provider(noSecret,opaqueSnapshot.value);
        assert.deepEqual(read(tokensOf(noSecret),{contract:opaqueSnapshot.value,settings:providerOptions},'sourcedProviderFrontend'),
          {tag:'Err',value:{diagnostic:missing.value,source:some('Opaque Service')}});
        const goodPublicProvider='module Provider; implements Public Service; implementation import Types {Count => Private Count;}; result (Count) = 7;';
        const goodPublic=read(tokensOf(goodPublicProvider),{contract:collisionSnapshot.value,settings:collisionSettings},'providerFrontend');
        assert.equal(goodPublic.tag,'Ok',JSON.stringify(goodPublic));
        assert.deepEqual(goodPublic.value.unit.context.aliases.map(entry=>entry.name).sort(),['Count','Private Count']);
        assert.deepEqual(read(tokensOf(goodPublicProvider),{contract:collisionSnapshot.value,settings:collisionSettings},'sourcedProviderFrontend'),goodPublic);
      }
      // The completed representation is visible only to the selected owner.
      const representationView={opaque:concreteProvider.value.visibility.opaque,observer:some('Client')};
      assert.deepEqual(read(concreteSecret,representationView,'typeView'),contractSecret);
      assert.deepEqual(read(contractSecret,{...representationView,observer:some('Provider')},'revealType'),{tag:'Ok',value:concreteSecret});
      const clientSource='module Client; interface result; implementation import Provider {result => answer;}; result = answer;';
      assert.equal(front(clientSource,concreteProvider.value.links.typeExports,concreteProvider.value.links.bodyExports).tag,'Ok');
      assert.equal(provider(implementation.replace('module Provider;','module Other;')).value.code,'unsupported_module_frontend');
      assert.equal(provider(implementation.replace('implements Contract;','implements Other;')).value.code,'unsupported_module_frontend');
      registryError(provider(implementation.replace('Secret :: {value: Number};','').replace('sample (Secret) =','sample =')),'Missing abstract type implementation Secret');
      assert.equal(provider(implementation.replace('result = 7;','')).tag,'Err');
      for(const target of ['js','php']){
        const modules=JSON.stringify({Contract:contractSource,Provider:implementation});
        const compiled=bridge.compile(clientSource,target,'{}',false,modules,true,false);
        assert.equal(compiled.ok,true,compiled.message);
        const linkedModules=JSON.stringify({Service:linkedContractSource,Provider:linkedProviderSource,Contract:'module Contract; interface Count := Number; implementation',Math:'module Math; interface rate; add: and:; implementation rate = 7; add: x, and: y = x + y;'});
        const linkedCompiled=bridge.compile(clientSource,target,'{}',false,linkedModules,true,false);
        assert.equal(linkedCompiled.ok,true,linkedCompiled.message);
        for(const candidate of [compiled,linkedCompiled]){
          if(target==='js'){
            assert.equal(runInNewContext(candidate.output+'\n'+resultBinding,{}),7);
          } else {
            const native=spawnSync('php',['-r',candidate.output.replace(/^<\?php/,'')+'\necho json_encode($'+resultBinding+', JSON_THROW_ON_ERROR);'],{encoding:'utf8'});
            assert.ifError(native.error);
            assert.equal(native.status,0,native.stderr);
            assert.equal(JSON.parse(native.stdout),7);
          }
        }
      }
      assert.equal(front('module Client; implements Contract; implementation result = 1;').value.code,'unsupported_module_frontend');
      const modules=JSON.stringify({Contract:'module Contract; interface Count := Number; implementation',Math:'module Math; interface rate; add: and:; implementation rate = 7; add: x, and: y = x + y;'});
      for(const target of ['js','php']){
        const compiled=bridge.compile(source,target,'{}',false,modules,true,false);
        assert.equal(compiled.ok,true,compiled.message);
        if(target==='js'){
          assert.equal(runInNewContext(compiled.output+'\n'+resultBinding,{}),9);
        } else {
          const native=spawnSync('php',['-r',compiled.output.replace(/^<\?php/,'')+'\necho json_encode($'+resultBinding+', JSON_THROW_ON_ERROR);'],{encoding:'utf8'});
          assert.ifError(native.error);
          assert.equal(native.status,0,native.stderr);
          assert.equal(JSON.parse(native.stdout),9);
        }
      }
    }
    const hostOnly=run('module Client; result = emit: _, with: (probe 2);');
    assert.equal(hostOnly.tag,'Ok',JSON.stringify(hostOnly));
    assert.equal(hostOnly.value.bodies[0].read.value.expression.tag,'AstHostSection');
  }
  // The token start is explicit; the shared grammar also serves implements.
  assert.deepEqual(read(tokensOf('implements A / B;'),1),{tag:'Ok',value:{path:'A / B',next:5}});
  assert.deepEqual(read(tokensOf('A B;'),0),{tag:'Ok',value:{path:'A B',next:3}});
  assert.equal(read([],0).value.code,'invalid_token_stream');
  assert.equal(read(tokensOf('module A;'),-1).value.code,'invalid_token_stream');
  assert.equal(read(tokensOf('module A;'),99).value.code,'invalid_token_stream');
  assert.equal(read(tokensOf('module A;').slice(0,2),1).value.code,'invalid_token_stream');
  flush();
  t.diagnostic(JSON.stringify({scope:'frontend differential transport, wall ms',...stats,measure}));
});

test('Compiler Type API: constructible algebra and finite recursive references on JS/PHP', () => {
  const source=readFileSync(resolve(root,'test/fixtures/compiler-type.mira'),'utf8');
  const model=readFileSync(resolve(root,'lib/compiler/Compiler/Type.mira'),'utf8');
  const modules=JSON.stringify({'Compiler / Type':model});
  const name='__miraModule_v_417070202F20726573756C74';
  const js=bridge.compile(source,'js','{}',false,modules,true,true);
  const php=bridge.compile(source,'php','{}',false,modules,true,true);
  assert.equal(js.ok,true,js.message);
  assert.equal(php.ok,true,php.message);
  for(const out of [js,php]) assert.doesNotMatch(out.output,/__miraHost|MiraStudioCompiler|JSON\.parse/);
  const actual=JSON.parse(JSON.stringify(runInNewContext(js.output+'\n'+name,{})));
  const native=spawnSync('php',['-r',php.output.replace(/^<\?php/,'')+'\necho json_encode($'+name+', JSON_THROW_ON_ERROR);'],{encoding:'utf8'});
  assert.equal(native.status,0,native.stderr);
  assert.deepEqual(JSON.parse(native.stdout),actual);
  assert.deepEqual(actual.checks,[true,true]);
  assert.deepEqual(actual.counts,[1,1,1,1,1,2,2,4,6,2,2,2,2,2,3,4,2,3,3,1]);
  assert.deepEqual(actual.samples[19],{tag:'CtGrammarRefined',value:{name:'empty grammar',machine:{
    rows:[Array(128).fill(-1)],accepting:[true],nfaStates:1
  }}});
  assert.deepEqual(actual.recursiveTrace,[3,0,0,1,1,0]);
  assert.deepEqual(actual.referenceTrace,[1,0]);
  assert.deepEqual(actual.samples[9],{tag:'CtSumReference',value:{name:'Tree',declaration:'tree',arguments:[{tag:'CtVariable',value:-1}]}});
  assert.deepEqual(actual.samples[10].value.range,{low:{tag:'FiniteBound',value:0},high:{tag:'AboveAll'},lowClosed:true,highClosed:false});
  assert.deepEqual(actual.unbounded,{low:{tag:'BelowAll'},high:{tag:'AboveAll'},lowClosed:false,highClosed:false});
  for(const extra of [
    'bad = CtGrammarRefined: {name:"bad",machine:{rows:["bad"],accepting:[true],nfaStates:1}};',
    'bad = CtList: 1;',
    'bad = CtSumReference: {name:"Tree",declaration:"tree",arguments:["Text"]};',
    'bad = CtOpenRecord: {fields:[],tail:1};',
    'bad = match: variable {ctVariable: {id | id}};'
  ]) {
    const invalid=bridge.compile(source+'\n'+extra,'js','{}',false,modules,true,true);
    assert.equal(invalid.ok,false,extra);
  }
});


test('Mira Meta experiment: derive actual Expression and Type traversals at build time', async t => {
  const {loadProject,buildProject}=await import('../scripts/project.mjs');
  const project=loadProject(resolve(root,'examples/compiler-meta/mira.project.json'));
  const start=performance.now(), built=buildProject(bridge,project), buildMs=performance.now()-start;
  const exported='__miraModule_v_417070202F20726573756C74';
  const plain=x=>JSON.parse(JSON.stringify(x));
  const app=runInNewContext(built.js+'\n'+exported,{TextEncoder});
  const dir=mkdtempSync(join(tmpdir(),'mira-meta-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  // Use files/stdin rather than argv; no native derivation or source parser here.
  const callPhp=(output,member,args,file)=>{
    const path=join(dir,file);
    writeFileSync(path,output+'\n$input=json_decode(stream_get_contents(STDIN),true,512,JSON_THROW_ON_ERROR); $app=$'+exported+'; $out=[]; foreach($input as $call) {$out[]=$app[$call["member"]](...$call["args"]);} echo json_encode($out,JSON_THROW_ON_ERROR);');
    const native=spawnSync('php',[path],{encoding:'utf8',input:JSON.stringify(member===null?args:[{member,args}]),maxBuffer:64*1024*1024});
    assert.ifError(native.error);assert.equal(native.status,0,native.stderr);
    const result=JSON.parse(native.stdout);
    return member===null?result:result[0];
  };
  const expected={
    'Compiler Type':{
      CtNumber:[],CtInteger:[],CtText:[],CtBoolean:[],CtVariable:[],CtNamed:['base'],CtOpaque:['arguments.*'],
      CtParametricNamed:['base','arguments.*'],CtSum:['arguments.*','payloads.*.type'],CtSumReference:['arguments.*'],
      CtRefined:['base'],CtTextRefined:['base'],CtGrammarRefined:[],CtStructural:['fields.*.type'],CtList:[''],
      CtListRefined:['base'],CtFunction:['parameters.*','result'],CtClosedRecord:['*.type'],CtOpenRecord:['fields.*.type','tail'],
      CtOptionalRecord:['required.*.type','optional.*.type']
    },
    'Compiler Expression':{
      AstName:[],AstNumeric:[],AstText:[],AstBoolean:[],AstFieldGet:['record'],AstConditional:['condition','whenTrue','whenFalse'],
      AstSequence:['*'],AstBlock:['body'],AstBinary:['left','right'],AstCall:['arguments.*'],AstApply:['callee','argument'],
      AstApplyNullary:[''],AstRecord:['*.value'],AstSteps:['*'],AstLocal:['value'],AstFieldAccessor:[],AstFieldSection:[],
      AstOperatorSection:['left','right'],AstSection:['arguments.*'],AstPlaceholder:[],AstHostRef:[],AstHostCall:['arguments.*'],
      AstHostSection:['arguments.*'],AstMatch:['input','alternatives.*.handler'],AstValidate:['input','success','failure'],
      AstOptionalFieldGet:['record'],AstValidateResult:['input'],AstVariant:['payload'],AstVariantNullary:[]
    }
  };
  const tokensOf=source=>{const batch=bridge.lexRecords(source);assert.deepEqual(plain(batch.errors),[]);return plain(batch.tokens)};
  const addresses=(value,path,prefix=[])=>{
    if(!path.length)return [prefix];
    const [head,...rest]=path;
    return head==='*'?value.flatMap((item,i)=>addresses(item,rest,[...prefix,i])):addresses(value[head],rest,[...prefix,head]);
  };
  const get=(value,path)=>path.reduce((v,key)=>v[key],value);
  const replace=(value,path,next)=>{
    if(!path.length)return next;
    const [head,...rest]=path;value[head]=replace(value[head],rest,next);return value;
  };
  let env=null, sequence=0;
  const reports=[], predicateReports=[], defaultReports=[];
  for(const [short,originalSelector] of [['Type','type children'],['Expression','expression children']]){
    const logical='Compiler / '+short, rootType='Compiler '+short;
    const original=readFileSync(resolve(root,'lib/compiler/Compiler/'+short+'.mira'),'utf8'), tokens=tokensOf(original);
    const input=env===null?{tokens:[],types:[],aliases:[],fallback:tokens[0]}:{...env,tokens:[],fallback:tokens[0]};
    const parsed=plain(app.readTypes(tokens,input));assert.equal(parsed.tag,'Ok',JSON.stringify(parsed));
    // The dependency type environment is supplied by the preceding actual Type module.
    assert.deepEqual(callPhp(built.php,'readTypes',[tokens,input],'read.php'),parsed);
    env=parsed.value.context;
    const found=plain(app.findType(rootType,env));assert.equal(found.tag,'Some',JSON.stringify(found));
    const semantic=found.value;assert.equal(semantic.tag,'CtSum');
    const began=performance.now();
    const generated=plain(app.derive(semantic,rootType));const deriveMs=performance.now()-began;
    assert.equal(generated.tag,'Ok',JSON.stringify(generated));
    assert.deepEqual(callPhp(built.php,'derive',[semantic,rootType],'derive.php'),generated);
    assert.deepEqual(plain(app.derive({tag:'CtNumber'},rootType)),{tag:'Err',value:'Expected tagged sum'});
    const {children,mapper}=generated.value;
    for(const declaration of [children,mapper]){
      assert.equal(declaration.body.tag,'AstMatch');
      assert.deepEqual(declaration.body.value.alternatives.map(x=>x.tag).sort(),Object.keys(expected[rootType]).sort());
    }
    const marker=originalSelector+': ;';
    assert.equal(original.split(marker).length,2);
    // New declarations only, never serialize a transformed existing AST.
    const expanded=original.replace(marker,marker+'\nderived children: ;\nderived map children: with: ;')+'\n'+children.source+'\n'+mapper.source+'\n';
    const modules={...project.modules,[logical]:expanded};
    const source='module App; interface result; implementation import '+logical+' { '+rootType+'; '+originalSelector+': ; derived children: ; derived map children: with: ; '+(short==='Expression'?'map expression children: with: ; AstNumeric: ;':'CtVariable: ;')+' };\n'+
      'result = {original: {node ('+rootType+') | '+originalSelector+': node}, generated: {node ('+rootType+') | derived children: node}, mapped: {node ('+rootType+') | derived map children: node, with: {child ('+rootType+') | '+(short==='Expression'?'AstNumeric: "changed"':'CtVariable: (child variable)')+'}}'+(short==='Expression'?', originalMap: {node ('+rootType+') | map expression children: node, with: {child ('+rootType+') | AstNumeric: "changed"}}':'')+'};';
    // Constant Integer is explicit to avoid refinement inference in the fixture.
    const entry=short==='Type'?source.replace('result =','child variable (Integer) = 999; result ='):source;
    const outputs=buildProject(bridge,{...project,source:entry,modules});
    const consumer=runInNewContext(outputs.js+'\n'+exported,{TextEncoder});
    // M2: the ordinary parser sees only two explicit headers and inert marker
    // bodies. The compiler calls a checked Mira closure while collecting
    // expression bodies. No generated source or source-body reparse.
    const requests=[{modulePath:logical,selector:'derived children:'},{modulePath:logical,selector:'derived map children:with:'}];
    const slots=original.replace(marker,marker+'\nderived children: ;\nderived map children: with: ;')+'\n'+
      'derived children: metaRoot ('+rootType+') -> ['+rootType+'] = "Mira Meta slot";\n'+
      'derived map children: metaRoot ('+rootType+'), with: metaTransform (('+rootType+') -> '+rootType+') -> '+rootType+' = "Mira Meta slot";\n';
    const metaModules={...project.modules,[logical]:slots};
    const transform=app.transformer(semantic,rootType);
    const counts={js:0,php:0},hookStart=performance.now();
    const metaCompiler={...bridge,compile:(source,target,host,locations,modules,checked,treeShake,bindings)=>{
      assert.equal(checked,true);
      return bridge.compileWithMetaBodies(source,target,host,modules,treeShake,bindings,requests,slot=>{
        assert.equal(slot.modulePath,logical);
        counts[target]++;
        return transform(slot);
      });
    }};
    const direct=buildProject(metaCompiler,{...project,source:entry,modules:metaModules});
    const hookBuildMs=performance.now()-hookStart;
    assert.deepEqual(counts,{js:2,php:2});
    for(const target of ['js','php'])assert.doesNotMatch(direct[target],/Mira Meta slot|MetaUnsupported/);
    const directConsumer=runInNewContext(direct.js+'\n'+exported,{TextEncoder});
    const declarations=original.replace(marker,marker+'\nderived children: ;\nderived map children: with: ;');
    const declarationTransformer=app.declarations(semantic,rootType);
    // Split the real batch into independent producers, preserving each
    // generated block object's identity and structured annotations.
    const realBatch=declarationTransformer({modulePath:logical});
    assert.equal(realBatch.tag,'Ok');
    const parts=realBatch.value.map(value=>({tag:'Ok',value:[value]}));
    const emptyContext=modulePath=>({modulePath,types:[],aliases:[],nominalNames:[],headers:[],sumMaps:[]});
    const composeContext=emptyContext(logical);
    const composeResult=app['composeBatches'](composeContext,parts);
    assert.deepEqual(plain(composeResult),plain(realBatch));
    assert.deepEqual(callPhp(built.php,'composeBatches',[composeContext,plain(parts)],'compose.php'),plain(realBatch));
    const executed=[];
    const composedTransformer=app.compose(realBatch.value.map((value,i)=>context=>{
      executed.push([i,context.modulePath]);
      return {tag:'Ok',value:[value]};
    }));
    assert.deepEqual(plain(composedTransformer(composeContext)),plain(realBatch));
    assert.deepEqual(executed,[[0,logical],[1,logical]]);
    executed.length=0;
    const empty={tag:'Ok',value:[]}, denied={tag:'Err',value:'first refusal'};
    for(const [batches,expectedBatch] of [[[],empty],[[empty,...parts,empty],plain(realBatch)],[[parts[0],denied,{tag:'Err',value:'second refusal'}],denied]]){
      assert.deepEqual(plain(app.composeBatches(composeContext,batches)),expectedBatch);
      assert.deepEqual(callPhp(built.php,'composeBatches',[composeContext,plain(batches)],'compose.php'),expectedBatch);
    }
    const stopped=[];
    const failFast=app.compose([
      context=>{stopped.push('first');return parts[0]},
      context=>{stopped.push('error');return denied},
      context=>{throw Error('must not invoke later transformer')}
    ]);
    assert.deepEqual(plain(failFast(composeContext)),denied);
    assert.deepEqual(stopped,['first','error']);
    // Real pipeline: reverse the actual generated declarations, verify the
    // next stage sees the new order and restore the original order in Mira.
    // No JSON clone is allowed on the path into the compiler: annotations
    // refer to the actual block objects.
    const stageCalls=[];
    const piped=app.pipeline(composedTransformer,[
      input=>{stageCalls.push('reverse');return app.reverseStage(input)},
      input=>{
        stageCalls.push('restore');
        assert.equal(input.context.modulePath,logical);
        assert.equal(input.declarations[0],realBatch.value[1]);
        assert.equal(input.declarations[1],realBatch.value[0]);
        return app.reverseStage(input);
      }
    ]);
    const resultBatch=plain(realBatch);
    const reverseBatch={tag:'Ok',value:[...resultBatch.value].reverse()};
    for(const [mode,expectedResult] of [['identity',resultBatch],['reverse',reverseBatch],['roundtrip',resultBatch],['fail',{tag:'Err',value:'stage refusal'}],['fold',{tag:'Err',value:'Closed unannotated body required'}]]){
      assert.deepEqual(plain(app.pipelineProbe(composeContext,realBatch,mode)),expectedResult);
      assert.deepEqual(callPhp(built.php,'pipelineProbe',[composeContext,resultBatch,mode],'pipeline.php'),expectedResult);
    }
    // M2f: actual derivation uses the collector's type registry, not semantic
    // (the earlier independent source-parser oracle). Reuse M2d on live data.
    const liveStages=[];
    const liveTransformer=app.pipeline(app.contextDeclarations(rootType),[
      input=>{liveStages.push('reverse');return app.reverseStage(input)},
      input=>{liveStages.push('restore');return app.reverseStage(input)}
    ]);
    const declarationCounts={js:0,php:0}, declarationStart=performance.now();
    const declarationCompiler={...bridge,compile:(source,target,host,locations,modules,checked,treeShake,bindings)=>{
      assert.equal(checked,true);
      return bridge.compileWithMetaDeclarations(source,target,host,modules,treeShake,bindings,[logical],context=>{
        assert.equal(context.modulePath,logical);
        declarationCounts[target]++;
        // Keep M2c/d differential identity test; its output is not fed to
        // the compiler. Actual emission takes only the context-derived AST.
        assert.deepEqual(plain(piped(context)),plain(realBatch));
        const found=app.contextType(rootType,context);
        assert.equal(found.tag,'Some');assert.equal(found.value.tag,'CtSum');
        assert.equal(found.value.value.name,logical+' / '+rootType);
        assert.ok(context.nominalNames.some(row=>row.identity===found.value.value.name&&row.name===rootType));
        assert.ok(context.sumMaps.some(row=>row.key===found.value.value.declaration));
        assert.ok(context.headers.some(row=>row.name===originalSelector+':'));
        assert.deepEqual(plain(app.contextType('Not Visible',context)),{tag:'None'});
        assert.deepEqual(callPhp(built.php,'contextType',[rootType,context],'live-type.php'),plain(found));
        const live=liveTransformer(context);
        assert.equal(live.tag,'Ok',JSON.stringify(live));
        // PHP execution of the Mira transformer is independent of the JS
        // bootstrap callback, and receives exactly the same projected data.
        assert.deepEqual(callPhp(built.php,'contextBatch',[rootType,context],'live-derive.php'),plain(live));
        return live;
      });
    }};
    const complete=buildProject(declarationCompiler,{...project,source:entry,modules:{...project.modules,[logical]:declarations}});
    const declarationBuildMs=performance.now()-declarationStart;
    assert.deepEqual(declarationCounts,{js:1,php:1});
    assert.deepEqual(executed,[[0,logical],[1,logical],[0,logical],[1,logical]]);
    assert.deepEqual(stageCalls,['reverse','restore','reverse','restore']);
    assert.deepEqual(liveStages,['reverse','restore','reverse','restore']);
    for(const target of ['js','php'])assert.doesNotMatch(complete[target],/Mira Meta slot|MetaUnsupported/);
    const completeConsumer=runInNewContext(complete.js+'\n'+exported,{TextEncoder});
    const gold=expected[rootType];
    const leaf=()=>short==='Expression'?{tag:'AstNumeric',value:String(++sequence)}:{tag:'CtVariable',value:++sequence};
    const replacement=short==='Expression'?{tag:'AstNumeric',value:'changed'}:{tag:'CtVariable',value:999};
    // Fixture generation is test-only. Expected traversal addresses above are
    // independent of the derivator and cover all actual constructors.
    function fixture(type,n){
      const v=type.value;
      switch(type.tag){
        case 'CtNumber':case 'CtInteger':return ++sequence;
        case 'CtText':return 'metadata-'+(++sequence);
        case 'CtBoolean':return true;
        case 'CtList':return Array.from({length:n},()=>fixture(v,n));
        case 'CtClosedRecord':return Object.fromEntries(v.map(f=>[f.key,fixture(f.type,n)]));
        case 'CtNamed':return fixture(v.base,n);
        case 'CtSumReference':if(v.declaration===semantic.value.declaration)return leaf();break;
        case 'CtSum':if(v.declaration===semantic.value.declaration)return leaf();if(v.nullary.length)return {tag:v.nullary[0]};break;
      }
      if(v?.name==='Compiler Type')return {tag:'CtText'};
      if(v?.name==='Compiler Bound')return {tag:'BelowAll'};
      throw Error('Unsupported fixture '+JSON.stringify(type));
    }
    const calls=[],answers=[], predicateNodes=[];
    const variants=[...semantic.value.payloads,...semantic.value.nullary.map(tag=>({tag}))];
    let cases=0;
    for(const variant of variants)for(const n of [0,1,3]){
      const node=variant.type?{tag:variant.tag,value:fixture(variant.type,n)}:{tag:variant.tag};
      const untouched=plain(node);
      predicateNodes.push(node);
      const paths=gold[variant.tag].flatMap(p=>addresses(node.value,p?p.split('.'):[]));
      const wanted=paths.map(p=>get(node.value,p));
      const mapped=plain(node);
      if(variant.type)for(const p of paths)mapped.value=replace(mapped.value,p,replacement);
      assert.deepEqual(plain(consumer.original(node)),wanted,variant.tag);
      assert.deepEqual(plain(consumer.generated(node)),wanted,variant.tag);
      assert.deepEqual(plain(consumer.mapped(node)),mapped,variant.tag);
      assert.deepEqual(plain(directConsumer.generated(node)),wanted,variant.tag);
      assert.deepEqual(plain(directConsumer.mapped(node)),mapped,variant.tag);
      assert.deepEqual(plain(completeConsumer.generated(node)),wanted,variant.tag);
      assert.deepEqual(plain(completeConsumer.mapped(node)),mapped,variant.tag);
      if(short==='Expression')assert.deepEqual(plain(consumer.originalMap(node)),mapped,variant.tag);
      assert.deepEqual(node,untouched,variant.tag);
      for(const [member,answer] of [['original',wanted],['generated',wanted],['mapped',mapped],...(short==='Expression'?[['originalMap',mapped]]:[])]){
        calls.push({member,args:[node]});answers.push(answer);
      }
      cases++;
    }
    assert.deepEqual(callPhp(outputs.php,null,calls,'consumer.php'),answers);
    assert.deepEqual(callPhp(direct.php,null,calls,'direct.php'),answers);
    assert.deepEqual(callPhp(complete.php,null,calls,'complete.php'),answers);
    const count=x=>x.split('\n').filter(l=>l.trim()&&!l.trim().startsWith('#')).length;
    // Real complete modules, with explicit defaults and exceptional handlers
    // generated by Mira at collection time. Keep originals as differential oracles.
    for(const spec of (short==='Type'?
      [{kind:'field slot',module:'Field Application',start:'option slot: root',end:'option argument: root',sig:'option slot: expected: ;',member:'slot',
        entry:'import Compiler / Type { Compiler Type; }; import Compiler / Field Application { option slot: expected: ; }; result = {slot: {node (Compiler Type), expected (Integer) | option slot: node, expected: expected}};'}]:
      [{kind:'field block',module:'Field Application',start:'zero parameter block: root',end:'continue application: left',sig:'zero parameter block: ;',member:'block',
        entry:'import Compiler / Expression { Compiler Expression; }; import Compiler / Field Application { zero parameter block: ; }; result = {block: {node (Compiler Expression) | zero parameter block: node}};'},
       {kind:'constructor declaration',module:'Constant Program',start:'constructor declaration: declaration',end:'declaration issue: declaration',sig:'constructor declaration: ;',member:'constructor',
        entry:'import Compiler / Expression { Compiler Expression; }; import Compiler / Constant Program { Constant Declaration; constructor declaration: ; }; import Data / Outcome { None; }; result = {constructor: {node (Compiler Expression) | () >> {| declaration (Constant Declaration) = {name: "fixture", kind: "Function", parameters: [], body: node, scalar: None, origin: []}; constructor declaration: declaration}}};'}])){
      const modulePath='Compiler / '+spec.module;
      const originalSource=readFileSync(resolve(root,'lib/compiler/Compiler/'+spec.module+'.mira'),'utf8').replace('interface\n','interface\n'+spec.sig+'\n');
      const lo=originalSource.indexOf(spec.start),hi=originalSource.indexOf(spec.end,lo+spec.start.length);
      assert.ok(lo>=0&&hi>lo,spec.kind);
      const reduced=originalSource.slice(0,lo)+originalSource.slice(hi);
      const entry='module App; interface result; implementation '+spec.entry;
      const reference=buildProject(bridge,{...project,source:entry,modules:{...project.modules,[modulePath]:originalSource}});
      const hookCounts={js:0,php:0};
      const generatedCompiler={...bridge,compile:(source,target,host,locations,modules,checked,treeShake,bindings)=>
        bridge.compileWithMetaDeclarations(source,target,host,modules,treeShake,bindings,[modulePath],context=>{
          hookCounts[target]++;
          const batch=app.defaultCandidate(spec.kind,context);
          assert.equal(batch.tag,'Ok',JSON.stringify(batch));assert.equal(batch.value.length,1);
          assert.deepEqual(plain(batch.value[0].expansion.body.value.alternatives.map(a=>a.tag).sort()),Object.keys(gold).sort());
          assert.deepEqual(callPhp(built.php,'defaultCandidate',[spec.kind,context],'default-derive.php'),plain(batch));
          const rule=plain(app.defaultRule(spec.kind));
          for(const overrides of [[...rule.overrides,rule.overrides[0]],[{...rule.overrides[0],tag:'UnknownConstructor'}]]){
            assert.deepEqual(plain(app.defaultBatch({...rule,overrides},context)),{tag:'Err',value:'Default rule has unknown or duplicate constructor'});
          }
          return batch;
        })};
      const generatedBuild=buildProject(generatedCompiler,{...project,source:entry,modules:{...project.modules,[modulePath]:reduced}});
      assert.deepEqual(hookCounts,{js:1,php:1});
      const a=runInNewContext(reference.js+'\n'+exported,{TextEncoder}),b=runInNewContext(generatedBuild.js+'\n'+exported,{TextEncoder});
      const input=[],wanted=[];
      for(const node of predicateNodes){
        const argsList=spec.kind==='field slot'?[[node,node.tag==='CtVariable'?node.value:0],[node,-999]]:[[node]];
        for(const args of argsList){
          const expectedValue=plain(a[spec.member](...args));
          assert.deepEqual(plain(b[spec.member](...args)),expectedValue,spec.kind+' '+node.tag);
          input.push({member:spec.member,args});wanted.push(expectedValue);
        }
      }
      assert.deepEqual(callPhp(reference.php,null,input,'default-reference.php'),wanted);
      assert.deepEqual(callPhp(generatedBuild.php,null,input,'default-generated.php'),wanted);
      defaultReports.push({kind:spec.kind,cases:input.length,manualLines:count(originalSource.slice(lo,hi)),js:{before:Buffer.byteLength(reference.js),after:Buffer.byteLength(generatedBuild.js)},php:{before:Buffer.byteLength(reference.php),after:Buffer.byteLength(generatedBuild.php)}});
    }
    if(short==='Expression'){
      // Real complete PR384 module. Only two predicates are absent from
      // the generated build; the other 3 exhaustive matches and all
      // diagnostic/section logic remain unchanged.
      const operatorPath='Compiler / Expression Operators';
      const originalOperators=readFileSync(resolve(root,'lib/compiler/Compiler/Expression Operators.mira'),'utf8');
      const exposed=originalOperators.replace('potential callable: ;','potential callable: ;\nplaceholder expression: ;');
      const take=(source,start,end)=>{
        const a=source.indexOf(start),b=source.indexOf(end,a+start.length);
        assert.ok(a>=0&&b>a);return [source.slice(a,b),source.slice(0,a)+source.slice(b)];
      };
      const [placeholder,withoutPlaceholder]=take(exposed,'placeholder expression: root','field placeholder: root');
      const [callable,generatedOperators]=take(withoutPlaceholder,'potential callable: root','pipeline count issue: count');
      const rules=[
        {label:'placeholder expression',accepted:['AstPlaceholder']},
        {label:'potential callable',accepted:['AstName','AstFieldGet','AstConditional','AstBlock','AstCall','AstApply','AstApplyNullary','AstFieldAccessor','AstFieldSection','AstOperatorSection','AstSection','AstHostRef','AstHostCall','AstHostSection','AstMatch','AstValidate']}
      ];
      const predicateEntry='module App; interface result; implementation import Compiler / Expression { Compiler Expression; }; import Compiler / Expression Operators { placeholder expression: ; potential callable: ; section expression: at: ; validate pipeline target: arity: at: ; }; import Compiler / Lexical Data { Compiler Token; }; zero (Integer) = 0; one (Integer) = 1; result = {placeholder: {node (Compiler Expression) | placeholder expression: node}, callable: {node (Compiler Expression) | potential callable: node}, section: {node (Compiler Expression), token (Compiler Token) | section expression: node, at: token}, zeroTarget: {node (Compiler Expression), token (Compiler Token) | validate pipeline target: node, arity: zero, at: token}, unaryTarget: {node (Compiler Expression), token (Compiler Token) | validate pipeline target: node, arity: one, at: token}};';
      const baseline=buildProject(bridge,{...project,source:predicateEntry,modules:{...project.modules,[operatorPath]:exposed}});
      const transform=app.predicates(rootType,rules), counts={js:0,php:0};
      const metaCompiler={...bridge,compile:(source,target,host,locations,modules,checked,treeShake,bindings)=>{
        assert.equal(checked,true);
        return bridge.compileWithMetaDeclarations(source,target,host,modules,treeShake,bindings,[operatorPath],context=>{
          counts[target]++;
          const generated=transform(context);
          assert.equal(generated.tag,'Ok',JSON.stringify(generated));
          assert.equal(generated.value.length,2);
          for(const d of generated.value)assert.deepEqual(plain(d.expansion.body.value.alternatives.map(a=>a.tag).sort()),Object.keys(gold).sort());
          assert.deepEqual(callPhp(built.php,'predicateBatch',[rootType,rules,context],'predicate-derive.php'),plain(generated));
          assert.deepEqual(plain(app.predicates(rootType,[{label:'invalid',accepted:['AstMissing']}])(context)),{tag:'Err',value:'Predicate rule names an unknown constructor'});
          assert.deepEqual(plain(app.predicates('Missing Type',rules)(context)),{tag:'Err',value:'Type is not visible in compilation context'});
          return generated;
        });
      }};
      const synthesized=buildProject(metaCompiler,{...project,source:predicateEntry,modules:{...project.modules,[operatorPath]:generatedOperators}});
      assert.deepEqual(counts,{js:1,php:1});
      const a=runInNewContext(baseline.js+'\n'+exported,{TextEncoder}),b=runInNewContext(synthesized.js+'\n'+exported,{TextEncoder});
      const token=tokensOf('x')[0], cases=[], values=[];
      for(const node of predicateNodes)for(const member of ['placeholder','callable','section','zeroTarget','unaryTarget']){
        const args=['placeholder','callable'].includes(member)?[node]:[node,token];
        const expected=plain(a[member](...args));
        assert.deepEqual(plain(b[member](...args)),expected,node.tag+' '+member);
        cases.push({member,args});values.push(expected);
      }
      assert.deepEqual(callPhp(baseline.php,null,cases,'predicate-reference.php'),values);
      assert.deepEqual(callPhp(synthesized.php,null,cases,'predicate-generated.php'),values);
      predicateReports.push({nodes:predicateNodes.length,cases:cases.length,manualLines:count(placeholder)+count(callable),targetBytes:{js:{before:Buffer.byteLength(baseline.js),after:Buffer.byteLength(synthesized.js)},php:{before:Buffer.byteLength(baseline.php),after:Buffer.byteLength(synthesized.php)}}});
    }
    const from=short==='Type'?original.indexOf('field types: fields'):original.indexOf('expression children: root');
    const to=short==='Type'?original.indexOf('fold type (T):'):original.indexOf('# Preorder fold');
    reports.push({rootType,variants:variants.length,cases,deriveMs,manualTraversalLines:count(original.slice(from,to)),generatedSourceBytes:Buffer.byteLength(children.source)+Buffer.byteLength(mapper.source),generatedTargetBytes:{js:Buffer.byteLength(outputs.js),php:Buffer.byteLength(outputs.php)},hookBuildMs,directTargetBytes:{js:Buffer.byteLength(direct.js),php:Buffer.byteLength(direct.php)},hookCalls:counts,declarationBuildMs,declarationTargetBytes:{js:Buffer.byteLength(complete.js),php:Buffer.byteLength(complete.php)},declarationCalls:declarationCounts,pipelineStageCalls:stageCalls.length,liveContextStageCalls:liveStages.length});
  }
  // Independent rewrite fixture. Actual Mira Boolean Folding rewrites an
  // AST, and the unchanged M2b bridge checks/emits the rewritten body.
  const context={modulePath:'Meta Pipeline',types:[],aliases:[],nominalNames:[],headers:[],sumMaps:[]};
  const boolType={tag:'MetaDataType',value:{tag:'MetaAtom',value:'Boolean'}};
  const literal=value=>({tag:'AstBoolean',value});
  const body={tag:'AstBinary',value:{symbol:'AND',left:literal(true),right:literal(false)}};
  const originalDecl={parameters:[{label:'generated flag',name:'ignored',type:boolType}],result:boolType,expansion:{body,root:'Boolean',annotations:[]}};
  const seed={tag:'Ok',value:[originalDecl]}, wanted={tag:'Ok',value:[{...originalDecl,expansion:{...originalDecl.expansion,body:literal(false)}}]};
  const unchanged=plain(seed);
  assert.deepEqual(plain(app.pipelineProbe(context,seed,'fold')),wanted);
  assert.deepEqual(callPhp(built.php,'pipelineProbe',[context,seed,'fold'],'pipeline-fold.php'),wanted);
  assert.deepEqual(seed,unchanged);
  const refused={tag:'Err',value:'producer refusal'};
  assert.deepEqual(plain(app.pipelineProbe(context,refused,'fold')),refused);
  assert.deepEqual(callPhp(built.php,'pipelineProbe',[context,refused,'fold'],'pipeline-refused.php'),refused);
  const order=[];
  const failPipeline=app.pipeline(()=>{order.push('producer');return seed},[
    input=>{order.push('fold');return app.foldStage(input)},
    input=>{order.push('reject');assert.deepEqual(plain(input.declarations),wanted.value);return {tag:'Err',value:'stage refusal'}},
    ()=>{throw Error('stage after failure must not run')}
  ]);
  assert.deepEqual(plain(failPipeline(context)),{tag:'Err',value:'stage refusal'});
  assert.deepEqual(order,['producer','fold','reject']);
  assert.deepEqual(plain(app.pipeline(()=>refused,[()=>{throw Error('stage after producer failure')}])(context)),refused);
  const moduleSource='module Meta Pipeline; interface generated flag: ; implementation existing = true;';
  const entrySource='module App; interface result; implementation import Meta Pipeline { generated flag: ; }; result = generated flag: true;';
  for(const target of ['js','php']){
    const transform=app.pipeline(()=>seed,[app.foldStage]);
    const compiled=bridge.compileWithMetaDeclarations(entrySource,target,null,JSON.stringify({'Meta Pipeline':moduleSource}),false,null,['Meta Pipeline'],transform);
    assert.equal(compiled.ok,true,compiled.message);
    assert.doesNotMatch(compiled.output,/true\s*&&\s*false/);
    const bad=bridge.compileWithMetaDeclarations(entrySource,target,null,JSON.stringify({'Meta Pipeline':moduleSource}),false,null,['Meta Pipeline'],app.pipeline(()=>seed,[()=>({tag:'Ok',value:[{...originalDecl,expansion:{...originalDecl.expansion,body:{tag:'AstText',value:'wrong'}}}]} )]));
    assert.equal(bad.ok,false);assert.match(bad.message,/Type check/);
    if(target==='js')assert.equal(new Function(compiled.output+'\nreturn '+exported+';')(),false);
    else{
      const path=join(dir,'pipeline-result.php');writeFileSync(path,compiled.output+'\necho json_encode($'+exported+',JSON_THROW_ON_ERROR);');
      const native=spawnSync('php',[path],{encoding:'utf8'});assert.ifError(native.error);assert.equal(native.status,0,native.stderr);assert.equal(JSON.parse(native.stdout),false);
    }
  }
  // M2e: edit original source, not a generated declaration. Keep the
  // typed local, annotated closure, captured binding and selector metadata.
  const existingModule='module Meta Existing; interface compute: ; implementation choose: flag (Boolean), with: number (Integer) -> Integer = number; compute: input (Integer) -> Integer = () >> {| saved (Integer) = 7; callback = {input (Integer) | choose: (true AND false), with: (if (false OR true) then saved else input)}; input >> callback };';
  const existingEntry='module App; interface result; implementation import Meta Existing { compute: ; }; seed (Integer) = 17; result = compute: seed;';
  const existingModules=JSON.stringify({'Meta Existing':existingModule});
  const existingRequests=[{modulePath:'Meta Existing',name:'compute:'}];
  const existingReports=[];
  for(const target of ['js','php']){
    const compile=(callback,requests=existingRequests,module=existingModules)=>bridge.compileWithExistingMeta(existingEntry,target,null,module,false,null,requests,callback);
    let invocations=0;
    const optimized=compile(input=>{
      invocations++;
      assert.equal(input.name,'Meta Existing / compute:');
      assert.ok(input.origins.some(row=>row.bindingId.length===1));
      assert.ok(input.expressionAnnotations.length>=2);
      assert.ok(input.bindingSites.some(site=>site.kind==='BlockParameter'));
      assert.ok(input.bindings.length>0);
      assert.ok(input.bindings.filter(binding=>binding.name==='input').length===2);
      for(const row of input.origins)for(const id of row.bindingId)assert.ok(input.bindings.some(binding=>binding.id===id));
      for(const site of input.bindingSites)assert.ok(input.bindings.some(binding=>binding.id===site.bindingId));
      assert.deepEqual(plain(input.declarationAnnotation.parameterTypes),[[{tag:'CtInteger'}]]);
      assert.deepEqual(plain(input.declarationAnnotation.resultType),[{tag:'CtInteger'}]);
      const plan=app.existingEdits(input);
      assert.equal(plan.tag,'Ok');
      assert.equal(plan.value.length,2);
      assert.deepEqual(plain(plan.value.map(edit=>edit.replacement)),[{tag:'AstBoolean',value:false},{tag:'AstBoolean',value:true}]);
      return plan;
    });
    assert.equal(optimized.ok,true,optimized.message);
    assert.equal(invocations,1);
    const audit=optimized.meta[0];assert.equal(audit.replaced,2);
    assert.ok(audit.reused>0&&audit.rebuilt>0&&audit.annotated>0&&audit.bindingSites>0&&audit.anchored>0&&audit.selectorLabels>0,JSON.stringify(audit));
    assert.doesNotMatch(optimized.output,/true\s*&&\s*false|false\s*\|\|\s*true/);
    const baseline=bridge.compile(existingEntry,target,null,false,existingModules,true,false);
    assert.equal(baseline.ok,true,baseline.message);
    const execute=output=>{
      if(target==='js')return new Function(output+'\nreturn '+exported+';')();
      const path=join(dir,'existing-result.php');writeFileSync(path,output+'\necho json_encode($'+exported+',JSON_THROW_ON_ERROR);');
      const native=spawnSync('php',[path],{encoding:'utf8'});assert.ifError(native.error);assert.equal(native.status,0,native.stderr);return JSON.parse(native.stdout);
    };
    assert.equal(execute(optimized.output),7);assert.equal(execute(baseline.output),7);
    const identity=compile(input=>({tag:'Ok',value:[]}));
    assert.equal(identity.ok,true,identity.message);assert.equal(identity.output,baseline.output);
    assert.equal(identity.meta[0].rebuilt,0);
    const reject=(callback,pattern,requests=existingRequests,module=existingModules)=>{
      const result=compile(callback,requests,module);
      assert.equal(result.ok,false,JSON.stringify(result));assert.match(result.message,pattern);
    };
    reject(input=>({tag:'Ok',value:[{original:plain(app.existingEdits(input).value[0].original),replacement:{tag:'AstBoolean',value:false}}]}),/Foreign existing meta node/);
    reject(input=>{const edit=app.existingEdits(input).value[0];return {tag:'Ok',value:[edit,edit]}},/Duplicate existing meta edit/);
    reject(input=>({tag:'Ok',value:[{original:app.existingEdits(input).value[0].original,replacement:{tag:'AstText',value:'wrong'}}]}),/changed expression type/);
    reject(input=>({tag:'Ok',value:[{original:input.body,replacement:{tag:'AstBoolean',value:false}}]}),/closed source expression/);
    reject(input=>({tag:'Err',value:'refused'}),/transformer rejected/);
    reject(()=>{throw Error('must not execute for ill-typed source')},/Type check/,existingRequests,JSON.stringify({'Meta Existing':existingModule.replace('true AND false','true AND 3')}));
    reject(()=>({tag:'Ok',value:[]}),/Missing existing meta declarations/,[{modulePath:'Meta Existing',name:'missing:'}]);
    existingReports.push({target,audit,baselineBytes:Buffer.byteLength(baseline.output),optimizedBytes:Buffer.byteLength(optimized.output)});
  }
  // Context is scoped: a foreign opaque sum must remain opaque, even
  // inside another visible recursive type. The current module's private
  // type and alias are visible, another module's private type is not.
  const vault='module Meta Vault; interface Secret; Public Tree :: Branch ({secret: Secret, children: [Public Tree]}) | Leaf; implementation Secret :: Hidden (Text) | Hidden Empty; Private Type :: Number;';
  const client='module Meta Context; interface value; implementation import Meta Vault {Secret => Key; Public Tree;}; Local Type :: Number; Local Alias := [Integer]; value (Integer) = 1;';
  const entryContext='module App; interface result; implementation import Meta Context { value; }; result = value;';
  const contextModules=JSON.stringify({'Meta Vault':vault,'Meta Context':client});
  for(const target of ['js','php']){
    let calls=0;
    const verified=bridge.compileWithMetaDeclarations(entryContext,target,null,contextModules,false,null,['Meta Context'],context=>{
      calls++;
      const byName=new Map(context.types.map(entry=>[entry.name,entry.type]));
      assert.deepEqual(plain(byName.get('Key')),{tag:'CtOpaque',value:{name:'Meta Vault / Secret',arguments:[]}});
      assert.ok(byName.has('Local Type'));
      assert.ok(!byName.has('Private Type')&&!byName.has('Secret'));
      assert.ok(context.aliases.some(row=>row.name==='Local Alias'&&row.arity===0));
      assert.ok(context.nominalNames.some(row=>row.identity==='Meta Vault / Secret'&&row.name==='Key'));
      assert.ok(!JSON.stringify(context.sumMaps).includes('"Hidden"'));
      assert.ok(!JSON.stringify(context.sumMaps).includes('"Hidden Empty"'));
      // Inspect every projected view of the recursive template, not just
      // the top-level opaque alias or the absence of a private tag.
      const trees=context.sumMaps.filter(row=>row.name==='Meta Vault / Public Tree');
      assert.ok(trees.length>0);
      for(const tree of trees){
        const branch=tree.payloads.find(row=>row.tag==='Branch');
        const field=branch.type.value.find(row=>row.key==='secret');
        assert.deepEqual(plain(field.type),plain(byName.get('Key')));
      }
      assert.ok(context.headers.some(row=>row.name==='value'&&row.annotations.resultType[0].tag==='CtInteger'));
      assert.deepEqual(plain(app.contextType('Key',context)),{tag:'Some',value:plain(byName.get('Key'))});
      assert.deepEqual(callPhp(built.php,'contextType',['Key',context],'opaque-context.php'),{tag:'Some',value:plain(byName.get('Key'))});
      assert.equal(app.contextDeclarations('Key')(context).tag,'Err');
      return {tag:'Ok',value:[]};
    });
    assert.equal(verified.ok,true,verified.message);assert.equal(calls,1);
  }
  t.diagnostic(JSON.stringify({scope:'M1 source oracle, M2a checked body, M2f live type registry and M2d pipeline, M2e existing edits; JS/PHP, exploratory single-run measurements',buildMs,reports,existingReports,predicateReports,defaultReports}));
});

test('Mira Meta M2: explicit slot authority, hygiene and checked AST rejection', t => {
  const request={modulePath:'',selector:'slot:with:'}, source='slot: input (Integer), with: seed (Integer) -> Integer = "Mira Meta slot"; metaGenerated0 (Integer) = 20; first (Integer) = 3; second (Integer) = 7; result = slot: first, with: second;';
  const body=(expression,annotations=[])=>({tag:'Ok',value:{body:expression,root:'Integer',annotations}});
  const compile=(target,callback,requests=[request],text=source)=>bridge.compileWithMetaBodies(text,target,null,null,false,null,requests,callback);
  const local={tag:'AstName',value:'input'}, free={tag:'AstName',value:'metaGenerated0'};
  const block={tag:'AstBlock',value:{parameters:['input'],body:local}};
  // Ordinary call typing does not treat an unannotated Numeric as Integer.
  // Distinct typed inputs exercise lexical shadowing without changing typing.
  const expression={tag:'AstApply',value:{callee:block,argument:{tag:'AstName',value:'seed'}}};
  const annotation={block,types:[[{tag:'MetaAtom',value:'Integer'}]]};
  const dir=mkdtempSync(join(tmpdir(),'mira-meta-hygiene-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  for(const target of ['js','php']){
    const ordinary=bridge.compile(source,target,null,false,null,true);
    assert.equal(ordinary.ok,false,'unexpanded non-Text slot must not check');
    let called=0;
    const good=compile(target,slot=>{
      called++;assert.deepEqual(JSON.parse(JSON.stringify(slot)),{modulePath:'',selector:'slot:with:',parameters:['input','seed']});
      return body(expression,[annotation]);
    });
    assert.equal(good.ok,true,good.message);assert.equal(called,1);
    assert.doesNotMatch(good.output,/Mira Meta slot/);
    if(target==='js')assert.equal(new Function(good.output+'\nreturn result;')(),7);
    else{
      const path=join(dir,'hygiene.php');writeFileSync(path,good.output+'\necho json_encode($result,JSON_THROW_ON_ERROR);');
      const native=spawnSync('php',[path],{encoding:'utf8'});assert.ifError(native.error);assert.equal(native.status,0,native.stderr);assert.equal(JSON.parse(native.stdout),7);
    }
    const reject=(callback,code,requests=[request],text=source)=>{
      const result=compile(target,callback,requests,text);
      assert.equal(result.ok,false,JSON.stringify(result));assert.equal(result.diagnostic?.code,code,result.message);
    };
    reject(()=>body(free),'invalid_meta_ast');
    reject(()=>body({tag:'AstHostRef',value:'secret'}),'invalid_meta_ast');
    reject(()=>body({tag:'AstCall',value:{selector:'missing:',arguments:[local]}}),'invalid_meta_ast');
    reject(()=>body({tag:'AstBinary',value:{symbol:'; raw code',left:local,right:local}}),'invalid_meta_ast');
    reject(()=>body(local,[annotation]),'invalid_meta_ast');
    reject(()=>body(expression,[annotation,annotation]),'invalid_meta_ast');
    reject(()=>({tag:'Err',value:'refused'}),'meta_transform');
    reject(()=>body(local),'invalid_meta_slot',[request,request]);
    reject(()=>body(local),'invalid_meta_slot',[{modulePath:'',selector:'missing:'}]);
    reject(()=>body(local),'invalid_meta_slot',[request],source.replace('"Mira Meta slot"','input'));
    const numericMismatch=compile(target,()=>body({tag:'AstApply',value:{callee:block,argument:{tag:'AstNumeric',value:'7'}}},[annotation]));
    assert.equal(numericMismatch.ok,false,'generated numeric literal retains ordinary Number typing');
    assert.match(numericMismatch.message,/expected Integer, got Number/);
    const wrong=compile(target,()=>body({tag:'AstText',value:'not an Integer'}));
    assert.equal(wrong.ok,false,'normal checker must reject incompatible generated result');
    assert.notEqual(wrong.diagnostic?.code,'invalid_meta_ast');
  }
});

test('Mira Meta M2b: generated declarations, forward calls, visibility and rejection',t=>{
  const data={tag:'MetaDataType',value:{tag:'MetaAtom',value:'Integer'}};
  const name=value=>({tag:'AstName',value});
  const declaration=(label,body)=>({parameters:[{label,name:'input',type:data}],result:data,expansion:{body,root:'Integer',annotations:[]}});
  const first=declaration('generated first',{tag:'AstCall',value:{selector:'generated second:',arguments:[name('input')]}});
  const second=declaration('generated second',name('input'));
  const dependency='module Meta Fixture; interface generated first: ; implementation existing (Integer) = 9;';
  const entry='module App; interface result; implementation import Meta Fixture { generated first: ; }; seed (Integer) = 17; result = generated first: seed;';
  const ok=value=>({tag:'Ok',value});
  const dir=mkdtempSync(join(tmpdir(),'mira-meta-declarations-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  for(const target of ['js','php']){
    const compile=(value,source=entry,module=dependency,requests=['Meta Fixture'])=>bridge.compileWithMetaDeclarations(source,target,null,JSON.stringify({'Meta Fixture':module}),false,null,requests,()=>ok(value));
    const built=compile([first,second]);
    assert.equal(built.ok,true,built.message);
    const binding='__miraModule_v_417070202F20726573756C74';
    if(target==='js')assert.equal(new Function(built.output+'\nreturn '+binding+';')(),17);
    else{
      const path=join(dir,'declarations.php');writeFileSync(path,built.output+'\necho json_encode($'+binding+',JSON_THROW_ON_ERROR);');
      const native=spawnSync('php',[path],{encoding:'utf8'});assert.ifError(native.error);assert.equal(native.status,0,native.stderr);assert.equal(JSON.parse(native.stdout),17);
    }
    const reject=(result,pattern)=>{assert.equal(result.ok,false,JSON.stringify(result));if(pattern)assert.match(result.message,pattern);};
    reject(compile([first,first,second]),/Duplicate|collision/i);
    reject(compile([first,second],entry,dependency+' generated second: input (Integer) -> Integer = input;'),/Duplicate|collision/i);
    reject(compile([first,second],entry.replace('generated first: ;','generated second: ;').replace('generated first: seed','generated second: seed')));
    reject(compile([first,second],entry,dependency,['Missing','Meta Fixture']),/Unresolved meta/);
    reject(compile([first,second],entry,dependency,['Meta Fixture','Meta Fixture']),/duplicate/i);
    reject(compile([first,{...second,result:{tag:'MetaDataType',value:{tag:'MetaAtom',value:'Missing Type'}}}]),/Unknown visible meta annotation type/);
    reject(compile([first,declaration('generated second',name('unbound'))]),/Free meta name/);
    reject(compile([first,declaration('generated second',{tag:'AstText',value:'wrong'})]),/Type check/);
    reject(compile([first,{...second,parameters:[]}]),/require 1 to 64/);
    reject(bridge.compileWithMetaDeclarations(entry,target,null,JSON.stringify({'Meta Fixture':dependency}),false,null,['Meta Fixture'],()=>({tag:'Err',value:'no'})),/transformer rejected/);
  }
});
