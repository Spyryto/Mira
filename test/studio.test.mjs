import {buildGrammarSpecialization} from '../scripts/grammar-specialization-host.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const site = resolve(root, 'dist/studio');
const bundle = readFileSync(resolve(site, 'compiler.js'), 'utf8');
const context = {};
runInNewContext(bundle, context);
const bridge = context.MiraStudioCompiler;

function read(name) {
  return readFileSync(resolve(site, name), 'utf8');
}

const source = [
  'add: a number, and: another number = a number + another number;',
  'two = add 1 and 1;',
  'five = add: 2, and: 3;',
  'result = add (two) and (five);'
].join('\n');

test('the browser bundle exposes the real Haxe compiler', () => {
  assert.equal(typeof bridge?.compile, 'function');
  assert.equal(typeof bridge?.tokens, 'function');
  assert.equal(typeof bridge?.ast, 'function');
  assert.equal(bridge.version, JSON.parse(readFileSync(resolve(root,'package.json'),'utf8')).version);
});

test('browser bundle compiles JavaScript that executes correctly', () => {
  const compiled = bridge.compile(source, 'js');
  assert.equal(compiled.ok, true, compiled.message);
  assert.match(compiled.output, /add__and/);
  assert.equal(runInNewContext(compiled.output + '\nresult', {}), 7);
});

test('browser bundle emits executable PHP with the same result', () => {
  const compiled = bridge.compile(source, 'php');
  assert.equal(compiled.ok, true, compiled.message);
  const process = spawnSync('php', ['-r', compiled.output
    .replace(/^<\?php/, '') + '\necho $result;'], { encoding: 'utf8' });
  assert.equal(process.status, 0, process.stderr);
  assert.equal(process.stdout, '7');
});

test('AST inspection returns actual normalized selector calls', () => {
  const result = bridge.ast(source);
  assert.equal(result.ok, true, result.message);
  const ast = JSON.parse(result.output);
  assert.equal(ast.kind, 'Program');
  const resultNode = ast.definitions.find(node => node.name === 'result');
  assert.equal(resultNode.body.kind, 'Call');
  assert.equal(resultNode.body.selector, 'add:and:');
  assert.equal(resultNode.body.arguments.length, 2);
});

test('token inspection contains line and column information', () => {
  const result = bridge.tokens('result = 5;');
  assert.equal(result.ok, true);
  const tokens = JSON.parse(result.output);
  assert.equal(tokens[0].value, 'result');
  assert.equal(tokens[0].line, 1);
  assert.equal(tokens[0].column, 1);
});

test('errors are returned to the UI without crashing the browser bundle', () => {
  const wrong = bridge.compile('result = @;', 'js');
  assert.equal(wrong.ok, false);
  assert.match(wrong.message, /1:10/);
  const invalidTarget = bridge.compile('result = 2;', 'python');
  assert.equal(invalidTarget.ok, false);
  assert.match(invalidTarget.message, /Unknown target/);
});

test('PWA assets are self-hosted and have a relative GitHub Pages scope', () => {
  const manifest = JSON.parse(read('manifest.webmanifest'));
  assert.equal(manifest.start_url, './');
  assert.equal(manifest.scope, './');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.orientation, 'portrait');
  assert.ok(manifest.icons.some(icon => icon.sizes === '192x192'));
  assert.ok(manifest.icons.some(icon => icon.sizes === '512x512'));
  for (const [iconName, dimensions] of [['icon-192.png', 192], ['icon-512.png', 512]]) {
    const binary = readFileSync(resolve(site, iconName));
    assert.equal(binary.subarray(1, 4).toString(), 'PNG');
    assert.equal(binary.readUInt32BE(16), dimensions);
    assert.equal(binary.readUInt32BE(20), dimensions);
  }

  const html = read('index.html');
  assert.match(html, /id="workbench"/);
  assert.match(html, /id="workbenchFullscreen"/);
  assert.match(html, /aria-pressed="false"/);
  assert.match(read('app.js'), /mountWorkbenchFullscreen/);
  assert.match(read('styles.css'), /\.workspace\.workbench-fullscreen/);
  assert.match(read('styles.css'), /#view-code \.editor-frame/);
  assert.ok(existsSync(resolve(site, 'workbench-fullscreen.js')));
  assert.match(read('sw.js'), /\.\/workbench-fullscreen\.js/);
  assert.match(html, /id="languageVersion"/);
  assert.match(html, /id="sourceHighlight"/);
  assert.match(html, /class="source-layer"/);
  assert.match(read('app.js'), /mountMiraHighlight/);
  assert.match(read('styles.css'), /mira-highlight-ready/);
  assert.ok(existsSync(resolve(site,'syntax-highlight.js')));
  assert.match(read('sw.js'), /\.\/syntax-highlight\.js/);
  assert.doesNotMatch(html, /V 0\.4/);
  assert.match(read('app.js'), /compiler\.version/);
  for (const file of ['app.js', 'compiler.js', 'styles.css', 'manifest.webmanifest']) {
    assert.match(html, new RegExp(file.replace('.', '\\.'), 'i'));
  }
  assert.doesNotMatch(html, /https?:\/\/.*(?:\.js|\.css)/i);
  assert.match(read('sw.js'), /mira-studio-/);
  assert.doesNotMatch(read('sw.js'), /__CACHE_VERSION__/);

  for (const file of ['icon.svg', 'icon-192.png', 'icon-512.png', 'worker.js', 'examples.js']) {
    assert.ok(existsSync(resolve(site, file)), file + ' must be offline-cacheable');
  }
});

test('mobile UI JavaScript, SW and execution worker have valid syntax', () => {
  for (const file of ['app.js', 'workbench-fullscreen.js', 'syntax-highlight.js', 'reference-ui.js', 'atlas-ui.js', 'atlas-program.js', 'benchmark-ui.js', 'benchmark-cases.js', 'benchmark-worker.js', 'ast-inspector.js', 'inspector-host.js', 'collection-host.js', 'inspector-worker.js', 'examples.js', 'worker.js', 'ui-host.js', 'ui-preview.js', 'sw.js']) {
    execFileSync('node', ['--check', resolve(site, file)]);
  }
});


test('browser compiler supports section and pipeline with real AST nodes', () => {
  const example = [
    'add: x, and: y = x + y;',
    'increment = (add: _, and: 1);',
    'result = 5 >> increment;'
  ].join('\n');

  const js = bridge.compile(example, 'js');
  assert.equal(js.ok, true, js.message);
  assert.equal(runInNewContext(js.output + '\nresult', {}), 6);

  const php = bridge.compile(example, 'php');
  assert.equal(php.ok, true, php.message);
  const process = spawnSync('php', ['-r',
    php.output.replace(/^<\?php/, '') + '\necho $result;'
  ], {encoding: 'utf8'});
  assert.equal(process.status, 0, process.stderr);
  assert.equal(process.stdout, '6');

  const result = bridge.ast(example);
  assert.equal(result.ok, true, result.message);
  const ast = JSON.parse(result.output);
  const increment = ast.definitions.find(item => item.name === 'increment');
  assert.equal(increment.body.kind, 'Section');
  assert.equal(increment.body.selector, 'add:and:');
  assert.equal(increment.body.arguments[0].kind, 'Placeholder');

  const final = ast.definitions.find(item => item.name === 'result');
  assert.equal(final.body.kind, 'Apply');
  assert.equal(final.body.callee.value, 'increment');
});

test('all Studio examples match the syntax currently implemented', async () => {
  const url = pathToFileURL(resolve(site, 'examples.js')).href;
  const { examples, defaultSource } = await import(url);
  assert.equal(defaultSource, examples[0].source);

  for (const example of examples) {
    const expectedSuccess = example.id !== 'errors';
    for (const target of ['js', 'php']) {
      const manifest = ['host-log','collect-if','fold-blocks','fold-fees','block-steps','nullary-block','import-gui'].includes(example.id)
        ? read('host.json') : undefined;
      const result = bridge.compile(example.source, target, manifest);
      assert.equal(result.ok, expectedSuccess,
        example.id + ' (' + target + '): ' + (result.message ?? 'unexpected success'));
    }
  }
});

