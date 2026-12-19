import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {sourceImports} from '../scripts/source-imports.mjs';

const cwd = fileURLToPath(new URL('../', import.meta.url));
const git = args => execFileSync('git', args, {cwd, encoding:'utf8'});

test('Atlas and audit share explicit internal Haxe and JS imports', () => {
  const files = {
    'src/mira/A.hx': 'import mira.B.Nested;\nimport mira.B;\nimport haxe.Json;\nimport mira.A;',
    'src/mira/B.hx': '',
    'studio/main.js': "import '../scripts/tool.mjs';\nimport x from './view.js';\nimport './missing.js';",
    'studio/view.js': '', 'scripts/tool.mjs': ''
  };
  const graph = sourceImports(Object.keys(files), path => files[path]);
  assert.deepEqual(graph[0], {path:'src/mira/A.hx', id:'mira.A', imports:['mira.B']});
  assert.deepEqual(graph[2].imports, ['scripts/tool.mjs','studio/view.js']);
  assert.deepEqual(graph[1].imports, []);
});

test('audit measures committed Git trees, repeatably, without a build or checkout', () => {
  const revision = git(['rev-parse','HEAD']).trim();
  const result = JSON.parse(execFileSync(process.execPath, ['scripts/audit.mjs','--json',revision,revision], {cwd, encoding:'utf8'}));
  const [first, second] = result.reports;
  assert.equal(first.revision, revision);
  assert.deepEqual(first, second);
  assert.equal(first.tracked.files, git(['ls-tree','-r','--long','-z',revision]).split('\0').filter(row=>/^\d+ blob /.test(row)).length);
  assert.equal(first.tracked.lines, Object.values(first.pathsByScope).reduce((n,r)=>n+r.lines,0));
  assert.equal(first.productCode.lines, Object.values(first.productByExtension).reduce((n,r)=>n+r.lines,0));
  assert.equal(first.productByScope.lib.lines,Object.values(first.libraryByArea).reduce((n,r)=>n+r.lines,0));
  assert.equal(first.dependencyGraph.edges, first.dependencyGraph.imports.reduce((n,r)=>n+r.imports.length,0));
  assert.ok(first.markdownByOrigin.tool_generated.lines > 0);
  assert.deepEqual(result.comparisons,[{from:revision,to:revision,trackedFiles:0,textLines:0,productLines:0,libraryLines:0}]);
});
