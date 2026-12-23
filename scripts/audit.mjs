// Read-only inventory of immutable Git revisions. No compiler, build or checkout.
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {extname} from 'node:path';
import {sourceImports} from './source-imports.mjs';

const cwd = fileURLToPath(new URL('../', import.meta.url));
const git = (args, input) => execFileSync('git', args, {cwd, input, maxBuffer: 128 * 1024 * 1024});
const codeExtensions = new Set(['.hx', '.mira', '.js', '.mjs', '.php', '.css', '.html', '.hxml']);
const lines = text => text ? text.split('\n').length - Number(text.endsWith('\n')) : 0;
const sum = rows => ({files: rows.length, bytes: rows.reduce((n, r) => n + r.bytes, 0), lines: rows.reduce((n, r) => n + (r.lines ?? 0), 0)});
const groupBy = (rows, key) => Map.groupBy(rows, key);
const grouped = (rows, key) => Object.fromEntries([...groupBy(rows, key)].sort(([a],[b]) => a.localeCompare(b)).map(([k, rs]) => [k, sum(rs)]));

function snapshot(ref) {
  const revision = git(['rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`]).toString().trim();
  const files = git(['ls-tree', '-r', '-z', '--long', revision]).toString().split('\0').filter(Boolean).map(row => {
    const [meta, ...name] = row.split('\t');
    const [mode, type, oid, bytes] = meta.trim().split(/\s+/);
    return {path: name.join('\t'), mode, type, oid, bytes: Number(bytes)};
  }).filter(r => r.type === 'blob');
  // Read each distinct Git blob once (including filenames containing spaces).
  const oids = [...new Set(files.map(r => r.oid))];
  const bytes = git(['cat-file', '--batch'], oids.join('\n') + '\n');
  const blobs = new Map();
  let cursor = 0;
  for (const oid of oids) {
    const end = bytes.indexOf(10, cursor);
    const [actual, type, size] = bytes.toString('utf8', cursor, end).split(' ');
    if (actual !== oid || type !== 'blob' || !/^\d+$/.test(size)) throw Error('Unexpected Git blob: ' + actual);
    cursor = end + 1;
    const content = bytes.subarray(cursor, cursor + Number(size));
    const text = content.toString('utf8');
    blobs.set(oid, content.includes(0) || !Buffer.from(text).equals(content) ? null : text);
    cursor += Number(size) + 1;
  }
  const byPath = new Map(files.map(r => [r.path, r]));
  const read = path => blobs.get(byPath.get(path)?.oid);
  const origin = JSON.parse(read('catalog/documentation-origin.json') ?? '{}');
  const documents = files.filter(r => r.path === 'README.md' || (r.path.startsWith('docs/') && r.path.endsWith('.md')));
  const docKind = path => path === 'docs/documentation-origin.md' ? 'tool_generated_report'
    : origin.generatedSections?.[path]?.length ? 'mixed_generated_editorial'
    : origin.files?.[path]?.kind ?? 'unclassified';
  for (const file of files) {
    const text = read(file.path);
    file.lines = text === null ? null : lines(text);
    file.scope = file.path.split('/').length === 1 ? 'root' : file.path.split('/')[0];
    if (documents.includes(file)) file.origin = docKind(file.path);
  }
  const code = files.filter(r => r.lines !== null && codeExtensions.has(extname(r.path)));
  const product = code.filter(r => ['src','lib','studio','runtime','sdk','desktop','scripts'].includes(r.scope));
  const graph = sourceImports(code.filter(r => /\.(hx|m?js)$/.test(r.path)).map(r => r.path), read);
  const graphIds = new Map(graph.map(r => [r.id, r.path]));
  const incoming = new Map();
  for (const node of graph) for (const id of node.imports) incoming.set(id, (incoming.get(id) ?? 0) + 1);
  const top = rows => [...rows].sort((a,b) => b.lines - a.lines || a.path.localeCompare(b.path)).slice(0, 12).map(({path,lines}) => ({path,lines}));
  const duplicateBlobs = [...groupBy(files.filter(r => r.lines !== null && r.bytes > 0), r => r.oid).values()]
    .filter(rs => rs.length > 1).map(rs => ({bytes: rs[0].bytes, paths: rs.map(r => r.path)}))
    .sort((a,b) => b.bytes - a.bytes || a.paths[0].localeCompare(b.paths[0]));
  const directory = read('studio/lab-directory.html') ?? '';
  const laboratoryDirectory = [...directory.matchAll(/<a class="lab-entry" href="\.\/([^\"]+)"/g)].map(m => m[1]);
  return {ref, revision, tracked: sum(files), nonTextFiles: files.filter(r => r.lines === null).length,
    pathsByScope: grouped(files, r => r.scope), productCode: sum(product),
    productByScope: grouped(product, r => r.scope),
    libraryByArea: grouped(product.filter(r => r.scope === 'lib'), r => r.path.split('/').length > 2 ? r.path.split('/')[1] : '(lib root)'),
    productByExtension: grouped(product, r => extname(r.path)),
    allCodeByScope: grouped(code, r => r.scope), markdownByOrigin: grouped(documents, r => r.origin),
    largestProductFiles: top(product), largestTestFiles: top(code.filter(r => r.scope === 'test')),
    laboratoryDirectory, duplicateBlobs,
    dependencyGraph: {nodes: graph.length, edges: graph.reduce((n,r) => n + r.imports.length, 0),
      mostImported: [...incoming].sort(([a,x],[b,y]) => y-x || a.localeCompare(b)).slice(0,12).map(([id,count]) => ({path: graphIds.get(id),count})),
      imports: graph.filter(r => r.imports.length).map(r => ({path:r.path, imports:r.imports.map(id => graphIds.get(id))}))}};
}
const args = process.argv.slice(2);
const json = args.includes('--json');
const refs = args.filter(a => a !== '--json');
const reports = (refs.length ? refs : ['HEAD']).map(snapshot);
const first = reports[0];
const comparisons = reports.slice(1).map(r => ({from:first.revision, to:r.revision,
  trackedFiles:r.tracked.files-first.tracked.files, textLines:r.tracked.lines-first.tracked.lines,
  productLines:r.productCode.lines-first.productCode.lines,
  libraryLines:(r.productByScope.lib?.lines ?? 0)-(first.productByScope.lib?.lines ?? 0)}));
if (json) console.log(JSON.stringify({schemaVersion:1, reports, comparisons}, null, 2));
else for (const r of reports) {
  console.log(`\n${r.ref} @ ${r.revision}\nTracked: ${r.tracked.files} files, ${r.tracked.lines} text lines; product code: ${r.productCode.lines} lines`);
  console.table(r.productByScope);
  console.table(r.libraryByArea);
  console.table(r.productByExtension);
  console.table(r.markdownByOrigin);
  console.log(`Lab directory: ${r.laboratoryDirectory.length} entries (not a maturity classification); exact text duplicate groups: ${r.duplicateBlobs.length}`);
  console.log(`Explicit Haxe/JS imports: ${r.dependencyGraph.nodes} files, ${r.dependencyGraph.edges} edges (partial lexical graph)`);
  console.table(r.largestProductFiles.slice(0,6));
}

if (!json && comparisons.length) {
  console.log('Net differences against first revision (not PR diff):');
  console.table(comparisons.map(({from,to,...delta}) => ({from:from.slice(0,8),to:to.slice(0,8),...delta})));
}