test('Studio offers all generated feature examples and real Haxe API links offline', () => {
  const reference = JSON.parse(read('reference.json'));
  assert.ok(reference.features.length >= 15);
  assert.ok(reference.examples.length >= reference.features.length * 2);
  assert.ok(reference.api.length >= 45);
  assert.match(read('sw.js'), /\.\/reference\.json/);
  assert.match(read('sw.js'), /\.\/reference-ui\.js/);
  assert.match(read('index.html'), /data-view="reference"/);
  assert.match(read('index.html'), /id="previewUI"/);
  assert.match(read('app.js'), /sandbox', 'allow-scripts'/);
  assert.doesNotMatch(read('app.js'), /sandbox', 'allow-scripts allow-same-origin'/);
  for (const file of ['ui-host.js', 'ui-preview.js', 'ui-preview.html']) {
    assert.ok(existsSync(resolve(site, file)), file);
    assert.ok(read('sw.js').includes('./' + file));
  }
  assert.match(read('app.js'), /initializeReference/);

  for (const example of reference.examples) {
    const shouldWork = example.expect.kind !== 'error';
    for (const target of ['js', 'php']) {
      const compilation = bridge.compile(example.source, target,
        example.host ? read('host.json') : undefined);
      assert.equal(compilation.ok, shouldWork,
        example.id + ' ' + target + ': ' + compilation.message);
    }
  }
});


test('Studio execution worker evaluates documented multi-hole sections', () => {
  const reference = JSON.parse(read('reference.json'));
  for (const example of reference.examples.filter(item => item.expect.kind === 'invoke')) {
    const compiled = bridge.compile(example.source, 'js');
    assert.equal(compiled.ok, true, compiled.message);

    let reply;
    const context = {
      self: { postMessage(message) { reply = message; } }
    };
    runInNewContext(read('worker.js'), context);
    context.self.onmessage({
      data: {
        code: compiled.output,
        invoke: { name: example.expect.name, args: example.expect.args }
      }
    });

    assert.equal(reply?.ok, true, reply?.message);
    assert.equal(reply.output, String(example.expect.value));
  }
});

test('Studio execution worker rejects malformed fixture invocations', () => {
  let reply;
  const context = { self: { postMessage(message) { reply = message; } } };
  runInNewContext(read('worker.js'), context);
  context.self.onmessage({ data: {
    code: 'const result = 10;',
    invoke: {name: 'bad;process.exit(1)', args: []}
  }});
  assert.equal(reply?.ok, false);
  assert.match(reply.message, /Invalid example invocation/);
});

test('Studio runs the host log example and collects its output', () => {
  const manifest = read('host.json');
  const example = 'log "hey there"; log (4 + 5); result = 9;';
  const compiled = bridge.compile(example, 'js', manifest);
  assert.equal(compiled.ok, true, compiled.message);
  let response;
  const context = {self: {postMessage(message) { response = message; }}};
  runInNewContext(read('worker.js'), context);
  context.self.onmessage({data: {code: compiled.output}});
  assert.equal(response.ok, true, response.message);
  assert.equal(response.output, 'hey there\n9\n9');
});

test('structured data literals are represented in the canonical AST', () => {
  const source = 'entries = [{name: "A", minutes: 2}, {name: "B", minutes: 3}]; result = {items: entries};';
  const parsed = bridge.ast(source);
  assert.equal(parsed.ok, true, parsed.message);
  const ast = JSON.parse(parsed.output);
  const entries = ast.definitions.find(item => item.name === 'entries');
  assert.equal(entries.body.kind, 'Sequence');
  assert.equal(entries.body.items[0].kind, 'Record');
  assert.equal(entries.body.items[0].fields[0].key, 'name');
});

test('the Studio execution worker runs the four complete structured-data case studies', () => {
  const reference = JSON.parse(read('reference.json'));
  for (const example of reference.examples.filter(item =>
    item.host && item.expect.kind === 'result')) {
    const output = bridge.compile(example.source, 'js', read('host.json'));
    assert.equal(output.ok, true, example.id + ': ' + output.message);

    let response;
    const context = {self: {postMessage(message) {response = message; }}};
    runInNewContext(read('worker.js'), context);
    context.self.onmessage({data: {code: output.output}});
    assert.equal(response?.ok, true, example.id + ': ' + response?.message);
    assert.deepEqual(JSON.parse(response.output), example.expect.value);
  }
});

test('Studio bridge exposes native Mira 0.4 accessor, comparison and lazy condition AST',()=>{
  const source = [
    'score = field "score";',
    'student = {score: 8};',
    'result = if: ((student >> score) >= 6), then: (true), else: (false);'
  ].join('\n');
  assert.equal(bridge.version,JSON.parse(readFileSync(resolve(root,'package.json'),'utf8')).version);
  const parsed=bridge.ast(source);
  assert.equal(parsed.ok,true,parsed.message);
  const definitions=JSON.parse(parsed.output).definitions;
  assert.equal(definitions[0].body.kind,'FieldAccessor');
  assert.equal(definitions[0].body.key,'score');
  const conditional=definitions[2].body;
  assert.equal(conditional.kind,'Conditional');
  assert.equal(conditional.condition.kind,'Binary');
  assert.equal(conditional.condition.symbol,'>=');
  assert.equal(conditional.condition.left.kind,'Apply');
  assert.equal(conditional.whenTrue.kind,'Boolean');
  assert.equal(conditional.whenTrue.value,true);
  assert.equal(conditional.whenFalse.kind,'Boolean');
  assert.equal(conditional.whenFalse.value,false);
});


test('0.5 operator sections are visible in the Studio canonical AST', () => {
  const source='result = 7 >> (_ > 5);';
  for (const target of ['js','php']) {
    const compiled=bridge.compile(source,target);
    assert.equal(compiled.ok,true,compiled.message);
  }
  const inspected=bridge.ast(source);
  assert.equal(inspected.ok,true,inspected.message);
  const body=JSON.parse(inspected.output).definitions[0].body;
  assert.equal(body.kind,'Apply');
  assert.equal(body.callee.kind,'OperatorSection');
  assert.equal(body.callee.symbol,'>');
  assert.equal(body.callee.left.kind,'Placeholder');
  assert.equal(body.callee.right.kind,'Number');
});

test('0.6 browser AST separates FieldGet, FieldSection and Apply', () => {
  const src=[
    'lesson = {hours: 2};',
    'direct = lesson ~ hours;',
    'from section = lesson >> (_ ~ hours);',
    'result = 5 >> (_ + 1);'
  ].join('\n');
  for (const target of ['js','php']) {
    const compiled=bridge.compile(src,target);
    assert.equal(compiled.ok,true,compiled.message);
  }
  const inspection=bridge.ast(src);
  assert.equal(inspection.ok,true,inspection.message);
  const defs=JSON.parse(inspection.output).definitions;
  assert.equal(defs[1].body.kind,'FieldGet');
  assert.equal(defs[1].body.key,'hours');
  assert.equal(defs[1].body.record.value,'lesson');
  assert.equal(defs[2].body.kind,'Apply');
  assert.equal(defs[2].body.callee.kind,'FieldSection');
  assert.equal(defs[2].body.callee.key,'hours');
  assert.equal(defs[3].body.kind,'Apply');
});

test('browser compiler and AST preserve multiword field keys', () => {
  const source = 'lesson = {"total hours": 3}; result = lesson ~ total hours;';
  const js = bridge.compile(source, 'js');
  const php = bridge.compile(source, 'php');
  assert.equal(js.ok, true, js.message);
  assert.equal(php.ok, true, php.message);
  assert.equal(runInNewContext(js.output + '\nresult', {}), 3);
  const ast = bridge.ast(source);
  assert.equal(ast.ok, true, ast.message);
  const field = JSON.parse(ast.output).definitions[1].body;
  assert.equal(field.kind, 'FieldGet');
  assert.equal(field.key, 'total hours');
  assert.equal(field.record.kind, 'Name');
});

test('browser parser supports unquoted multiword record keys', () => {
  const source = 'lesson = {total hours: 3}; result = lesson ~ total hours;';
  for (const target of ['js', 'php']) {
    const compilation = bridge.compile(source, target);
    assert.equal(compilation.ok, true, compilation.message);
    if (target === 'js') assert.equal(runInNewContext(compilation.output + '\nresult', {}), 3);
  }
  const inspected = bridge.ast(source);
  assert.equal(inspected.ok, true, inspected.message);
  const definitions = JSON.parse(inspected.output).definitions;
  assert.equal(definitions[0].body.kind, 'Record');
  assert.equal(definitions[0].body.fields[0].key, 'total hours');
  assert.equal(definitions[1].body.kind, 'FieldGet');
  assert.equal(definitions[1].body.key, 'total hours');
});

test('0.7 natural conditional and if:then:else: have the same canonical AST', () => {
  const concise = 'result = if (1 < 2) then "valid" else "invalid";';
  const verbose = 'result = if: (1 < 2), then: ("valid"), else: ("invalid");';
  const a = bridge.ast(concise);
  const b = bridge.ast(verbose);
  assert.equal(a.ok, true, a.message);
  assert.equal(b.ok, true, b.message);
  const left = JSON.parse(a.output).definitions[0].body;
  const right = JSON.parse(b.output).definitions[0].body;
  assert.deepEqual(left, right);
  assert.equal(left.kind, 'Conditional');
  assert.equal(left.condition.kind, 'Binary');
  for (const target of ['js', 'php']) {
    const output = bridge.compile(concise, target);
    assert.equal(output.ok, true, output.message);
    assert.equal(typeof output.output, 'string');
  }
});

test('Studio natural conditional preset compiles with no host declarations', async () => {
  const url = pathToFileURL(resolve(site, 'examples.js')).href;
  const {examples} = await import(url);
  const example = examples.find(x => x.id === 'natural-if');
  assert.ok(example);
  for (const target of ['js', 'php']) {
    const built = bridge.compile(example.source, target);
    assert.equal(built.ok, true, built.message);
  }
});

test('0.7.1 optional conditional punctuation has the same browser AST', () => {
  const variants = [
    'result = if (1 < 2), then: ("valid"), else: ("invalid");',
    'result = if (1 < 2) then "valid" else "invalid";',
    'result = if: (1 < 2), then: ("valid"), else: ("invalid");'
  ];
  const first = bridge.ast(variants[0]);
  assert.equal(first.ok, true, first.message);
  const expected = JSON.parse(first.output).definitions[0].body;
  assert.equal(expected.kind,'Conditional');
  for (const source of variants) {
    const ast = bridge.ast(source);
    assert.equal(ast.ok,true,ast.message);
    assert.deepEqual(JSON.parse(ast.output).definitions[0].body,expected);
    for (const target of ['js','php']) {
      const build = bridge.compile(source,target);
      assert.equal(build.ok,true,build.message);
    }
  }
});

test('0.8 Studio AST exposes Block and resolves repeated _ as one lexical name', () => {
  const source = [
    'lesson = {hours: 2, rate: 30};',
    'fee = {_ | (_ ~ hours) * (_ ~ rate)};',
    'result = lesson >> fee;'
  ].join('\n');
  const ast = bridge.ast(source);
  assert.equal(ast.ok,true,ast.message);
  const parsed = JSON.parse(ast.output).definitions;
  const block = parsed[1].body;
  assert.equal(block.kind,'Block');
  assert.deepEqual(block.parameters,['_']);
  assert.equal(block.body.kind,'Binary');
  assert.equal(block.body.left.kind,'FieldGet');
  assert.equal(block.body.left.record.kind,'Name');
  assert.equal(block.body.left.record.value,'_');
  assert.equal(block.body.right.kind,'FieldGet');
  assert.equal(block.body.right.record.value,'_');
  const js=bridge.compile(source,'js');
  const php=bridge.compile(source,'php');
  assert.equal(js.ok,true,js.message);
  assert.equal(php.ok,true,php.message);
  assert.equal(runInNewContext(js.output+'\nresult',{}),60);
});

test('0.9 AST exposes multiple block parameters and preserves prior unary blocks', () => {
  const source='numbers = [1,2,3]; reducer = {total, item | total + item}; result = 0;';
  const ast=bridge.ast(source);
  assert.equal(ast.ok,true,ast.message);
  const block=JSON.parse(ast.output).definitions[1].body;
  assert.equal(block.kind,'Block');
  assert.deepEqual(block.parameters,['total','item']);
  assert.equal(block.body.kind,'Binary');
  assert.equal(block.body.left.kind,'Name');
  assert.equal(block.body.right.kind,'Name');
  for (const target of ['js','php']) {
    const compiled=bridge.compile(source,target);
    assert.equal(compiled.ok,true,compiled.message);
  }
});

test('0.10 precedence and bare block selector arguments preserve canonical AST', () => {
  const source = [
    'lessons = [{hours: 2, rate: 30}, {hours: 1.5, rate: 40}];',
    'result = fold: lessons,',
    '  with: {total, lesson | total + (lesson ~ hours * lesson ~ rate)},',
    '  from: 0;'
  ].join('\n');
  const manifest=read('host.json');
  const ast=bridge.ast(source,manifest);
  assert.equal(ast.ok,true,ast.message);
  const body=JSON.parse(ast.output).definitions[1].body;
  assert.equal(body.kind,'Call');
  assert.equal(body.selector,'fold:with:from:');
  const reducer=body.arguments[1];
  assert.equal(reducer.kind,'Block');
  assert.deepEqual(reducer.parameters,['total','lesson']);
  const expression=reducer.body;
  assert.equal(expression.kind,'Binary');
  assert.equal(expression.symbol,'+');
  const multiply=expression.right;
  assert.equal(multiply.kind,'Binary');
  assert.equal(multiply.symbol,'*');
  assert.equal(multiply.left.kind,'FieldGet');
  assert.equal(multiply.left.key,'hours');
  assert.equal(multiply.right.kind,'FieldGet');
  assert.equal(multiply.right.key,'rate');
  for (const target of ['js','php']) {
    const compiled=bridge.compile(source,target,manifest);
    assert.equal(compiled.ok,true,compiled.message);
  }
});

test('0.11 Steps appears only in multi-expression blocks in the Studio AST', () => {
  const source=[
    'rate = 3;',
    'fee = {hours | hours + 1; hours * rate};',
    'result = 4 >> fee;'
  ].join('\n');
  const ast=bridge.ast(source);
  assert.equal(ast.ok,true,ast.message);
  const body=JSON.parse(ast.output).definitions[1].body;
  assert.equal(body.kind,'Block');
  assert.deepEqual(body.parameters,['hours']);
  assert.equal(body.body.kind,'Steps');
  assert.equal(body.body.expressions.length,2);
  assert.equal(body.body.expressions[0].kind,'Binary');
  assert.equal(body.body.expressions[1].kind,'Binary');
  const js=bridge.compile(source,'js');
  const php=bridge.compile(source,'php');
  assert.equal(js.ok,true,js.message);
  assert.equal(php.ok,true,php.message);
  assert.equal(runInNewContext(js.output+'\nresult',{}),12);
  assert.match(php.output,/function\(\$hours\) use \(\$rate\)/);
});

test('0.11 single-expression blocks keep the previous AST shape', () => {
  const ast=bridge.ast('result = 3 >> {n | n * 2};');
  assert.equal(ast.ok,true,ast.message);
  const block=JSON.parse(ast.output).definitions[0].body.callee;
  assert.equal(block.kind,'Block');
  assert.equal(block.body.kind,'Binary');
});

test('0.12 Inspector exposes ordered Local bindings and nested lexical closures', () => {
  const source='result = 4 >> {value | doubled = value * 2; doubled >> {inner | inner + doubled}};';
  const tree=bridge.ast(source);
  assert.equal(tree.ok,true,tree.message);
  const root=JSON.parse(tree.output).definitions[0].body;
  assert.equal(root.kind,'Apply');
  const outer=root.callee;
  assert.equal(outer.kind,'Block');
  assert.equal(outer.body.kind,'Steps');
  assert.equal(outer.body.expressions[0].kind,'Local');
  assert.equal(outer.body.expressions[0].name,'doubled');
  assert.equal(outer.body.expressions[0].value.kind,'Binary');
  const inner=outer.body.expressions[1].callee;
  assert.equal(inner.kind,'Block');
  assert.equal(inner.body.kind,'Binary');
  assert.equal(inner.body.right.value,'doubled');
  for (const target of ['js','php']) {
    const compiled=bridge.compile(source,target);
    assert.equal(compiled.ok,true,compiled.message);
  }
  const js=bridge.compile(source,'js');
  assert.equal(runInNewContext(js.output+'\nresult',{}),16);
});

test('0.12.2 Studio diagnostics report local forward reference and mangled shadowing with locations',()=>{
  for (const [source,pattern] of [
    ['result = 4 >> {x | first = later + x; later = 1; first};', /Local value 'later' used before its declaration at 1:\d+/],
    ['a b = 3; result = 4 >> {aB | a b + aB};', /Generated-name collision.*block parameter.*at 1:\d+/]
  ]) {
    for (const target of ['js','php']) {
      const compiled=bridge.compile(source,target);
      assert.equal(compiled.ok,false,source);
      assert.match(compiled.message,pattern,source);
    }
  }
  const good=bridge.compile('result = 4 >> {x | doubled = x * 2; doubled >> {y | y + doubled}};','js');
  assert.equal(good.ok,true,good.message);
  assert.equal(runInNewContext(good.output+'\nresult',{}),16);
});


test('0.12.2 Studio validates named-function parameter hygiene for JS/PHP', () => {
  for (const source of [
    'sum: a b, and: aB = a b + aB; result = sum: 2, and: 3;',
    'identity: aB = aB; a b = 5; result = identity: 2;',
    'identity: __miraHost = __miraHost; result = identity: 2;'
  ]) {
    for (const target of ['js', 'php']) {
      const compiled = bridge.compile(source, target);
      assert.equal(compiled.ok, false, source + ' / ' + target);
      assert.match(compiled.message, /(Generated-name collision|Reserved function parameter).*at 1:\d+/);
    }
  }
  const valid = 'x = 100; increment: x = x + 1; result = increment: 5;';
  const js = bridge.compile(valid, 'js');
  const php = bridge.compile(valid, 'php');
  assert.equal(js.ok, true, js.message);
  assert.equal(php.ok, true, php.message);
  assert.equal(runInNewContext(js.output + '\nresult', {}), 6);
  const executed = spawnSync('php', ['-r',
    php.output.replace(/^<\?php/, '') + '\necho $result;'], { encoding: 'utf8' });
  assert.equal(executed.status, 0, executed.stderr);
  assert.equal(executed.stdout, '6');
});

test('0.13 browser compiler returns optional locations without modifying code', () => {
  const source = '# comment\n  read: item = item ~ missing;\nresult = read: {present: 1};';
  for (const target of ['js','php']) {
    const plain = bridge.compile(source, target);
    const mapped = bridge.compile(source, target, undefined, true);
    assert.equal(mapped.ok, true, mapped.message);
    assert.equal(mapped.output, plain.output);
    assert.equal(plain.locations, undefined);
    assert.equal(mapped.locations[0].line, 2);
    assert.equal(mapped.locations[0].column, 3);
    assert.equal(mapped.locations[0].name, 'read:');
    assert.match(mapped.output.split('\n')[mapped.locations[0].generatedStartLine - 1], /function read/);
  }
});

test('0.13 Studio worker reports Mira definition on runtime failure and retains native message', () => {
  function execute(source, includeLocations = true, host) {
    const compiled = bridge.compile(source, 'js', host, includeLocations);
    assert.equal(compiled.ok, true, compiled.message);
    let reply;
    const context = {self: {postMessage(message) { reply = message; }}};
    runInNewContext(read('worker.js'), context);
    context.self.onmessage({data: {code: compiled.output, locations: compiled.locations}});
    return reply;
  }
  const missing = '# comment\n  read: item = item ~ missing;\nresult = read: {present: 1};';
  const failure = execute(missing);
  assert.equal(failure.ok, false);
  assert.match(failure.message, /Missing record field: missing/);
  assert.equal(failure.location.line, 2);
  assert.equal(failure.location.column, 3);
  assert.equal(failure.location.name, 'read:');
  assert.ok(Number.isInteger(failure.location.generatedLine));
  assert.equal(execute(missing, false).location, undefined);

  const host = JSON.stringify({selectors: ['filter:with:']});
  const hostFailure = execute('# comment\nresult = filter: 1, with: {_ | true};', true, host);
  assert.equal(hostFailure.ok, false);
  assert.match(hostFailure.message, /expects a bounded list/);
  assert.equal(hostFailure.location.line, 2);
  assert.equal(hostFailure.location.name, 'result');

  const success = execute('result = 42;');
  assert.equal(success.ok, true);
  assert.equal(success.output, '42');
  assert.equal(success.location, undefined);
  assert.match(read('app.js'), /Mira: riga/);
});


test('0.14 Studio executes nullary blocks, preserves closure capture and exposes AST', async () => {
  const source = 'result = 20 >> {x | y = x + 1; action = {| y * 2}; () >> action};';
  const js = bridge.compile(source, 'js');
  assert.equal(js.ok,true,js.message);
  assert.equal(runInNewContext(js.output + '\nresult', {}),42);
  const php = bridge.compile(source,'php');
  assert.equal(php.ok,true,php.message);
  const executed = spawnSync('php', ['-r', php.output.replace(/^<\?php/, '') + '\necho $result;'],
    {encoding:'utf8'});
  assert.equal(executed.status,0,executed.stderr);
  assert.equal(executed.stdout,'42');

  const ast = JSON.parse(bridge.ast('action = {| 42}; result = () >> action;').output);
  assert.equal(ast.definitions[0].body.kind,'Block');
  assert.deepEqual(ast.definitions[0].body.parameters,[]);
  assert.equal(ast.definitions[1].body.kind,'Apply');
  assert.equal(ast.definitions[1].body.argument,null);
  const {childrenOf} = await import(pathToFileURL(resolve(site,'inspector-host.js')).href);
  assert.deepEqual(childrenOf(ast.definitions[1].body),[ast.definitions[1].body.callee]);
  assert.match(read('ast-inspector.js'), /Apply · 0 argomenti/);

  const logSource = '() >> {| log "hey"}; result = () >> {| 42};';
  const compiled = bridge.compile(logSource,'js',read('host.json'));
  assert.equal(compiled.ok,true,compiled.message);
  let response;
  const worker = {self:{postMessage(message){response=message;}}};
  runInNewContext(read('worker.js'),worker);
  worker.self.onmessage({data:{code:compiled.output}});
  assert.equal(response.ok,true,response.message);
  assert.equal(response.output,'hey\n42');
  assert.match(bridge.compile('result = ();','js').message,/Empty \(\) is only allowed before >>/);
});

test('Laboratory publishes historical data and precomputed accessible charts offline', () => {
  const source = JSON.parse(readFileSync(resolve(root,'catalog/laboratory/gui-rendering.json'),'utf8'));
  assert.deepEqual(JSON.parse(read('lab-gui-rendering.json')),source);
  const html = read('laboratory.html');
  assert.match(read('index.html'), /href="\.\/laboratory\.html"/);
  assert.match(html, /href="\.\/gui-benchmark\.html"/);
  assert.doesNotMatch(html, /<script\b/);
  assert.equal((html.match(/class="lab-track"/g) ?? []).length,64);
  assert.match(html, /3,3 µs/);
  assert.match(html, /910 µs/);
  assert.match(html, /non sono stati rieseguiti/);
  assert.equal(source.schema,2);
  assert.equal(source.ci.length,18);
  assert.equal(source.devices.length,2);
  assert.equal(source.timeline.length,20);
  assert.equal(source.ci.at(-1).browser.version,'0.34.0');
  assert.equal(source.ci.reduce((n,r)=>n+(r.browser?.results.length??0)+(r.browser?.form?.length??0)+(r.browser?.hybrid?.length??0)+(r.browser?.textExperiment?.results.length??0)+(r.batch?.results.length??0)+(r.containment?.results.length??0)+(r.laboratory?.reports.length??0),0),244);
  assert.equal(source.devices[0].results[1].specialized.medianMs,1.233);
  assert.equal(source.devices[1].results[1].direct.medianMs,25.967);
  assert.match(html,/26,290 ms/);
  assert.match(html,/Rendering ibrido/);
  assert.match(html,/Componenti componibili/);
  assert.match(html,/139377247685/);
  assert.match(html,/139404483141/);
  assert.match(html,/139425561403/);
  assert.match(html,/139433834245/);
  assert.match(html,/139440393387/);
  assert.match(html,/139498951983/);
  assert.match(html,/Laboratory reale · 0.29.0/);
  assert.match(html,/2,170/);
  assert.match(html,/Dopo nuova visita/);
  assert.match(html,/riapertura del documento e rimozione salvata/);
  assert.equal(source.ci.at(-1).correctness.persistenceReload,true);
  assert.deepEqual(source.ci.at(-1).correctness.keyed.modes,['native','fallback']);
  assert.match(html,/id="lab-render-normal"/);
  assert.match(html,/class="lab-card lab-always"><h2 id="architecture"/);
  assert.match(read('styles.css'),/contain-intrinsic-block-size:auto 240px/);
  assert.match(html,/CSS containment · 0.28.0/);
  assert.match(html,/Raggruppamento · 0.27.0/);
  assert.match(html,/Anteprima e ispettore/);
  for(const file of ['laboratory.html','lab-gui-rendering.json']) assert.ok(read('sw.js').includes('./'+file));
  assert.match(read('sw.js'), /url\.pathname\.endsWith\('\/laboratory\.html'\)/);
});


test('0.25 preview renderer selection and inspector are bundled and sandboxed',()=>{
  assert.match(read('index.html'),/id="previewRenderer"/);
  assert.match(read('app.js'),/mode: \$\('previewRenderer'\)\.value/);
  assert.match(read('app.js'),/source: ui\.source\.value/);
  assert.match(read('ui-preview.html'),/id="renderer-inspector"/);
  assert.match(read('ui-preview.html'),/src="\.\/compiler\.js"/);
  assert.match(read('ui-preview.html'),/src="\.\/gui-specialize\.js"/);
  assert.match(read('ui-preview.js'),/event\.source !== window\.parent/);
  assert.match(read('app.js'),/sandbox', 'allow-scripts'/);
});


test('0.30 browser imports the bundled canonical GUI without network access',()=>{
  const library=readFileSync(resolve(root,'lib/gui.mira'),'utf8');
  const entry='result = column: [title: "Mira", text: 42];';
  for(const target of ['js','php']){
    const direct=bridge.compile(library+'\n'+entry,target);
    const imported=bridge.compile('import "lib/gui.mira";\n'+entry,target,undefined,true);
    assert.equal(imported.ok,true,imported.message);
    assert.equal(imported.output,direct.output);
    assert.ok(imported.locations.some(l=>l.file==='lib/gui.mira'));
  }
  const ast=JSON.parse(bridge.ast('import "lib/gui.mira";\n'+entry).output);
  assert.ok(ast.definitions.some(d=>d.file==='lib/gui.mira'&&d.selector==='column:'));
  assert.equal(ast.definitions.at(-1).line,2);
});

test('0.30 virtual project graph is shared by compile, AST and trace',()=>{
  const files=JSON.stringify({
    'fees.mira':'import "shared/rate.mira"; fee: hours = hours * rate;',
    'summary.mira':'import "shared/rate.mira"; doubled: n = n * 2;',
    'shared/rate.mira':'rate = 30;'
  });
  const source='import "fees.mira"; import "summary.mira"; import "fees.mira"; result = doubled: (fee: 2);';
  const js=bridge.compile(source,'js',undefined,true,files);
  assert.equal(js.ok,true,js.message);
  assert.equal(runInNewContext(js.output+'\nresult',{}),120);
  const php=bridge.compile(source,'php',undefined,false,files);
  assert.equal(php.ok,true,php.message);
  const run=spawnSync('php',['-r',php.output.replace(/^<\?php/,'')+'\necho $result;'],{encoding:'utf8'});
  assert.equal(run.status,0,run.stderr);assert.equal(run.stdout,'120');
  const ast=JSON.parse(bridge.ast(source,undefined,files).output);
  assert.equal(ast.definitions.filter(d=>d.name==='rate').length,1);
  assert.equal(ast.definitions[0].file,'shared/rate.mira');
  const trace=JSON.parse(bridge.trace(source,undefined,files).output);
  assert.equal(trace.declarations.filter(d=>d.name==='rate').length,1);
});

test('0.30 import diagnostics preserve dependency coordinates and reject invalid graphs',()=>{
  const check=(source,files,pattern)=>{
    const result=bridge.compile(source,'js',undefined,false,JSON.stringify(files));
    assert.equal(result.ok,false,source);
    assert.match(result.message,pattern);
  };
  check('import "a.mira";',{'a.mira':'import "b.mira";','b.mira':'import "a.mira";'},/Import cycle: a\.mira -> b\.mira -> a\.mira.*b\.mira:1:1/);
  check('import "a.mira";',{'a.mira':'\nresult = @;'},/a\.mira:2:10/);
  check('import "a.mira";',{'a.mira':'\nresult = missing;'},/a\.mira:2:/);
  check('import "a.mira";',{'a.mira':'42;'},/declarations only.*a\.mira:1:1/);
  check('import "a.mira";',{},/Module not found: a\.mira/);
  check('import "../a.mira";',{},/Invalid module path/);
  check('import "https://example.org/a.mira";',{},/Invalid module path/);
  check('import "a.mira"',{},/Expected ; after import/);
  check('value = 1; import "a.mira";',{},/Imports must precede definitions/);
  check('import "a.mira"; x = 2;',{'a.mira':'x = 1;'},/Duplicate or conflicting value x/);
});


test('0.31 native update has a normal selector AST and no host dependency',()=>{
  const source='original = {name: "Ada", hours: 2}; result = original >> (update: _, with: {hours: 3});';
  const ast=JSON.parse(bridge.ast(source).output);
  assert.equal(ast.definitions.at(-1).body.callee.kind,'Section');
  assert.equal(ast.definitions.at(-1).body.callee.selector,'update:with:');
  const built=bridge.compile(source,'js');
  assert.equal(built.ok,true,built.message);
  assert.equal(JSON.stringify(runInNewContext(built.output+'\nresult',{})),'{"name":"Ada","hours":3}');
  const trace=JSON.parse(bridge.trace(source).output);
  assert.ok(trace.symbols.some(s=>s.name==='update:with:'&&s.kind==='native selector'));
});


test('0.32 native collection resolution and explicit legacy host override',()=>{
  const source='result = fold: [1, 2], with: {sum, n | sum + n}, from: 0;';
  const host=JSON.stringify({selectors:['fold:with:from:']});
  const native=bridge.compile(source,'js');
  const external=bridge.compile(source,'js',host);
  assert.equal(native.ok,true,native.message);assert.equal(external.ok,true,external.message);
  assert.equal(runInNewContext(native.output+'\nresult',{}),3);
  assert.equal(runInNewContext(external.output+'\nresult',{__miraHost:{'fold:with:from:':()=>42}}),42);
  assert.equal(JSON.parse(bridge.ast(source).output).definitions.at(-1).body.kind,'Call');
  assert.equal(JSON.parse(bridge.ast(source,host).output).definitions.at(-1).body.kind,'HostCall');
  const conflict=bridge.compile('result = append: 1, to: [];','js',JSON.stringify({selectors:['append:to:']}));
  assert.equal(conflict.ok,false);assert.match(conflict.message,/Reserved native selector/);
});


test('0.34 persistence adapter restores JSON, preserves corrupt data and reports write errors',()=>{
  const sandbox={};runInNewContext(read('persistent-state.js'),sandbox);
  const open=sandbox.MiraPersistentState.open;
  const memory=new Map(),storage={getItem:k=>memory.get(k)??null,setItem:(k,v)=>memory.set(k,v),removeItem:k=>memory.delete(k)};
  const valid=v=>v&&Number.isSafeInteger(v.count)&&v.count>=0;
  const a=open(storage,'test',1,{count:0},valid);
  assert.equal(a.save({count:2}),true);
  assert.equal(open(storage,'test',1,{count:0},valid).initial.count,2);
  assert.equal(a.save({count:-1}),false);
  assert.equal(open(storage,'test',1,{count:0},valid).initial.count,2);
  memory.set('test','broken JSON');
  const b=open(storage,'test',1,{count:0},valid);
  assert.equal(b.status().blocked,true);assert.equal(b.save({count:4}),false);
  assert.equal(memory.get('test'),'broken JSON');
  assert.equal(b.reset(),true);assert.equal(b.save({count:4}),true);
  const wrongVersion=open(storage,'test',2,{count:0},valid);
  assert.equal(wrongVersion.status().blocked,true);
  const denied=open({...storage,setItem(){throw Error('quota');}},'test',1,{count:0},valid);
  assert.equal(denied.save({count:5}),false);assert.match(denied.status().message,/quota/);
});
test('0.34 ledger compiles on both targets and is bundled offline',()=>{
  const source=read('persistent-ledger.mira'),host=JSON.stringify({callables:['render']});
  for(const target of ['js','php'])assert.equal(bridge.compile(source,target,host).ok,true,bridge.compile(source,target,host).message);
  const sandbox={};runInNewContext(read('persistent-ledger-program.js'),sandbox);
  let spec;sandbox.MiraLessonLedgerProgram({render:v=>{spec=v;}});
  assert.equal(spec.type,'state');assert.equal(spec.initial['next id'],1);
  assert.ok(spec.view(spec.initial).children.length>0);
  for(const asset of ['persistent-ledger.html','persistent-ledger.css','persistent-state.js','persistent-ledger.js','persistent-ledger-program.js','persistent-ledger.mira']){
    assert.ok(existsSync(resolve(site,asset)));assert.ok(read('sw.js').includes('./'+asset));
  }
  assert.match(read('index.html'),/href="\.\/persistent-ledger.html"/);
  assert.equal(bridge.compile('result = collect: [1], if: (_ > 0);','js').ok,false);
});

test('effects pilot is built and offline-cacheable',()=>{
  for(const asset of ['effects.js','effects-demo.mira','effects-demo.js','effects-demo.html','effects-demo-program.js']){
    assert.ok(existsSync(resolve(site,asset)));
    assert.ok(read('sw.js').includes("'./"+asset+"'"));
  }
  assert.match(read('index.html'),/href="\.\/effects-demo\.html"/);
});

test('type laboratory is available offline and uses the real compiler',()=>{
  const result=bridge.check('identity: x = x; a = identity: 1; b = identity: "ok";');
  assert.equal(result.ok,true,result.message);
  assert.deepEqual(JSON.parse(result.output).map(x=>x.type),["('a) -> 'a","Number","Text"]);
  const bad=bridge.check('a = 1 + "oops";');
  assert.equal(bad.ok,false);
  assert.match(bad.message,/expected Number, got Text/);
  for(const asset of ['type-lab.html','type-lab.js']){
    assert.ok(read(asset).length>0);
    assert.ok(read('sw.js').includes(asset));
  }
  assert.ok(read('index.html').includes('type-lab.html'));
});

test('browser checker infers mutually recursive functions',()=>{
  const checked=bridge.check('even: n = if (n <= 0) then true else (odd: (n - 1)); odd: n = if (n <= 0) then false else (even: (n - 1));');
  assert.equal(checked.ok,true,checked.message);
  assert.deepEqual(JSON.parse(checked.output).map(x=>x.type),['(Number) -> Boolean','(Number) -> Boolean']);
});

test('browser checker supports local polymorphism and open record updates',()=>{
  const result=bridge.check('rename: r = update: r, with: {name: "Ada"}; result = () >> {| id = {x | x}; {n: (1 >> id), s: ("x" >> id), r: (rename: {name: true, age: 20})}};');
  assert.equal(result.ok,true,result.message);
  assert.equal(JSON.parse(result.output).at(-1).type,'{n: Number, r: {age: Number, name: Text}, s: Text}');
});

test('browser checker exposes inferred scalar predicates',()=>{
  const checked=bridge.check('same: a, as: b = a == b; n = same: 1, as: 2; t = same: "a", as: "a";');
  assert.equal(checked.ok,true,checked.message);
  assert.deepEqual(JSON.parse(checked.output).map(x=>x.type),["('a, 'a) -> Boolean where 'a: ScalarEq",'Boolean','Boolean']);
  const bad=bridge.check('same: a, as: b = a == b; n = same: [1], as: [2];');
  assert.equal(bad.ok,false);
  assert.match(bad.message,/ScalarEq requires/);
});

test('browser checker compares primitive Integer and Number in the cardinality example',()=>{
  const source='empty: items = (length of: items) == 0; a = empty: []; b = empty: [1]; count (Integer) = 2; amount (Number) = 2.0; same = count == amount; reverse = amount != count;';
  const checked=bridge.check(source);
  assert.equal(checked.ok,true,checked.message);
  const types=Object.fromEntries(JSON.parse(checked.output).map(x=>[x.name,x.type]));
  for(const name of ['a','b','same','reverse'])assert.equal(types[name],'Boolean');
  assert.equal(types.count,'Integer');
  assert.equal(types.amount,'Number');
  for(const target of ['js','php']){
    const compiled=bridge.compile(source,target,null,false,null,true);
    assert.equal(compiled.ok,true,compiled.message);
  }
  assert.equal(bridge.check('Meters :: Integer; Seconds :: Number; m (Meters) = 2; s (Seconds) = 2; bad = m == s;').ok,false);
  assert.ok(read('type-lab.js').includes('empty list = empty: [];'));
});

test('browser checker reports structured expression locations and imported files',()=>{
  const bad=bridge.check('x = 1;\ny = x + "a";');
  assert.equal(bad.ok,false);
  assert.deepEqual(JSON.parse(JSON.stringify(bad.diagnostic)),{
    code:'type_error',message:'Type check: expected Number, got Text',file:null,line:2,column:7,endLine:2,endColumn:8,
    expression:{line:2,column:5,endLine:2,endColumn:12}
  });
  const missing=bridge.check('import "broken.mira";\na = 1;',null,JSON.stringify({'broken.mira':'f: x = x + "a";'}));
  assert.equal(missing.ok,false);
  assert.equal(missing.diagnostic.file,'broken.mira');
  assert.equal(missing.diagnostic.column,10);
  assert.deepEqual(JSON.parse(JSON.stringify(missing.diagnostic.expression)),{line:1,column:8,endLine:1,endColumn:15});
  const multi=bridge.check('x = 1;\ny = x +\n  "bad";');
  assert.equal(multi.ok,false);
  assert.deepEqual(JSON.parse(JSON.stringify(multi.diagnostic.expression)),{line:2,column:5,endLine:3,endColumn:8});
  for(const target of ['js','php']){
    const result=bridge.compile('x = 1;\ny = x + "a";',target,null,false,null,true);
    assert.equal(result.ok,false);
    assert.deepEqual(JSON.parse(JSON.stringify(result.diagnostic)),JSON.parse(JSON.stringify(bad.diagnostic)));
  }
  const syntax=bridge.check('x = @;');
  assert.equal(syntax.ok,false);
  assert.equal(syntax.diagnostic.code,'source_error');
});

test('explicit annotation failures preserve both annotation and value locations',()=>{
  const plain=bridge.check('x (Text) = 1;');
  assert.equal(plain.ok,false);
  assert.equal(plain.diagnostic.column,4);
  assert.deepEqual(JSON.parse(JSON.stringify(plain.diagnostic.related)),[
    {role:'value',file:null,line:1,column:12,endLine:1,endColumn:13}
  ]);
  const composite=bridge.check('x (Text) = 1 + 2;');
  assert.equal(composite.ok,false);
  assert.deepEqual(JSON.parse(JSON.stringify(composite.diagnostic.related)),[
    {role:'value',file:null,line:1,column:12,endLine:1,endColumn:17}
  ]);
  const local=bridge.check('r = () >> {|\n  a (Text) = 1;\n  a\n};');
  assert.equal(local.ok,false);
  assert.equal(local.diagnostic.column,6);
  assert.deepEqual(JSON.parse(JSON.stringify(local.diagnostic.related)),[
    {role:'value',file:null,line:2,column:14,endLine:2,endColumn:15}
  ]);
  const inside=bridge.check('x (Text) = 1 + "a";');
  assert.equal(inside.ok,false);
  assert.equal(inside.diagnostic.column,14);
  assert.equal(inside.diagnostic.related,undefined,'inner type errors are not annotation construction failures');
  for(const target of ['js','php']){
    const checked=bridge.compile('x (Text) = 1 + 2;',target,null,false,null,true);
    assert.equal(checked.ok,false);
    assert.deepEqual(JSON.parse(JSON.stringify(checked.diagnostic)),JSON.parse(JSON.stringify(composite.diagnostic)));
  }
});

test('typed host signatures are available in Studio and keep diagnostics',()=>{
  const manifest=JSON.stringify({values:['rate'],callables:['format'],types:{rate:'Number',format:{parameters:['Number'],result:'Text'}}});
  const good=bridge.check('quote: hours = format (hours * rate); result = quote: 2;',manifest);
  assert.equal(good.ok,true,good.message);
  assert.deepEqual(JSON.parse(good.output).map(x=>x.type),['(Number) -> Text','Text']);
  const bad=bridge.check('result = format true;',manifest);
  assert.equal(bad.ok,false);assert.equal(bad.diagnostic.code,'type_error');
  const invalid=bridge.check('x = 1;',JSON.stringify({types:{fake:'Number'}}));
  assert.equal(invalid.ok,false);assert.equal(invalid.diagnostic.code,'host_type_error');
});

test('Studio exports deterministic schemas and specializes functions without executing them',()=>{
  const source='quote: p = {hours: (p ~ hours), total: (p ~ hours * 30)};';
  const report=bridge.check(source);
  assert.equal(report.ok,true,report.message);
  const open=JSON.parse(report.output)[0].schema;
  assert.equal(open.parameters[0].tail.row,true);
  assert.deepEqual(open.parameters[0].tail.lacks,['hours']);
  const args=JSON.stringify([{record:{hours:'Number'}}]);
  const specialized=bridge.specialize(source,'quote:',args);
  assert.equal(specialized.ok,true,specialized.message);
  const sig=JSON.parse(specialized.output).schema;
  assert.equal(sig.parameters[0].tail,null);
  assert.deepEqual(sig.result,{kind:'Record',fields:[{name:'hours',type:{kind:'Number'}},{name:'total',type:{kind:'Number'}}],tail:null});
  assert.equal(bridge.specialize(source,'quote:',JSON.stringify([{record:{hours:'Text'}}])).ok,false);
  assert.equal(bridge.specialize(source,'missing:',args).ok,false);
});

test('Studio infers with annotations and specializes closed annotated signatures',()=>{
  const source='quote: p ({hours: Number}) -> {total: Number} = {total: (p ~ hours * 30)};';
  const report=bridge.check(source);
  assert.equal(report.ok,true,report.message);
  assert.equal(JSON.parse(report.output)[0].type,'({hours: Number}) -> {total: Number}');
  const specialized=bridge.specialize(source,'quote:',JSON.stringify([{record:{hours:'Number'}}]));
  assert.equal(specialized.ok,true,specialized.message);
  const bad=bridge.check('x (Text) = 1;');
  assert.equal(bad.ok,false);assert.equal(bad.diagnostic.column,4);
  for(const target of ['js','php'])assert.equal(bridge.compile(source,target).ok,true);
});

test('Studio checks annotated block parameters and anchors errors at local type tokens',()=>{
  const source='result = 2 >> {hours (Number) | rate (Number) = 30; hours * rate};';
  const checked=bridge.check(source);
  assert.equal(checked.ok,true,checked.message);assert.equal(JSON.parse(checked.output)[0].type,'Number');
  const bad=bridge.check('r = () >> {|\n  a (Text) = 1;\n  a\n};');
  assert.equal(bad.ok,false);assert.equal(bad.diagnostic.line,2);assert.equal(bad.diagnostic.column,6);
  for(const target of ['js','php'])assert.equal(bridge.compile(source,target).ok,true);
});

test('Studio checks nominal declarations and preserves their identity in schemas',()=>{
  const source='Student Id :: Number; Request Id :: Number; student (Student Id) = 42; request (Request Id) = 7; read student: id (Student Id) = id; result = read student: student;';
  const checked=bridge.check(source);
  assert.equal(checked.ok,true,checked.message);
  const entries=JSON.parse(checked.output);
  assert.deepEqual(JSON.parse(JSON.stringify(entries.find(x=>x.name==='student').schema)),{kind:'Named',name:'Student Id',base:{kind:'Number'}});
  assert.equal(entries.find(x=>x.name==='result').type,'Student Id');
  assert.equal(bridge.check(source+'bad = read student: request;').ok,false);
  const imported=bridge.check('import "types.mira"; id (Student Id) = 42;',null,JSON.stringify({'types.mira':'Student Id :: Number;'}));
  assert.equal(imported.ok,true,imported.message);
  assert.equal(JSON.parse(imported.output)[0].type,'Student Id');
});

test('Studio checks projected nominal record shapes and exports open structural schemas',()=>{
  const source='Size :: {width: Number}; Window :: {width: Number, title: Text}; w (Window) = {width: 12, title: "Mira"}; width of: s (~ Size) = s ~ width; result = width of: w;';
  const checked=bridge.check(source);
  assert.equal(checked.ok,true,checked.message);
  const entries=JSON.parse(checked.output);
  assert.deepEqual(entries.find(x=>x.name==='width of:').schema.parameters[0],{kind:'Structural',name:'Size',fields:[{name:'width',type:{kind:'Number'}}],open:true});
  assert.equal(entries.find(x=>x.name==='result').type,'Number');
  assert.equal(bridge.check(source+'bad = width of: {title: "x"};').ok,false);
  for(const target of ['js','php'])assert.equal(bridge.compile(source,target).ok,true);
});

test('Studio exports bounded refinement schemas and rejects unknown or invalid proofs',()=>{
  const source='Percentage :: Number where _ >= 0 AND _ <= 100; p (Percentage) = 42; valid = p > 0 AND p <= 100;';
  const checked=bridge.check(source);assert.equal(checked.ok,true,checked.message);
  const schema=JSON.parse(checked.output).find(x=>x.name==='p').schema;
  assert.deepEqual(schema,{kind:'Named',name:'Percentage',base:{kind:'Refined',base:{kind:'Number'},range:{lower:0,upper:100,lowerInclusive:true,upperInclusive:true}}});
  assert.equal(bridge.check(source+'bad (Percentage) = 101;').ok,false);
  assert.equal(bridge.check(source+'good (Percentage) = 20 + 30;').ok,true);
  for(const target of ['js','php'])assert.equal(bridge.compile(source,target).ok,true);
});

test('Studio compiles logical words and first-class operators through its real compiler',()=>{
  const source='sum = fold: [1, 2, 3], with: (+), from: 0; valid = NOT false AND true OR false;';
  const checked=bridge.check(source);assert.equal(checked.ok,true,checked.message);
  assert.deepEqual(JSON.parse(checked.output).map(x=>x.type),['Number','Boolean']);
  for(const target of ['js','php'])assert.equal(bridge.compile(source,target).ok,true);
});

test('Studio proves bounded arithmetic without introducing code generation overhead',()=>{
  const src='Percentage :: Number where _ >= 0 AND _ <= 100; half of: p (Percentage) -> Percentage = p / 2; volume (Percentage) = 50 + 30; result = half of: volume;';
  const report=bridge.check(src);assert.equal(report.ok,true,report.message);
  assert.equal(JSON.parse(report.output).find(x=>x.name==='result').type,'Percentage');
  assert.equal(bridge.check(src+'bad: p (Percentage) -> Percentage = p * 2;').ok,false);
  for(const target of ['js','php']){
    const checked=bridge.compile(src,target);
    const bare=bridge.compile('half of: p = p / 2; volume = 50 + 30; result = half of: volume;',target);
    assert.equal(checked.ok,true);assert.equal(bare.ok,true);assert.equal(checked.output,bare.output);
  }
});

test('design notebook is generated from project documentation and available offline',()=>{
  const notebook=read('design-notes.html');
  assert.match(read('index.html'),/href="\.\/design-notes\.html"/);
  assert.match(read('type-lab.html'),/href="\.\/design-notes\.html"/);
  assert.ok(read('sw.js').includes("'./design-notes.html'"));
  assert.match(notebook,/Quaderno di progettazione/);
  assert.match(notebook,/Moduli Mira — progetto concordato/);
  assert.match(notebook,/Stato: nucleo modulare, contratti indipendenti e impronte pubbliche implementati/);
  assert.match(notebook,/Direzione dopo la 0\.77/);
  assert.match(notebook,/0\.78 — impatto potenziale delle modifiche pubbliche/);
  assert.match(notebook,/Consolidamento Mira 0\.83–0\.89\.3/);
  assert.match(notebook,/Questioni numeriche ancora aperte/);
  assert.match(notebook,/Option e Result: direzione proposta, non ancora implementata/);
  assert.match(notebook,/Registro delle questioni aperte/);
  assert.match(notebook,/SYN-01/);
  assert.match(notebook,/QA-06/);
  assert.match(notebook,/Questioni storiche risolte o superate/);
  assert.match(notebook,/module Music \/ Jazz Harmony;/);
  assert.match(notebook,/import Math \/ Floating Point =&gt; Float Num;/);
  assert.match(notebook,/transpose: by: =&gt; trasponi: di:/);
  assert.match(notebook,/Grammar Lab/);
  assert.match(notebook,/a \+ b ha tipo Number e intervallo \[0,200\]/);
  assert.ok(notebook.includes('Percentage :: Number where _ &gt;= 0 AND _ &lt;= 100;'));
  assert.ok(notebook.includes('non implementata'));
});

test('Studio supports portable Integer and its bounded arithmetic proofs',()=>{
  const src='Retry Count :: Integer where _ >= 0 AND _ <= 3; r (Retry Count) = 2; result (Integer) = r + 1;';
  const report=bridge.check(src);assert.equal(report.ok,true,report.message);
  const entries=JSON.parse(report.output);
  assert.equal(entries.find(x=>x.name==='result').type,'Integer');
  assert.equal(entries.find(x=>x.name==='result').schema.kind,'Integer');
  assert.equal(bridge.check(src+'bad (Integer) = 1 / 2;').ok,false);
  for(const target of ['js','php'])assert.equal(bridge.compile(src,target).ok,true);
});

test('Studio proves conditional refinement results using branch-local facts',()=>{
  const src='Percentage :: Number where _ >= 0 AND _ <= 100; normalize percentage: x (Number) -> Percentage = if (x >= 0 AND x <= 100) then x else 0; result = normalize percentage: 120;';
  const report=bridge.check(src);assert.equal(report.ok,true,report.message);
  assert.equal(JSON.parse(report.output).find(x=>x.name==='result').type,'Percentage');
  assert.equal(bridge.check(src+'bad: x (Number) -> Percentage = if (x >= 0 OR x <= 100) then x else 0;').ok,false);
  for(const target of ['js','php'])assert.equal(bridge.compile(src,target).ok,true);
});

test('Studio exports structured numeric proof failure reasons',()=>{
  for(const [src,proof,reason] of [
    ['x (Integer) = 9007199254740991 + 1;','violated','integer_overflow'],
    ['x (Integer) = 3 / 2;','violated','integer_fractional'],
    ['increment: x (Integer) -> Integer = x + 1;','unknown','integer_unproven'],
    ['Percentage :: Number where _ >= 0 AND _ <= 100; x (Percentage) = 101;','violated','refinement_disjoint'],
    ['Percentage :: Number where _ >= 0 AND _ <= 100; f: x (Number) -> Percentage = x;','unknown','refinement_unproven']
  ]){
    const report=bridge.check(src);
    assert.equal(report.ok,false,src);
    assert.equal(report.diagnostic.code,'type_error');
    assert.equal(report.diagnostic.proof,proof,src);
    assert.equal(report.diagnostic.reason,reason,src);
  }
  const typed='x (Integer) = 9007199254740990 + 1;';
  for(const target of ['js','php']){
    const compiled=bridge.compile(typed,target);
    assert.equal(compiled.ok,true);
    assert.equal(compiled.output,bridge.compile('x = 9007199254740990 + 1;',target).output);
  }
});

test('Studio checked compiler emits guards without changing strict checking or unchecked compilation',()=>{
  const src='Percentage :: Number where _ >= 0 AND _ <= 100; bounded value: x (Number) -> Percentage = x;';
  assert.equal(bridge.check(src).ok,false);
  for(const target of ['js','php']){
    const ordinary=bridge.compile(src,target);
    const checked=bridge.compile(src,target,null,true,null,true);
    assert.equal(ordinary.ok,true,ordinary.message);assert.equal(checked.ok,true,checked.message);
    assert.ok(!ordinary.output.includes('__miraNumericValue'));
    assert.match(checked.output,/__miraNumericValue/);
    assert.ok(checked.locations.length>0);
    const proven='x (Integer) = 42;';
    assert.equal(bridge.compile(proven,target,null,false,null,true).output,bridge.compile(proven,target).output);
    assert.equal(bridge.compile('bad (Integer) = 9007199254740991 + 1;',target,null,false,null,true).diagnostic.reason,'integer_overflow');
  }
  assert.match(read('type-lab.html'),/checked-js/);
  assert.match(read('type-lab.html'),/checked-php/);
});

test('Studio checks typed fallible validation and exposes its AST',()=>{
  const src='Percentage :: Number where _ >= 0 AND _ <= 100; use percent: p (Percentage) = p + 0; result = validate: (120), as: (Percentage), then: {p | use percent: p}, else: {error | 0};';
  const report=bridge.check(src);
  assert.equal(report.ok,true,report.message);
  assert.equal(JSON.parse(report.output).find(x=>x.name==='result').type,'Number');
  const ast=bridge.ast(src);assert.equal(ast.ok,true,ast.message);
  assert.equal(JSON.parse(ast.output).definitions.find(x=>x.name==='result').body.kind,'Validate');
  for(const target of ['js','php']){
    const compiled=bridge.compile(src,target,null,false,null,true);assert.equal(compiled.ok,true,compiled.message);
  }
  assert.equal(runInNewContext(bridge.compile(src,'js').output+'\nresult',{}),0);
  assert.match(read('type-lab.html'),/validation-example/);
});

test('Studio exposes nominal sum schemas and constructor ASTs',()=>{
  const src='Connection :: Disconnected | Connected (Text); result = Connected: "Ada";';
  const report=bridge.check(src);assert.equal(report.ok,true,report.message);
  const entries=JSON.parse(report.output);
  const result=entries.find(x=>x.name==='result');
  assert.equal(result.type,'Connection');
  assert.deepEqual(result.schema,{kind:'Sum',name:'Connection',alternatives:[{tag:'Connected',payload:{kind:'Text'}},{tag:'Disconnected',payload:null}]});
  const ast=bridge.ast(src);assert.equal(ast.ok,true,ast.message);
  assert.equal(JSON.parse(ast.output).definitions.find(x=>x.name==='Connected:').body.kind,'Variant');
  for(const target of ['js','php'])assert.equal(bridge.compile(src,target,null,false,null,true).ok,true);
  assert.equal(bridge.check(src+'bad (Connection) = {tag: "Connected", value: "Ada"};').ok,false);
  assert.match(read('type-lab.html'),/sum-example/);
});

test('Studio exposes Match and verifies exhaustive typed alternatives',()=>{
  const src='Connection :: Disconnected | Connected (Text); connection = Connected: "Ada"; result = match: connection {disconnected: {| "offline"}, connected: {s | s}};';
  const report=bridge.check(src);assert.equal(report.ok,true,report.message);
  assert.equal(JSON.parse(report.output).find(x=>x.name==='result').type,'Text');
  const ast=bridge.ast(src);assert.equal(ast.ok,true,ast.message);
  assert.equal(JSON.parse(ast.output).definitions.find(x=>x.name==='result').body.kind,'Match');
  assert.equal(runInNewContext(bridge.compile(src,'js',null,false,null,true).output+'\nresult',{}),'Ada');
  assert.equal(bridge.check(src+'bad = match: connection {disconnected: {| 0}};').ok,false);
  assert.match(read('type-lab.html'),/match-example/);
});

test('Studio exposes parametric sum schemas with concrete payload types',()=>{
  const src='Result (Success Type, Failure Type) :: Ok (Success Type) | Err (Failure Type); a (Result (Number, Text)) = Ok: 42; result = match: a {ok: {n | n}, err: {e | 0}};';
  const report=bridge.check(src);assert.equal(report.ok,true,report.message);
  const entries=JSON.parse(report.output);
  const a=entries.find(x=>x.name==='a');
  assert.equal(a.type,'Result (Number, Text)');
  assert.deepEqual(a.schema.arguments,[{kind:'Number'},{kind:'Text'}]);
  assert.deepEqual(a.schema.alternatives,[{tag:'Err',payload:{kind:'Text'}},{tag:'Ok',payload:{kind:'Number'}}]);
  assert.equal(runInNewContext(bridge.compile(src,'js',null,false,null,true).output+'\nresult',{}),42);
  assert.equal(bridge.check(src+'bad (Result (Text, Number)) = a;').ok,false);
  assert.match(read('type-lab.html'),/generic-sum-example/);
});

test('Studio compiles a user Error constructor without masking native Error',()=>{
  const src='Result (T, E) :: Ok (T) | Error (E); failure (Result (Number, Text)) = Error: "timeout"; result = match: failure {ok: {n | n}, error: {e | 0}};';
  assert.equal(bridge.check(src).ok,true);
  const js=bridge.compile(src,'js');
  assert.equal(js.ok,true);
  assert.match(js.code??js.output??JSON.stringify(js),/__miraEsc_Error/);
});

test('Studio checks explicit generic functions and preserves ordinary selector names',()=>{
  const src='identity (Value Type): x (Value Type) -> Value Type = x; a = identity: 42; b = identity: "Ada"; result = {a: a, b: b};';
  const report=bridge.check(src);assert.equal(report.ok,true,report.message);
  assert.equal(JSON.parse(report.output).find(x=>x.name==='identity:').type,"('a) -> 'a");
  assert.equal(bridge.check('bad (T): x (T) -> T = 1;').ok,false);
  const compiled=bridge.compile(src,'js',null,false,null,true);
  assert.equal(compiled.ok,true,compiled.message);
  assert.match(compiled.output,/function identity\(x\)/);
  assert.equal(runInNewContext(compiled.output+'\nresult.a',{}),42);
});

test('Studio exposes first-class validation result and its nominal type',()=>{
  const src='Result (T, E) :: Ok (T) | Err (E); Percentage :: Number where _ >= 0 AND _ <= 100; validation = validate: (42), as: (Percentage); result = match: validation {ok: {p | p + 0}, err: {e | 0}};';
  const report=bridge.check(src);assert.equal(report.ok,true,report.message);
  assert.equal(JSON.parse(report.output).find(x=>x.name==='validation').type,'Result (Percentage, Text)');
  const ast=bridge.ast(src);assert.equal(ast.ok,true,ast.message);
  assert.equal(JSON.parse(ast.output).definitions.find(x=>x.name==='validation').body.kind,'ValidateResult');
  const compiled=bridge.compile(src,'js',null,false,null,true);
  assert.equal(compiled.ok,true,compiled.message);
  assert.equal(runInNewContext(compiled.output+'\nresult',{}),42);
  assert.match(read('type-lab.html'),/validation-result-example/);
});

test('Studio exposes nominal parametric record schemas and executes the compiled program',()=>{
  const src='Pair (First Type, Second Type) :: {first: First Type, second: Second Type}; a (Pair (Number, Text)) = {first: 42, second: "Ada"}; result = a ~ first;';
  const report=bridge.check(src);assert.equal(report.ok,true,report.message);
  const a=JSON.parse(report.output).find(x=>x.name==='a');
  assert.equal(a.type,'Pair (Number, Text)');
  assert.equal(a.schema.kind,'Named');
  assert.deepEqual(a.schema.arguments,[{kind:'Number'},{kind:'Text'}]);
  assert.equal(a.schema.base.kind,'Record');
  const compiled=bridge.compile(src,'js',null,false,null,true);
  assert.equal(compiled.ok,true,compiled.message);
  assert.equal(runInNewContext(compiled.output+'\nresult',{}),42);
  assert.match(read('type-lab.html'),/parametric-data-example/);
});

test('Studio exposes finite recursive sum schemas and checks nested alternatives',()=>{
  const src='Tree (Element Type) :: Leaf (Element Type) | Branch ([Tree (Element Type)]); a = Branch: [(Leaf: 42)]; result = match: a {leaf: {n | n}, branch: {children | fold: children, with: {acc, child (Tree (Number)) | acc + (match: child {leaf: {n | n}, branch: {rest | 0}})}, from: 0}};';
  const report=bridge.check(src);assert.equal(report.ok,true,report.message);
  const a=JSON.parse(report.output).find(x=>x.name==='a');
  assert.equal(a.type,'Tree (Number)');
  const branch=a.schema.alternatives.find(x=>x.tag==='Branch');
  assert.equal(branch.payload.kind,'List');
  assert.deepEqual(branch.payload.item,{kind:'SumReference',name:'Tree',arguments:[{kind:'Number'}]});
  const compiled=bridge.compile(src,'js',null,false,null,true);
  assert.equal(compiled.ok,true,compiled.message);
  assert.equal(runInNewContext(compiled.output+'\nresult',{}),42);
  assert.match(read('type-lab.html'),/recursive-sum-example/);
});


test('0.65 Studio uses the same isolated logical module identities in compile, check, AST and trace',()=>{
  const modules=JSON.stringify({'parent.mira':'module Music; rate = 2;','sibling.mira':'module Music / Rhythm; rate = 3;'});
  const src='module Music / Jazz Harmony; import "parent.mira"; import "sibling.mira"; rate = 5; scale: x = x * rate; result = scale: 4;';
  const report=bridge.check(src,null,modules);assert.equal(report.ok,true,report.message);
  const types=JSON.parse(report.output);
  assert.equal(types.find(d=>d.name==='Music / Jazz Harmony / result').type,'Number');
  const compiled=bridge.compile(src,'js',null,false,modules,true);
  assert.equal(compiled.ok,true,compiled.message);
  const name='__miraModule_v_'+Buffer.from('Music / Jazz Harmony / result').toString('hex').toUpperCase();
  assert.equal(runInNewContext(compiled.output+'\n'+name,{}),20);
  const ast=JSON.parse(bridge.ast(src,null,modules).output);
  assert.equal(ast.definitions.find(d=>d.name==='Music / Rhythm / rate').module,'Music / Rhythm');
  const trace=JSON.parse(bridge.trace(src,null,modules).output);
  assert.equal(trace.declarations.filter(d=>d.name.endsWith(' / rate')).length,3);
  const invalid=bridge.check('module Music / Jazz Harmony; import "parent.mira"; result = rate;',null,modules);
  assert.equal(invalid.ok,false);
  assert.match(invalid.message,/Unknown identifier/);
  assert.match(read('type-lab.html'),/isolated-module-example/);
});


test('0.66 Studio exposes module export metadata without making private symbols public',()=>{
  const src='module Math / Integer Math; interface Point :: {x: Number}; Option (T) :: Some (T) | None; rate; square:; add: by: ; implementation rate = 2; square: x = x * x; add: x, by: y = x + y; private constant = 42; result = square: rate;';
  const result=bridge.check(src);
  assert.equal(result.ok,true,result.message);
  const rows=JSON.parse(result.output), p='Math / Integer Math / ';
  assert.equal(rows.find(x=>x.name===p+'square:').type,'(Number) -> Number');
  assert.equal(rows.find(x=>x.name===p+'square:').exported,true);
  assert.equal(rows.find(x=>x.name===p+'private constant').exported,false);
  assert.equal(rows.find(x=>x.name===p+'Some:').exported,true);
  const ast=JSON.parse(bridge.ast(src).output);
  assert.equal(ast.definitions.find(d=>d.name===p+'rate').exported,true);
  assert.equal(ast.definitions.find(d=>d.name===p+'result').exported,false);
  const trace=JSON.parse(bridge.trace(src).output);
  assert.deepEqual(trace.interfaces,[{module:'Math / Integer Math',types:['Option','Point'],typeIdentities:[{name:'Option',identity:'Math / Integer Math / Option',arity:1,opaque:false},{name:'Point',identity:'Math / Integer Math / Point',arity:0,opaque:false}],opaqueTypes:[],exports:[
    {name:p+'Some:',kind:'selector'},{name:p+'None',kind:'value'},{name:p+'rate',kind:'value'},{name:p+'square:',kind:'selector'},{name:p+'add:by:',kind:'selector'}
  ]}]);
  const files=JSON.stringify({'library.mira':src,'helper.mira':'module Private / Helper; data = 1;'});
  const loaded='module Consumer; interface result; import "library.mira"; implementation import "helper.mira"; result = 7;';
  const graph=bridge.trace(loaded,null,files);assert.equal(graph.ok,true,graph.message);
  assert.equal(JSON.parse(graph.output).interfaces.length,3);
  const denied=bridge.check('module Consumer; import "library.mira"; result = square: 2;',null,files);
  assert.equal(denied.ok,false);assert.match(denied.message,/Unknown identifier/);
  assert.match(read('type-lab.html'),/flat-interface-example/);
});


test('0.67 Studio virtual logical imports resolve direct aliases, public types and visibility',()=>{
  const files=JSON.stringify({
    'Math / Integer Math':'module Math / Integer Math; interface Amount :: Number; square: ; add: by: ; rate; implementation square: x = x * x; add: x, by: y = x + y; rate = 2; secret = 42;',
    'Middle':'module Middle; interface result; import Math / Integer Math {rate;}; implementation result = rate;'
  });
  const src='module App;\ninterface\nresult;\nimport Math / Integer Math {\n  square: ;\n  add: by: => somma: a: ;\n  Amount => Quantity;\n  rate;\n};\nimplementation\namount (Quantity) = 3;\nresult = somma: (square: 3), a: rate;';
  const checked=bridge.check(src,null,files);assert.equal(checked.ok,true,checked.message);
  const report=JSON.parse(checked.output);
  assert.equal(report.find(x=>x.name==='App / amount').type,'Math / Integer Math / Amount');
  const js=bridge.compile(src,'js',null,false,files,true);assert.equal(js.ok,true,js.message);
  const result='__miraModule_v_'+Buffer.from('App / result').toString('hex').toUpperCase();
  assert.equal(runInNewContext(js.output+'\n'+result,{}),11);
  const ast=JSON.parse(bridge.ast(src,null,files).output);
  assert.equal(ast.definitions.find(d=>d.name==='App / result').body.selector,'Math / Integer Math / add:by:');
  for(const [source,pattern] of [
    ['module App; import Math / Integer Math {secret;}; result = secret;',/Symbol not exported/],
    ['module App; import Middle {rate;}; result = rate;',/Symbol not exported/],
    ['module App; import Math / Integer Math {square: ;}; result = add: 2, by: 3;',/Unknown identifier/],
    ['module App; import Math / Integer Math {rate;}; rate = 2;',/Imported name conflicts/]
  ]){const x=bridge.check(source,null,files);assert.equal(x.ok,false,source);assert.match(x.message,pattern);}
  assert.match(read('type-lab.html'),/selective-import-example/);
});


test('0.68 public signatures in virtual projects use public imports and constrain consumers',()=>{
  const modules=JSON.stringify({
    'Data / Types':'module Data / Types; interface Amount :: Number; implementation',
    'Math / Fees':'module Math / Fees; interface rate (Number); identity (Value Type): :: (Value Type) -> Value Type; fee: :: (Amount) -> Number; double: ; import Data / Types {Amount;}; implementation rate = 2; identity: x = x; fee: amount = amount * rate; double: n = n * 2;'
  });
  const src='module App; import Data / Types {Amount;}; import Math / Fees {fee: => costo: ; identity: ; rate; double: ;}; amount (Amount) = 3; result = costo: (identity: amount);';
  const checked=bridge.check(src,null,modules);assert.equal(checked.ok,true,checked.message);
  const rows=JSON.parse(checked.output);
  assert.equal(rows.find(r=>r.name==='Math / Fees / fee:').type,'(Data / Types / Amount) -> Number');
  assert.equal(rows.find(r=>r.name==='Math / Fees / fee:').explicitSignature,true);
  assert.equal(rows.find(r=>r.name==='Math / Fees / double:').explicitSignature,false);
  assert.equal(rows.find(r=>r.name==='App / result').type,'Number');
  const js=bridge.compile(src,'js',null,false,modules,true);assert.equal(js.ok,true,js.message);
  const result='__miraModule_v_'+Buffer.from('App / result').toString('hex').toUpperCase();
  assert.equal(runInNewContext(js.output+'\n'+result,{}),6);
  const bad=bridge.check('module App; import Math / Fees {fee: ;}; result = fee: "bad";',null,modules);
  assert.equal(bad.ok,false);assert.match(bad.message,/Type check/);
  assert.match(read('type-lab.html'),/public-signature-example/);
});


test('0.69 Studio reports opaque public types without representation and rejects external projection',()=>{
  const files=JSON.stringify({'Music / Theory':'module Music / Theory; interface Note; note: :: (Number) -> Note; pitch of: :: (Note) -> Number; implementation Note :: {pitch: Number}; note: n = {pitch: n}; pitch of: n = n ~ pitch;'});
  const source='module App; import Music / Theory {Note; note: ; pitch of: ;}; n (Note) = note: 7; result = pitch of: n;';
  const checked=bridge.check(source,null,files);assert.equal(checked.ok,true,checked.message);
  const rows=JSON.parse(checked.output);
  assert.deepEqual(rows.find(x=>x.name==='App / n').schema,{kind:'Opaque',name:'Music / Theory / Note'});
  const trace=JSON.parse(bridge.trace(source,null,files).output);
  assert.deepEqual(trace.interfaces.find(x=>x.module==='Music / Theory').opaqueTypes,['Note']);
  const js=bridge.compile(source,'js',null,false,files,true);assert.equal(js.ok,true,js.message);
  const name='__miraModule_v_'+Buffer.from('App / result').toString('hex').toUpperCase();
  assert.equal(runInNewContext(js.output+'\n'+name,{}),7);
  const bad=bridge.check(source+' leaked = n ~ pitch;',null,files);
  assert.equal(bad.ok,false);assert.match(bad.message,/Type check/);
  assert.match(read('type-lab.html'),/opaque-type-example/);
});


test('0.69.1 Studio preserves opaque generic arguments across aliases and public records',()=>{
  const modules=JSON.stringify({'Data / Box':'module Data / Box; interface Box (T); Envelope (T) :: {box: Box (T)}; box (T): :: (T) -> Box (T); item (T): :: (Box (T)) -> T; implementation Box (U) :: {item: U}; box: x = {item: x}; item: b = b ~ item;'});
  const source='module App; import Data / Box {Box => Container; Envelope; box: ; item: ;}; n (Container (Number)) = box: 7; e (Envelope (Number)) = {box: n}; result = item: (e ~ box);';
  const checked=bridge.check(source,null,modules);assert.equal(checked.ok,true,checked.message);
  const rows=JSON.parse(checked.output);
  assert.deepEqual(rows.find(x=>x.name==='App / n').schema,{kind:'Opaque',name:'Data / Box / Box',arguments:[{kind:'Number'}]});
  const js=bridge.compile(source,'js',null,false,modules,true);assert.equal(js.ok,true,js.message);
  const name='__miraModule_v_'+Buffer.from('App / result').toString('hex').toUpperCase();
  assert.equal(runInNewContext(js.output+'\n'+name,{}),7);
  const denied=bridge.check(source+' bad = (e ~ box) ~ item;',null,modules);
  assert.equal(denied.ok,false);assert.match(denied.message,/Type check/);
  assert.match(read('type-lab.html'),/parametric-opaque-example/);
});


test('0.70 Studio traces re-exports without generating intermediate declarations',()=>{
  const files=JSON.stringify({
    'Core':'module Core; interface Box (T); box (T): :: (T) -> Box (T); item (T): :: (Box (T)) -> T; implementation Box (T) :: {item: T}; box: x = {item: x}; item: b = b ~ item;',
    'Facade':'module Facade; interface export Core {Box => Container; box: ; item: => value of: ;}; implementation',
    'API':'module API; interface export Facade { * }; implementation'
  });
  const src='module App; import API {Container; box: ; value of: ;}; n (Container (Number)) = box: 7; result = value of: n;';
  const report=bridge.check(src,null,files);assert.equal(report.ok,true,report.message);
  assert.equal(JSON.parse(report.output).find(x=>x.name==='App / result').type,'Number');
  const trace=bridge.trace(src,null,files);assert.equal(trace.ok,true,trace.message);
  const info=JSON.parse(trace.output);
  const api=info.interfaces.find(x=>x.module==='API');
  assert.deepEqual(api.opaqueTypes,['Container']);
  assert.deepEqual(api.reexports.find(x=>x.name==='Container'),{name:'Container',kind:'type',target:'Core / Box',opaque:true});
  assert.deepEqual(api.reexports.find(x=>x.name==='value of:'),{name:'value of:',kind:'selector',target:'Core / item:'});
  assert.equal(info.declarations.some(x=>x.name==='API / value of:'),false);
  const js=bridge.compile(src,'js',null,false,files,true);assert.equal(js.ok,true,js.message);
  const name='__miraModule_v_'+Buffer.from('App / result').toString('hex').toUpperCase();
  assert.equal(runInNewContext(js.output+'\n'+name,{}),7);
  const bad=bridge.check('module App; import API {item: ;}; result = item: 7;',null,files);
  assert.equal(bad.ok,false);assert.match(bad.message,/Symbol not exported/);
  assert.match(read('type-lab.html'),/reexport-example/);
});


test('0.70.1 Studio compiles optimized virtual modules and reports actual removed declarations',()=>{
  const modules=JSON.stringify({'Core':'module Core; interface square: ; unused: ; implementation factor = 2; dead = [1,2,3]; square: x = x * factor; unused: x = x + 42;'});
  const src='module App; import Core {square: ; unused: ;}; result = square: 4;';
  for(const target of ['js','php']){
    const a=bridge.compile(src,target,null,false,modules,true);
    const b=bridge.compile(src,target,null,true,modules,true,true);
    assert.equal(a.ok,true,a.message);assert.equal(b.ok,true,b.message);
    assert.equal(b.optimization.before,5);assert.equal(b.optimization.after,3);
    assert.deepEqual(Array.from(b.optimization.removed),['Core / dead','Core / unused:']);
    assert.ok(b.optimization.optimizationMs>=0);
    assert.ok(b.output.length<a.output.length);
    if(target==='js'){
      const name='__miraModule_v_'+Buffer.from('App / result').toString('hex').toUpperCase();
      assert.equal(runInNewContext(b.output+'\n'+name,{}),8);
    }
  }
  const denied=bridge.compile(src,'js',null,false,modules,false,true);
  assert.equal(denied.ok,false);
  assert.match(read('type-lab.html'),/tree-shake-example/);
});



test('checked pruning reports retained host references including forwarding and sections',()=>{
  const numberFunction={parameters:['Number'],result:'Number'};
  const host=JSON.stringify({
    values:['native base','shadowed'],
    callables:['native tick','native dead','native init'],
    selectors:['native add:to:'],
    types:{'native base':'Number',shadowed:'Number','native tick':numberFunction,
      'native dead':numberFunction,'native init':numberFunction,
      'native add:to:':{parameters:['Number','Number'],result:'Number'}},
    scopes:{'native tick':['Helpers']}
  });
  const modules=JSON.stringify({Helpers:'module Helpers; interface pass: ; unused: ; implementation pass: n = native tick n; unused: n = native dead n; initialized = native init 1;'});
  const src='module App; interface result; import Helpers {pass: ; unused: ;}; implementation '+
    'shadow: shadowed (Number) = shadowed; '+
    'add = (native add: _, to: 2); '+
    'result = [(pass: 3), (shadow: 4), native base, (5 >> add)];';
  for(const target of ['js','php']){
    const plain=bridge.compile(src,target,host,false,modules,true,false);
    const checked=bridge.compile(src,target,host,false,modules,true,true);
    assert.equal(plain.ok,true,plain.message);
    assert.equal(checked.ok,true,checked.message);
    const {definitions,...aggregate}=JSON.parse(JSON.stringify(checked.optimization.hostRequirements));
    assert.deepEqual(aggregate,{
      version:1,scope:'retained-resolved-host-references',
      required:['native add:to:','native base','native init','native tick'],opaqueExterns:[]
    });
    const rows=Object.fromEntries(definitions.map(row=>[row.name,row]));
    assert.deepEqual(rows['App / shadow:'].required,[]);
    assert.deepEqual(rows['App / add'].direct,['native add:to:']);
    assert.deepEqual(rows['App / result'].required,['native add:to:','native base','native tick']);
    assert.deepEqual(rows['Helpers / initialized'].required,['native init']);
    assert.ok(!Object.hasOwn(rows,'Helpers / unused:'));
    assert.ok(Array.from(checked.optimization.removed).includes('Helpers / unused:'));
    assert.equal(plain.optimization,undefined);
    const pure=bridge.compile('result = 42;',target,host,false,null,true,true);
    assert.equal(pure.ok,true,pure.message);
    assert.deepEqual(Array.from(pure.optimization.hostRequirements.required),[]);
    const denied=bridge.compile('module App; result = native tick 3;',target,host,false,modules,true,true);
    assert.equal(denied.ok,false,'Report must not grant scoped host access');
  }
});


test('host requirements propagate through retained recursive definitions, sections and opaque externs',()=>{
  const host=JSON.stringify({allowExterns:true,callables:['native tick','native dead'],
    types:{'native tick':{parameters:['Number'],result:'Number'},'native dead':{parameters:['Number'],result:'Number'}}});
  const modules=JSON.stringify({Helpers:'module Helpers; interface unused: ; implementation unused: n = native dead n;'});
  const src='module App; interface result; import Helpers {unused: ;}; implementation '+
    'left: n (Number) -> Number = if (n <= 0) then 0 else (right: (n - 1)); '+
    'right: n (Number) -> Number = if (n <= 0) then (native tick n) else (left: (n - 1)); '+
    'native double: n (Number) -> Number = extern {JS expression: "n * 2", PHP expression: "$n * 2"}; '+
    'use native: n (Number) -> Number = (native double: n) + 1; '+
    'apply: f, to: n = n >> f; callback = (left: _); '+
    'result = {run: {n | apply: callback, to: n}, external: (use native: _), pure: {n | n + 1}};';
  for(const target of ['js','php']){
    const checked=bridge.compile(src,target,host,false,modules,true,true);
    assert.equal(checked.ok,true,checked.message);
    const report=JSON.parse(JSON.stringify(checked.optimization.hostRequirements));
    const rows=Object.fromEntries(report.definitions.map(row=>[row.name,row]));
    assert.deepEqual(report.required,['native tick']);
    assert.deepEqual(report.opaqueExterns,['App / native double:']);
    assert.deepEqual(rows['App / left:'].direct,[]);
    assert.deepEqual(rows['App / left:'].required,['native tick']);
    assert.deepEqual(rows['App / right:'].direct,['native tick']);
    assert.deepEqual(rows['App / right:'].required,['native tick']);
    assert.deepEqual(rows['App / callback'].required,['native tick']);
    assert.deepEqual(rows['App / callback'].direct,[]);
    assert.deepEqual(rows['App / apply:to:'].required,[]);
    assert.deepEqual(rows['App / native double:'].opaqueExterns,['App / native double:']);
    assert.deepEqual(rows['App / use native:'].opaqueExterns,['App / native double:']);
    assert.deepEqual(rows['App / result'].required,['native tick']);
    assert.deepEqual(rows['App / result'].opaqueExterns,['App / native double:']);
    assert.equal(rows['App / result'].kind,'value');
    assert.equal(rows['App / left:'].kind,'function');
    assert.equal(rows['App / left:'].module,'App');
    assert.ok(!Object.hasOwn(rows,'Helpers / unused:'));
    assert.deepEqual(report.definitions.map(row=>row.name),Object.keys(rows).sort());
    const again=bridge.compile(src,target,host,false,modules,true,true);
    assert.deepEqual(JSON.parse(JSON.stringify(again.optimization.hostRequirements)),report);
    assert.equal(again.output,checked.output);
  }
});

test('Soil Storage reports target-specific host requirements without narrowing authorization',async()=>{
  const {loadProject,buildProject}=await import('../scripts/project.mjs');
  const project=loadProject(resolve(root,'examples/soil-storage/mira.project.json'));
  const built=buildProject(bridge,project);
  for(const [target,own,other] of [['js','soil raw','soil files'],['php','soil files','soil raw']]){
    const report=built[target+'HostRequirements'];
    assert.equal(report.scope,'retained-resolved-host-references');
    assert.deepEqual(report.required.filter(n=>n.startsWith('soil ')),
      [own+' read',own+' remove',own+' save:for:']);
    assert.ok(!report.required.some(n=>n.startsWith(other)));
    const entry=report.definitions.find(row=>row.name==='App / result');
    assert.deepEqual(entry.direct,[]);
    assert.deepEqual(entry.required.filter(n=>n.startsWith('soil ')),
      [own+' read',own+' remove',own+' save:for:']);
    assert.ok(!entry.required.some(n=>n.startsWith(other)));
    const full=JSON.parse(built.host);
    assert.ok(full.callables.includes(other+' read'));
    const direct=bridge.compile(project.source,target,built.host,false,built.modules,true,true,built[target+'Bindings']);
    assert.equal(direct.ok,true,direct.message);
    assert.equal(built[target],direct.output);
  }
});

test('0.71 Module Explorer exposes real logical dependencies, typed contracts and forwarded identity',()=>{
  const modules=JSON.stringify({
    'Core':'module Core; interface Box (T); box (T): :: (T) -> Box (T); item (T): :: (Box (T)) -> T; implementation Box (T) :: {item: T}; box: x = {item: x}; item: b = b ~ item; secret = 42;',
    'API':'module API; interface export Core {Box => Container; box: ; item: => value of: ;}; implementation'
  });
  const src='module App; interface result; import API {Container; box: ; value of: ;}; implementation n (Container (Number)) = box: 7; result = value of: n;';
  const response=bridge.exploreModules(src,null,modules);assert.equal(response.ok,true,response.message);
  const data=JSON.parse(response.output);
  assert.equal(data.interfaces.length,3);
  assert.deepEqual(data.dependencies.map(x=>[x.from,x.to,x.kind,x.phase]),[['App','API','import','interface'],['API','Core','export','interface']]);
  const api=data.interfaces.find(x=>x.module==='API');
  assert.deepEqual(api.typeIdentities,[{name:'Container',identity:'Core / Box',arity:1,opaque:true}]);
  const forwarded=api.reexports.find(x=>x.name==='value of:');
  assert.equal(forwarded.target,'Core / item:');assert.equal(forwarded.signature.explicitSignature,true);
  assert.equal(data.interfaces.find(x=>x.module==='App').exports[0].signature.type,'Number');
  assert.equal(data.interfaces.find(x=>x.module==='Core').privateDeclarations[0].name,'Core / secret');
  const bad=bridge.exploreModules(src+' bad = n ~ item;',null,modules);assert.equal(bad.ok,false);
  for(const asset of ['module-explorer.html','module-explorer.js']){
    assert.ok(existsSync(resolve(site,asset)));assert.ok(read('sw.js').includes('./'+asset));
  }
  assert.match(read('index.html'),/module-explorer.html/);
  assert.match(read('sw.js'),/endsWith\('\/module-explorer.html'\)/);
  assert.match(read('module-explorer.js'),/MiraStudioCompiler\.exploreModules/);
  new Function(read('module-explorer.js'));
});


test('0.71 scalability: shared dependency graph, checked execution and pruning at increasing module counts',t=>{
  const env={TextEncoder,performance};
  runInNewContext(read('module-benchmark.js'),env);
  const bench=env.MiraModuleBenchmark;
  for(const count of [4,16,64]){
    const fixture=bench.project(count);
    const report=bridge.exploreModules(fixture.source,null,fixture.modules);
    assert.equal(report.ok,true,report.message);
    const data=JSON.parse(report.output);
    assert.equal(data.interfaces.length,count+2);
    assert.equal(data.dependencies.length,2*count);
    assert.equal(data.interfaces.filter(m=>m.module==='Core').length,1);
    for(const target of ['js','php']){
      const a=bench.measure(bridge,fixture,target,false),b=bench.measure(bridge,fixture,target,true);
      assert.equal(b.optimization.before,7*count+2);
      const phases=['collect','scopes','expressions','checking','emission'];
      for(const [sample,expected] of [[a,phases],[b,[...phases.slice(0,-1),'pruning','emission']]]){
        assert.deepEqual(Array.from(sample.profile.phases,p=>p.phase),expected);
        assert.ok(sample.profile.phases.every(p=>Number.isFinite(p.ms)&&p.ms>=0));
        assert.ok(Math.abs(sample.profile.phases.reduce((sum,p)=>sum+p.ms,0)-sample.profile.totalMs)<1e-6);
        const ordinary=bridge.compile(fixture.source,target,null,false,fixture.modules,true,sample===b);
        assert.equal(ordinary.ok,true,ordinary.message);
        assert.equal(sample.output,ordinary.output);
        assert.equal(ordinary.profile,undefined);
      }
      assert.equal(b.optimization.after,count+2);
      assert.equal(b.optimization.removed.length,6*count);
      assert.ok(b.bytes<a.bytes);
      const name='__miraModule_v_'+Buffer.from('App / result').toString('hex').toUpperCase();
      for(const emitted of [a.output,b.output]){
        if(target==='js')assert.equal(runInNewContext(emitted+'\n'+name,{}),fixture.expected);
        else {
          const run=spawnSync('php',['-r',emitted.replace(/^<\?php/,'')+'\necho $'+name+';'],{encoding:'utf8'});
          assert.equal(run.status,0,run.stderr);assert.equal(Number(run.stdout),fixture.expected);
        }
      }
      t.diagnostic(JSON.stringify({modules:count+2,target,checkedMs:a.ms,optimizedMs:b.ms,bytesBefore:a.bytes,bytesAfter:b.bytes,removed:b.optimization.removed.length,checkedProfile:a.profile,optimizedProfile:b.profile}));
    }
  }
  assert.ok(read('sw.js').includes('./module-benchmark.js'));
  assert.match(read('module-explorer.html'),/id="benchmark"/);
});
test('0.71 module boundary consolidation: diamond and cycle diagnostics',()=>{
  const files=JSON.stringify({
    'Core':'module Core; interface Token; make: :: (Number) -> Token; implementation Token :: {value: Number}; make: x = {value: x};',
    'Left':'module Left; interface export Core {Token => Left Token; make: ;}; implementation',
    'Right':'module Right; interface export Core {Token => Right Token; make: ;}; implementation'
  });
  const src='module App; import Left {Left Token; make: ;}; import Right {Right Token;}; token (Left Token) = make: 7; copy (Right Token) = token;';
  const valid=bridge.exploreModules(src,null,files);assert.equal(valid.ok,true,valid.message);
  const data=JSON.parse(valid.output);
  assert.equal(data.interfaces.find(m=>m.module==='Left').typeIdentities[0].identity,data.interfaces.find(m=>m.module==='Right').typeIdentities[0].identity);
  const bad=bridge.exploreModules(src+' leaked = copy ~ value;',null,files);assert.equal(bad.ok,false);assert.match(bad.message,/Type check/);
  const cycle=bridge.exploreModules('module App; import A { * };',null,JSON.stringify({'A':'module A; interface export B { * }; implementation','B':'module B; interface export A { * }; implementation'}));
  assert.equal(cycle.ok,false);assert.match(cycle.message,/Import cycle/);
});


test('0.72 independent signatures check multiple concrete providers without changing their source',()=>{
  const contract='initial (Number); read: :: (Number) -> Number; combine: with: :: (Number, Number) -> Number; identity (T): :: (T) -> T;';
  const source=(name,expression)=>'module '+name+'; interface initial; read: ; combine: with: ; identity: ; implementation initial = 2; read: x = '+expression+'; combine: x, with: y = x + y; identity: x = x; private value = 42;';
  for(const [name,expression] of [['Memory','x + initial'],['Native','x * initial']]){
    const src=source(name,expression);
    const before=bridge.compile(src,'js',null,false,null,true);
    assert.equal(before.ok,true,before.message);
    const r=bridge.verifyContract(src,name,contract);
    assert.equal(r.ok,true,r.message);
    const data=JSON.parse(r.output);
    assert.equal(data.provider,name);
    assert.deepEqual(data.verified.map(s=>s.name),['initial','read:','combine:with:','identity:']);
    assert.equal(data.verified[1].signature.type,'(Number) -> Number');
    assert.equal(data.verified[3].signature.type,"('a) -> 'a");
    const after=bridge.compile(src,'js',null,false,null,true);
    assert.equal(after.ok,true,after.message);assert.equal(after.output,before.output);
  }
  const src=source('Memory','x + initial');
  for(const [provider,signature,pattern] of [
    ['Memory','private value (Number);',/not publicly defined/],
    ['Memory','missing: :: (Number) -> Number;',/not publicly defined/],
    ['Memory','read: :: (Text) -> Text;',/Type check/],
    ['Memory','read: ;',/explicit value and selector signatures only/],
    ['Memory','read: :: (Number) -> Number; read: :: (Number) -> Number;',/Duplicate contract symbol/],
    ['Memory','Hidden :: Number;',/explicit value and selector signatures only/],
    ['Memory','implementation',/cannot contain implementation/],
    ['Missing',contract,/not publicly defined/],
    ['Memory','',/Empty independent contract/]
  ]){
    const result=bridge.verifyContract(src,provider,signature);
    assert.equal(result.ok,false,signature);assert.match(result.message,pattern);
  }
  const invalid=bridge.verifyContract('module Bad; interface identity: ; implementation identity: x = 42;','Bad','identity (T): :: (T) -> T;');
  assert.equal(invalid.ok,false);assert.match(invalid.message,/Type check/);
  assert.match(read('module-explorer.html'),/id="verify-contract"/);
});


test('0.73 Studio selects providers at build time and displays actual dependency identity',()=>{
  const files=JSON.stringify({
    'Providers / Memory':'module Providers / Memory; interface read: ; extra; implementation read: x = x + 2; extra = 99;',
    'Providers / Native':'module Providers / Native; interface read: ; implementation read: x = x * 2;'
  });
  const src='module App; import Services / Storage {read: ;}; result = read: 5;';
  for(const [provider,value] of [['Providers / Memory',7],['Providers / Native',10]]){
    const bindings=JSON.stringify({'Services / Storage':{provider,contract:'read: :: (Number) -> Number;'}});
    const a=bridge.exploreModules(src,null,files,bindings);assert.equal(a.ok,true,a.message);
    const data=JSON.parse(a.output);
    assert.equal(data.dependencies[0].to,provider);
    assert.equal(data.dependencies[0].contract,'Services / Storage');
    assert.equal(data.interfaces.length,2);
    const compiled=bridge.compile(src,'js',null,false,files,true,true,bindings);
    assert.equal(compiled.ok,true,compiled.message);
    const name='__miraModule_v_'+Buffer.from('App / result').toString('hex').toUpperCase();
    assert.equal(runInNewContext(compiled.output+'\n'+name,{}),value);
    assert.equal(bridge.compile(src,'js',null,false,files,false,false,bindings).ok,false);
  }
  assert.match(read('module-explorer.html'),/id="provider-example"/);
  assert.match(read('module-explorer.html'),/id="bindings"/);
});


test('0.74 Studio inherits generic abstract types and traces implements without duplicating signatures',()=>{
  const files=JSON.stringify({
    'Services / Box':'module Services / Box; interface Box (Element Type); Envelope (T) :: {box: Box (T)}; box (T): :: (T) -> Box (T); item (T): :: (Box (T)) -> T;',
    'Providers / Record Box':'module Providers / Record Box; implements Services / Box; implementation Box (U) :: {item: U}; box: x = {item: x}; item: b = b ~ item;'
  });
  // Record provider exercises generic inheritance and the forward opaque type
  // inside a transparent public record without requiring a new list primitive.
  const src='module App; import Services / Box {Box; Envelope; box: ; item: ;}; n (Box (Number)) = box: 7; e (Envelope (Number)) = {box: n}; result = item: (e ~ box);';
  const bindings=JSON.stringify({'Services / Box':{provider:'Providers / Record Box'}});
  const report=bridge.exploreModules(src,null,files,bindings);
  assert.equal(report.ok,true,report.message);
  const data=JSON.parse(report.output);
  assert.ok(data.dependencies.some(x=>x.kind==='implements'&&x.to==='Services / Box'));
  assert.ok(data.dependencies.some(x=>x.contract==='Services / Box'&&x.to==='Providers / Record Box'));
  const types=data.interfaces.find(x=>x.module==='Providers / Record Box').typeIdentities;
  assert.ok(types.some(x=>x.name==='Box'&&x.opaque&&x.arity===1));
  const js=bridge.compile(src,'js',null,false,files,true,true,bindings);assert.equal(js.ok,true,js.message);
  const name='__miraModule_v_'+Buffer.from('App / result').toString('hex').toUpperCase();
  assert.equal(runInNewContext(js.output+'\n'+name,{}),7);
  const bad=bridge.check(src+' leaked = n ~ item;',null,files,bindings);
  assert.equal(bad.ok,false);assert.match(bad.message,/Type check/);
  assert.match(read('module-explorer.html'),/id="contract-module-example"/);
});


test('0.75 Module Explorer checks the same consumer before and after selecting a provider',()=>{
  const contract='module Services / Storage; interface Storage; open: :: (Text) -> Storage; read: key: :: (Storage, Text) -> Text;';
  const source='module App; import Services / Storage {Storage; open: ; read: key: ;}; store (Storage) = open: "db"; result = read: store, key: "x";';
  const noProvider=JSON.stringify({'Services / Storage':contract});
  const checked=bridge.exploreModules(source,null,noProvider);
  assert.equal(checked.ok,true,checked.message);
  const data=JSON.parse(checked.output);
  const info=data.interfaces.find(x=>x.module==='Services / Storage');
  assert.equal(info.abstractContract,true);
  assert.equal(info.typeIdentities[0].identity,'Services / Storage / Storage');
  assert.equal(info.exports.find(x=>x.name==='Services / Storage / open:').signature.abstractContract,true);
  assert.equal(bridge.compile(source,'js',null,false,noProvider,true).ok,false);
  assert.equal(bridge.check(source+' leaked = store ~ name;',null,noProvider).ok,false);
  const files=JSON.stringify({'Services / Storage':contract,'Providers / Memory':'module Providers / Memory; implements Services / Storage; implementation Storage :: {name: Text}; open: name = {name: name}; read: store, key: k = store ~ name;'});
  const selected=JSON.stringify({'Services / Storage':{provider:'Providers / Memory'}});
  const linked=bridge.compile(source,'js',null,false,files,true,true,selected);
  assert.equal(linked.ok,true,linked.message);
  const name='__miraModule_v_'+Buffer.from('App / result').toString('hex').toUpperCase();
  assert.equal(runInNewContext(linked.output+'\n'+name,{}),'db');
  assert.match(read('module-explorer.html'),/id="contract-unbind"/);
});


test('0.76 Studio reports stable generic contract identities across linking and direct selected imports',()=>{
  const contract='module Services / Box; interface Box (T); Envelope (T) :: {box: Box (T)}; box (T): :: (T) -> Box (T); identity (T): :: (Box (T)) -> Box (T);';
  const files=JSON.stringify({
    'Services / Box':contract,
    'Providers / Record Box':'module Providers / Record Box; implements Services / Box; implementation Box (T) :: {item: T}; box: x = {item: x}; identity: b = b;',
    'Providers / List Box':'module Providers / List Box; implements Services / Box; implementation Box (T) :: [T]; box: x = [x]; identity: b = b;'
  });
  const source='module App; import Services / Box {Box; Envelope; box: ; identity: ;}; n (Box (Number)) = box: 7; e (Envelope (Number)) = {box: n}; result = identity: (e ~ box);';
  const report=bindings=>{
    const r=bridge.check(source,null,files,bindings);assert.equal(r.ok,true,r.message);
    return JSON.parse(r.output).filter(x=>x.module==='App').map(x=>({name:x.name,type:x.type,schema:x.schema}));
  };
  const before=report();
  for(const provider of ['Providers / Record Box','Providers / List Box']){
    const bindings=JSON.stringify({'Services / Box':{provider}});
    assert.deepEqual(report(bindings),before);
    const explored=bridge.exploreModules(source,null,files,bindings);assert.equal(explored.ok,true,explored.message);
    const info=JSON.parse(explored.output).interfaces.find(x=>x.module===provider);
    assert.ok(info.typeIdentities.some(x=>x.identity==='Services / Box / Box'&&x.opaque&&x.arity===1));
    assert.ok(info.opaqueTypes.includes('Box'));
    const direct=bridge.check(source.replace('import Services / Box','import '+provider),null,files,bindings);
    assert.equal(direct.ok,true,direct.message);
    assert.equal(JSON.parse(direct.output).find(x=>x.name==='App / n').schema.name,'Services / Box / Box');
    assert.equal(bridge.check(source+' invalid (Box (Text)) = n;',null,files,bindings).ok,false);
    const linked=bridge.compile(source,'js',null,false,files,true,true,bindings);assert.equal(linked.ok,true,linked.message);
    const name='__miraModule_v_'+Buffer.from('App / result').toString('hex').toUpperCase();
    assert.equal(JSON.stringify(runInNewContext(linked.output+'\n'+name,{})),provider.endsWith('Record Box')?'{"item":7}':'[7]');
  }
});


test('0.77 interface fingerprints are stable across unbound and linked contracts',()=>{
  const contract='module Services / Box; interface Box (T); Envelope (T) :: {box: Box (T)}; box (T): :: (T) -> Box (T);';
  const files=JSON.stringify({
    'Services / Box':contract,
    'Providers / Record Box':'module Providers / Record Box; implements Services / Box; implementation Box (T) :: {item: T}; box: x = {item: x};',
    'Providers / List Box':'module Providers / List Box; implements Services / Box; implementation Box (T) :: [T]; box: x = [x];'
  });
  const source='module App; interface result; import Services / Box {Box; Envelope; box: ;}; implementation result (Box (Number)) = box: 7;';
  const snapshot=bindings=>{
    const r=bridge.interfaces(source,null,files,bindings);
    assert.equal(r.ok,true,r.message);return JSON.parse(r.output).interfaces;
  };
  const a=snapshot();
  for(const provider of ['Providers / Record Box','Providers / List Box']){
    const b=snapshot(JSON.stringify({'Services / Box':{provider}}));
    assert.deepEqual(b.map(x=>[x.module,x.fingerprint,x.canonical]),a.map(x=>[x.module,x.fingerprint,x.canonical]));
    assert.equal(b.find(x=>x.module==='Services / Box').resolvedModule,provider);
  }
  assert.equal(bridge.interfaces(source+' bad = result ~ item;',null,files).ok,false);
  assert.match(read('module-explorer.html'),/id="interface-snapshot"/);
  assert.match(read('module-explorer.js'),/MiraStudioCompiler\.interfaces/);
});

test('0.78 impact follows real module dependencies and distinguishes public and private changes',()=>{
  const env={};runInNewContext(read('interface-impact.js'),env);
  const compare=(a,b)=>JSON.parse(JSON.stringify(env.MiraInterfaceImpact.compare(a,b)));
  const src='module App; interface result (Number); import Left {left: ;}; import Right {right: ;}; implementation result = (left: 1) + (right: 2);';
  const snapshot=core=>{
    const modules=JSON.stringify({
      Core:core,
      Left:'module Left; interface left: :: (Number) -> Number; import Core {rate;}; implementation left: x = x + rate;',
      Right:'module Right; interface right: :: (Number) -> Number; import Core {rate;}; implementation right: x = x + rate;'
    });
    const r=bridge.interfaces(src,null,modules);assert.equal(r.ok,true,r.message);return JSON.parse(r.output);
  };
  const first=snapshot('module Core; interface rate (Number); Unused :: {x: Number}; implementation rate = 1; secret = 2;');
  const privateEdit=snapshot('module Core; interface rate (Number); Unused :: {x: Number}; implementation rate = 5; secret = 8;');
  const publicEdit=snapshot('module Core; interface rate (Number); Unused :: {x: Text}; implementation rate = 5; secret = 8;');
  assert.equal(compare(null,first).initial,true);
  assert.deepEqual(compare(first,privateEdit).changed,[]);
  assert.deepEqual(compare(first,privateEdit).affected,[]);
  const impact=compare(first,publicEdit);
  assert.deepEqual(impact.changed,['Core']);
  assert.deepEqual(impact.affected,['App','Left','Right']);
  assert.equal(impact.incomplete,false);
  const removed=JSON.parse(JSON.stringify(publicEdit));
  removed.interfaces=removed.interfaces.filter(m=>m.module!=='Core');
  removed.dependencies=removed.dependencies.filter(d=>d.to!=='Core');
  assert.deepEqual(compare(publicEdit,removed).removed,['Core']);
  assert.deepEqual(compare(publicEdit,removed).affected,['App','Left','Right']);
  const legacy={...first,dependencies:[...first.dependencies,{kind:'file',from:'App',to:'old.mira'}]};
  assert.equal(compare(first,legacy).incomplete,true);
  assert.match(read('module-explorer.html'),/interface-impact\.js/);
});

test('0.78 provider swap changes linking metadata without changing the contract surface',()=>{
  const env={};runInNewContext(read('interface-impact.js'),env);
  const files=JSON.stringify({
    'Services / Storage':'module Services / Storage; interface read: :: (Number) -> Number;',
    'Providers / Memory':'module Providers / Memory; implements Services / Storage; implementation read: x = x + 1;',
    'Providers / Native':'module Providers / Native; implements Services / Storage; implementation read: x = x + 2;'
  });
  const source='module App; interface result; import Services / Storage {read: ;}; implementation result = read: 1;';
  const snapshot=provider=>{
    const binding=provider?JSON.stringify({'Services / Storage':{provider}}):null;
    const r=bridge.interfaces(source,null,files,binding);assert.equal(r.ok,true,r.message);return JSON.parse(r.output);
  };
  const a=snapshot('Providers / Memory'), b=snapshot('Providers / Native');
  const impact=JSON.parse(JSON.stringify(env.MiraInterfaceImpact.compare(a,b)));
  assert.deepEqual(impact.changed,[]);
  assert.deepEqual(impact.providers,['Services / Storage']);
  assert.deepEqual(impact.affected,[]);
  assert.equal(impact.incomplete,false);
});

test('0.79 separates source changes, public interfaces and selected links',()=>{
  const env={};runInNewContext(read('interface-impact.js'),env);
  const compare=(a,b,ac,bc)=>JSON.parse(JSON.stringify(env.MiraInterfaceImpact.compare(a,b,ac,bc)));
  const contract='module Services / Storage; interface read: :: (Number) -> Number;';
  const files={
    'Services / Storage':contract,
    'Providers / Memory':'module Providers / Memory; implements Services / Storage; implementation read: x = x + 1;',
    'Providers / Native':'module Providers / Native; implements Services / Storage; implementation read: x = x + 2;',
    'Unused':'module Unused; unused = 1;'
  };
  const source='module App; interface result; import Services / Storage {read: ;}; implementation result = read: 1;';
  const binding=provider=>JSON.stringify({'Services / Storage':{provider}});
  const snapshot=(src,modules,provider)=>{
    const r=bridge.interfaces(src,null,JSON.stringify(modules),binding(provider));assert.equal(r.ok,true,r.message);
    return JSON.parse(r.output);
  };
  const a=snapshot(source,files,'Providers / Memory');
  assert.deepEqual(a.sourceInputs.reads.map(x=>x.path).sort(),['Providers / Memory','Services / Storage']);
  assert.match(a.sourceInputs.entry,/^[a-f0-9]{64}$/);
  const unused=snapshot(source,{...files,Unused:'module Unused; unused = 2;'},'Providers / Memory');
  assert.deepEqual(compare(a,unused).sources,{entryChanged:false,changed:[],added:[],removed:[]});
  const b=snapshot(source,{...files,'Providers / Memory':files['Providers / Memory'].replace('x + 1','x + 9')},'Providers / Memory');
  assert.deepEqual(compare(a,b).changed,[]);
  assert.deepEqual(compare(a,b).sources.changed,['Providers / Memory']);
  assert.deepEqual(compare(a,b).linking,[]);
  const entry=snapshot(source.replace('read: 1','read: 4'),files,'Providers / Memory');
  assert.equal(compare(a,entry).sources.entryChanged,true);
  assert.deepEqual(compare(a,entry).changed,[]);
  const c=snapshot(source,files,'Providers / Native');
  const delta=compare(a,c,{host:null,bindings:binding('Providers / Memory')},{host:'{}',bindings:binding('Providers / Native')});
  assert.deepEqual(delta.changed,[]);
  assert.deepEqual(delta.linking,['Services / Storage']);
  assert.deepEqual(delta.sources.added,['Providers / Native']);
  assert.deepEqual(delta.sources.removed,['Providers / Memory']);
  assert.equal(delta.hostChanged,true);
  assert.equal(delta.bindingsChanged,true);
  assert.equal(compare(null,a).sources,null);
});

test('0.80 profiling is opt-in, checked-only and keeps diagnostics and locations',()=>{
  const src='result = 2 + 3;';
  const profiled=bridge.compile(src,'js',null,true,null,true,false,null,true);
  const ordinary=bridge.compile(src,'js',null,true,null,true);
  assert.equal(profiled.ok,true,profiled.message);
  assert.equal(profiled.output,ordinary.output);
  assert.deepEqual(profiled.locations,ordinary.locations);
  assert.equal(bridge.compile(src,'js',null,false,null,false,false,null,true).ok,false);
  const bad=bridge.compile('result = 1 + "x";','js',null,false,null,true,false,null,true);
  assert.equal(bad.ok,false);
  assert.equal(bad.profile,undefined);
});

test('0.81 scoped host names are visible only in declared modules, including selector sections and values',()=>{
  const host=JSON.stringify({values:['native rate'],selectors:['native multiply:by:'],types:{
    'native rate':'Number','native multiply:by:':{parameters:['Number','Number'],result:'Number'}},
    scopes:{'native rate':['Adapters / Math'],'native multiply:by:':['Adapters / Math']}});
  const modules=JSON.stringify({'Adapters / Math':'module Adapters / Math; interface scale: :: (Number) -> Number; implementation scale: x = x >> (native multiply: _, by: native rate);'});
  const src='module App; interface result; import Adapters / Math {scale: ;}; implementation result = scale: 7;';
  const checked=bridge.check(src,host,modules);assert.equal(checked.ok,true,checked.message);
  const out=bridge.compile(src,'js',host,false,modules,true,true);assert.equal(out.ok,true,out.message);
  const name='__miraModule_v_'+Buffer.from('App / result').toString('hex').toUpperCase();
  assert.equal(runInNewContext(out.output+'\n'+name,{__miraHost:{'native rate':3,'native multiply:by:':(x,y)=>x*y}}),21);
  for(const bad of [src+' leak = native rate;',src+' leak = native multiply: 2, by: 3;',src+' leak = (native multiply: _, by: 3);']){
    assert.equal(bridge.check(bad,host,modules).ok,false);
    assert.equal(bridge.compile(bad,'js',host,false,modules).ok,false);
    assert.equal(bridge.compile(bad,'php',host,false,modules).ok,false);
  }
  const global=JSON.stringify({values:['native rate'],types:{'native rate':'Number'}});
  assert.equal(bridge.check('result = native rate;',global).ok,true);
});

test('0.82 Host Module Lab compiles and executes both providers with real JS and PHP hosts',()=>{
  const env={};runInNewContext(read('host-module-fixtures.js'),env);
  const lab=env.MiraHostModuleLab;
  for(const id of ['magnitude','maximum']){
    const fixture=lab.fixture(id),snapshots=[];
    for(const mode of ['unbound','native','pure']){
      const project=lab.project(fixture,mode);
      const report=lab.inspect(bridge,project);assert.equal(report.ok,true,report.message);
      const contract=report.report.interfaces.find(m=>m.module===lab.service);
      assert.ok(contract);snapshots.push(contract.canonical);
      for(const target of ['js','php']){
        const out=lab.compile(bridge,project,target);
        if(mode==='unbound'){assert.equal(out.ok,false);continue;}
        assert.equal(out.ok,true,out.message);
        assert.equal(out.output.includes(fixture.capability),mode==='native');
        if(target==='js'){
          let response;
          const worker={self:{postMessage(v){response=v;}}};
          runInNewContext(read('host-module-worker.js'),worker);
          worker.self.onmessage({data:{code:out.output}});
          assert.equal(response.ok,true,response.message);assert.equal(Number(response.output),fixture.expected);
        }else{
          const host='$GLOBALS["__miraHost"]=["native magnitude"=>abs(...),"native maximum:and:"=>max(...)];';
          const php=out.output.replace(/^<\?php/,'').replace('declare(strict_types=1);','declare(strict_types=1);'+host)+'\necho $'+lab.resultName+';';
          const executed=spawnSync('php',['-r',php],{encoding:'utf8'});
          assert.equal(executed.status,0,executed.stderr);assert.equal(Number(executed.stdout),fixture.expected);
        }
      }
    }
    assert.equal(snapshots[0],snapshots[1]);assert.equal(snapshots[1],snapshots[2]);
    const invalid=lab.project({...fixture,source:fixture.source+'\nleak = '+(id==='magnitude'?'native magnitude 2':'native maximum: 1, and: 2')+';'},'native');
    assert.equal(lab.inspect(bridge,invalid).ok,false);
  }
});
test('0.82 Host Module Lab assets, offline navigation and controls are connected',()=>{
  for(const asset of ['host-module-lab.html','host-module-fixtures.js','host-module-lab.js','host-module-worker.js']){
    assert.ok(existsSync(resolve(site,asset)));assert.ok(read('sw.js').includes('./'+asset));
    if(asset.endsWith('.js'))new Function(read(asset));
  }
  assert.match(read('sw.js'),/endsWith\('\/host-module-lab.html'\)/);
  assert.match(read('index.html'),/href="\.\/host-module-lab.html"/);
  assert.match(read('module-explorer.html'),/href="\.\/host-module-lab.html"/);
  const html=read('host-module-lab.html'),controller=read('host-module-lab.js');
  for(const id of ['example','provider','source','contract','native','pure','host','reset','check','compile-js','compile-php','run','compare']){
    assert.ok(html.includes('id="'+id+'"'));assert.ok(controller.includes("'"+id+"'"));
  }
  // Exercise controller events against the real compiler, without a browser DOM.
  const nodes=new Map();
  const node=id=>{if(!nodes.has(id))nodes.set(id,{value:id==='example'?'magnitude':id==='provider'?'native':'',textContent:'',className:'',listeners:{},addEventListener(event,fn){this.listeners[event]=fn;}});return nodes.get(id);};
  const ctx={document:{getElementById:node},MiraStudioCompiler:bridge,TextEncoder};
  runInNewContext(read('host-module-fixtures.js'),ctx);
  runInNewContext(controller,ctx);
  assert.match(node('status').textContent,/Type check riuscito/);
  node('compare').listeners.click();assert.match(node('output').textContent,/identica/);
  node('provider').value='unbound';node('provider').listeners.change();
  assert.match(node('status').textContent,/Type check riuscito/);
  node('compile-php').listeners.click();assert.match(node('status').textContent,/non riuscita/);
  node('provider').value='pure';node('provider').listeners.change();
  node('compile-js').listeners.click();assert.match(node('status').textContent,/riuscita/);
  node('example').value='maximum';node('example').listeners.change();
  assert.match(node('status').textContent,/Type check riuscito/);
});

test('0.83 Text library compiles in Studio and runs with the actual JS/PHP adapters',()=>{
  const env={};runInNewContext(read('text-module-data.js'),env);const data=env.MiraTextModuleData;
  assert.equal(data.source,readFileSync(resolve(root,'lib/text/App.mira'),'utf8'));
  const expected={points:7,contains:true,starts:true,ends:true};
  const name='__miraModule_v_417070202F20726573756C74';
  const adapter=resolve(root,'lib/text/text-host.php');
  for(const target of ['js','php']){
    const out=bridge.compile(data.source,target,data.host,false,data.modules,true,true,data.bindings);
    assert.equal(out.ok,true,out.message);
    if(target==='js'){
      let response;
      const ctx={self:{postMessage(v){response=v;}}};
      ctx.importScripts=()=>runInNewContext(read('text-host.js'),ctx);
      runInNewContext(read('host-module-worker.js'),ctx);
      ctx.self.onmessage({data:{code:out.output,service:'text'}});
      assert.equal(response.ok,true,response.message);assert.deepEqual(JSON.parse(response.output),expected);
    }else{
      const code=out.output.replace(/^<\?php/,'').replace('declare(strict_types=1);','declare(strict_types=1);$GLOBALS["__miraHost"]=require $argv[1];')+'\necho json_encode($'+name+');';
      const run=spawnSync('php',['-r',code,adapter],{encoding:'utf8'});
      assert.equal(run.status,0,run.stderr);assert.deepEqual(JSON.parse(run.stdout),expected);
    }
  }
  for(const bad of [data.source+'\nleak = native code points "abc";',data.source.replace('code points: sample','code points: 42')]){
    assert.equal(bridge.check(bad,data.host,data.modules,data.bindings).ok,false);
  }
  for(const asset of ['text-module-data.js','text-module-lab.js','text-host.js']){
    assert.ok(read('sw.js').includes('./'+asset));new Function(read(asset));
  }
  const nodes=new Map();const node=id=>{if(!nodes.has(id))nodes.set(id,{value:'',textContent:'',className:'',listeners:{},addEventListener(event,fn){this.listeners[event]=fn;}});return nodes.get(id);};
  const ctx={document:{getElementById:node},MiraStudioCompiler:bridge,TextEncoder};
  runInNewContext(read('text-module-data.js'),ctx);runInNewContext(read('text-module-lab.js'),ctx);
  assert.match(node('text-status').textContent,/Type check riuscito/);
  node('text-php').listeners.click();assert.match(node('text-status').textContent,/riuscita/);
});
test('0.83 Text adapters agree on Unicode scalar values, empty needles and exact matching',()=>{
  const ctx={};runInNewContext(read('text-host.js'),ctx);const h=ctx.MiraTextHost;
  const cases=['','abc','è','🎸','é','👨‍👩‍👧‍👦','a\n\u0000','你好'];
  const queries=['','a','è','🎸','é','é','👩','\u0000','好'];
  const matrix=cases.map(s=>[h['native code points'](s),...queries.map(q=>[h['native contains:in:'](q,s),h['native starts with:in:'](q,s),h['native ends with:in:'](q,s)])]);
  assert.deepEqual(matrix.map(x=>x[0]),[0,3,1,1,2,7,3,2]);
  assert.equal(h['native contains:in:']('é','é'),false);
  for(const bad of ['\uD800','\uDC00',42,null])assert.throws(()=>h['native code points'](bad),/valid Unicode Text/);
  assert.throws(()=>h['native contains:in:']('\uD800','a'),/valid Unicode Text/);
  const code='$h=require $argv[1];[$cases,$queries]=json_decode($argv[2],true,512,JSON_THROW_ON_ERROR);$out=[];foreach($cases as $s){$row=[$h["native code points"]($s)];foreach($queries as $q)$row[]=[$h["native contains:in:"]($q,$s),$h["native starts with:in:"]($q,$s),$h["native ends with:in:"]($q,$s)];$out[]=$row;}echo json_encode($out,JSON_THROW_ON_ERROR);';
  const adapter=resolve(root,'lib/text/text-host.php');
  const run=spawnSync('php',['-r',code,adapter,JSON.stringify([cases,queries])],{encoding:'utf8'});
  assert.equal(run.status,0,run.stderr);assert.deepEqual(JSON.parse(run.stdout),matrix);
  const invalid=spawnSync('php',['-r','$h=require $argv[1];try{$h["native code points"](hex2bin("eda080"));exit(1);}catch(InvalidArgumentException $e){echo $e->getMessage();}',adapter],{encoding:'utf8'});
  assert.equal(invalid.status,0,invalid.stderr);assert.match(invalid.stdout,/valid Unicode Text/);
});

test('0.84 generated JSON decoder uses the real contract and validates JS/PHP inputs',async()=>{
  const ctx={TextEncoder};runInNewContext(read('json-module-data.js'),ctx);
  const d=ctx.MiraJsonModuleData;
  const {generateJsonDecoder}=await import('../scripts/json-contract.mjs');
  const report=bridge.interfaces(d.source,null,d.modules);
  assert.equal(report.ok,true,report.message);
  const config=JSON.parse(readFileSync(resolve(root,'lib/json/decoder.json'),'utf8'));
  const generated=generateJsonDecoder(JSON.parse(report.output),config);
  assert.deepEqual(JSON.parse(d.host),generated.host);
  assert.deepEqual(JSON.parse(JSON.stringify(d.decoder)),generated.decoder);
  const changed=bridge.interfaces(d.source,null,d.modules.replace('hours: Number','hours: Text'));
  // App uses hours in arithmetic: the real checker must reject this change.
  assert.equal(changed.ok,false);
  const valid={name:'Ada',hours:2,paid:false,tags:['chitarra']};
  const cases=[JSON.stringify(valid),JSON.stringify({...valid,hours:'2'}),JSON.stringify({...valid,extra:true}),JSON.stringify({...valid,tags:[1]}),JSON.stringify({...valid,tags:{}}),JSON.stringify({...valid,tags:[]}),JSON.stringify({...valid,hours:9007199254740992}),JSON.stringify({...valid,name:'\uD800'}),'not json','null','[]','{}',' '.repeat(16385)];
  runInNewContext(read('typed-data.js'),ctx);runInNewContext(read('json-host.js'),ctx);
  const decode=ctx.MiraJsonDecoder.host(d.decoder)[d.decoder.capability];
  const js=cases.map(raw=>{try{return {ok:true,value:decode(raw)}}catch(e){return {ok:false,error:e.message}}});
  assert.deepEqual(js.map(x=>x.ok),[true,false,false,false,false,true,false,false,false,false,false,false,false]);
  const adapter=resolve(root,'lib/json/json-host.php');
  const code='require $argv[1];$binding=json_decode($argv[2],true,512,JSON_THROW_ON_ERROR);$decode=\\Mira\\Json\\host($binding)[$binding["capability"]];$out=[];foreach(json_decode($argv[3],true,512,JSON_THROW_ON_ERROR) as $raw){try{$out[]=["ok"=>true,"value"=>$decode($raw)];}catch(InvalidArgumentException $e){$out[]=["ok"=>false,"error"=>$e->getMessage()];}}echo json_encode($out,JSON_THROW_ON_ERROR);';
  const php=spawnSync('php',['-r',code,adapter,JSON.stringify(d.decoder),JSON.stringify(cases)],{encoding:'utf8'});
  assert.equal(php.status,0,php.stderr);assert.deepEqual(JSON.parse(php.stdout),JSON.parse(JSON.stringify(js)));
  for(const target of ['js','php']){
    const out=bridge.compile(d.source,target,d.host,false,d.modules,true,true,d.bindings);assert.equal(out.ok,true,out.message);
    const name='__miraModule_v_417070202F20726573756C74';
    const expected={name:'Ada',total:60,paid:false,tags:['chitarra']};
    if(target==='js'){
      let response;
      const worker={TextEncoder,self:{postMessage(v){response=v;}}};
      worker.importScripts=(...files)=>files.forEach(file=>runInNewContext(read(file.replace('./','')),worker));
      runInNewContext(read('host-module-worker.js'),worker);worker.self.onmessage({data:{code:out.output,service:'json'}});
      assert.equal(response.ok,true,response.message);assert.deepEqual(JSON.parse(response.output),expected);
    }else{
      const program=out.output.replace(/^<\?php/,'').replace('declare(strict_types=1);','declare(strict_types=1);require $argv[1];$GLOBALS["__miraHost"]=\\Mira\\Json\\host(json_decode($argv[2],true));')+'\necho json_encode($'+name+');';
      const run=spawnSync('php',['-r',program,adapter,JSON.stringify(d.decoder)],{encoding:'utf8'});
      assert.equal(run.status,0,run.stderr);assert.deepEqual(JSON.parse(run.stdout),expected);
    }
  }
  const bad=d.source+'\nleak = native decode lesson "x";';assert.equal(bridge.check(bad,d.host,d.modules,d.bindings).ok,false);
  for(const asset of ['json-module-data.js','json-host.js','typed-data.js'])assert.ok(read('sw.js').includes('./'+asset));
});

test('0.85 fallible JSON returns typed Result and handles invalid inputs on both targets',()=>{
  const ctx={TextEncoder};runInNewContext(read('json-module-data.js'),ctx);const d=ctx.MiraJsonModuleData;
  const checked=bridge.check(d.fallibleSource,d.host,d.modules,d.bindings);
  assert.equal(checked.ok,true,checked.message);
  const rows=JSON.parse(checked.output),decode=rows.find(x=>x.name.endsWith(' / try decode lesson:'));
  assert.equal(decode.schema.result.kind,'Sum');
  assert.equal(decode.schema.result.name,'Data / Outcome / Result');
  assert.equal(decode.schema.result.alternatives.find(x=>x.tag==='Err').payload.kind,'Text');
  const expected=[{accepted:true,total:60,error:''},{accepted:false,total:0,error:'invalid_json_data'},{accepted:false,total:0,error:'invalid_json_data'}];
  for(const target of ['js','php']){
    const out=bridge.compile(d.fallibleSource,target,d.host,false,d.modules,true,true,d.bindings);
    assert.equal(out.ok,true,out.message);
    if(target==='js'){
      let response;
      const worker={TextEncoder,self:{postMessage(v){response=v;}}};
      worker.importScripts=(...files)=>files.forEach(file=>runInNewContext(read(file.replace('./','')),worker));
      runInNewContext(read('host-module-worker.js'),worker);worker.self.onmessage({data:{code:out.output,service:'json'}});
      assert.equal(response.ok,true,response.message);assert.deepEqual(JSON.parse(response.output),expected);
    }else{
      const code=out.output.replace(/^<\?php/,'').replace('declare(strict_types=1);','declare(strict_types=1);require $argv[1];$GLOBALS["__miraHost"]=\\Mira\\Json\\host(json_decode($argv[2],true));')+'\necho json_encode($__miraModule_v_417070202F20726573756C74);';
      const run=spawnSync('php',['-r',code,resolve(root,'lib/json/json-host.php'),JSON.stringify(d.decoder)],{encoding:'utf8'});
      assert.equal(run.status,0,run.stderr);assert.deepEqual(JSON.parse(run.stdout),expected);
    }
  }
  const noErr=d.fallibleSource.replace(',\n    err: {message | {accepted: false, total: 0, error: message}}','');
  assert.equal(bridge.check(noErr,d.host,d.modules,d.bindings).ok,false);
  const nodes=new Map();const node=id=>{if(!nodes.has(id))nodes.set(id,{value:'',textContent:'',className:'',listeners:{},addEventListener(event,fn){this.listeners[event]=fn;}});return nodes.get(id);};
  const ui={document:{getElementById:node},MiraStudioCompiler:bridge,TextEncoder};
  runInNewContext(read('text-module-data.js'),ui);runInNewContext(read('json-module-data.js'),ui);runInNewContext(read('text-module-lab.js'),ui);
  node('json-fallible').listeners.click();assert.equal(node('json-source').value,d.fallibleSource);
  assert.match(node('json-status').textContent,/Type check riuscito/);
});

test('0.86 Date opaque service runs on both targets and prevents forged dates',()=>{
  const ctx={};runInNewContext(read('date-module-data.js'),ctx);const d=ctx.MiraDateModuleData;
  const report=bridge.check(d.source,d.host,d.modules,d.bindings);assert.equal(report.ok,true,report.message);
  const expected={start:'2028-02-28',finish:'2028-03-01',elapsed:2,weekday:3,leap:true,invalid:false};
  for(const target of ['js','php']){
    const out=bridge.compile(d.source,target,d.host,false,d.modules,true,true,d.bindings);
    assert.equal(out.ok,true,out.message);
    if(target==='js'){
      let response;const worker={self:{postMessage(v){response=v;}}};
      worker.importScripts=(...files)=>files.forEach(file=>runInNewContext(read(file.replace('./','')),worker));
      runInNewContext(read('host-module-worker.js'),worker);worker.self.onmessage({data:{code:out.output,service:'date'}});
      assert.equal(response.ok,true,response.message);assert.deepEqual(JSON.parse(response.output),expected);
    }else{
      const code=out.output.replace(/^<\?php/,'').replace('declare(strict_types=1);','declare(strict_types=1);$GLOBALS["__miraHost"]=require $argv[1];')+'\necho json_encode($__miraModule_v_417070202F20726573756C74);';
      const run=spawnSync('php',['-r',code,resolve(root,'lib/date/date-host.php')],{encoding:'utf8'});
      assert.equal(run.status,0,run.stderr);assert.deepEqual(JSON.parse(run.stdout),expected);
    }
  }
  for(const bad of ['fake (Date) = {iso: "2027-02-29"};','fake = iso of: "2027-02-29";','fake = start ~ iso;','fake = native checked date "2027-02-29";']){
    assert.equal(bridge.check(d.source+'\n'+bad,d.host,d.modules,d.bindings).ok,false,bad);
  }
  for(const asset of ['date-module-data.js','date-host.js'])assert.ok(read('sw.js').includes('./'+asset));
  const nodes=new Map();const node=id=>{if(!nodes.has(id))nodes.set(id,{value:'',textContent:'',className:'',listeners:{},addEventListener(event,fn){this.listeners[event]=fn;}});return nodes.get(id);};
  const ui={document:{getElementById:node},MiraStudioCompiler:bridge,TextEncoder};
  for(const asset of ['text-module-data.js','json-module-data.js','date-module-data.js','text-module-lab.js'])runInNewContext(read(asset),ui);
  assert.match(node('date-status').textContent,/Type check riuscito/);
  node('date-php').listeners.click();assert.match(node('date-status').textContent,/riuscita/);
});
test('0.86 native Date adapters agree independent of local timezone',()=>{
  const ctx={};runInNewContext(read('date-host.js'),ctx);const h=ctx.MiraDateHost;
  const dates=['0001-01-01','0099-12-31','1582-10-10','1900-02-29','2000-02-29','2027-02-29','2028-02-29','9999-12-31','0000-01-01','2026-11-31','2026-1-01','2026-01-01\n','2026-01-01T00:00:00Z',''];
  const additions=[[1,'0099-12-31'],[2,'2028-02-28'],[-1,'2028-03-01'],[0,'0001-01-01'],[-1,'0001-01-01'],[1,'9999-12-31'],[1.5,'2026-01-01'],[3652058,'0001-01-01'],[3652059,'0001-01-01'],[-3652058,'9999-12-31'],[1,'1900-02-29']];
  const pairs=[['0001-01-01','9999-12-31'],['2028-03-01','2028-02-28'],['2026-03-29','2026-03-30'],['2026-10-25','2026-10-26']];
  const run=(name,...args)=>{try{return {ok:true,value:h[name](...args)}}catch(e){return {ok:false,error:e.message}}};
  const requests=[...dates.flatMap(d=>[['native valid date',d],['native weekday',d]]),...additions.map(a=>['native add days:to:',...a]),...pairs.map(a=>['native days between:and:',...a])];
  const js=requests.map(([name,...args])=>run(name,...args));
  assert.equal(run('native weekday','0001-01-01').value,1);
  assert.equal(run('native add days:to:',3652058,'0001-01-01').value,'9999-12-31');
  assert.equal(run('native days between:and:','2028-03-01','2028-02-28').value,-2);
  assert.equal(run('native valid date','1900-02-29').value,false);
  assert.equal(run('native valid date','2000-02-29').value,true);
  const code='date_default_timezone_set("America/New_York");$h=require $argv[1];$out=[];foreach(json_decode($argv[2],true,512,JSON_THROW_ON_ERROR) as $req){$name=array_shift($req);try{$out[]=["ok"=>true,"value"=>$h[$name](...$req)];}catch(InvalidArgumentException $e){$out[]=["ok"=>false,"error"=>$e->getMessage()];}}echo json_encode($out,JSON_THROW_ON_ERROR);';
  const php=spawnSync('php',['-r',code,resolve(root,'lib/date/date-host.php'),JSON.stringify(requests)],{encoding:'utf8'});
  assert.equal(php.status,0,php.stderr);assert.deepEqual(JSON.parse(php.stdout),js);
});

test('0.87 Storage static providers and compiled browser program persist across instances',()=>{
  const ctx={TextEncoder};runInNewContext(read('storage-host.js'),ctx);
  const local=path=>readFileSync(resolve(root,'lib/storage',path),'utf8');
  const d={source:local('App.mira'),modules:JSON.stringify({'Services / Storage':local('Services/Storage.mira'),'Providers / Storage Browser':local('Providers/Storage Browser.mira'),'Providers / Storage Files':local('Providers/Storage Files.mira')}),host:local('host.json'),browser:local('bindings-browser.json'),files:local('bindings-files.json')};
  const compiled=bridge.compile(d.source,'js',d.host,false,d.modules,true,true,d.browser);
  assert.equal(compiled.ok,true,compiled.message);
  ctx.MiraStorageProgram=new Function('__miraHost',compiled.output+'\nreturn __miraModule_v_417070202F20726573756C74;');
  const map=new Map(),storage={getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)};
  const a=ctx.MiraStorageProgram(ctx.MiraStorageHost.browser(storage,'test'));
  assert.deepEqual(Array.from(a.read('note')),[]);
  assert.equal(a.save('', 'note'),true);assert.deepEqual(Array.from(a.read('note')),['']);
  assert.equal(a.save('Caffè 🎸','note'),true);
  const b=ctx.MiraStorageProgram(ctx.MiraStorageHost.browser(storage,'test'));
  assert.deepEqual(Array.from(b.read('note')),['Caffè 🎸']);
  const other=ctx.MiraStorageProgram(ctx.MiraStorageHost.browser(storage,'other'));
  assert.deepEqual(Array.from(other.read('note')),[]);
  assert.equal(b.remove('note'),true);assert.equal(b.remove('note'),true);assert.deepEqual(Array.from(a.read('note')),[]);
  for(const key of ['../x','A','a/b','a\n',''])assert.throws(()=>a.read(key),/invalid_key/);
  assert.throws(()=>a.save('🎸'.repeat(16385),'note'),/value_too_large/);
  assert.throws(()=>a.save('\uD800','note'),/invalid_text/);
  const broken=ctx.MiraStorageProgram(ctx.MiraStorageHost.browser({setItem(){throw Error('quota');}},'test'));
  assert.throws(()=>broken.save('x','note'),/storage_failure/);
  for(const [target,binding,expected,absent] of [['js',d.browser,'browser read text','files read text'],['php',d.files,'files read text','browser read text']]){
    const out=bridge.compile(d.source,target,d.host,false,d.modules,true,true,binding);assert.equal(out.ok,true,out.message);
    assert.ok(out.output.includes(expected));assert.ok(!out.output.includes(absent));
  }
  const reportA=bridge.interfaces(d.source,d.host,d.modules,d.browser),reportB=bridge.interfaces(d.source,d.host,d.modules,d.files);
  assert.ok(reportA.ok,reportA.message);assert.ok(reportB.ok,reportB.message);
  const surface=r=>JSON.parse(r.output).interfaces.find(m=>m.module==='Services / Storage').fingerprint;
  assert.equal(surface(reportA),surface(reportB));
  assert.equal(bridge.check(d.source+'\nleak = browser read text "note";',d.host,d.modules,d.browser).ok,false);
});

test('Soil Storage Lab uses checked Safe providers and preserves old browser data',()=>{
  const ctx={TextEncoder};for(const asset of ['text-host.js','storage-host.js','soil-storage-host.js','storage-module-data.js','storage-module-program.js'])runInNewContext(read(asset),ctx);
  const d=ctx.MiraStorageModuleData,plain=x=>JSON.parse(JSON.stringify(x));
  const map=new Map(),storage={getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)};
  const legacy=ctx.MiraStorageHost.browser(storage,'studio-lab-v1');
  legacy['browser save text:for:']('legacy 🎸','note');
  const p=ctx.MiraStorageProgram({...ctx.MiraTextHost,...ctx.MiraSoilStorageHost.browser(storage,'studio-lab-v1')});
  const ok=value=>({tag:'Ok',value}),some=value=>({tag:'Some',value}),none={tag:'None'};
  assert.deepEqual(plain(p.read('note')),ok(some('legacy 🎸')));
  assert.deepEqual(plain(p.save('','note')),ok(true));assert.deepEqual(plain(p.read('note')),ok(some('')));
  assert.deepEqual(Array.from(legacy['browser read text']('note')),['']);
  assert.deepEqual(plain(p.remove('note')),ok(true));assert.deepEqual(plain(p.read('note')),ok(none));
  assert.equal(p.errorCode(p.read('../x').value),'invalid_key');
  assert.equal(p.errorCode(p.save('\uD800','note').value),'invalid_text');
  assert.equal(p.errorCode(p.save('x'.repeat(65537),'note').value),'value_too_large');
  for(const [target,binding,expected,absent] of [['js',d.jsBindings,'soil raw read','soil files read'],['php',d.phpBindings,'soil files read','soil raw read']]){
    const out=bridge.compile(d.source,target,d.host,false,d.modules,true,true,binding);assert.equal(out.ok,true,out.message);
    assert.equal(out.output,d[target]);assert.ok(out.output.includes(expected));assert.ok(!out.output.includes(absent));
  }
  for(const asset of ['text-host.js','soil-storage-host.js','storage-module-data.js','storage-module-program.js','storage-module-lab.js'])assert.ok(read('sw.js').includes('./'+asset));
  const html=read('host-module-lab.html');assert.match(html,/src="(?:\.\/)?soil-storage-host\.js"/);assert.match(html,/src="(?:\.\/)?text-host\.js"/);
  assert.doesNotMatch(html,/src="(?:\.\/)?storage-host\.js"/);
  const nodes=new Map();const node=id=>{if(!nodes.has(id))nodes.set(id,{value:'',textContent:'',className:'',listeners:{},addEventListener(event,fn){this.listeners[event]=fn;}});return nodes.get(id);};
  ctx.document={getElementById:node};ctx.window={localStorage:storage};
  runInNewContext(read('storage-module-lab.js'),ctx);
  node('storage-key').value='note';node('storage-value').value='prova';node('storage-save').listeners.click();
  node('storage-value').value='';node('storage-read').listeners.click();
  assert.equal(node('storage-value').value,'prova');
  node('storage-key').value='../x';node('storage-read').listeners.click();
  assert.match(node('storage-status').textContent,/invalid_key/);assert.equal(node('storage-value').value,'prova');
  node('storage-key').value='note';const save=storage.setItem;storage.setItem=()=>{throw Error('quota');};
  node('storage-value').value='draft';node('storage-save').listeners.click();
  assert.match(node('storage-status').textContent,/storage_failure/);assert.equal(node('storage-value').value,'draft');
  storage.setItem=save;node('storage-remove').listeners.click();node('storage-read').listeners.click();
  assert.match(node('storage-status').textContent,/assente/);
});

test('0.88 HTTP lab builds checked pure Mira program and uses real adapter with injected fetch',async()=>{
  const requests=[];
  const ctx={URL,AbortController,TextDecoder,setTimeout,clearTimeout,fetch:async(url,options)=>{requests.push({url,options});return new Response('Caffè 🎸',{status:200});}};
  for(const asset of ['http-host.js','http-module-data.js','http-module-program.js'])runInNewContext(read(asset),ctx);
  const d=ctx.MiraHttpModuleData,p=ctx.MiraHttpProgram();
  assert.deepEqual(JSON.parse(JSON.stringify(p.request(7))),{service:'http text',id:7,reply:'http loaded',payload:true});
  assert.equal(p.successful({status:200,body:'x'}),true);assert.equal(p.successful({status:503,body:'x'}),false);
  for(const target of ['js','php']){const out=bridge.compile(d.source,target,null,false,d.modules,true,true);assert.equal(out.ok,true,out.message);}
  const nodes=new Map();const node=id=>{if(!nodes.has(id))nodes.set(id,{textContent:'',listeners:{},addEventListener(event,fn){this.listeners[event]=fn;}});return nodes.get(id);};
  ctx.document={getElementById:node};ctx.window={location:{href:'https://example.test/studio/host-module-lab.html'},addEventListener(){}};
  runInNewContext(read('http-module-lab.js'),ctx);
  await node('http-load').listeners.click();
  assert.equal(requests[0].url,'https://example.test/studio/http-example.txt');
  assert.equal(requests[0].options.credentials,'omit');assert.equal(node('http-output').textContent,'Caffè 🎸');
  assert.match(node('http-status').textContent,/HTTP 200/);
  for(const asset of ['http-host.js','http-module-data.js','http-module-program.js','http-module-lab.js','http-example.txt'])assert.ok(read('sw.js').includes('./'+asset));
});

test('0.89 integrated lesson import composes checked modules and preserves the valid saved lesson',async()=>{
  const {mkdtempSync,rmSync}=await import('node:fs');
  const {tmpdir}=await import('node:os');
  const ctx={TextEncoder,TextDecoder,URL,AbortController,setTimeout,clearTimeout,Intl};
  for(const asset of ['typed-data.js','text-host.js','date-host.js','storage-host.js','soil-storage-host.js','json-host.js','http-host.js','lesson-import-data.js','lesson-import-program.js'])runInNewContext(read(asset),ctx);
  const d=ctx.MiraLessonImportData,raw=read('lesson-import-sample.json');
  const map=new Map(),storage={getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)};
  const h={...ctx.MiraTextHost,...ctx.MiraDateHost,...ctx.MiraJsonDecoder.host(d.decoder),...ctx.MiraSoilStorageHost.browser(storage,'test')};
  const p=ctx.MiraLessonImportProgram(h),plain=v=>JSON.parse(JSON.stringify(v));
  const expected={accepted:true,student:'Ada',day:'2026-11-27',hours:1.5,weekday:5,paid:false,total:45,error:''};
  assert.deepEqual(plain(p.inspect(raw)),expected);
  assert.deepEqual(plain(p.accept({status:200,body:raw})),expected);
  assert.equal(p.accept({status:404,body:raw}).error,'http_status');
  for(const code of ['http_transport','http_timeout','http_cancelled','http_redirect','http_too_large','http_invalid_text','invalid_http_payload']){
    const rejected=p.rejectHttp(code);assert.equal(rejected.accepted,false);assert.equal(rejected.error,code);
  }
  assert.equal(p.rejectHttp('unexpected private detail').error,'http_unknown');
  // A value persisted by the old provider must restore without migration.
  const legacy=ctx.MiraStorageHost.browser(storage,'test');
  legacy['browser save text:for:'](raw,'lesson');
  assert.deepEqual(plain(p.restore()),{tag:'Ok',value:{tag:'Some',value:raw}});
  assert.deepEqual(plain(p.save(raw)),expected);
  assert.deepEqual(plain(legacy['browser read text']('lesson')),[raw]);
  const cases=[['bad','invalid_json_data'],[raw.replace('2026-11-27','2026-02-29'),'invalid_date'],[raw.replace('1.5','0'),'invalid_hours'],[raw.replace('Ada',''),'invalid_name']];
  for(const [bad,error] of cases){assert.equal(p.save(bad).error,error);assert.deepEqual(plain(p.restore()),{tag:'Ok',value:{tag:'Some',value:raw}});}
  assert.deepEqual(plain(p.request(3)),{service:'http text',id:3,reply:'http loaded',payload:true});
  const dir=mkdtempSync(resolve(tmpdir(),'mira-import-'));
  try{
    const code=d.php.replace(/^<\?php/,'').replace('declare(strict_types=1);','declare(strict_types=1);require $argv[1];require $argv[2];$GLOBALS["__miraHost"]=array_merge(require $argv[3],require $argv[4],\\Mira\\Json\\host(json_decode($argv[5],true)),\\Mira\\Storage\\soilFiles($argv[6]));')+'\n$p=$__miraModule_v_417070202F20726573756C74;$raw=$argv[7];echo json_encode([$p["inspect"]($raw),$p["save"]($raw),$p["save"]("bad"),$p["restore"](), $p["accept"](["status"=>404,"body"=>$raw]),$p["rejectHttp"]("http_timeout"),$p["rejectHttp"]("unexpected private detail")],JSON_THROW_ON_ERROR);';
    const args=['-r',code,resolve(root,'lib/json/json-host.php'),resolve(root,'lib/storage/storage-host.php'),resolve(root,'lib/text/text-host.php'),resolve(root,'lib/date/date-host.php'),JSON.stringify(d.decoder),dir,raw];
    const php=spawnSync('php',args,{encoding:'utf8'});
    assert.equal(php.status,0,php.stderr);
    const actual=JSON.parse(php.stdout);
    assert.deepEqual(actual,[expected,expected,plain(p.inspect('bad')),{tag:'Ok',value:{tag:'Some',value:raw}},plain(p.accept({status:404,body:raw})),plain(p.rejectHttp('http_timeout')),plain(p.rejectHttp('unexpected private detail'))]);
  }finally{rmSync(dir,{recursive:true,force:true});}
  assert.deepEqual(plain(p.remove()),{tag:'Ok',value:true});assert.deepEqual(plain(p.restore()),{tag:'Ok',value:{tag:'None'}});
  assert.ok(d.js.includes('soil raw save:for:'));assert.ok(!d.js.includes('soil files save:for:'));
  assert.ok(d.php.includes('soil files save:for:'));assert.ok(!d.php.includes('soil raw save:for:'));
  const nodes=new Map();const node=id=>{if(!nodes.has(id))nodes.set(id,{value:'',textContent:'',hidden:false,disabled:false,listeners:{},addEventListener(event,fn){this.listeners[event]=fn;}});return nodes.get(id);};
  ctx.document={getElementById:node};ctx.window={localStorage:storage,location:{href:'https://example.test/studio/lesson-import.html'},confirm:()=>true,addEventListener(){}};
  let response={body:raw,status:200};
  let rejectFetch=false;
  ctx.fetch=async()=>{if(rejectFetch)throw Error('private network detail');return new Response(response.body,{status:response.status});};
  runInNewContext(read('lesson-import.js'),ctx);
  await node('load').listeners.click();assert.equal(node('student').textContent,'Ada');assert.equal(node('save').disabled,false);
  const setItem=storage.setItem;
  storage.setItem=()=>{throw Error('quota');};
  node('save').listeners.click();assert.match(node('status').textContent,/storage_failure/);
  assert.equal(node('save').disabled,false);assert.equal(node('summary').hidden,false);
  storage.setItem=setItem;
  node('save').listeners.click();assert.match(node('status').textContent,/Salvata/);
  const getItem=storage.getItem;
  storage.getItem=()=>{throw Error('denied');};
  node('restore').listeners.click();assert.match(node('status').textContent,/storage_failure/);
  assert.equal(node('raw').value,raw);assert.equal(node('summary').hidden,false);
  storage.getItem=getItem;
  const removeItem=storage.removeItem;
  storage.removeItem=()=>{throw Error('denied');};
  node('remove').listeners.click();assert.match(node('status').textContent,/storage_failure/);
  storage.removeItem=removeItem;
  response={body:'not a lesson',status:404};
  await node('load').listeners.click();assert.equal(node('raw').value,raw);assert.match(node('status').textContent,/http_status/);
  response={body:'bad',status:200};
  await node('load').listeners.click();assert.equal(node('raw').value,raw);assert.match(node('status').textContent,/invalid_json_data/);
  rejectFetch=true;
  await node('load').listeners.click();assert.equal(node('raw').value,raw);assert.equal(node('status').textContent,'Errore: http_transport');
  assert.equal(node('save').disabled,true);assert.equal(node('summary').hidden,true);
  rejectFetch=false;
  node('raw').value='bad';node('raw').listeners.input();assert.equal(node('save').disabled,true);
  node('restore').listeners.click();assert.equal(node('raw').value,raw);assert.match(node('status').textContent,/Recuperata/);
  node('remove').listeners.click();node('restore').listeners.click();assert.match(node('status').textContent,/Nessuna/);
  for(const asset of ['lesson-import.html','lesson-import.css','lesson-import.js','lesson-import-data.js','lesson-import-program.js','lesson-import-sample.json','soil-storage-host.js'])assert.ok(read('sw.js').includes('./'+asset));
});

