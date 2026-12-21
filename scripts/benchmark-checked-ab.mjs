// Compare two actual Studio compiler.js bundles in one Node process.
// Example: node scripts/benchmark-checked-ab.mjs baseline.js candidate.js > report.json
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {performance} from 'node:perf_hooks';
import {createHash} from 'node:crypto';

if (process.argv.length !== 4) throw Error('Expected baseline and candidate compiler.js paths');

function load(path) {
  const code = readFileSync(path, 'utf8');
  const context = {};
  runInNewContext(code, context);
  if (!context.MiraStudioCompiler) throw Error('Not a Studio compiler: ' + path);
  return {
    compiler: context.MiraStudioCompiler,
    bytes: Buffer.byteLength(code),
    sha256: createHash('sha256').update(code).digest('hex')
  };
}

const builds = [load(process.argv[2]), load(process.argv[3])];
const small = [
  'whole = 6;', 'divisor = 2;', 'quotient = whole / divisor;',
  'decimal = 2.0;', 'mixed = whole / decimal;', 'remainder = 7 % 2;',
  'result = [quotient, mixed, remainder];'
].join('\n');
const medium = [
  'add: left, and: right = left + right;', 'value_0 = 0;',
  ...Array.from({length: 100}, (_, i) =>
    'value_' + (i + 1) + ' = add: value_' + i + ', and: 1;'),
  'result = value_100;'
].join('\n');
const structural = [
  'Option (T) :: Some (T) | None;',
  'apply both (T): value (T), using: f ((T) -> T) -> T = value >> f;',
  'read: o (Option (Number)) -> Number = match: o {some: {n | n}, none: {| 0.0}};',
  'first = {value: 0, info: {valid: false}, samples: [1]};',
  'second = {value: 2.5, info: {valid: true}, samples: [2.5]};',
  'rows = [first, second];',
  ...Array.from({length: 25}, (_, i) =>
    'value_' + i + ' = apply both: ' + (i + 1) + ', using: {x (Number) | x + 1};'),
  ...Array.from({length: 25}, (_, i) => 'wrapped_' + i + ' (Option (Number)) = Some: ' + i + ';'),
  'result = [read: wrapped_24, value_24, (length of: rows)];'
].join('\n');

// Wide-first is accepted by both N3f and N3h; the opposite order is
// deliberately reserved for the correctness test (N3f rejects it).
const shared = [
  'pick (T): a (T), or: b (T) -> T = a;',
  'wide = {x: 2.5, data: [{amount: 3.5, label: "wide"}]};',
  'narrow = {x: 1, data: [{amount: 2, label: "narrow"}]};',
  ...Array.from({length: 40}, (_, i) =>
    'value_' + i + ' = pick: wide, or: narrow;'),
  'result = value_39 ~ x;'
].join('\n');

// Wide-first keeps the partially inferred workload comparable to N3h.
// The reverse order is tested for correctness in the compiler suite.
const flexible = [
  'pick (T): a (T), or: b (T) -> T = a;',
  'wide = {x: 2.5, data: [1]};',
  ...Array.from({length: 40}, (_, i) =>
    'value_' + i + ' = pick: wide, or: {x: 1, data: []};'),
  'result = value_39 ~ x;'
].join('\n');

// The formerly accepted order lets N3i and N3j compare the cost of
// repeated shared upper bounds; the other order belongs to correctness tests.
const sharedBounds = [
  'pick (T): a (T), or: b (T) -> T = a;',
  ...Array.from({length: 40}, (_, i) =>
    'probe_' + i + ': x = pick: {a: 1, b: 2.5, n: 2.5}, or: {a: x, b: x, n: 1};'),
  'result = (probe_39: 3) ~ b;'
].join('\n');

const rounded = x => +x.toFixed(5);
// Nearest-rank percentile of BATCH means, not individual latency samples.
const percentile = (values, p) => [...values].sort((a, b) => a - b)[Math.ceil(p * values.length) - 1];
const report = {
  node: process.version,
  builds: builds.map(({bytes, sha256}) => ({bytes, sha256})),
  cases: []
};

for (const [name, source, batch] of [['small', small, 100], ['medium', medium, 30], ['structural', structural, 30], ['shared', shared, 30], ['flexible', flexible, 30], ['shared-bounds', sharedBounds, 30]]) {
  for (const mode of ['check', 'js', 'php']) {
    const invoke = compiler => mode === 'check'
      ? compiler.check(source)
      : compiler.compile(source, mode, null, false, null, true, true);
    const outputs = builds.map(({compiler}) => {
      const result = invoke(compiler);
      if (!result.ok) throw Error(name + ' ' + mode + ': ' + result.message);
      return result.output;
    });
    let checksum = 0;
    function timed(i) {
      const start = performance.now();
      for (let j = 0; j < batch; j++) {
        const result = invoke(builds[i].compiler);
        if (!result.ok) throw Error(result.message);
        checksum += result.output.length;
      }
      return (performance.now() - start) / batch;
    }
    for (let i = 0; i < builds.length; i++) timed(i); // warm-up
    const timings = [[], []];
    for (let round = 0; round < 12; round++) {
      const order = round % 2 === 0 ? [0, 1] : [1, 0];
      for (const i of order) timings[i].push(timed(i));
    }
    const median = timings.map(values => percentile(values, 0.5));
    report.cases.push({
      name, mode, lines: source.split('\n').length, iterationsPerBuild: batch * 12,
      medianMs: median.map(rounded),
      p95BatchMs: timings.map(values => rounded(percentile(values, 0.95))),
      deltaPct: rounded(100 * (median[1] / median[0] - 1)),
      outputBytes: outputs.map(value => Buffer.byteLength(value)),
      identicalOutput: outputs[0] === outputs[1],
      checksum
    });
  }
}
console.log(JSON.stringify(report, null, 2));
