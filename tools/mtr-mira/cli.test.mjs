import assert from 'node:assert/strict';
import {execFileSync, spawn, spawnSync} from 'node:child_process';
import {chmodSync, copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';

const cwd = mkdtempSync(join(tmpdir(), 'MTR offline Ω & '));
const program = join(cwd,'codex.mjs');
const args = ['--import', pathToFileURL(join(import.meta.dirname,'fixtures/github.mjs')).href,
  join(import.meta.dirname,'mtr.mjs')];
const issue = {number:410, id:1234567890, state:'open', title:'test " & %PATH% | $HOME',
  body:'🌱\n$(touch injected) & echo bad > injected', updated_at:'2026-12-01T10:20:30Z',
  html_url:'https://github.com/Spyryto/Mira/issues/410'};
const env = {...process.env, MTR_CODEX:program, OPENAI_API_KEY:'fake', GITHUB_TOKEN:'fake', RESPONSE:JSON.stringify(issue), HTTP_STATUS:'200'};
const base = () => join(env.MTR_STATE_DIR, '410');
const read = file => readFileSync(file, 'utf8');
const run = () => join(base(),read(join(base(),'current')));
const calls = () => existsSync(join(base(),'calls')) ? read(join(base(),'calls')).trim().split('\n').map(x=>JSON.parse(x)) : [];
const state = () => JSON.parse(read(join(run(),'state.json')));
function configure(mode) {
  writeFileSync(join(cwd,'fixture.json'), JSON.stringify({root:env.MTR_STATE_DIR,mode}));
}
function cli(command, status=0, input='', extra={}) {
  configure(extra.MODE ?? env.MODE);
  const result = spawnSync(process.execPath, [...args,...command], {
    cwd, env:{...env,...extra}, input, encoding:'utf8', timeout:15000, killSignal:'SIGKILL'
  });
  assert.ifError(result.error);
  assert.equal(result.status,status,command + '\n' + result.stdout + result.stderr);
  assert.equal(result.stderr,'');
  return result.stdout;
}
const start = ['start','410'], status = ['status','410'], result = ['result','410'];
const resume = ['resume','410','new "turn" & Ω\n%PATH%'];
const fresh = mode => Object.assign(env,{MODE:mode,MTR_STATE_DIR:join(cwd,mode)});
try {
  if (!existsSync(args.at(-1)))
    execFileSync(process.execPath,[join(import.meta.dirname,'build.mjs')],{timeout:70000});
  execFileSync('git',['init','-q'],{cwd});
  execFileSync('git',['remote','add','origin','https://github.com/Spyryto/Mira.git'],{cwd});
  copyFileSync(join(import.meta.dirname,'fixtures/codex.mjs'), program);
  chmodSync(program,0o700);
  fresh('first');
  cli(['start','../410'],1,'SEND\n');
  cli(start,1,'no\n');
  cli(start,1,'');
  cli(start,1,'SEND\n',{HTTP_STATUS:'404'});
  cli(start,1,'SEND\n',{RESPONSE:'{'});
  for (const invalid of [{state:'closed'},{pull_request:{}},{number:411},{title:42},{body:null},{html_url:'wrong'}])
    cli(start,1,'SEND\n',{RESPONSE:JSON.stringify({...issue,...invalid})});
  const shim = join(cwd,'codex.cmd');
  writeFileSync(shim,'exit 0');
  cli(start,1,'SEND\n',{MTR_CODEX:shim});
  assert.deepEqual(calls(),[]);
  const approved = cli(start,0,'SEND\n');
  const first = run();
  const prompt = read(join(first,'prompt.txt'));
  assert.ok(approved.includes(prompt));
  assert.deepEqual(JSON.parse(read(join(first,'snapshot.json'))),issue);
  assert.ok(prompt.includes(read(join(first,'snapshot.json'))));
  assert.deepEqual(calls(),[['exec','--cloud','--json',prompt]]);
  assert.equal(existsSync(join(cwd,'injected')),false);
  assert.equal(state().phase,'completed');
  assert.match(cli(status),/completed.*\d{4}-.*\nRemote status unknown.*thread-410/);
  assert.match(cli(result),/done 🌱 first/);
  assert.equal(read(join(first,'stderr.log')),'diagnostic\n');
  assert.match(read(join(first,'events.jsonl')),/\r\n.*"usage":\{"input_tokens":0,"output_tokens":0\}\}$/);
  cli(start,1,'SEND\n');
  assert.match(cli(resume,1,'SEND\n'),/codex resume --cloud thread-410/);
  assert.equal(calls().length,1);
  cli(resume,0,'IDLE AND SEND\n',{MODE:'second'});
  assert.notEqual(run(),first);
  assert.deepEqual(calls()[1],['exec','resume','--cloud','--json','thread-410',read(join(run(),'prompt.txt'))]);
  assert.ok(calls()[1].at(-1).includes(JSON.stringify(resume[2])));
  assert.match(cli(result),/done 🌱 second/);
  cli(resume,1,'IDLE AND SEND\n',{MODE:'mismatch'});
  assert.equal(state().error,'thread_mismatch');
  assert.equal(state().thread,'thread-410');
  assert.doesNotMatch(cli(result,1),/done 🌱/);
  assert.equal(read(join(first,'result.txt')),'done 🌱 first');

  for (const mode of ['before','partial','missing','cancel','malformed']) {
    fresh(mode);
    cli(start,1,'SEND\n');
    assert.equal(state().phase,mode === 'cancel' ? 'cancelled' : 'unknown');
    assert.equal(state().thread,mode === 'before' ? '' : 'thread-410');
    cli(result,1);
    cli(start,1,'SEND\n');
    if (mode === 'before' || mode === 'partial') assert.equal(state().error,'disconnect');
    if (mode === 'before') cli(resume,1,'IDLE AND SEND\n');
    assert.equal(calls().length,1);
  }

  fresh('crash');
  configure('crash');
  const interrupted = spawn(process.execPath,[...args,...start],{cwd,env,timeout:15000});
  const stopped = new Promise(resolve => interrupted.once('close',resolve));
  interrupted.stdin.end('SEND\n');
  try {
    for (let i=0;i<150 && !calls().length;i++) await delay(30);
    assert.equal(calls().length,1);
  } finally { interrupted.kill('SIGKILL'); await stopped; }
  assert.match(cli(status),/submitted.*\nRemote status unknown.*Reconcile/);
  cli(result,1);
  cli(start,1,'SEND\n');
  assert.equal(calls().length,1);

  fresh('pause');
  configure('pause');
  const child = spawn(process.execPath,[...args,...start],{cwd,env,timeout:15000});
  const closed = new Promise(resolve => child.once('close',resolve));
  child.stdin.end('SEND\n');
  try {
    for (let i=0;i<100 && (!calls().length || state().thread === '');i++) await delay(50);
    assert.equal(state().thread,'thread-410');
    assert.match(cli(resume,1,'IDLE AND SEND\n'),/locked/);
    cli(start,1,'SEND\n');
    assert.equal(await closed,0);
    assert.equal(calls().length,1);
  } finally { child.kill(); await closed; }
  console.log('Compiled MTR offline acceptance passed',process.platform);
} finally { rmSync(cwd,{recursive:true,force:true,maxRetries:5}); }