test('0.89.2 Studio checked PHP specializes known equality without a runtime wrapper',()=>{
  const source='n: x (Number) -> Boolean = x == 1.0; s: x (Text) -> Boolean = x == "01"; result = [(n: 1), (s: "1")];';
  const php=bridge.compile(source,'php',null,false,null,true);assert.equal(php.ok,true,php.message);
  assert.ok(!php.output.includes('__miraEqA'));
  assert.match(php.output,/\$x == 1\.0/);assert.match(php.output,/\$x === '01'/);
  const js=bridge.compile(source,'js',null,false,null,true);assert.equal(js.ok,true,js.message);
  assert.deepEqual(Array.from(runInNewContext(js.output+'\nresult',{})),[true,false]);
  const generic=bridge.compile('same: x, as: y = x == y; result = same: 1, as: 1.0;','php',null,false,null,true);
  assert.equal(generic.ok,true,generic.message);assert.match(generic.output,/__miraEqA/);
  const run=spawnSync('php',['-r',generic.output.replace(/^<\?php/,'')+'echo json_encode($result);'],{encoding:'utf8'});
  assert.equal(run.status,0,run.stderr);assert.equal(run.stdout,'true');
});

test('0.89.3 Studio uses the same fractional remainder lowering for sections and expressions',()=>{
  const source='remainder = (_ % 0.5); result = [(0.75 % 0.5), (0.75 >> remainder), ((0 - 5.5) % 2)];';
  for(const checked of [false,true]){
    const js=bridge.compile(source,'js',null,false,null,checked);
    const php=bridge.compile(source,'php',null,false,null,checked);
    assert.equal(js.ok,true,js.message);assert.equal(php.ok,true,php.message);
    assert.match(php.output,/\\fmod\(/);
    const expected=[0.25,0.25,-1.5];
    assert.deepEqual(Array.from(runInNewContext(js.output+'\nresult',{})),expected);
    const run=spawnSync('php',['-r',php.output.replace(/^<\?php/,'')+'echo json_encode($result);'],{encoding:'utf8'});
    assert.equal(run.status,0,run.stderr);assert.deepEqual(JSON.parse(run.stdout),expected);
  }
});

test('0.89.4 lesson import shares nominal outcomes across services',()=>{
  const ctx={};runInNewContext(read('lesson-import-data.js'),ctx);
  const d=ctx.MiraLessonImportData;
  for(const bindings of [null,d.jsBindings,d.phpBindings]){
    const report=bridge.interfaces(d.source,bindings?d.host:null,d.modules,bindings);
    assert.equal(report.ok,true,report.message);
    const rows=JSON.parse(report.output).interfaces;
    const schema=(module,name)=>rows.find(m=>m.module===module).surface.symbols.find(s=>s.name===name).schema;
    assert.equal(schema('Services / Lesson Import','try decode imported lesson:').result.name,'Data / Outcome / Result');
    const date=schema('Services / Date Safe','try date from:').result;
    assert.equal(date.name,'Data / Outcome / Result');
    assert.equal(date.arguments[0].name,'Services / Date / Date');
    assert.equal(date.arguments[1].name,'Data / Date Outcome / Date Error');
    const restore=schema('Services / Storage Safe','try read text:').result;
    assert.equal(restore.name,'Data / Outcome / Result');
    assert.equal(restore.arguments[0].name,'Data / Outcome / Option');
    assert.equal(restore.arguments[1].name,'Data / Storage Outcome / Storage Error');
    assert.equal(schema('App','result').fields.find(x=>x.name==='restore').type.result.name,'Data / Outcome / Result');
  }
});

test('0.89.5 checked fallible storage distinguishes absence, empty value and I/O errors in JS/PHP',async()=>{
  const {mkdtempSync,rmSync,symlinkSync,writeFileSync,renameSync}=await import('node:fs');
  const {tmpdir}=await import('node:os');
  const ctx={TextEncoder};for(const asset of ['storage-host.js','lesson-import-data.js'])runInNewContext(read(asset),ctx);
  const d=ctx.MiraLessonImportData;
  // Retain direct regression coverage of the historical providers after the consumer migration.
  const oldBindings=(raw,provider)=>{const b=JSON.parse(raw);b['Services / Storage Safe']={provider};return JSON.stringify(b);};
  const legacyJs=oldBindings(d.jsBindings,'Providers / Storage Safe Browser'),legacyPhp=oldBindings(d.phpBindings,'Providers / Storage Safe Files');
  const source='module App; interface result; import Services / Storage Safe {try read text: ; try save text: for: ; try remove text: ;}; implementation result = {read: {key | try read text: key}, save: {value,key | try save text: value, for: key}, remove: {key | try remove text: key}};';
  const name='__miraModule_v_417070202F20726573756C74',plain=x=>JSON.parse(JSON.stringify(x));
  const ok=value=>({tag:'Ok',value}),err=tag=>({tag:'Err',value:{tag}});
  const expected=[ok({tag:'None'}),ok(true),ok({tag:'Some',value:''}),ok(true),ok({tag:'Some',value:'Caffè 🎸'}),err('InvalidKey'),err('ValueTooLarge'),err('InvalidText'),err('StorageFailure'),ok(true),ok({tag:'None'})];
  const out=bridge.compile(source,'js',d.host,false,d.modules,true,true,legacyJs);assert.equal(out.ok,true,out.message);
  const map=new Map(),storage={getItem:k=>{if(k.endsWith(':broken'))throw Error('denied');return map.get(k)??null;},setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)};
  const program=runInNewContext('(function(__miraHost){'+out.output+'\nreturn '+name+';})',{})(ctx.MiraStorageHost.browser(storage,'test'));
  assert.deepEqual(plain([program.read('note'),program.save('','note'),program.read('note'),program.save('Caffè 🎸','note'),program.read('note'),program.read('../x'),program.save('x'.repeat(65537),'note'),program.save('\uD800','note'),program.read('broken'),program.remove('note'),program.read('note')]),expected);
  const dir=mkdtempSync(resolve(tmpdir(),'mira-safe-storage-'));
  try{
    const outside=dir+'-outside';writeFileSync(outside,'untouched');
    try{
      symlinkSync(outside,resolve(dir,'broken.txt'));
      const php=bridge.compile(source,'php',d.host,false,d.modules,true,true,legacyPhp);assert.equal(php.ok,true,php.message);
      const code=php.output.replace(/^<\?php/,'').replace('declare(strict_types=1);','declare(strict_types=1);require $argv[1];$GLOBALS["__miraHost"]=\\Mira\\Storage\\files($argv[2]);')+'\n$p=$'+name+';$r=[$p["read"]("note"),$p["save"]("","note"),$p["read"]("note"),$p["save"]("Caffè 🎸","note"),$p["read"]("note"),$p["read"]("../x"),$p["save"](str_repeat("x",65537),"note"),$p["save"]("\\xFF","note"),$p["read"]("broken"),$p["remove"]("note"),$p["read"]("note")];rename($argv[2],$argv[2]."-moved");try{$r[]=$p["read"]("note");}finally{rename($argv[2]."-moved",$argv[2]);}echo json_encode($r,JSON_THROW_ON_ERROR);';
      const run=spawnSync('php',['-r',code,resolve(root,'lib/storage/storage-host.php'),dir],{encoding:'utf8'});assert.equal(run.status,0,run.stderr);assert.deepEqual(JSON.parse(run.stdout),[...expected,err('StorageFailure')]);
      assert.equal(readFileSync(outside,'utf8'),'untouched');
    }finally{rmSync(outside,{force:true});}
  }finally{rmSync(dir,{recursive:true,force:true});rmSync(dir+'-moved',{recursive:true,force:true});}
});

test('0.89.6 civil Date operations return shared Result and nominal errors in JS/PHP',()=>{
  const ctx={};for(const asset of ['date-host.js','lesson-import-data.js'])runInNewContext(read(asset),ctx);
  const d=ctx.MiraLessonImportData;
  const source='module App; interface result; import Services / Date {Date; date from: ; iso of: ;}; import Services / Date Safe {try date from: ; try add days: to: ;}; import Data / Outcome {Result; Ok: ; Err: ;}; import Data / Date Outcome {Date Error;}; implementation expose: value (Result (Date, Date Error)) -> Result (Text, Date Error) = match: value {ok: {day | Ok: (iso of: day)}, err: {error | Err: error}}; result = {parse: {raw | expose: (try date from: raw)}, shift: {count, raw | expose: (try add days: count, to: (date from: raw))}};';
  const name='__miraModule_v_417070202F20726573756C74',plain=x=>JSON.parse(JSON.stringify(x));
  const ok=value=>({tag:'Ok',value}),err=tag=>({tag:'Err',value:{tag}});
  const expected=[ok('0001-01-01'),ok('0099-12-31'),ok('2028-02-29'),err('InvalidDate'),err('InvalidDate'),err('InvalidDate'),err('InvalidDate'),ok('2028-02-29'),ok('2028-02-29'),ok('9999-12-31'),ok('0001-01-01'),err('DateOutOfRange'),err('DateOutOfRange'),err('InvalidDayCount'),err('InvalidDayCount'),err('InvalidDayCount'),err('InvalidDayCount')];
  const js=bridge.compile(source,'js',d.host,false,d.modules,true,true,d.jsBindings);assert.equal(js.ok,true,js.message);
  const p=runInNewContext('(function(__miraHost){'+js.output+'\nreturn '+name+';})',{})(ctx.MiraDateHost);
  const actual=[p.parse('0001-01-01'),p.parse('0099-12-31'),p.parse('2028-02-29'),p.parse('2027-02-29'),p.parse('0000-01-01'),p.parse('2028-2-29'),p.parse('2028-02-29T00:00:00Z'),p.shift(1,'2028-02-28'),p.shift(-1,'2028-03-01'),p.shift(3652058,'0001-01-01'),p.shift(-3652058,'9999-12-31'),p.shift(1,'9999-12-31'),p.shift(-1,'0001-01-01'),p.shift(0.5,'2028-02-28'),p.shift(3652059,'0001-01-01'),p.shift(NaN,'2028-02-28'),p.shift(Infinity,'2028-02-28')];
  assert.deepEqual(plain(actual),expected);
  const php=bridge.compile(source,'php',d.host,false,d.modules,true,true,d.phpBindings);assert.equal(php.ok,true,php.message);
  const code=php.output.replace(/^<\?php/,'').replace('declare(strict_types=1);','declare(strict_types=1);$GLOBALS["__miraHost"]=require $argv[1];')+'\n$p=$'+name+';$r=[$p["parse"]("0001-01-01"),$p["parse"]("0099-12-31"),$p["parse"]("2028-02-29"),$p["parse"]("2027-02-29"),$p["parse"]("0000-01-01"),$p["parse"]("2028-2-29"),$p["parse"]("2028-02-29T00:00:00Z"),$p["shift"](1,"2028-02-28"),$p["shift"](-1,"2028-03-01"),$p["shift"](3652058,"0001-01-01"),$p["shift"](-3652058,"9999-12-31"),$p["shift"](1,"9999-12-31"),$p["shift"](-1,"0001-01-01"),$p["shift"](0.5,"2028-02-28"),$p["shift"](3652059,"0001-01-01"),$p["shift"](NAN,"2028-02-28"),$p["shift"](INF,"2028-02-28")];echo json_encode($r,JSON_THROW_ON_ERROR);';
  const run=spawnSync('php',['-r',code,resolve(root,'lib/date/date-host.php')],{encoding:'utf8'});
  assert.equal(run.status,0,run.stderr);assert.deepEqual(JSON.parse(run.stdout),expected);
  for(const bindings of [null,d.jsBindings,d.phpBindings]){
    const report=bridge.interfaces(source,bindings?d.host:null,d.modules,bindings);assert.equal(report.ok,true,report.message);
    const rows=JSON.parse(report.output).interfaces;
    const signature=rows.find(x=>x.module==='Services / Date Safe').surface.symbols.find(x=>x.name==='try add days:to:').schema;
    assert.equal(signature.parameters[1].name,'Services / Date / Date');
    assert.equal(signature.result.arguments[0].name,'Services / Date / Date');
  }
  const bad=source+' forged (Date) = {iso: "2028-02-29"};';
  assert.equal(bridge.check(bad,d.host,d.modules,d.jsBindings).ok,false);
  assert.equal(bridge.check(source+' leak = native try checked date "2028-02-29";',d.host,d.modules,d.jsBindings).ok,false);
});

test('0.89.7 both JSON decoders share a generic checked outcome converter',()=>{
  const ctx={};for(const asset of ['json-module-data.js','lesson-import-data.js'])runInNewContext(read(asset),ctx);
  const json=ctx.MiraJsonModuleData,lesson=ctx.MiraLessonImportData;
  const jm=JSON.parse(json.modules),lm=JSON.parse(lesson.modules);
  assert.equal(jm['Data / Outcome'],lm['Data / Outcome']);
  assert.equal(jm['Data / Decoder Outcome'],lm['Data / Decoder Outcome']);
  const source='module App; interface result; import Data / Decoder Outcome {decoded result: ;}; import Data / Outcome {Result;}; implementation summarize: r (Result (Text, Text)) -> Text = match: r {ok: {v | v}, err: {e | e}}; number: r (Result (Number, Text)) -> Number = match: r {ok: {v | v}, err: {e | 0}}; result = {text: (summarize: (decoded result: {values: ["Ada"], error: ""})), failed: (summarize: (decoded result: {values: [], error: "invalid_json_data"})), number: (number: (decoded result: {values: [42], error: ""}))};';
  const expected={text:'Ada',failed:'invalid_json_data',number:42},name='__miraModule_v_417070202F20726573756C74';
  for(const target of ['js','php']){
    const out=bridge.compile(source,target,null,false,json.modules,true,true);assert.equal(out.ok,true,out.message);
    if(target==='js')assert.deepEqual(JSON.parse(JSON.stringify(runInNewContext(out.output+'\n'+name,{}))),expected);
    else{
      const run=spawnSync('php',['-r',out.output.replace(/^<\?php/,'')+'\necho json_encode($'+name+');'],{encoding:'utf8'});
      assert.equal(run.status,0,run.stderr);assert.deepEqual(JSON.parse(run.stdout),expected);
    }
  }
});

test('0.90 standalone project and Studio build the same checked application',async()=>{
  const {loadProject,buildProject}=await import('../scripts/project.mjs');
  const {mkdtempSync,rmSync}=await import('node:fs');
  const {tmpdir}=await import('node:os');
  const filename=resolve(root,'examples/lesson-import/mira.project.json');
  const project=loadProject(filename),built=buildProject(bridge,project);
  const ctx={};runInNewContext(read('lesson-import-data.js'),ctx);const data=ctx.MiraLessonImportData;
  assert.equal(built.js,data.js);assert.equal(built.php,data.php);
  assert.equal(built.host,data.host);assert.equal(built.modules,data.modules);
  assert.deepEqual(JSON.parse(JSON.stringify(data.decoder)),built.decoder);
  const collision={...project,shared:[...project.shared,{'Services / Lesson Import':{provider:'Providers / Lesson Import Native'}}]};
  assert.throws(()=>buildProject(bridge,collision),/Duplicate provider binding/);
  const dir=mkdtempSync(resolve(tmpdir(),'mira-project-build-'));
  try{
    const run=spawnSync('node',[resolve(root,'scripts/build-project.mjs'),filename,dir],{cwd:root,encoding:'utf8'});
    assert.equal(run.status,0,run.stderr);
    for(const target of ['js','php']){
      assert.equal(readFileSync(resolve(dir,'program.'+target),'utf8'),built[target]);
      assert.deepEqual(JSON.parse(readFileSync(resolve(dir,'bindings-'+target+'.json'),'utf8')),JSON.parse(built[target+'Bindings']));
      assert.deepEqual(JSON.parse(readFileSync(resolve(dir,'host-requirements-'+target+'.json'),'utf8')),built[target+'HostRequirements']);
    }
    assert.deepEqual(JSON.parse(readFileSync(resolve(dir,'host.json'),'utf8')),JSON.parse(built.host));
    assert.deepEqual(JSON.parse(readFileSync(resolve(dir,'decoder.json'),'utf8')),built.decoder);
  }finally{rmSync(dir,{recursive:true,force:true});}
});


test('0.96 data-only evaluator uses real Mira AST and checked algebraic constructors',()=>{
  const actual=readFileSync(resolve(root,'lib/gui-style-contract.mira'),'utf8');
  assert.equal(bridge.styleContractSource(),actual);
  const schema=bridge.constantData(actual,'style rules');
  assert.equal(schema.ok,true,schema.message);
  const rules=JSON.parse(schema.output);
  assert.deepEqual(rules.padding,{tag:'Range',value:{min:0,max:4096}});
  assert.equal(rules.width.tag,'Either');
  assert.equal(rules.fontWeight.tag,'Whole');
  assert.equal(Object.keys(rules).length,20);
  const generic='Rule :: Choices ([Text]) | Either ([Rule]); mode = Choices: ["manual", "auto"]; config = {mode: mode, fallback: (Either: [mode])};';
  const result=bridge.constantData(generic,'config');
  assert.equal(result.ok,true,result.message);
  assert.deepEqual(JSON.parse(result.output),{mode:{tag:'Choices',value:['manual','auto']},fallback:{tag:'Either',value:[{tag:'Choices',value:['manual','auto']}]}});
  for(const source of [
    'Rule :: Choices ([Text]) | None; config = Choices: [42];',
    'twice: x = x + x; config = twice: 2;',
    'config = 1 + 2;',
    'config = missing;',
    'config = 1; config;'
  ]) assert.equal(bridge.constantData(source,'config').ok,false,source);
});


test('0.97 Studio checks and compiles scalar variants to native values',()=>{
  const source='Alignment :: Start = "start" | Center = "center" | End = "end"; label: x (Alignment) = match: x {start: {| "S"}, center: {| "C"}, end: {| "E"}}; result = {value: Center, label: (label: Center)};';
  const checked=bridge.check(source);
  assert.equal(checked.ok,true,checked.message);
  assert.equal(JSON.parse(checked.output).find(x=>x.name==='Center').type,'Alignment');
  const ast=JSON.parse(bridge.ast(source).output);
  assert.equal(ast.definitions.find(x=>x.name==='Center').scalarEncoding.value,'center');
  for(const target of ['js','php']){
    const compiled=bridge.compile(source,target,null,false,null,true);
    assert.equal(compiled.ok,true,compiled.message);
    assert.doesNotMatch(compiled.output,/\.tag|\['tag'\]/);
    const actual=target==='js'?JSON.stringify(runInNewContext(compiled.output+'\nresult',{})):
      spawnSync('php',['-r',compiled.output.replace(/^<\?php/,'')+'\necho json_encode($result);'],{encoding:'utf8'}).stdout;
    assert.deepEqual(JSON.parse(actual),{value:'center',label:'C'});
  }
});


test('0.97.1 Studio resolves scalar encodings through module aliases',()=>{
  const modules=JSON.stringify({Layout:'module Layout; interface Alignment :: Start = 0 | Center = "0" | End = 2; implementation'});
  const source='module App; import Layout {Alignment => Position; Center => Middle;}; label: x (Position) = match: x {start: {| "S"}, center: {| "C"}, end: {| "E"}}; result = {value: Middle, label: (label: Middle)};';
  const checked=bridge.check(source,null,modules);
  assert.equal(checked.ok,true,checked.message);
  const row=JSON.parse(checked.output).find(x=>x.name==='App / result');
  assert.equal(row.schema.fields.find(x=>x.name==='value').type.representation.kind,'Scalar');
  for(const target of ['js','php']){
    const built=bridge.compile(source,target,null,false,modules,true);
    assert.equal(built.ok,true,built.message);
    const name='__miraModule_v_417070202F20726573756C74';
    const actual=target==='js'?JSON.stringify(runInNewContext(built.output+'\n'+name,{})):
      spawnSync('php',['-r',built.output.replace(/^<\?php/,'')+'\necho json_encode($'+name+');'],{encoding:'utf8'}).stdout;
    assert.deepEqual(JSON.parse(actual),{value:'0',label:'C'});
  }
});


test('0.98 Studio checks native payloads and executes the same native values on JS/PHP',()=>{
  const source='Pixels :: Number where _ >= 0 AND _ <= 4096; Size :: Fixed (Pixels) = _ | Fill = "fill" | Auto = "auto"; n (Pixels) = 12.5; resolve: s (Size) -> Number = match: s {fixed: {p | p + 0}, fill: {| 100}, auto: {| 0}}; sizes = [(Fixed: n), Fill, Auto]; result = {sizes: sizes, values: (collect: sizes, with: (resolve: _))};';
  const checked=bridge.check(source);
  assert.equal(checked.ok,true,checked.message);
  const schema=JSON.parse(checked.output).find(x=>x.name==='sizes').schema.item;
  assert.equal(schema.representation.kind,'Native');
  assert.deepEqual(schema.representation.cases,[{tag:'Auto',value:'auto'},{tag:'Fill',value:'fill'},{tag:'Fixed',domain:'number'}]);
  const ast=JSON.parse(bridge.ast(source).output);
  assert.equal(ast.definitions.find(x=>x.labels?.[0]==='Fixed'||x.name==='Fixed:')?.scalarEncoding?.value,'payload');
  for(const target of ['js','php']){
    const compiled=bridge.compile(source,target,null,false,null,true);
    assert.equal(compiled.ok,true,compiled.message);
    assert.doesNotMatch(compiled.output,/\.tag|\['tag'\]|\.value|\['value'\]/);
    const actual=target==='js'?JSON.stringify(runInNewContext(compiled.output+'\nresult',{})):
      spawnSync('php',['-r',compiled.output.replace(/^<\?php/,'')+'\necho json_encode($result);'],{encoding:'utf8'}).stdout;
    assert.deepEqual(JSON.parse(actual),{sizes:[12.5,'fill','auto'],values:[12.5,100,0]});
  }
  assert.equal(bridge.check('Bad :: A (Number) = _ | B (Number) = _;').ok,false);
  const constant=bridge.constantData('Size :: Fixed (Number) = _ | Auto = "auto"; result = Fixed: 12.5;','result');
  assert.equal(constant.ok,true,constant.message);
  assert.equal(JSON.parse(constant.output),12.5);
});


test('0.99 Studio optional record schemas retain native output and reject unsafe projections',()=>{
  const source='Style :: {name: Text, padding?: Number, color?: Text}; original (Style) = {name: "base"}; changed = update: original, with: {padding: 12}; result = {original: original, changed: changed, title: (changed ~ name)};';
  const checked=bridge.check(source);
  assert.equal(checked.ok,true,checked.message);
  const row=JSON.parse(checked.output).find(x=>x.name==='original');
  assert.equal(row.type,'Style');
  assert.deepEqual(row.schema.base.fields.find(x=>x.name==='padding'),{name:'padding',type:{kind:'Number'},optional:true});
  assert.equal(bridge.check(source+'bad = original ~ padding;').ok,false);
  assert.equal(bridge.check(source+'bad (Style) = {name: "x", typo: 12};').ok,false);
  for(const target of ['js','php']){
    const compiled=bridge.compile(source,target,null,false,null,true);
    const ordinary=bridge.compile(source,target);
    assert.equal(compiled.ok,true,compiled.message);
    assert.equal(ordinary.ok,true,ordinary.message);
    assert.equal(compiled.output,ordinary.output);
    const actual=target==='js'?JSON.stringify(runInNewContext(compiled.output+'\nresult',{})):
      spawnSync('php',['-r',compiled.output.replace(/^<\?php/,'')+'\necho json_encode($result);'],{encoding:'utf8'}).stdout;
    assert.deepEqual(JSON.parse(actual),{original:{name:'base'},changed:{name:'base',padding:12},title:'base'});
  }
});


test('0.100 Studio safe optional access exposes Option and emits fused native match',()=>{
  const source='Option (T) :: Some (T) | None; Style :: {padding?: Number}; a (Style) = {}; b (Style) = {padding: 0}; x = a ~? padding; resolve: s (Style) -> Number = match: (s ~? padding) {some: {p | p}, none: {| 12}}; result = [(resolve: a), (resolve: b)];';
  const checked=bridge.check(source);
  assert.equal(checked.ok,true,checked.message);
  assert.equal(JSON.parse(checked.output).find(x=>x.name==='x').type,'Option (Number)');
  assert.equal(JSON.parse(bridge.ast(source).output).definitions.find(x=>x.name==='x').body.kind,'OptionalFieldGet');
  for(const target of ['js','php']){
    const built=bridge.compile(source,target,null,false,null,true);
    assert.equal(built.ok,true,built.message);
    const actual=target==='js'?JSON.stringify(runInNewContext(built.output+'\nresult',{})):
      spawnSync('php',['-r',built.output.replace(/^<\?php/,'')+'\necho json_encode($result);'],{encoding:'utf8'}).stdout;
    assert.deepEqual(JSON.parse(actual),[12,0]);
  }
});


test('0.101 Studio preserves nominal types and eliminates checks only for proven presence',()=>{
  const source='Option (T) :: Some (T) | None; Style :: {padding?: Number}; original (Style) = {}; padded = update: original, with: {padding: 0}; result = padded ~ padding; chosen = match: (padded ~? padding) {some: {p | p}, none: {| 12}};';
  const checked=bridge.check(source);
  assert.equal(checked.ok,true,checked.message);
  const rows=JSON.parse(checked.output);
  assert.equal(rows.find(x=>x.name==='padded').type,'Style');
  assert.equal(rows.find(x=>x.name==='result').type,'Number');
  assert.equal(bridge.check(source+'bad = original ~ padding;').ok,false);
  for(const target of ['js','php']){
    const built=bridge.compile(source,target,null,false,null,true);
    assert.equal(built.ok,true,built.message);
    assert.doesNotMatch(built.output,/Object\.hasOwn|array_key_exists|Missing record field/);
    const actual=target==='js'?JSON.stringify(runInNewContext(built.output+'\n[result, chosen]',{})):
      spawnSync('php',['-r',built.output.replace(/^<\?php/,'')+'\necho json_encode([$result,$chosen]);'],{encoding:'utf8'}).stdout;
    assert.deepEqual(JSON.parse(actual),[0,0]);
  }
});


test('0.102 Studio text refinements expose canonical choices and validate native text',()=>{
  const source='Result (T, E) :: Ok (T) | Err (E); Alignment :: Text where _ == "start" OR _ == "center"; a (Alignment) = "center"; parse: x (Text) = validate: (x), as: (Alignment); result = [(parse: "start"), (parse: "bad")];';
  const checked=bridge.check(source);
  assert.equal(checked.ok,true,checked.message);
  const rows=JSON.parse(checked.output);
  assert.deepEqual(rows.find(x=>x.name==='a').schema.base,{kind:'TextRefined',base:{kind:'Text'},choices:['center','start']});
  assert.equal(bridge.check(source+'bad (Alignment) = "wrong";').ok,false);
  assert.equal(bridge.check(source+'bad: x (Text) -> Alignment = x;').ok,false);
  for(const target of ['js','php']){
    const built=bridge.compile(source,target,null,false,null,true);
    assert.equal(built.ok,true,built.message);
    const actual=target==='js'?JSON.stringify(runInNewContext(built.output+'\nresult',{})):
      spawnSync('php',['-r',built.output.replace(/^<\?php/,'')+'\necho json_encode($result);'],{encoding:'utf8'}).stdout;
    assert.deepEqual(JSON.parse(actual),[{tag:'Ok',value:'start'},{tag:'Err',value:'Invalid text value'}]);
  }
});


test('0.103 Studio bundles typed styles and emits the native GUI descriptor on both targets',()=>{
  const source="import \"lib/gui.mira\"; import \"lib/gui-typed-styles.mira\"; px (GUI Pixels) = 12; weight (GUI Font Weight) = 600; flex amount (GUI Flex) = 1; border (GUI Border Style) = \"solid\"; justify value (GUI Justify) = \"space-between\"; wrapping (GUI Wrap) = \"nowrap\"; text alignment (GUI Text Align) = \"center\"; shadow value (GUI Shadow) = \"soft\"; self alignment (GUI Self Alignment) = \"stretch\"; overflow value (GUI Overflow) = \"auto\"; panel (GUI Style) = {flexBasis: (Style Fixed: px), alignSelf: self alignment, overflow: overflow value, padding: px, margin: px, gap: px, radius: px, borderWidth: px, fontSize: px, fontWeight: weight, flex: flex amount, width: Style Fill, minWidth: (Style Fixed: px), maxWidth: Style Auto, borderStyle: border, align: Align Center, justify: justify value, wrap: wrapping, textAlign: text alignment, shadow: shadow value}; extra (GUI Style) = {}; layers (Style Layers) = [panel]; result = styled: (text: \"Mira\"), with styles: layers;";
  assert.equal(bridge.typedStylesSource(),readFileSync(resolve(root,'lib/gui-typed-styles.mira'),'utf8'));
  const checked=bridge.check(source);assert.equal(checked.ok,true,checked.message);
  assert.equal(JSON.parse(checked.output).find(x=>x.name==='layers').type,'Style Layers');
  for(const target of ['js','php']){
    const built=bridge.compile(source,target,null,false,null,true);assert.equal(built.ok,true,built.message);
    const actual=target==='js'?JSON.stringify(runInNewContext(built.output+'\nresult',{})):spawnSync('php',['-r',built.output.replace(/^<\?php/,'')+'\necho json_encode($result);'],{encoding:'utf8'}).stdout;
    const d=JSON.parse(actual);assert.equal(d.type,'styled');assert.equal(d.styles[0].width,'fill');assert.equal(d.styles[0].minWidth,12);assert.equal(d.styles[0].align,'center');assert.equal(d.styles[0].flexBasis,12);assert.equal(d.styles[0].alignSelf,'stretch');assert.equal(d.styles[0].overflow,'auto');assert.equal(Object.keys(d.styles[0]).length,20);
  }
});


test('0.104 grammar combinators are ordinary Mira values on JS and PHP',()=>{
  const library=readFileSync(resolve(root,'lib/grammar.mira'),'utf8');
  assert.equal(bridge.grammarSource(),library);
  const source='import "lib/grammar.mira"; digit = character in: "0123456789"; grammar = all of: [(one: "#"), (exactly: 3, of: digit)];';
  const checked=bridge.check(source);
  assert.equal(checked.ok,true,checked.message);
  assert.equal(JSON.parse(checked.output).find(x=>x.name==='grammar').type,'Grammar');
  const expected={tag:'Sequence',value:[{tag:'Literal',value:'#'},{tag:'Repeat',value:{pattern:{tag:'Character Set',value:'0123456789'},min:3,max:3,unbounded:false}}]};
  for(const target of ['js','php']){
    const built=bridge.compile(source,target,null,false,null,true,true);
    assert.equal(built.ok,true,built.message);
    const actual=target==='js'?JSON.stringify(runInNewContext(built.output+'\ngrammar',{})):
      spawnSync('php',['-r',built.output.replace(/^<\?php/,'')+'\necho json_encode($grammar);'],{encoding:'utf8'}).stdout;
    assert.deepEqual(JSON.parse(actual),expected);
  }
});

test('0.104 grammar automata and standalone recognizers agree on full match across targets',()=>{
  const cases=[
    ['digit = character in: "0123456789"; integer part = one or more of: digit; fraction = all of: [(one: "."), (one or more of: digit)]; grammar = all of: [(zero or one of: (one: "-")), integer part, (zero or one of: fraction)];',
      ['-3.14','42','0.5','12.','--1','.5','', '42\n','é'],[true,true,true,false,false,false,false,false,false]],
    ['hex digit = character in: "0123456789abcdefABCDEF"; hex color = all of: [(one: "#"), (one of: [(exactly: 3, of: hex digit), (exactly: 4, of: hex digit), (exactly: 6, of: hex digit), (exactly: 8, of: hex digit)])]; grammar = one of: [hex color, (one: "transparent"), (one: "currentColor")];',
      ['#fff','#ABcD','#123456','#abcdef80','transparent','currentColor','#12345','red','#xyz','#fff\n'],[true,true,true,true,true,true,false,false,false,false]],
    ['prefix = one of: [(one: "a"), (one: "ab")]; grammar = all of: [prefix, (one: "c")];',['ac','abc','ab','abbc','c'],[true,true,false,false,false]],
    ['grammar = zero or more of: (zero or one of: (one: "a"));',['','a','aaaa','b'],[true,true,true,false]],
    ['grammar = between: 2, and: 4, of: (one: "x");',['','x','xx','xxx','xxxx','xxxxx'],[false,false,true,true,true,false]],
    ['grammar = all of: [];',['','a'],[true,false]],
    ['grammar = one of: [];',['','a'],[false,false]],
    ['grammar = exactly: 0, of: (one: "x");',['','x'],[true,false]],
    ['grammar = character in: "";',['','x'],[false,false]]
  ];
  for(const [source,inputs,expected] of cases){
    for(let i=0;i<inputs.length;i++){
      const report=bridge.grammarAnalyze(source,'grammar',inputs[i]);
      assert.equal(report.ok,true,report.message);
      const parsed=JSON.parse(report.output);
      assert.equal(parsed.accepted,expected[i],source+' / '+inputs[i]);
      assert.equal(parsed.path[0],0);
      assert.ok(parsed.dfaStates>=1);
    }
    for(const target of ['js','php']){
      const built=bridge.grammarEmit(source,'grammar',target);
      assert.equal(built.ok,true,built.message);
      const samples=JSON.stringify([...inputs,0,false,null]);
      const actual=target==='js'?JSON.stringify(runInNewContext(built.output+'\n'+samples+'.map(miraGrammarMatches)',{})):
        spawnSync('php',['-r',built.output.replace(/^<\?php/,'')+'\necho json_encode(array_map("miraGrammarMatches",json_decode(base64_decode("'+Buffer.from(samples).toString('base64')+'"),true)));'],{encoding:'utf8'}).stdout;
      assert.deepEqual(JSON.parse(actual),[...expected,false,false,false]);
      assert.doesNotMatch(built.output,/RegExp|preg_match/);
    }
  }
});

test('0.104 Grammar Lab rejects unsupported computation and resource-limit errors',()=>{
  for(const source of [
    'grammar = "a";',
    'grammar = one: 42;',
    'grammar = exactly: 1.5, of: (one: "a");',
    'grammar = between: 3, and: 2, of: (one: "a");',
    'grammar = exactly: 65, of: (one: "a");',
    'grammar = exactly: 64, of: (one: "abc");',
    'grammar = one: "é";',
    'grammar = if (true) then (one: "a") else (one: "b");'
  ]){
    const report=bridge.grammarAnalyze(source,'grammar','a');
    assert.equal(report.ok,false,source);
  }
  const long=bridge.grammarAnalyze('grammar = one or more of: (one: "a");','grammar','a'.repeat(4097));
  assert.equal(long.ok,false);
  assert.match(long.message,/limit/);
  assert.equal(bridge.grammarEmit('grammar = one: "a";','grammar','unknown').ok,false);
  assert.match(read('index.html'),/grammar-lab.html/);
  assert.match(read('sw.js'),/grammar-lab.html/);
  assert.match(read('sw.js'),/grammar-lab.js/);
  assert.match(read('grammar-lab.html'),/Grammar Lab/);
  assert.match(read('grammar-lab.js'),/grammarAnalyze/);
});


test('0.105 grammar refinements reuse grammar values and reject unproven nominal construction',()=>{
  const pre='import "lib/grammar.mira"; digit = character in: "0123456789"; digits = one or more of: digit; Digits :: Text where matches: _, grammar: digits;';
  const source=pre+'raw = "123"; valid (Digits) = raw; copy (Digits) = valid; read: n (Digits) -> Text = n; result = read: valid; choose: b (Boolean) -> Digits = if (b) then "12" else "34";';
  const checked=bridge.check(source);
  assert.equal(checked.ok,true,checked.message);
  const rows=JSON.parse(checked.output);
  assert.equal(rows.find(x=>x.name==='valid').type,'Digits');
  assert.equal(rows.find(x=>x.name==='valid').schema.base.kind,'GrammarRefined');
  assert.equal(rows.find(x=>x.name==='result').type,'Text');
  for(const [extra,pattern] of [
    ['bad (Digits) = "12a";',/grammar refinement violated/],
    ['bad (Digits) = "";',/grammar refinement violated/],
    ['bad: x (Text) -> Digits = x;',/grammar refinement not statically proven/],
    ['bad: b (Boolean) -> Digits = if (b) then "12" else "a";',/grammar refinement not statically proven/],
    ['bad = read: "123";',/expected Digits/]
  ]){
    const result=bridge.check(source+extra);
    assert.equal(result.ok,false,extra);
    assert.match(result.message,pattern);
  }
  for(const bad of [
    'import "lib/grammar.mira"; raw = "a"; Bad :: Text where matches: _, grammar: raw;',
    'import "lib/grammar.mira"; Bad :: Text where matches: _, grammar: later; later = one: "a";',
    'import "lib/grammar.mira"; g = one: "é"; Bad :: Text where matches: _, grammar: g;',
    pre+'Bad :: Digits where _ == "12";'
  ])assert.equal(bridge.check(bad).ok,false,bad);
  for(const target of ['js','php']){
    const built=bridge.compile(source,target,null,false,null,true,true);
    assert.equal(built.ok,true,built.message);
    assert.doesNotMatch(built.output,/transitions|miraGrammarMatches/);
    const actual=target==='js'?JSON.stringify(runInNewContext(built.output+'\nresult',{})):
      spawnSync('php',['-r',built.output.replace(/^<\?php/,'')+'\necho json_encode($result);'],{encoding:'utf8'}).stdout;
    assert.equal(JSON.parse(actual),'123');
  }
});

test('0.105 grammar refinement validation agrees with Grammar Lab and native JS/PHP',()=>{
  const pre='import "lib/grammar.mira"; hex digit = character in: "0123456789abcdefABCDEF"; hex color = all of: [(one: "#"), (one of: [(exactly: 3, of: hex digit), (exactly: 4, of: hex digit), (exactly: 6, of: hex digit), (exactly: 8, of: hex digit)])]; css color = one of: [hex color, (one: "transparent"), (one: "currentColor")]; GUI Color :: Text where matches: _, grammar: css color; Result (T,E) :: Ok (T) | Err (E);';
  const source=pre+'parse: x (Text) = validate: (x), as: (GUI Color); read: v (GUI Color) -> Text = v; fallback: x (Text) -> Text = validate: (x), as: (GUI Color), then: {v | read: v}, else: {e | "bad"}; result = {values: [(parse: "#fff"), (parse: "#abcd"), (parse: "transparent"), (parse: "#12"), (parse: "red"), (parse: "é")], wrong: (validate: (42), as: (GUI Color)), direct: (validate: ("#abc"), as: (GUI Color)), fallback: (fallback: "red")};';
  const ok=value=>({tag:'Ok',value}),err={tag:'Err',value:'Invalid text value'};
  const expected={values:[ok('#fff'),ok('#abcd'),ok('transparent'),err,err,err],wrong:err,direct:ok('#abc'),fallback:'bad'};
  for(const target of ['js','php']){
    const built=bridge.compile(source,target,null,false,null,true,true);
    assert.equal(built.ok,true,built.message);
    assert.match(built.output,/transitions/);
    const actual=target==='js'?JSON.stringify(runInNewContext(built.output+'\nresult',{})):
      spawnSync('php',['-r',built.output.replace(/^<\?php/,'')+'\necho json_encode($result);'],{encoding:'utf8'}).stdout;
    assert.deepEqual(JSON.parse(actual),expected);
    const folded=bridge.compile(pre+'result = validate: ("#abc"), as: (GUI Color);',target,null,false,null,true,true);
    assert.equal(folded.ok,true,folded.message);
    assert.doesNotMatch(folded.output,/transitions|miraGrammarMatches/);
  }
});


test('typed styles expose the complete field set and colors share a grammar-backed nominal type',()=>{
  const source='import "lib/gui.mira"; import "lib/gui-typed-styles.mira"; ink (GUI Color) = "#abc"; paper (GUI Color) = "#12345678"; stroke (GUI Color) = "currentColor"; panel (GUI Style) = {color: ink, background: paper, borderColor: stroke}; layers (Style Layers) = [panel]; result = styled: (text: "Mira"), with styles: layers;';
  const checked=bridge.check(source);
  assert.equal(checked.ok,true,checked.message);
  const rows=JSON.parse(checked.output);
  const fields=rows.find(x=>x.name==='panel').schema.base.fields;
  const expectedFields = [
    'padding','margin','gap','paddingTop','paddingRight','paddingBottom','paddingLeft',
    'marginTop','marginRight','marginBottom','marginLeft','rowGap','columnGap',
    'radius','borderWidth','fontSize','fontWeight','flex','flexBasis','alignSelf','overflow','width','minWidth','maxWidth',
    'height','minHeight','maxHeight','background','color','borderColor','borderStyle',
    'align','justify','wrap','textAlign','shadow'
  ];
  assert.deepEqual(fields.map(f=>f.name).sort(),expectedFields.sort());
  assert.ok(fields.every(f=>f.optional), 'all GUI Style fields remain optional');
  for(const key of ['color','background','borderColor']){
    const field=fields.find(f=>f.name===key);
    assert.equal(field.optional,true);
    assert.deepEqual(field.type,rows.find(x=>x.name==='ink').schema);
  }
  for(const target of ['js','php']){
    const built=bridge.compile(source,target,null,false,null,true,true);assert.equal(built.ok,true,built.message);
    assert.doesNotMatch(built.output,/transitions|miraGrammarMatches/);
    const actual=target==='js'?JSON.stringify(runInNewContext(built.output+'\nresult',{})):spawnSync('php',['-r',built.output.replace(/^<\?php/,'')+'\necho json_encode($result);'],{encoding:'utf8'}).stdout;
    assert.deepEqual(JSON.parse(actual),{type:'styled',view:{type:'text',text:'Mira'},styles:[{color:'#abc',background:'#12345678',borderColor:'currentColor'}]});
    const base='import "lib/gui-typed-styles.mira"; Result (T,E) :: Ok (T) | Err (E);';
    const one=base+'parse: x (Text) = validate: (x), as: (GUI Color); result = [(parse: "#abc"), (parse: "red")];';
    const twice=base+'parse: x (Text) = validate: (x), as: (GUI Color); parse again: x (Text) = validate: (x), as: (GUI Color); result = [(parse: "#abc"), (parse again: "red")];';
    const a=bridge.compile(one,target,null,false,null,true,true),b=bridge.compile(twice,target,null,false,null,true,true);
    assert.equal(a.ok,true,a.message);assert.equal(b.ok,true,b.message);
    const count=code=>(code.match(/(?:const |static \$)transitions = /g)||[]).length;
    assert.equal(count(a.output),1);assert.equal(count(b.output),2);
    console.log('0.106 grammar emission '+target+': one site '+Buffer.byteLength(a.output)+' bytes; two sites '+Buffer.byteLength(b.output)+' bytes');
  }
});


test('0.107 Studio cardinality and Style Layers enforce 32 without a runtime guard',()=>{
  const pre='import "lib/gui.mira"; import "lib/gui-typed-styles.mira"; p (GUI Style) = {};';
  for(const n of [0,1,32,33]){
    const source=pre+' layers (Style Layers) = ['+Array(n).fill('p').join(', ')+']; result = styled: (text: "Mira"), with styles: layers;';
    const checked=bridge.check(source);assert.equal(checked.ok,n<=32,checked.message);
    if(n>32)continue;
    const schema=JSON.parse(checked.output).find(x=>x.name==='layers').schema.base;
    assert.equal(schema.kind,'ListRefined');
    assert.equal(schema.length.upper,32);
    for(const target of ['js','php']){
      const built=bridge.compile(source,target,null,false,null,true,true);assert.equal(built.ok,true,built.message);
      assert.doesNotMatch(built.output,/Invalid list cardinality|__miraValidationValue/);
      const actual=target==='js'?JSON.stringify(runInNewContext(built.output+'\nresult',{})):spawnSync('php',['-r',built.output.replace(/^<\?php/,'')+'\necho json_encode($result);'],{encoding:'utf8'}).stdout;
      assert.equal(JSON.parse(actual).styles.length,n);
    }
  }
  const source='Result (T,E) :: Ok (T) | Err (E); Small :: [Number] where (length of: _) <= 2; parse: xs ([Number]) = validate: (xs), as: (Small); result = [(parse: [1]), (parse: [1, 2, 3])];';
  for(const target of ['js','php']){
    const built=bridge.compile(source,target,null,false,null,true,true);assert.equal(built.ok,true,built.message);
    const actual=target==='js'?JSON.stringify(runInNewContext(built.output+'\nresult',{})):spawnSync('php',['-r',built.output.replace(/^<\?php/,'')+'\necho json_encode($result);'],{encoding:'utf8'}).stdout;
    assert.deepEqual(JSON.parse(actual),[{tag:'Ok',value:[1]},{tag:'Err',value:'Invalid list cardinality'}]);
  }
});


test('Studio Usage Index: actual graph index call with source context',()=>{
 const report=JSON.parse(read('docs/usage/data.json'));
 const call=report.occurrences.find(x=>x.file==='lib/graph/graph.mira'&&x.symbol==='index:by:'&&x.caller==='index outgoing:');
 assert.ok(call);assert.equal(call.kind,'call');assert.equal(call.category,'native');
 assert.match(call.source,/index: \(g ~ edges\), by: \(edge source: _\);/);
 assert.equal(call.source.split('\n')[call.line-call.contextStart].trim(),'index: (g ~ edges), by: (edge source: _);');
 assert.ok(report.occurrences.some(x=>x.file===call.file&&x.symbol==='edge source:'&&x.kind==='section'&&x.line===call.line));
 assert.ok(report.files.every(f=>/^[0-9a-f]{64}$/.test(f.sha256)));
});


test('Usage Index page contains one group per canonical identity and escaped source',()=>{
 const report=JSON.parse(read('docs/usage/data.json')),html=read('docs/usage/index.html');
 assert.equal((html.match(/class="usage-group"/g)||[]).length,new Set(report.occurrences.map(x=>x.symbolId)).size);
 assert.equal((html.match(/class="usage-occurrence"/g)||[]).length,report.occurrences.length);
 assert.match(html,/data-symbol="native:index:by:"/);
 assert.match(html,/index: \(g ~ edges\), by: \(edge source: _\);/);
 assert.match(html,/&lt;= 0/);
});


test('Usage Index corpus covers catalog and composed knowledge without duplicate occurrences',()=>{
 const report=JSON.parse(read('docs/usage/data.json')),manifest=JSON.parse(readFileSync(resolve(root,'catalog/manifest.json'),'utf8'));
 assert.equal(report.schemaVersion,2);
 for(const e of manifest.examples){
  const unit=report.coverage.find(x=>x.id==='catalog:'+e.id);
  assert.equal(unit?.status,e.expect.kind==='error'?'expected-invalid':'parsed',e.id);
 }
 assert.ok(report.occurrences.some(x=>x.file==='docs/knowledge/model.mira'&&x.symbol==='reachable:from:'));
 assert.ok(report.occurrences.some(x=>x.file==='docs/knowledge/pilot.mira'&&x.symbol==='make node:value:'&&x.declaration.file==='lib/graph/graph.mira'));
 assert.ok(report.occurrences.some(x=>x.file==='docs/usage/view.mira'&&x.symbol==='index:by:'));
 const keys=report.occurrences.map(x=>JSON.stringify([x.file,x.line,x.column,x.kind,x.symbolId,x.caller]));
 assert.equal(new Set(keys).size,keys.length);
 for(const row of report.occurrences){
  const lines=readFileSync(resolve(root,row.file),'utf8').split(/\r?\n/);
  assert.equal(row.source,lines.slice(row.contextStart-1,row.contextEnd).join('\n'));
  assert.ok(row.units.length>0);
 }
 assert.ok(report.occurrences.some(x=>x.file==='lib/graph/graph.mira'&&x.units.includes('graph')&&x.units.includes('knowledge')));
 assert.ok(report.occurrences.some(x=>x.features.length>0));
});

test('Usage Index: checked JS/PHP view is byte-identical on real corpus and escaped fixture',async()=>{
 const {renderUsage}=await import('../scripts/render-usage.mjs');
 const report=JSON.parse(read('docs/usage/data.json'));
 const fixture={occurrences:[...report.occurrences,{symbolId:'fixture:<&',symbol:'<script>',category:'native',kind:'call',caller:'a&b',file:'fixture.mira',line:1,column:1,contextStart:1,source:'<script>"\'&</script>',url:null}]};
 const js=renderUsage(root,bridge,fixture,'js'),php=renderUsage(root,bridge,fixture,'php');
 assert.equal(php,js);
 assert.match(js,/&lt;script&gt;&quot;&#39;&amp;&lt;\/script&gt;/);
});


test('Usage Index feature links: explicit selectors point to real native groups',()=>{
 const reference=JSON.parse(read('reference.json')),report=JSON.parse(read('docs/usage/data.json')),html=read('docs/usage/index.html');
 const features=reference.features.filter(f=>f.usageSelectors?.length);
 assert.ok(features.some(f=>f.id==='native-sequences'&&f.usageSelectors.includes('index:by:')));
 for(const feature of features)for(const selector of feature.usageSelectors){
  assert.ok(report.occurrences.some(x=>x.symbolId==='native:'+selector),feature.id+' / '+selector);
  assert.ok(html.includes('id="usage-native:'+selector+'"'),selector);
 }
});


test('Knowledge Graph joins current code evidence and historical pilot with JS/PHP parity',async()=>{
 const {buildKnowledgeGraph}=await import('../scripts/build-knowledge-graph.mjs');
 const usage=JSON.parse(read('docs/usage/data.json')),report=JSON.parse(read('docs/knowledge/graph.json'));
 assert.deepEqual(buildKnowledgeGraph(root,bridge,usage,'php'),report);
 assert.equal(report.valid,true);
 assert.deepEqual(report.invalidRelations,[]);
 const nodes=new Map(report.graph.nodes.map(n=>[n.id,n]));
 assert.equal(nodes.size,report.graph.nodes.length);
 const edges=report.graph.edges;
 assert.equal(new Set(edges.map(e=>e.id)).size,edges.length);
 assert.ok(edges.every(e=>nodes.has(e.source)&&nodes.has(e.target)));
 assert.equal(edges.filter(e=>e.relation.tag==='Contains'||e.relation==='Contains').length,usage.occurrences.length);
 for(const r of usage.occurrences){
  const id='occurrence:'+r.occurrenceId;
  assert.ok(nodes.has(id));assert.ok(nodes.has('symbol:'+r.symbolId));assert.ok(nodes.has('source:'+r.file));
  assert.ok(edges.some(e=>e.source==='source:'+r.file&&e.target===id));
  assert.ok(edges.some(e=>e.source===id&&e.target==='symbol:'+r.symbolId));
  for(const f of r.features)assert.ok(edges.some(e=>e.source===id&&e.target==='feature:'+f));
 }
 assert.ok(edges.some(e=>e.source==='feature:native-sequences'&&e.target==='symbol:native:index:by:'));
 assert.ok(nodes.has('pr-126'));assert.ok(nodes.has('proposal-TOOL-01'));
 assert.ok(edges.some(e=>e.source==='pr-173'&&e.target==='proposal-TOOL-01'));
});


test('Knowledge Graph neighborhood HTML is generated in checked Mira on JS and PHP',async()=>{
 const {buildKnowledgeGraph}=await import('../scripts/build-knowledge-graph.mjs');
 const usage=JSON.parse(read('docs/usage/data.json')),report=JSON.parse(read('docs/knowledge/graph.json'));
 const {html,...php}=buildKnowledgeGraph(root,bridge,usage,'php',true);
 assert.deepEqual(php,report);
 const {html:js}=buildKnowledgeGraph(root,bridge,usage,'js',true);
 assert.equal(js,html);
 assert.equal((html.match(/class="kg-node"/g)||[]).length,report.graph.nodes.length);
 assert.equal((html.match(/class="kg-neighbor"/g)||[]).length,2*report.graph.edges.length);
 const ids=new Set([...html.matchAll(/id="(node-[A-Za-z0-9_-]+)"/g)].map(m=>m[1]));
 assert.equal(ids.size,report.graph.nodes.length);
 for(const m of html.matchAll(/href="#(node-[A-Za-z0-9_-]+)"/g))assert.ok(ids.has(m[1]),m[1]);
 assert.match(html,/usage-native%3Aindex%3Aby%3A/);
});


test('Studio explicit function types: checked compiler parity and errors',()=>{
 const source="apply twice: value (Number), with: f ((Number) -> Number) -> Number =\n  (value >> f) >> f;\ndouble ((Number) -> Number) = {x | x * 2};\nresult = apply twice: 3, with: double;\n";
 for(const target of ['js','php']){
  const built=bridge.compile(source,target,null,false,null,true);assert.equal(built.ok,true,built.message);
  const actual=target==='js'?JSON.stringify(runInNewContext(built.output+'\nresult',{})):spawnSync('php',['-r',built.output.replace(/^<\?php/,'')+'\necho json_encode($result);'],{encoding:'utf8'}).stdout;
  assert.equal(JSON.parse(actual),12);
  const bad=bridge.compile('f ((Number) -> Text) = {x | x+1};',target,null,false,null,true);assert.equal(bad.ok,false);
 }
});

test('Studio functional types: offline library, module aliases and actual executable example',()=>{
 const source=readFileSync(resolve(root,'examples/functional-types/App.mira'),'utf8');
 const name='__miraModule_v_'+Buffer.from('App / result').toString('hex').toUpperCase();
 for(const target of ['js','php']){
  const built=bridge.compile(source,target,null,false,null,true);assert.equal(built.ok,true,built.message);
  const actual=target==='js'?JSON.stringify(runInNewContext(built.output+'\n'+name,{})):spawnSync('php',['-r',built.output.replace(/^<\?php/,'')+'\necho json_encode($'+name+');'],{encoding:'utf8'}).stdout;
  assert.deepEqual(JSON.parse(actual),{selected:[3,7],mapped:[0,6,14],total:10,twice:12});
 }
 const report=bridge.exploreModules(source);assert.equal(report.ok,true,report.message);
 const lib=JSON.parse(report.output).interfaces.find(m=>m.module==='Functional / Types');
 assert.deepEqual(lib.typeAliases,[{name:'Action',arity:1},{name:'Predicate',arity:1},{name:'Reducer',arity:2},{name:'Transformation',arity:2}]);
 assert.deepEqual(lib.typeIdentities,[]);assert.deepEqual(lib.exports,[]);
 const snapshot=bridge.interfaces(source);assert.equal(snapshot.ok,true,snapshot.message);
 const surface=JSON.parse(snapshot.output).interfaces.find(m=>m.module==='Functional / Types').surface;
 assert.equal(surface.aliases.length,4);assert.deepEqual(surface.symbols,[]);
 assert.match(read('module-explorer.html'),/id="functional-example"/);
 assert.match(read('module-explorer.js'),/alias trasparente/);
 assert.ok(!read('module-explorer.js').includes('__MIRA_FUNCTIONAL_EXAMPLE__'));
});

test('Knowledge Graph historical import: exact source rows, states, associations and pilot evidence',()=>{
 const atlas=JSON.parse(readFileSync(resolve(root,'docs/evolution/data.json'),'utf8'));
 const evidence=JSON.parse(readFileSync(resolve(root,'docs/evolution/evidence.json'),'utf8'));
 const {graph,valid}=JSON.parse(read('docs/knowledge/graph.json'));
 assert.equal(valid,true);
 const nodes=new Map(graph.nodes.map(n=>[n.id,n.value]));
 const rel=(e,name)=>e.relation===name||e.relation.tag===name;
 const versions=atlas.ere.flatMap(e=>e.versioni);
 assert.equal(graph.nodes.filter(n=>n.id.startsWith('v-')).length,versions.length);
 for(const v of versions)assert.deepEqual(nodes.get('v-'+v.versione).value,{number:v.versione,description:v.innovazione});
 assert.equal(graph.nodes.filter(n=>n.id.startsWith('pr-')).length,evidence.pullRequest.length);
 for(const p of evidence.pullRequest){
  const {state,...info}=nodes.get('pr-'+p.numero).value;
  assert.deepEqual(info,{number:p.numero,title:p.titolo,url:p.url,createdAt:p.creata,version:p.versione,placement:p.collocazione});
  const tag=typeof state==='string'?state:state.tag;
  assert.equal(tag,p.stato==='integrata'?'Integrated':p.stato==='aperta'?'Open':'Closed');
  if(p.integrata===null)assert.ok(typeof state==='string'||!Object.hasOwn(state,'value'));
  else assert.equal(state.value,p.integrata);
  const association=graph.edges.filter(e=>e.source==='pr-'+p.numero&&rel(e,'Associated'));
  assert.deepEqual(association.map(e=>e.target),nodes.has('v-'+p.versione)?['v-'+p.versione]:[]);
 }
 assert.equal(graph.nodes.filter(n=>n.id.startsWith('proposal-')).length,evidence.questioni.length);
 for(const q of evidence.questioni)assert.deepEqual(nodes.get('proposal-'+q.id).value,{code:q.id,status:q.statoStorico,origin:q.origine,description:q.testo,source:q.fonte});
 assert.equal(graph.edges.filter(e=>rel(e,'Successor')).length,versions.length-1);
 for(let i=1;i<versions.length;i++)assert.ok(graph.edges.some(e=>rel(e,'Successor')&&e.source==='v-'+versions[i-1].versione&&e.target==='v-'+versions[i].versione));
 for(const [version,qs] of Object.entries(evidence.questioniPerVersione))for(const q of qs)
  assert.ok(graph.edges.some(e=>rel(e,'Question At')&&e.source==='proposal-'+q&&e.target==='v-'+version));
 assert.ok(!nodes.has('v-0.109'));
 assert.ok(graph.edges.some(e=>rel(e,'Documents')&&e.source==='pr-127'&&e.target==='v-0.89.3'));
 assert.ok(graph.edges.some(e=>rel(e,'Resumes')&&e.source==='pr-173'&&e.target==='proposal-TOOL-01'));
});

test('Knowledge Graph planning import: payloads and relations match every atlas and journey row',()=>{
 const atlas=JSON.parse(readFileSync(resolve(root,'docs/evolution/data.json'),'utf8'));
 const evidence=JSON.parse(readFileSync(resolve(root,'docs/evolution/evidence.json'),'utf8'));
 const journeys=JSON.parse(readFileSync(resolve(root,'docs/journeys/paths.json'),'utf8'));
 const {graph,valid}=JSON.parse(read('docs/knowledge/graph.json'));
 assert.equal(valid,true);
 const nodes=new Map(graph.nodes.map(n=>[n.id,n.value]));
 const edge=(source,target,kind)=>assert.ok(graph.edges.some(e=>e.source===source&&e.target===target&&(e.relation===kind||e.relation.tag===kind)),[source,target,kind].join(' '));
 const counts={'Era':atlas.ere.length,'Branch':atlas.albero.rami.length,'Roadmap':atlas.roadmap.length,'Journey':journeys.percorsi.length,'Design Step':journeys.percorsi.flatMap(p=>p.passi).length};
 for(const [kind,count] of Object.entries(counts))assert.equal(graph.nodes.filter(n=>n.value.tag===kind).length,count,kind);
 for(const e of atlas.ere){
  const id='era-'+e.id;
  assert.deepEqual(nodes.get(id).value,{id:e.id,title:e.titolo,dates:e.date,range:e.intervallo,comment:e.commento,versions:e.versioni.map(v=>v.versione)});
  for(const v of e.versioni)edge(id,'v-'+v.versione,'Era Member');
 }
 for(const b of atlas.albero.rami){
  assert.deepEqual(nodes.get(b.id).value,{id:b.id,origin:b.origine,anchor:b.ancoraggio,title:b.titolo,status:b.stato,planned:b.versioneIpotizzata??'',destination:b.destinazione,source:b.fonte,kind:b.tipo,note:b.nota??''});
  edge(b.id,'v-'+b.origine,'Branch Origin');edge(b.id,b.destinazione,'Branch Destination');
  for(const n of evidence.prPerRamo[b.id]??[])edge(b.id,'pr-'+n,'Branch Evidence');
  for(const q of evidence.questioniPerRamo[b.id]??[])edge(b.id,'proposal-'+q,'Branch Question');
 }
 for(const r of atlas.roadmap)assert.deepEqual(nodes.get(r.id).value,{id:r.id,title:r.titolo,origin:r.origine,status:r.stato,achieved:r.realizzato,remaining:r.daCompletare});
 for(const p of journeys.percorsi){
  const id='journey-'+p.id;
  assert.deepEqual(nodes.get(id).value,{id:p.id,title:p.titolo,anchor:p.dopo,outcome:p.esito,order:p.ordine,source:p.fonte,prs:p.pr,steps:p.passi.map(s=>s.id)});
  edge(id,'pr-'+p.dopo,'Journey Anchor');
  for(const n of p.pr)edge(id,'pr-'+n,'Journey PR');
  for(const s of p.passi){
   const step='idea-'+s.id;
   assert.deepEqual(nodes.get(step).value,{id:s.id,title:s.titolo,questions:s.questioni,resumedBy:s.realizzatoPiuTardi});
   edge(id,step,'Journey Step');
   for(const q of s.questioni)edge(step,'proposal-'+q,'Step Question');
   for(const n of s.realizzatoPiuTardi)edge('pr-'+n,step,'Step Resumption');
  }
 }
 assert.ok(!nodes.has('v-0.109'));
});


test('Atelier UI Lab is standalone and available offline',()=>{
  const html=read('atelier-lab.html');
  assert.match(read('index.html'),/href="\.\/atelier-lab\.html"/);
  assert.match(read('theme-lab.html'),/href="\.\/atelier-lab\.html"/);
  assert.match(read('sw.js'),/endsWith\('\/atelier-lab\.html'\)/);
  assert.ok(read('sw.js').includes("'./atelier-lab.html'"));
  assert.match(html,/href="\.\/index\.html"/);
  for(const id of ['gallery','inspector','cms','remote','form'])assert.ok(html.includes('id="'+id+'"'));
  assert.deepEqual([...html.matchAll(/<script\b[^>]*src="([^"]+)"/g)].map(m=>m[1]),['./atelier-feedback.js']);
  assert.doesNotMatch(html,/<link\b[^>]*href\s*=/i);
  assert.ok(html.includes(read('atelier-tokens.css')),'published lab embeds canonical tokens');
  assert.ok(read('sw.js').includes("'./atelier-tokens.css'"));
  assert.ok(read('sw.js').includes("'./studio-atelier.css'"));
  assert.match(read('index.html'),/href="\.\/studio-atelier\.css"/);
  assert.ok(read('sw.js').includes("'./atelier-feedback.js'"));
  new Function(read('atelier-feedback.js'));
  for(const match of html.matchAll(/<script>([\s\S]*?)<\/script>/g))new Function(match[1]);
});

test('semantic source report preserves lexer spans and canonical selector identity',()=>{
 const src='# note 😀\r\nadd: a, and: b = a + b;\nlabel = "a\\n<&>";\nresult = add 2 and 3;';
 const response=bridge.semanticTokens(src);
 assert.equal(response.ok,true,response.message);
 const report=JSON.parse(response.output);
 assert.equal(report.resolution,'resolved-selectors');
 const lines=src.split('\n');
 const spelling=r=>lines[r.line-1].slice(r.column-1,r.endColumn-1);
 const comment=report.ranges.find(r=>r.kind==='comment');
 assert.equal(spelling(comment),'# note 😀\r');
 const literal=report.ranges.find(r=>r.kind==='string');
 assert.equal(spelling(literal),'"a\\n<&>"');
 const call=report.ranges.find(r=>r.kind==='selector-declared');
 assert.equal(call.symbol,'add:and:');
 assert.equal(spelling(call),'add');
 assert.equal(call.declaration.line,2);
 const unresolved=bridge.semanticTokens('result = unknown;');
 assert.equal(unresolved.ok,true,unresolved.message);
 assert.equal(JSON.parse(unresolved.output).resolution,'lexical');
 assert.equal(bridge.semanticTokens('result = @;').ok,false);
});

test('semantic HTML projection escapes text and attributes and rejects bad ranges',async()=>{
 const {renderSemanticCode}=await import('../scripts/render-semantic-code.mjs');
 const row=(kind,line,column,endColumn,extra={})=>({kind,line,column,endLine:line,endColumn,...extra});
 const render=(s,ranges)=>renderSemanticCode(s,{schemaVersion:1,ranges});
 const s='# 😀\r\n  x = "<&>";\n';
 assert.equal(render(s,[row('comment',1,1,6),row('word',2,3,4),row('operator',2,5,6),row('string',2,7,12)]),'<span class="mira-semantic-comment"># 😀\r</span>\n  x <span class="mira-semantic-operator">=</span> <span class="mira-semantic-string">&quot;&lt;&amp;&gt;&quot;</span>;\n');
 assert.equal(render('call',[row('selector-declared',1,1,5,{symbol:'"<&>\''})]),'<span class="mira-semantic-selector-declared" title="&quot;&lt;&amp;&gt;&#39;">call</span>');
 assert.equal(render('',[]),'');assert.equal(render('<&>\n',[]),'&lt;&amp;&gt;\n');
 for(const ranges of [[row('word',1,1,3),row('word',1,2,4)],[row('word',1,1,8)],[row('bad',1,1,2)],[row('word',1,1,1)]])assert.throws(()=>render('abc',ranges));
});

test('semantic highlighting follows all winning selector labels, not argument spelling',()=>{
 const src=[
  'add value: x, and: y = x + y;',
  'and = 3;',
  'first = add value 2 and 3;',
  'second = add value: (add value 1 and 2), and: and;',
  'third = add value: _, and: 4;'
 ].join('\n');
 const response=bridge.semanticTokens(src);
 assert.equal(response.ok,true,response.message);
 const report=JSON.parse(response.output);
 assert.equal(report.resolution,'resolved-selectors',JSON.stringify(report.diagnostic));
 const lines=src.split('\n');
 const tokens=report.ranges.filter(r=>r.kind==='selector-declared');
 const spelling=r=>lines[r.line-1].slice(r.column-1,r.endColumn-1);
 const on=line=>tokens.filter(r=>r.line===line).map(spelling);
 assert.deepEqual(on(3),['add','value','and']);
 assert.deepEqual(on(4),['add','value',':','add','value','and','and',':']);
 assert.deepEqual(on(5),['add','value',':','and',':']);
 assert.ok(tokens.every(r=>r.symbol==='add value:and:'&&r.declaration.line===1));
 assert.ok(tokens.filter(r=>r.line===5).every(r=>r.usage==='section'));
 assert.equal(report.ranges.filter(r=>r.line===4&&r.kind==='binding-global'&&spelling(r)==='and').length,1);
 const native=bridge.semanticTokens('result = length of: [1,2];');
 assert.equal(native.ok,true,native.message);
 assert.deepEqual(JSON.parse(native.output).ranges.filter(r=>r.kind==='selector-native').map(r=>'result = length of: [1,2];'.slice(r.column-1,r.endColumn-1)),['length','of',':']);
});

test('semantic lexical identities distinguish shadowing, captured locals and restored outer scope',()=>{
 const src=[
  'outer: x = {x | x + 1};',
  'result = 2 >> { outer value |',
  '  local value = outer value + 1;',
  '  nested = 4 >> {outer value | local value + outer value};',
  '  local value + outer value + nested',
  '};'
 ].join('\n');
 const response=bridge.semanticTokens(src);
 assert.equal(response.ok,true,response.message);
 const report=JSON.parse(response.output);
 assert.equal(report.resolution,'resolved-selectors',JSON.stringify(report.diagnostic));
 const binding=report.ranges.filter(r=>r.kind.startsWith('binding-'));
 const at=(line,name,usage)=>binding.filter(r=>r.line===line&&r.symbol===name&&r.usage===usage);
 const id=rows=>{assert.ok(rows.length>0);assert.equal(new Set(rows.map(r=>r.bindingId)).size,1);return rows[0].bindingId;};
 const outer=id(at(2,'outer value','declaration'));
 const inner=id(at(4,'outer value','declaration'));
 assert.notEqual(outer,inner);
 assert.equal(id(at(3,'outer value','reference')),outer);
 assert.equal(id(at(4,'outer value','reference')),inner);
 assert.equal(id(at(5,'outer value','reference')),outer);
 const local=id(at(3,'local value','declaration'));
 assert.equal(id(at(4,'local value','reference')),local);
 assert.equal(id(at(5,'local value','reference')),local);
 const xs=at(1,'x','declaration');assert.equal(new Set(xs.map(r=>r.bindingId)).size,2);
 assert.equal(id(at(1,'x','reference')),xs[1].bindingId);
});

test('semantic global bindings retain canonical declarations across module aliases',()=>{
 const modules=JSON.stringify({
  'Music / Fees':'module Music / Fees; interface base rate; implementation\nbase rate = 30;',
  'Other / Fees':'module Other / Fees; interface base rate; implementation\nbase rate = 40;'
 });
 const src=[
  'module App;',
  'import Music / Fees {base rate => hourly rate;};',
  'import Other / Fees {base rate => other rate;};',
  'base rate = 10;',
  'sum: first value = first value + base rate;',
  'result = hourly rate + other rate + base rate;'
 ].join('\n');
 const response=bridge.semanticTokens(src,null,modules);
 assert.equal(response.ok,true,response.message);
 const report=JSON.parse(response.output);
 assert.equal(report.resolution,'resolved-selectors',JSON.stringify(report.diagnostic));
 const globals=report.ranges.filter(r=>r.kind==='binding-global');
 const at=(line,name,usage)=>globals.filter(r=>r.line===line&&r.symbol===name&&r.usage===usage);
 const id=rows=>{assert.equal(rows.length,2);assert.equal(new Set(rows.map(r=>r.bindingId)).size,1);return rows[0].bindingId;};
 const local=id(at(4,'App / base rate','declaration'));
 assert.equal(id(at(5,'App / base rate','reference')),local);
 assert.equal(id(at(6,'App / base rate','reference')),local);
 const a=at(6,'Music / Fees / base rate','reference'),b=at(6,'Other / Fees / base rate','reference');
 assert.notEqual(id(a),id(b));
 assert.notEqual(id(a),local);
 assert.ok(a.every(r=>r.declaration.file!==null&&r.declaration.line===2));
 assert.ok(b.every(r=>r.declaration.file!==null&&r.declaration.line===2));
 assert.notEqual(a[0].declaration.file,b[0].declaration.file);
 const parameters=report.ranges.filter(r=>r.kind==='binding-parameter'&&r.line===5&&r.symbol==='first value');
 assert.equal(parameters.filter(r=>r.usage==='declaration').length,2);
 assert.equal(parameters.filter(r=>r.usage==='reference').length,2);
 assert.equal(new Set(parameters.map(r=>r.bindingId)).size,1);
});

test('semantic source types use final inference and distinguish polymorphic call sites',()=>{
 const src=[
  'double: x = x * 2;',
  'identity: x = x;',
  'lesson = {hours: 2};',
  'result = double: (lesson ~ hours);',
  'word = identity: "ok";',
  'number = identity: 7;'
 ].join('\n');
 const response=bridge.semanticTokens(src);
 assert.equal(response.ok,true,response.message);
 const report=JSON.parse(response.output);
 assert.equal(report.resolution,'resolved-selectors');
 assert.equal(report.typing,'checked',JSON.stringify(report.typeDiagnostic));
 const inferred=JSON.parse(bridge.check(src).output);
 for(const d of report.types.declarations)
  assert.equal(d.type,inferred.find(x=>x.name===d.name).type);
 const typeAt=(line,kind)=>{
  const rows=report.types.expressions.filter(x=>x.line===line&&x.kind===kind);
  assert.equal(rows.length,1,JSON.stringify(rows));return rows[0].type;
 };
 assert.equal(typeAt(1,'reference'),'Number');
 assert.equal(typeAt(4,'field'),'Number');
 assert.equal(typeAt(4,'call-result'),'Number');
 assert.equal(typeAt(5,'call-result'),'Text');
 assert.equal(typeAt(6,'call-result'),'Number');
 assert.equal(report.ranges.find(x=>x.line===4&&x.symbol==='double:'&&x.inferredType).typeRole,'call-result');
 const source='result = 1 + "text";';
 const invalid=JSON.parse(bridge.semanticTokens(source).output);
 assert.equal(invalid.resolution,'resolved-selectors');
 assert.equal(invalid.typing,'error');
 assert.equal(invalid.types,null);
 assert.equal(invalid.typeDiagnostic.code,'type_error');
 assert.ok(invalid.ranges.some(x=>x.kind==='string'));
 assert.ok(invalid.ranges.some(x=>x.kind==='binding-global'));
 assert.ok(invalid.ranges.every(x=>x.inferredType===undefined));
 const unresolved=JSON.parse(bridge.semanticTokens('result = unknown;').output);
 assert.equal(unresolved.typing,'unavailable');
});

test('semantic declaration navigation uses source identity rather than spelling',async()=>{
 const src=[
  'add value: x, and: y = x + y;',
  'result = add value 2 and 3;',
  'nested = 1 >> {x | 2 >> {x | x}};'
 ].join('\n');
 const report=JSON.parse(bridge.semanticTokens(src).output);
 assert.equal(report.typing,'checked',JSON.stringify(report.typeDiagnostic));
 const declarations=report.ranges.filter(r=>r.kind==='selector-declaration');
 assert.deepEqual(declarations.map(r=>src.split('\n')[r.line-1].slice(r.column-1,r.endColumn-1)),['add','value',':','and',':']);
 assert.ok(declarations.every(r=>r.symbol==='add value:and:'&&r.usage==='declaration'));
 const {renderSemanticCode}=await import('../scripts/render-semantic-code.mjs');
 const html=renderSemanticCode(src,report,{idPrefix:'snippet'});
 assert.match(html,/id="snippet-decl-1-1"/);
 assert.equal([...html.matchAll(/href="#snippet-decl-1-1"/g)].length,3);
 const refs=[...html.matchAll(/href="#([^"]+)"/g)].map(x=>x[1]);
 const ids=[...html.matchAll(/id="([^"]+)"/g)].map(x=>x[1]);
 assert.equal(new Set(ids).size,ids.length);
 assert.ok(refs.every(x=>ids.includes(x)));
 assert.ok(!renderSemanticCode(src,report,{idPrefix:'second'}).includes('snippet-decl'));
 assert.throws(()=>renderSemanticCode(src,report,{idPrefix:'"><script>'}));
 const external='module App; import Fees {rate;}; result = rate;';
 const foreign=JSON.parse(bridge.semanticTokens(external,null,JSON.stringify({Fees:'module Fees; interface rate; implementation rate = 30;'})).output);
 assert.equal(foreign.resolution,'resolved-selectors');
 const imported=foreign.ranges.find(x=>x.symbol==='Fees / rate');
 assert.ok(imported&&imported.declaration.file!==null);
 assert.doesNotMatch(renderSemanticCode(external,foreign,{idPrefix:'external'}),/href="#/);
});


// Compiled documents import shared libraries and may exceed the OS per-argument limit.
// Feed the generated PHP over stdin, preserving strict_types and the same executable.
function runDocPhp(program) {
 const executed=spawnSync('php',[],{input:'<?php\n'+program,encoding:'utf8',timeout:5000});
 assert.ifError(executed.error);
 assert.equal(executed.signal,null,'PHP terminated by signal');
 return executed;
}

let docEnv;
async function docEnvironment(){
 if(!docEnv){
  const {createDocStaticEnvironment}=await import('../scripts/doc-static-host.mjs');
  const model=readFileSync(resolve(root,'docs/mira-doc/checkpoint-model.mira'),'utf8');
  const library=readFileSync(resolve(root,'lib/doc.mira'),'utf8');
  const source=readFileSync(resolve(root,'docs/mira-doc/checkpoint.mira'),'utf8');
  const modules=JSON.stringify({'lib/doc.mira':library,'docs/mira-doc/checkpoint-model.mira':model});
  const grammarBaseModules=JSON.stringify({...JSON.parse(modules),
   'lib/syntax-grammar.mira':readFileSync(resolve(root,'lib/syntax-grammar.mira'),'utf8'),
   'lib/syntax-grammar-example.mira':readFileSync(resolve(root,'lib/syntax-grammar-example.mira'),'utf8'),
   ...Object.fromEntries(["lib/syntax-grammar-token.mira","lib/syntax-grammar-runtime.mira","lib/syntax-grammar-projection.mira","lib/syntax-grammar-generated-runtime.mira","lib/syntax-grammar-network.mira","lib/syntax-grammar-analysis.mira","lib/syntax-grammar-interpreter.mira","lib/syntax-grammar-parenthetic.mira"].map(path=>[path,readFileSync(resolve(root,path),'utf8')]))});
  const grammarModules=buildGrammarSpecialization(root,bridge,grammarBaseModules).modules;
  docEnv=createDocStaticEnvironment(bridge,[
   {key:'checkpoint',source,modules,stateVersion:1},
   {key:'note',source:readFileSync(resolve(root,'docs/mira-doc/note.mira'),'utf8'),modules},
   {key:'grammar-explorer',source:readFileSync(resolve(root,'docs/mira-doc/grammar-explorer.mira'),'utf8'),modules:grammarModules,stateVersion:1}
  ]);
 }
 return docEnv;
}
test('static Mira Doc renders the same safe HTML on JS and PHP',async()=>{
 const {docStaticManifest,docStaticHost,docStaticPhpHost}=await docEnvironment();
 const library=readFileSync(resolve(root,'lib/doc-static.mira'),'utf8');
 const modules=JSON.stringify({'lib/doc-static.mira':library,'lib/graph/graph.mira':readFileSync(resolve(root,'lib/graph/graph.mira'),'utf8'),'docs/mira-doc/checkpoint-model.mira':readFileSync(resolve(root,'docs/mira-doc/checkpoint-model.mira'),'utf8')});
 const example=readFileSync(resolve(root,'docs/mira-doc/static-example.mira'),'utf8');
 const attack='<script>alert("x")</script> & \' 🎸';
 const hostile='import "lib/doc-static.mira";\nresult = render document: [(Heading: '+JSON.stringify(attack)+'), (Paragraph: '+JSON.stringify(attack)+'), (Code: '+JSON.stringify(attack)+'), (Summary: [{heading: '+JSON.stringify(attack)+', body: '+JSON.stringify(attack)+', note: '+JSON.stringify(attack)+'}])];';
 const header='import "lib/doc-static.mira"; result = render document: ';
 const section=(id,heading,blocks)=>'(Section: {id: '+JSON.stringify(id)+', heading: '+JSON.stringify(heading)+', blocks: ['+blocks.join(',')+']})';
 let deepest='(Heading: "Bottom")';
 for(let i=5;i>=1;i--)deepest=section('level-'+i,'Level '+i,[deepest]);
 const nested=header+'['+section('root',attack,['(Group: ['+section('child','Child',[]) +'])',deepest])+'];';
 const safeUrl='https://example.org/path?a=1&b="x"';
 const unsafeUrls=['javascript:alert(1)','data:text/html,x','//example.org','http://example.org','https://','https://example.org\\path','https://example.org\n/path','https://user@example.org',' https://example.org'];
 const link=(url,label)=>'(ExternalLink: {label: '+JSON.stringify(label)+', url: '+JSON.stringify(url)+'})';
 const inline=header+'[(RichParagraph: [(Plain: '+JSON.stringify(attack)+'), (Strong: [(Emphasis: [(InlineCode: '+JSON.stringify(attack)+')])]), '+link(safeUrl,attack)+','+unsafeUrls.map(url=>link(url,'blocked')).join(',')+'])];';
 for(const src of [example,hostile,nested,inline,'import "lib/doc-static.mira"; result = render document: [];']){
  const js=bridge.compile(src,'js',docStaticManifest,false,modules,true);
  const php=bridge.compile(src,'php',docStaticManifest,false,modules,true);
  assert.equal(js.ok,true,js.message);
  assert.equal(php.ok,true,php.message);
  const result=runInNewContext(js.output+'\nresult',{__miraHost:docStaticHost},{timeout:2000});
  if(src===example)assert.equal(result.errors.length,0);
  const html=src===example?result.html:result;
  const program=php.output.replace(/^<\?php/,'').replace('declare(strict_types=1);','declare(strict_types=1);'+docStaticPhpHost)+(src===example?'\necho $result["html"];':'\necho $result;');
  const executed=runDocPhp(program);
  assert.equal(executed.status,0,executed.stderr);
  assert.equal(html,executed.stdout);
  if(src===hostile){
   const escaped=docStaticHost['doc escape:'](attack);
   assert.equal(html.split(escaped).length-1,6);
   assert.doesNotMatch(html,/<script\b/);
   assert.ok(html.includes('<pre><code>'));
  }else if(src===inline){
   const escaped=docStaticHost['doc escape:'](attack);
   assert.ok(html.includes('<strong><em><code>'+escaped+'</code></em></strong>'));
   assert.ok(html.includes('<a href="https://example.org/path?a=1&amp;b=&quot;x&quot;">'+escaped+'</a>'));
   assert.equal([...html.matchAll(/<a href=/g)].length,1);
   assert.equal(html.split('blocked').length-1,unsafeUrls.length);
   assert.doesNotMatch(html,/<script\b/);
  }else if(src===nested){
   assert.ok(html.includes('<h3>'+docStaticHost['doc escape:'](attack)+'</h3>'));
   assert.ok(html.includes('<div class="mira-doc-group"><section class="mira-doc-section" id="mira-doc-child"><h4>Child</h4></section></div>'));
   assert.ok(html.includes('<h4>Level 1</h4>'));
   assert.ok(html.includes('<h5>Level 2</h5>'));
   assert.ok(html.includes('<h6>Level 3</h6>'));
   assert.ok(html.includes('<h6>Bottom</h6>'));
   assert.doesNotMatch(html,/<h[7-9]|<script\b/);
  }else if(src===example){
   assert.match(html,/<h3>Un documento è un valore<\/h3>/);
   assert.match(html,/<pre><code>result = 2 &lt; 3;<\/code><\/pre>/);
   assert.equal([...html.matchAll(/<ul class="summary">([\s\S]*?)<\/ul>/g)].flatMap(m=>[...m[1].matchAll(/<li>/g)]).length,3);
   assert.ok(html.includes('<a href="#mira-doc-structure">la struttura gerarchica</a>'));
   assert.ok(html.includes('<a href="#mira-doc-structure">Struttura gerarchica</a><ol><li><a href="#mira-doc-composition">Un componente riutilizzabile</a></li></ol>'));
  }else assert.equal(html,'');
 }
 const checkedHeader='import "lib/doc-static.mira"; result = render checked document: ';
 const ref=(id)=>'(RichParagraph: [(Strong: [(InternalLink: {label: "reference", id: '+JSON.stringify(id)+'})])])';
 const cases=[
  {blocks:[section('same','First',[]),section('same','Second',[])],error:'Duplicate section: same'},
  {blocks:[ref('missing')],error:'Missing section: missing'},
  {blocks:[section('bad id','Invalid',[])],error:'Invalid anchor: bad id'},
  {blocks:[section('bad\n','Invalid',[])],error:'Invalid anchor: bad\n'},
  {blocks:[ref('later'),section('later','Renamed',[])],error:null}
 ];
 for(const item of cases){
  const source=checkedHeader+'['+item.blocks.join(',')+'];';
  const js=bridge.compile(source,'js',docStaticManifest,false,modules,true);
  const php=bridge.compile(source,'php',docStaticManifest,false,modules,true);
  assert.equal(js.ok,true,js.message);assert.equal(php.ok,true,php.message);
  const report=JSON.parse(JSON.stringify(runInNewContext(js.output+'\nresult',{__miraHost:docStaticHost},{timeout:2000})));
  const program=php.output.replace(/^<\?php/,'').replace('declare(strict_types=1);','declare(strict_types=1);'+docStaticPhpHost)+'\necho json_encode($result,JSON_THROW_ON_ERROR);';
  const executed=runDocPhp(program);
  assert.equal(executed.status,0,executed.stderr);assert.deepEqual(JSON.parse(executed.stdout),report);
  if(item.error){assert.equal(report.html,'');assert.ok(report.errors.includes(item.error));}
  else {assert.deepEqual(report.errors,[]);assert.ok(report.html.includes('href="#mira-doc-later"'));assert.ok(report.html.includes('id="mira-doc-later"'));}
 }
 for(const src of ['result = render document: [1];','result = Heading: 2;','result = Summary: [{heading: "x", body: "y"}];','result = Section: {id: "x", heading: "x", blocks: [1]};','result = Section: {heading: "x", blocks: []};','result = Group: [1];','result = RichParagraph: [(Heading: "x")];','result = Strong: [1];','result = ExternalLink: {label: "x", url: 1};']){
  const checked=bridge.compile('import "lib/doc-static.mira"; '+src,'js',docStaticManifest,false,modules,true);
  assert.equal(checked.ok,false,src);
 }
});

test('static Mira Doc tables: typed projection, escaped HTML, rectangularity and JS/PHP parity',async()=>{
 const {docStaticManifest,docStaticHost,docStaticPhpHost}=await docEnvironment();
 const modules=JSON.stringify({'lib/doc-static.mira':readFileSync(resolve(root,'lib/doc-static.mira'),'utf8'),'lib/graph/graph.mira':readFileSync(resolve(root,'lib/graph/graph.mira'),'utf8'),'docs/mira-doc/checkpoint-model.mira':readFileSync(resolve(root,'docs/mira-doc/checkpoint-model.mira'),'utf8')});
 const header='import "lib/doc-static.mira"; ';
 const valid='result = render checked document: [(TableBlock: {caption:"<x>", headers:["A & B","C"], rows:[["<script>","ok"],["","2"]]})];';
 const empty='result = render checked document: [(TableBlock: {caption:"Empty", headers:["A"], rows:[]})];';
 const bad='result = render checked document: [(Section: {id:"x",heading:"X",blocks:[(Group: [(TableBlock: {caption:"Bad",headers:["A","B"],rows:[["one"]]})])]})];';
 const noColumns='result = render checked document: [(TableBlock: {caption:"Bad",headers:[],rows:[]})];';
 const projected=readFileSync(resolve(root,'docs/mira-doc/static-example.mira'),'utf8');
 for(const [src,error] of [[header+valid,null],[header+empty,null],[header+bad,"Table row width differs from headers"],[header+noColumns,"Table requires at least one column"],[projected,null]]){
  const js=bridge.compile(src,'js',docStaticManifest,false,modules,true);
  const php=bridge.compile(src,'php',docStaticManifest,false,modules,true);
  assert.equal(js.ok,true,js.message);assert.equal(php.ok,true,php.message);
  const report=JSON.parse(JSON.stringify(runInNewContext(js.output+'\nresult',{__miraHost:docStaticHost},{timeout:2000})));
  const program=php.output.replace(/^<\?php/,'').replace('declare(strict_types=1);','declare(strict_types=1);'+docStaticPhpHost)+'\necho json_encode($result,JSON_THROW_ON_ERROR);';
  const executed=runDocPhp(program);
  assert.equal(executed.status,0,executed.stderr);assert.deepEqual(JSON.parse(executed.stdout),report);
  if(error){assert.equal(report.html,'');assert.ok(report.errors.includes(error));}
  else {assert.deepEqual(report.errors,[]);assert.ok(report.html.includes('<th scope="col">'));assert.ok(report.html.includes('<caption>'));assert.doesNotMatch(report.html,/<script\\b/);}
  if(src===header+valid){assert.ok(report.html.includes('<caption>&lt;x&gt;</caption>'));assert.ok(report.html.includes('<th scope="col">A &amp; B</th>'));assert.ok(report.html.includes('<td>&lt;script&gt;</td>'));}
  if(src===header+empty)assert.ok(report.html.includes('<tbody></tbody>'));
  if(src===projected)assert.ok(report.html.includes('<td>TableBlock</td>'));
 }
 for(const src of [
  'result = TableBlock: {caption:"X",headers:["A"],rows:[[1]]};',
  'result = doc table: "X", rows: [{name:"Ada"}], columns:[{heading:"Bad",cell:{r | r ~ missing}}];',
  'result = doc table: "X", rows: [{name:"Ada"}], columns:[{heading:"Bad",cell:{r | 1}}];'
 ])for(const target of ['js','php']){
  const checked=bridge.compile(header+src,target,docStaticManifest,false,modules,true);assert.equal(checked.ok,false,src);
 }
});

test('static Mira Doc metric and comparison: semantic structure, escaped evidence, JS/PHP parity',async()=>{
 const {docStaticManifest,docStaticHost,docStaticPhpHost}=await docEnvironment();
 const modules=JSON.stringify({'lib/doc-static.mira':readFileSync(resolve(root,'lib/doc-static.mira'),'utf8'),'lib/graph/graph.mira':readFileSync(resolve(root,'lib/graph/graph.mira'),'utf8'),'docs/mira-doc/checkpoint-model.mira':readFileSync(resolve(root,'docs/mira-doc/checkpoint-model.mira'),'utf8')});
 const header='import "lib/doc-static.mira"; ';
 const valid='result = render checked document: [(MetricBlock: {label:"<m>",value:"<1>",unit:"ms & s",note:"<note>",source:"<source>"}),(ComparisonBlock: {caption:"<c>",before:{label:"<before>",code:"<script>"},after:{label:"<after>",code:"2 < 3"},note:"<evidence>"})];';
 for(const src of [header+valid,readFileSync(resolve(root,'docs/mira-doc/static-example.mira'),'utf8')]){
  const js=bridge.compile(src,'js',docStaticManifest,false,modules,true);
  const php=bridge.compile(src,'php',docStaticManifest,false,modules,true);
  assert.equal(js.ok,true,js.message);assert.equal(php.ok,true,php.message);
  const report=JSON.parse(JSON.stringify(runInNewContext(js.output+'\nresult',{__miraHost:docStaticHost},{timeout:2000})));
  const program=php.output.replace(/^<\?php/,'').replace('declare(strict_types=1);','declare(strict_types=1);'+docStaticPhpHost)+'\necho json_encode($result,JSON_THROW_ON_ERROR);';
  const executed=runDocPhp(program);
  assert.equal(executed.status,0,executed.stderr);assert.deepEqual(JSON.parse(executed.stdout),report);
  assert.deepEqual(report.errors,[]);
  assert.doesNotMatch(report.html,/<script\b/);
  if(src===header+valid){
   for(const expected of ['<h3>&lt;m&gt;</h3>','<p class="metric">&lt;1&gt; ms &amp; s</p>','<p>&lt;note&gt;</p>','<small>&lt;source&gt;</small>','<h3>&lt;c&gt;</h3>','<h4>&lt;before&gt;</h4>','<pre><code>&lt;script&gt;</code></pre>','<h4>&lt;after&gt;</h4>','<pre><code>2 &lt; 3</code></pre>','<figcaption>&lt;evidence&gt;</figcaption>'])assert.ok(report.html.includes(expected),expected);
  }else assert.ok(report.html.includes('0 script richiesti'));
 }
 for(const src of [
  'result = MetricBlock: {label:"x",value:1,unit:"ms",note:"n",source:"s"};',
  'result = MetricBlock: {label:"x",value:"1",unit:"ms",note:"n"};',
  'result = ComparisonBlock: {caption:"x",before:{label:"a",code:"a"},after:{label:"b",code:1},note:"n"};'
 ])for(const target of ['js','php'])assert.equal(bridge.compile(header+src,target,docStaticManifest,false,modules,true).ok,false,src);
});

test('static Mira Doc count charts: shared scale, exact table values, JS/PHP parity and validation',async()=>{
 const {docStaticManifest,docStaticHost,docStaticPhpHost}=await docEnvironment();
 const modules=JSON.stringify({'lib/doc-static.mira':readFileSync(resolve(root,'lib/doc-static.mira'),'utf8'),'lib/graph/graph.mira':readFileSync(resolve(root,'lib/graph/graph.mira'),'utf8'),'docs/mira-doc/checkpoint-model.mira':readFileSync(resolve(root,'docs/mira-doc/checkpoint-model.mira'),'utf8')});
 const header='import "lib/doc-static.mira"; ';
 const chart=points=>header+'result = render checked document: [(ChartBlock: {caption:"<chart>",unit:"<unit>",points:'+points+',note:"<note>",source:"<source>"})];';
 const valid=chart('[{label:"<script>",value:100},{label:"B",value:25},{label:"C",value:0}]');
 const zero=chart('[{label:"zero",value:0}]');
 const large=chart('[{label:"max",value:1000000000},{label:"tiny",value:1}]');
 const empty=chart('[]');
 const negative=chart('[{label:"negative",value:(0 - 1)}]');
 const decimal=chart('[{label:"fraction",value:1.5}]');
 const tooLarge=chart('[{label:"large",value:1000000001}]');
 const projected=readFileSync(resolve(root,'docs/mira-doc/static-example.mira'),'utf8');
 for(const [src,error,widths] of [[valid,null,['300','75','0']],[zero,null,['0']],[large,null,['300','0']],[empty,'Chart requires at least one point',null],[negative,'Chart values must be whole numbers from 0 to 1000000000',null],[decimal,'Chart values must be whole numbers from 0 to 1000000000',null],[tooLarge,'Chart values must be whole numbers from 0 to 1000000000',null],[projected,null,['300','33','6','179','51','300','63']]]){
  const js=bridge.compile(src,'js',docStaticManifest,false,modules,true);
  const php=bridge.compile(src,'php',docStaticManifest,false,modules,true);
  assert.equal(js.ok,true,js.message);assert.equal(php.ok,true,php.message);
  const report=JSON.parse(JSON.stringify(runInNewContext(js.output+'\nresult',{__miraHost:docStaticHost},{timeout:2000})));
  const program=php.output.replace(/^<\?php/,'').replace('declare(strict_types=1);','declare(strict_types=1);'+docStaticPhpHost)+'\necho json_encode($result,JSON_THROW_ON_ERROR);';
  const executed=runDocPhp(program);
  assert.equal(executed.status,0,executed.stderr);assert.deepEqual(JSON.parse(executed.stdout),report);
  if(error){assert.equal(report.html,'');assert.ok(report.errors.includes(error));}
  else{
   assert.deepEqual(report.errors,[]);assert.deepEqual([...report.html.matchAll(/<rect x="0" y="0" width="(\d+)"/g)].map(m=>m[1]),widths);
   assert.doesNotMatch(report.html,/<script\b/);assert.ok(report.html.includes('aria-hidden="true"'));
  }
  if(src===valid)for(const expected of ['<caption>&lt;chart&gt;</caption>','<td>&lt;script&gt;</td><td>100</td>','<td>B</td><td>25</td>','<td>C</td><td>0</td>','&lt;note&gt;','&lt;source&gt;'])assert.ok(report.html.includes(expected),expected);
  if(src===large)assert.ok(report.html.includes('<td>tiny</td><td>1</td>'));
 }
 for(const target of ['js','php'])assert.equal(bridge.compile(chart('[{label:"bad",value:"1"}]'),target,docStaticManifest,false,modules,true).ok,false);
});

test('static Mira Doc Flow: ordered accessible steps, escaped evidence, validation and JS/PHP parity',async()=>{
 const {docStaticManifest,docStaticHost,docStaticPhpHost}=await docEnvironment();
 const modules=JSON.stringify({'lib/doc-static.mira':readFileSync(resolve(root,'lib/doc-static.mira'),'utf8'),'lib/graph/graph.mira':readFileSync(resolve(root,'lib/graph/graph.mira'),'utf8'),'docs/mira-doc/checkpoint-model.mira':readFileSync(resolve(root,'docs/mira-doc/checkpoint-model.mira'),'utf8')});
 const header='import "lib/doc-static.mira"; ';
 const flow=steps=>'(FlowBlock: {caption:"<flow>",steps:'+steps+',note:"<note>",source:"<source>"})';
 const render=blocks=>header+'result = render checked document: '+blocks+';';
 const valid=render('['+flow('[{label:"<first>",detail:"<script>"},{label:"second",detail:"x & y"}]')+']');
 const single=render('['+flow('[{label:"only",detail:""}]')+']');
 const empty=render('['+flow('[]')+']');
 const nested=render('[(Section: {id:"x",heading:"X",blocks:[(Group: ['+flow('[{label:"",detail:"bad"}]')+'])]})]');
 const example=readFileSync(resolve(root,'docs/mira-doc/static-example.mira'),'utf8');
 for(const [src,error] of [[valid,null],[single,null],[empty,"Flow requires at least one step"],[nested,"Flow step label must not be empty"],[example,null]]){
  const js=bridge.compile(src,'js',docStaticManifest,false,modules,true);
  const php=bridge.compile(src,'php',docStaticManifest,false,modules,true);
  assert.equal(js.ok,true,js.message);assert.equal(php.ok,true,php.message);
  const report=JSON.parse(JSON.stringify(runInNewContext(js.output+'\nresult',{__miraHost:docStaticHost},{timeout:2000})));
  const program=php.output.replace(/^<\?php/,'').replace('declare(strict_types=1);','declare(strict_types=1);'+docStaticPhpHost)+'\necho json_encode($result,JSON_THROW_ON_ERROR);';
  const executed=runDocPhp(program);
  assert.equal(executed.status,0,executed.stderr);assert.deepEqual(JSON.parse(executed.stdout),report);
  if(error){assert.equal(report.html,'');assert.ok(report.errors.includes(error));}
  else{
   assert.deepEqual(report.errors,[]);assert.ok(report.html.includes('<ol class="flow" role="list">'));
   assert.doesNotMatch(report.html,/<script\b/);
  }
  if(src===valid)for(const expected of ['<h3>&lt;flow&gt;</h3>','<li><strong>&lt;first&gt;</strong><small>&lt;script&gt;</small></li><li><strong>second</strong><small>x &amp; y</small></li>','<figcaption>&lt;note&gt; <small>&lt;source&gt;</small></figcaption>'])assert.ok(report.html.includes(expected),expected);
  if(src===single)assert.equal([...report.html.matchAll(/<li>/g)].length,1);
  if(src===example)assert.deepEqual([...report.html.matchAll(/<li><strong>([^<]+)<\/strong><small>/g)].map(m=>m[1]),['collect','scopes','expressions','checking','pruning','emission']);
 }
 for(const src of [render('['+flow('[{label:1,detail:"x"}]')+']'),render('['+flow('[{label:"x"}]')+']')])for(const target of ['js','php'])assert.equal(bridge.compile(src,target,docStaticManifest,false,modules,true).ok,false);
});

test('static Mira Doc Decision: explicit rationale, state and evidence, escaping and JS/PHP parity',async()=>{
 const {docStaticManifest,docStaticHost,docStaticPhpHost}=await docEnvironment();
 const modules=JSON.stringify({'lib/doc-static.mira':readFileSync(resolve(root,'lib/doc-static.mira'),'utf8'),'lib/graph/graph.mira':readFileSync(resolve(root,'lib/graph/graph.mira'),'utf8'),'docs/mira-doc/checkpoint-model.mira':readFileSync(resolve(root,'docs/mira-doc/checkpoint-model.mira'),'utf8')});
 const header='import "lib/doc-static.mira"; ';
 const valid='(DecisionBlock: {caption:"<decision>",state:"adopted",problem:"<problem>",choice:"<choice>",rationale:"<why>",alternatives:[{label:"<alt>",reason:"<script>"}],tradeoffs:["x & y"],source:"<source>"})';
 const render=block=>header+'result = render checked document: ['+block+'];';
 const emptyLists=valid.replace('alternatives:[{label:"<alt>",reason:"<script>"}],tradeoffs:["x & y"]','alternatives:[],tradeoffs:[]');
 const example=readFileSync(resolve(root,'docs/mira-doc/static-example.mira'),'utf8');
 const cases=[
  [render(valid),null],[render(emptyLists),null],
  [render(valid.replace('state:"adopted"','state:"proposed"')),null],
  [render(valid.replace('state:"adopted"','state:"superseded"')),null],
  [render(valid.replace('state:"adopted"','state:"unknown"')),"Decision state must be proposed, adopted or superseded"],
  [render('(Group: ['+valid.replace('source:"<source>"','source:""')+'])'),"Decision requires caption, problem, choice, rationale and source"],
  [render(valid.replace('reason:"<script>"','reason:""')),"Decision alternative requires label and reason"],
  [render(valid.replace('tradeoffs:["x & y"]','tradeoffs:[""]')),"Decision tradeoff must not be empty"],
  [example,null]
 ];
 for(const [src,error] of cases){
  const js=bridge.compile(src,'js',docStaticManifest,false,modules,true);
  const php=bridge.compile(src,'php',docStaticManifest,false,modules,true);
  assert.equal(js.ok,true,js.message);assert.equal(php.ok,true,php.message);
  const report=JSON.parse(JSON.stringify(runInNewContext(js.output+'\nresult',{__miraHost:docStaticHost},{timeout:2000})));
  const program=php.output.replace(/^<\?php/,'').replace('declare(strict_types=1);','declare(strict_types=1);'+docStaticPhpHost)+'\necho json_encode($result,JSON_THROW_ON_ERROR);';
  const executed=runDocPhp(program);
  assert.equal(executed.status,0,executed.stderr);assert.deepEqual(JSON.parse(executed.stdout),report);
  if(error){assert.equal(report.html,'');assert.ok(report.errors.includes(error));}
  else {assert.deepEqual(report.errors,[]);assert.ok(report.html.includes('<article class="panel mira-doc-decision">'));assert.doesNotMatch(report.html,/<script\b/);}
  if(src===render(valid))for(const expected of ['&lt;decision&gt;','&lt;problem&gt;','&lt;choice&gt;','&lt;why&gt;','&lt;alt&gt;','&lt;script&gt;','x &amp; y','&lt;source&gt;'])assert.ok(report.html.includes(expected),expected);
  if(src===render(emptyLists))assert.equal(report.html.split('Non documentati.').length-1,2);
  if(src===example)assert.ok(report.html.includes('Indice associativo come closure'));
 }
 for(const src of [render(valid.replace('state:"adopted"','state:1')),render(valid.replace(',source:"<source>"','')),render(valid.replace('tradeoffs:["x & y"]','tradeoffs:[1]'))])for(const target of ['js','php'])assert.equal(bridge.compile(src,target,docStaticManifest,false,modules,true).ok,false);
});

test('static Mira Doc benchmark is a composition, preserving child validation and JS/PHP parity',async()=>{
 const {docStaticManifest,docStaticHost,docStaticPhpHost}=await docEnvironment();
 const modules=JSON.stringify({'lib/doc-static.mira':readFileSync(resolve(root,'lib/doc-static.mira'),'utf8'),'lib/graph/graph.mira':readFileSync(resolve(root,'lib/graph/graph.mira'),'utf8'),'docs/mira-doc/checkpoint-model.mira':readFileSync(resolve(root,'docs/mira-doc/checkpoint-model.mira'),'utf8')});
 const header='import "lib/doc-static.mira"; ';
 const valid='result = render checked document: [(doc benchmark: {caption:"<benchmark>",method:"<method>",results:[(Paragraph: "<script>"),(MetricBlock: {label:"count",value:"1",unit:"sample",note:"note",source:"source"})],limitations:"<limits>",source:"<source>"})];';
 const invalid=valid.replace('(Paragraph: "<script>")','(ChartBlock: {caption:"bad",unit:"bytes",points:[],note:"",source:""})');
 const dangling=valid.replace('(Paragraph: "<script>")','(RichParagraph: [(InternalLink: {label:"missing",id:"missing"})])');
 const example=readFileSync(resolve(root,'docs/mira-doc/static-example.mira'),'utf8');
 for(const [src,error] of [[header+valid,null],[header+invalid,'Chart requires at least one point'],[header+dangling,'Missing section: missing'],[example,null]]){
  const js=bridge.compile(src,'js',docStaticManifest,false,modules,true);
  const php=bridge.compile(src,'php',docStaticManifest,false,modules,true);
  assert.equal(js.ok,true,js.message);assert.equal(php.ok,true,php.message);
  const report=JSON.parse(JSON.stringify(runInNewContext(js.output+'\nresult',{__miraHost:docStaticHost},{timeout:2000})));
  const program=php.output.replace(/^<\?php/,'').replace('declare(strict_types=1);','declare(strict_types=1);'+docStaticPhpHost)+'\necho json_encode($result,JSON_THROW_ON_ERROR);';
  const executed=runDocPhp(program);
  assert.equal(executed.status,0,executed.stderr);assert.deepEqual(JSON.parse(executed.stdout),report);
  if(error){assert.equal(report.html,'');assert.ok(report.errors.includes(error));}
  else {assert.deepEqual(report.errors,[]);assert.doesNotMatch(report.html,/<script\b/);}
  if(src===header+valid)for(const expected of ['<div class="mira-doc-group"><h3>&lt;benchmark&gt;</h3>','<p>Metodo: &lt;method&gt;</p>','<p>&lt;script&gt;</p>','<p class="metric">1 sample</p>','<p>Limiti: &lt;limits&gt;</p>','<p>Fonte: &lt;source&gt;</p>'])assert.ok(report.html.includes(expected),expected);
  if(src===example)for(const expected of ['<td>JS</td><td>69.67</td><td>15.53</td><td>55</td><td>4</td>','<td>PHP</td><td>62.52</td><td>19.69</td><td>49</td><td>4</td>','<td>JS checked</td><td>48610</td>','<td>JS + pruning</td><td>13786</td>','<td>PHP checked</td><td>81372</td>','<td>PHP + pruning</td><td>17100</td>','Campioni singoli (non mediane)','45903729632'])assert.ok(report.html.includes(expected),expected);
 }
 for(const src of [valid.replace('limitations:"<limits>"','limitations:1'),valid.replace(',source:"<source>"',''),valid.replace('(Paragraph: "<script>")','1')])for(const target of ['js','php'])assert.equal(bridge.compile(header+src,target,docStaticManifest,false,modules,true).ok,false);
});

test('static Mira Doc graph: shared graph model, typed projections, layout validation and JS/PHP parity',async()=>{
 const {docStaticManifest,docStaticHost,docStaticPhpHost}=await docEnvironment();
 const modules=JSON.stringify({'lib/doc-static.mira':readFileSync(resolve(root,'lib/doc-static.mira'),'utf8'),'lib/graph/graph.mira':readFileSync(resolve(root,'lib/graph/graph.mira'),'utf8'),'docs/mira-doc/checkpoint-model.mira':readFileSync(resolve(root,'docs/mira-doc/checkpoint-model.mira'),'utf8')});
 const header='import "lib/doc-static.mira"; import "lib/graph/graph.mira"; ';
 const id=x=>'(node id: '+JSON.stringify(x)+')';
 const node=(key,label)=>'(make node: '+id(key)+', value: '+JSON.stringify(label)+')';
 const pos=(key,col,row)=>'{node:'+id(key)+',column:'+col+',row:'+row+'}';
 const edge=(key,from,to,label)=>'(make edge: (edge id: '+JSON.stringify(key)+'), source: '+id(from)+', target: '+id(to)+', relation: '+JSON.stringify(label)+')';
 const graph=(nodes,edges,positions)=>header+'model (Graph (Text, Text)) = make graph: ['+nodes.join(',')+'], edges: ['+edges.join(',')+']; result = render checked document: [(GraphBlock: {caption:"<graph>",graph:model,positions:['+positions.join(',')+'],note:"<note>",source:"<source>"})];';
 const a=node('a','<script>'),b=node('b','B & C'),c=node('c','C'),pa=pos('a',1,0),pb=pos('b',0,1),pc=pos('c',2,1),ab=edge('ab','a','b','<edge>');
 const valid=graph([a,b,c],[ab,edge('ac','a','c','second')],[pa,pb,pc]);
 const single=graph([a],[],[pa]);
 const projected=header+'model (Graph (Number, Boolean)) = make graph: [(make node: (node id: "a"), value: 7),(make node: (node id: "b"), value: 2)], edges: [(make edge: (edge id: "ab"), source: (node id: "a"), target: (node id: "b"), relation: true)]; result = render checked document: [(doc graph: {caption:"Projection",graph:model,positions:['+pa+','+pb+'],nodeLabel:{n (Number) | if (n == 7) then "Seven" else "Other"},edgeLabel:{r (Boolean) | if (r) then "Yes" else "No"},note:"",source:""})];';
 const example=readFileSync(resolve(root,'docs/mira-doc/static-example.mira'),'utf8');
 const cases=[
  [valid,null],[single,null],[projected,null],
  [graph([],[],[]),'Graph requires at least one node'],
  [graph([a,node('a','dup')],[],[pa]),'Graph integrity audit failed'],
  [graph([a,b],[ab,ab],[pa,pb]),'Graph integrity audit failed'],
  [graph([a],[ab],[pa]),'Graph integrity audit failed'],
  [graph([a,b],[],[pa,pos('b',1,0)]),'Graph grid positions must be unique'],
  [graph([a,b],[],[pa]),'Graph layout requires exactly one position'],
  [graph([a],[],[pa,pb]),'Graph layout requires exactly one position'],
  [graph([a],[],[pa,pa]),'Graph layout requires exactly one position'],
  [graph([a],[],[pos('a',3,0)]),'Graph position requires integer'],
  [graph([a],[],[pos('a',1,0.5)]),'Graph position requires integer'],
  [graph([a,b],[edge('ba','b','a','backward')],[pa,pb]),'Graph layout requires edges'],
  [graph([a],[edge('aa','a','a','self')],[pa]),'Graph layout requires edges'],
  [example,null]
 ];
 for(const [src,error] of cases){
  const js=bridge.compile(src,'js',docStaticManifest,false,modules,true);
  const php=bridge.compile(src,'php',docStaticManifest,false,modules,true);
  assert.equal(js.ok,true,js.message);assert.equal(php.ok,true,php.message);
  const report=JSON.parse(JSON.stringify(runInNewContext(js.output+'\nresult',{__miraHost:docStaticHost},{timeout:2000})));
  const program=php.output.replace(/^<\?php/,'').replace('declare(strict_types=1);','declare(strict_types=1);'+docStaticPhpHost)+'\necho json_encode($result,JSON_THROW_ON_ERROR);';
  const executed=runDocPhp(program);
  assert.equal(executed.status,0,executed.stderr);assert.deepEqual(JSON.parse(executed.stdout),report);
  if(error){assert.equal(report.html,'');assert.ok(report.errors.some(e=>e.startsWith(error)),JSON.stringify(report.errors));}
  else {assert.deepEqual(report.errors,[]);assert.ok(report.html.includes('class="mira-doc-graph"'));assert.doesNotMatch(report.html,/<script\b/);}
  if(src===valid)for(const expected of ['viewBox="0 0 600 148"','M 300 56 L 100 82 L 100 92','M 300 56 L 500 82 L 500 92','<td>a</td><td>&lt;script&gt;</td>','<td>a</td><td>b</td><td>&lt;edge&gt;</td><td>ab</td>','B &amp; C','&lt;note&gt;','&lt;source&gt;'])assert.ok(report.html.includes(expected),expected+' :: '+report.html);
  if(src===single)assert.ok(report.html.includes('<tbody></tbody>'));
  if(src===projected)for(const expected of ['<td>a</td><td>Seven</td>','<td>b</td><td>Other</td>','<td>a</td><td>b</td><td>Yes</td><td>ab</td>'])assert.ok(report.html.includes(expected),expected);
  if(src===example)assert.ok(report.html.includes('<td>ast</td><td>js</td><td>target JavaScript</td><td>ast-js</td>'));
 }
 for(const src of [valid.replace('column:1','column:"1"'),valid.replace('node:(node id: "a")','node:(edge id: "a")'),projected.replace('n (Number)','n (Text)')])for(const target of ['js','php'])assert.equal(bridge.compile(src,target,docStaticManifest,false,modules,true).ok,false);
});

test('static Mira Doc islands: safe composable references, fallbacks and JS/PHP parity',async()=>{
 const {docStaticManifest,docStaticHost,docStaticPhpHost}=await docEnvironment();
 const modules=JSON.stringify({'lib/doc-static.mira':readFileSync(resolve(root,'lib/doc-static.mira'),'utf8'),'lib/graph/graph.mira':readFileSync(resolve(root,'lib/graph/graph.mira'),'utf8'),'docs/mira-doc/checkpoint-model.mira':readFileSync(resolve(root,'docs/mira-doc/checkpoint-model.mira'),'utf8')});
 const header='import "lib/doc-static.mira"; result = render checked document: ';
 const island='(IslandBlock: {program:"checkpoint",initial:"<choice> & \\\"data\\\"",storageKey:"",suspend:false,caption:"<lab>",fallback:"<script> & data"})';
 const valid=header+'['+island+', (Group: ['+island+'])];';
 const example=readFileSync(resolve(root,'docs/mira-doc/static-example.mira'),'utf8');
 for(const [src,error] of [[valid,null],[valid.replace('program:"checkpoint"','program:"https://bad.example"'),'Island requires a valid program key'],[valid.replace('storageKey:""','storageKey:"bad key"'),'Island requires a valid storage key'],[valid.replace('fallback:"<script> & data"','fallback:""'),'Island requires caption and fallback'],[example,null]]){
  const js=bridge.compile(src,'js',docStaticManifest,false,modules,true);
  const php=bridge.compile(src,'php',docStaticManifest,false,modules,true);
  assert.equal(js.ok,true,js.message);assert.equal(php.ok,true,php.message);
  const report=JSON.parse(JSON.stringify(runInNewContext(js.output+'\nresult',{__miraHost:docStaticHost},{timeout:2000})));
  const program=php.output.replace(/^<\?php/,'').replace('declare(strict_types=1);','declare(strict_types=1);'+docStaticPhpHost)+'\necho json_encode($result,JSON_THROW_ON_ERROR);';
  const executed=runDocPhp(program);assert.equal(executed.status,0,executed.stderr);assert.deepEqual(JSON.parse(executed.stdout),report);
  if(error){assert.equal(report.html,'');assert.ok(report.errors.includes(error));}
  else{
   assert.deepEqual(report.errors,[]);assert.equal(report.html.split('data-doc-program="checkpoint"').length-1,2);
   assert.doesNotMatch(report.html,/<script\b/);
   assert.equal(report.islands.length,src===example?4:2);
  }
  if(src===valid)assert.deepEqual(report.islands,[{program:'checkpoint',initial:'<choice> & "data"',storageKey:'',suspend:false},{program:'checkpoint',initial:'<choice> & "data"',storageKey:'',suspend:false}]);
  if(src===example)assert.deepEqual(report.islands.map(x=>({program:x.program,initial:JSON.parse(x.initial),storageKey:x.storageKey,suspend:x.suspend})),[{program:'checkpoint',initial:{elements:10000,versions:'10'},storageKey:'checkpoint-a',suspend:false},{program:'checkpoint',initial:{elements:2000,versions:'10000'},storageKey:'',suspend:true},{program:'note',initial:{message:'Ogni programma viene caricato soltanto quando serve.'},storageKey:'',suspend:false},{program:'grammar-explorer',initial:{context:'Expression'},storageKey:'',suspend:false}]);
  if(error)assert.deepEqual(report.islands,[]);
  if(src===valid)for(const expected of ['data-doc-initial="&lt;choice&gt; &amp; &quot;data&quot;"','<h3>&lt;lab&gt;</h3>','<p data-doc-fallback>&lt;script&gt; &amp; data</p>','data-doc-mount class="mira-atelier" hidden aria-label="&lt;lab&gt;"','data-doc-status role="status" hidden'])assert.ok(report.html.includes(expected),expected);
 }
 for(const src of [valid.replace('program:"checkpoint"','program:1'),valid.replace(',fallback:"<script> & data"','')])for(const target of ['js','php'])assert.equal(bridge.compile(src,target,docStaticManifest,false,modules,true).ok,false);
});

test('Mira Doc checkpoint initial contract and formula are shared by JS and PHP',async()=>{
 const model=readFileSync(resolve(root,'docs/mira-doc/checkpoint-model.mira'),'utf8');
 const modules=JSON.stringify({'docs/mira-doc/checkpoint-model.mira':model});
 const src='import "docs/mira-doc/checkpoint-model.mira"; result = collect: ["1","10","100","10000","bad"], with: {choice | {valid: (checkpoint accepts: choice), slots: (checkpoint model slots: choice, elements: 10000)}};';
 const js=bridge.compile(src,'js',null,false,modules,true);
 const php=bridge.compile(src,'php',null,false,modules,true);
 assert.equal(js.ok,true,js.message);assert.equal(php.ok,true,php.message);
 const expected=[{valid:true,slots:10000},{valid:true,slots:55000},{valid:true,slots:505000},{valid:true,slots:50005000},{valid:false,slots:505000}];
 assert.deepEqual(JSON.parse(JSON.stringify(runInNewContext(js.output+'\nresult',{}, {timeout:2000}))),expected);
 const executed=runDocPhp(php.output.replace(/^<\?php/,'')+'\necho json_encode($result,JSON_THROW_ON_ERROR);');
 assert.equal(executed.status,0,executed.stderr);assert.deepEqual(JSON.parse(executed.stdout),expected);
});

test('Mira Doc record island codec uses checked config schema on both targets',async()=>{
 const {docStaticManifest,docStaticHost,docStaticPhpHost,programs,codecSource}=await docEnvironment();
 const schema=programs.checkpoint.schema;
 const modules=JSON.stringify({'docs/mira-doc/checkpoint-model.mira':readFileSync(resolve(root,'docs/mira-doc/checkpoint-model.mira'),'utf8')});
 const header='import "docs/mira-doc/checkpoint-model.mira"; ';
 const valid=header+'config (Checkpoint Config) = {elements: 5, versions: "10"}; result = {wire: (doc encode checkpoint: config), valid: (checkpoint accepts config: config), slots: (checkpoint config slots: config)};';
 const js=bridge.compile(valid,'js',docStaticManifest,false,modules,true);
 const php=bridge.compile(valid,'php',docStaticManifest,false,modules,true);
 assert.equal(js.ok,true,js.message);assert.equal(php.ok,true,php.message);
 const result=JSON.parse(JSON.stringify(runInNewContext(js.output+'\nresult',{__miraHost:docStaticHost},{timeout:2000})));
 assert.deepEqual(JSON.parse(result.wire),{elements:5,versions:'10'});
 assert.equal(result.valid,true);assert.equal(result.slots,27.5);
 const phpProgram=php.output.replace(/^<\?php/,'').replace('declare(strict_types=1);','declare(strict_types=1);'+docStaticPhpHost)+'\necho json_encode($result,JSON_THROW_ON_ERROR);';
 const executed=runDocPhp(phpProgram);assert.equal(executed.status,0,executed.stderr);
 const actual=JSON.parse(executed.stdout);assert.deepEqual({...actual,wire:JSON.parse(actual.wire)},{...result,wire:JSON.parse(result.wire)});
 for(const record of ['{elements:"5",versions:"10"}','{elements:5}','{elements:5,versions:10}'])for(const target of ['js','php'])assert.equal(bridge.compile(header+'result = doc encode checkpoint: '+record+';',target,docStaticManifest,false,modules,true).ok,false);
 const context={TextEncoder};runInNewContext(codecSource,context);
 for(const invalid of ['{"elements":"5","versions":"10"}','{"elements":5}','{"elements":5,"versions":"10","extra":1}','not json'])assert.throws(()=>context.MiraTypedData.decodeJson(invalid,schema),/invalid_json_data/);
 const domain=header+'result = collect: [{elements: 0, versions:"10"},{elements: 1.5, versions:"10"},{elements: 100001, versions:"10"},{elements: 5, versions:"bad"},{elements: 5, versions:"10"}], with: (checkpoint accepts config: _);';
 for(const target of ['js','php']){
  const out=bridge.compile(domain,target,docStaticManifest,false,modules,true);assert.equal(out.ok,true,out.message);
  const values=target==='js'?JSON.parse(JSON.stringify(runInNewContext(out.output+'\nresult',{}, {timeout:2000}))):JSON.parse(runDocPhp(out.output.replace(/^<\?php/,'')+'\necho json_encode($result,JSON_THROW_ON_ERROR);').stdout);
  assert.deepEqual(values,[false,false,false,false,true]);
 }
});

test('Mira Doc component registry derives independent encoder contracts and checked GUI factories',async()=>{
 const {createDocStaticEnvironment,validateDocIslands}=await import('../scripts/doc-static-host.mjs');
 const library=readFileSync(resolve(root,'lib/doc.mira'),'utf8');
 const model=readFileSync(resolve(root,'docs/mira-doc/checkpoint-model.mira'),'utf8');
 const checkpoint={key:'checkpoint',stateVersion:1,source:readFileSync(resolve(root,'docs/mira-doc/checkpoint.mira'),'utf8'),modules:JSON.stringify({'lib/doc.mira':library,'docs/mira-doc/checkpoint-model.mira':model})};
 const modules=JSON.stringify({'lib/doc.mira':library});
 const demoSource='import "lib/doc.mira"; Demo Config := {label: Text, enabled: Boolean}; demo accepts: config (Demo Config) -> Boolean = config ~ enabled; demo create: config (Demo Config) -> View (No State) = title: (config ~ label); result (Doc Component (Demo Config)) = {accepts: (demo accepts: _), create: (demo create: _)};';
 const demo={key:'demo-card',source:demoSource,modules};
 const env=createDocStaticEnvironment(bridge,[checkpoint,demo]);
 const first={elements:10000,versions:'10'},second={label:'Ada <&>',enabled:true};
 const firstWire=env.docStaticHost['doc encode checkpoint:'](first);
 const secondWire=env.docStaticHost['doc encode demo card:'](second);
 assert.deepEqual(JSON.parse(firstWire),first);assert.deepEqual(JSON.parse(secondWire),second);
 assert.notDeepEqual(env.programs.checkpoint.schema,env.programs['demo-card'].schema);
 validateDocIslands(env,[{program:'checkpoint',initial:firstWire,storageKey:'a'},{program:'demo-card',initial:secondWire,storageKey:''}]);
 assert.deepEqual(env.programs.checkpoint.stateSchema,{kind:'Text'});
 assert.equal(env.programs.checkpoint.stateVersion,1);
 assert.throws(()=>validateDocIslands(env,[{program:'checkpoint',initial:firstWire,storageKey:'a'},{program:'checkpoint',initial:firstWire,storageKey:'a'}]),/Duplicate Mira Doc persistence key/);
 assert.throws(()=>validateDocIslands(env,[{program:'demo-card',initial:secondWire,storageKey:'a'}]),/Invalid Mira Doc persistence key/);
 assert.throws(()=>validateDocIslands(env,[{program:'demo-card',initial:secondWire,suspend:true}]),/suspension requires a stateful component/);
 assert.throws(()=>createDocStaticEnvironment(bridge,[{...checkpoint,stateVersion:0}]),/positive integer state version/);
 assert.throws(()=>validateDocIslands(env,[{program:'demo-card',initial:firstWire}]),/invalid_json_data/);
 assert.throws(()=>validateDocIslands(env,[{program:'demo-card',initial:JSON.stringify({...second,enabled:false})}]),/Invalid Mira Doc island initial parameter/);
 assert.throws(()=>validateDocIslands(env,[{program:'unknown',initial:secondWire}]),/Unregistered Mira Doc island program/);
 const context={TextEncoder};
 runInNewContext(env.codecSource+'\n'+env.catalogScript,context,{timeout:2000});
 assert.deepEqual(Object.keys(context.MiraDocPrograms),[]);
 assert.deepEqual(JSON.parse(JSON.stringify(context.MiraDocCatalog)),{checkpoint:'island-checkpoint.js','demo-card':'island-demo-card.js'});
 runInNewContext(env.bundles['demo-card'],context,{timeout:2000});
 assert.deepEqual(Object.keys(context.MiraDocPrograms),['demo-card']);
 runInNewContext(env.bundles.checkpoint,context,{timeout:2000});
 const registration=context.MiraDocPrograms['demo-card'];
 const view=registration.factory().create(context.MiraTypedData.decodeJson(secondWire,registration.schema));
 assert.equal(view.type,'title');assert.equal(view.text,'Ada <&>');
 const src='result = doc encode demo card: {label:"Ada <&>", enabled:true};';
 for(const target of ['js','php']){
  const out=bridge.compile(src,target,env.docStaticManifest,false,null,true);assert.equal(out.ok,true,out.message);
  const wire=target==='js'?runInNewContext(out.output+'\nresult',{__miraHost:env.docStaticHost},{timeout:2000}):runDocPhp(out.output.replace(/^<\?php/,'').replace('declare(strict_types=1);','declare(strict_types=1);'+env.docStaticPhpHost)+'\necho $result;').stdout;
  assert.deepEqual(JSON.parse(wire),second);
  assert.equal(bridge.compile('result = doc encode demo card: {elements:10000,versions:"10"};',target,env.docStaticManifest,false,null,true).ok,false);
 }
 assert.throws(()=>createDocStaticEnvironment(bridge,[demo,demo]),/duplicate Doc component key/);
 assert.throws(()=>createDocStaticEnvironment(bridge,[{...demo,key:'bad key'}]),/Invalid or duplicate Doc component key/);
 assert.throws(()=>createDocStaticEnvironment(bridge,[{...demo,source:'result = 1;'}]),/must export accepts/);
 assert.throws(()=>createDocStaticEnvironment(bridge,[{...demo,source:'accept: x (Text) -> Boolean = true; create: x (Number) -> Number = x; result = {accepts:(accept: _),create:(create: _)};'}]),/must export accepts/);
 assert.throws(()=>createDocStaticEnvironment(bridge,[{...demo,source:'accept: x (Text) -> Boolean = true; create: x (Text) -> Text = x; result = {accepts:(accept: _),create:(create: _)};'}]),/must export accepts/);
 const {requirePortable}=await import('../scripts/data-schema.mjs');
 assert.throws(()=>requirePortable({kind:'Record',tail:null,fields:[{name:'optional',type:{kind:'Text'},optional:true}]}),/Optional record fields/);
});

test('Soil consumer comparison measures exactly the emitted programs under both bindings',()=>{
  const ctx={};runInNewContext(read('lesson-import-data.js'),ctx);
  const d=ctx.MiraLessonImportData;
  const report=JSON.parse(read('docs/soil/data.json')).lessonImport;
  for(const [target,provider] of [['js','Providers / Storage Safe Browser'],['php','Providers / Storage Safe Files']]){
    const bindings=JSON.parse(d[target+'Bindings']);
    bindings['Services / Storage Safe']={provider};
    const baseline=bridge.compile(d.source,target,d.host,false,d.modules,true,true,JSON.stringify(bindings));
    assert.equal(baseline.ok,true,baseline.message);
    assert.deepEqual(report.targets[target],{legacyBytes:Buffer.byteLength(baseline.output,'utf8'),soilBytes:Buffer.byteLength(d[target],'utf8')});
  }
  assert.match(read('docs/soil/index.html'),/Byte di codice emesso/);
});


test('application guide publishes exact inventory sources and measured line counts',()=>{
  const data=JSON.parse(read('docs/applications/data.json'));
  assert.equal(data.profile,'sqlite-rpc-table');
  assert.equal(data.files.length,7);
  const html=read('docs/applications/index.html');
  assert.match(read('docs/index.html'),/applications\//);
  for(const f of data.files){
    const original=readFileSync(resolve('examples/inventory',f.name),'utf8');
    assert.equal(read('docs/applications/'+f.url),original);
    assert.equal(f.lines,original.trimEnd().split('\n').length);
    assert.ok(html.includes('href="'+f.url+'"'),f.name);
  }
  assert.match(html,/Laboratorio inventario/);
  assert.match(html,/mira-doc-exercise/);
  assert.match(html,/ROLLBACK/);
});
