import {spawnSync} from 'node:child_process';
import {mkdtemp,stat,writeFile,rm} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import assert from 'node:assert/strict';
const root=resolve(import.meta.dirname,'../..');
import {sdk} from "./sdk.mjs";
import {tmpdir} from "node:os";
const dir=await mkdtemp(join(tmpdir(),"mtr prova Ω "));
try {
  const out=join(dir,'probe.mjs');
  const c=spawnSync(process.execPath,[`${sdk}/compiler/mira.cjs`,resolve(root,'tools/mtr-mira/ProcessProbe.mira'),'js',out,'--checked','--host',resolve(root,'tools/mtr-mira/process-host.json'), '--module-root',resolve(root,'tools/mtr-mira'),'--module-root',resolve(root,'lib/common')],{encoding:'utf8',timeout:30000});
  assert.equal(c.status,0,c.stderr||c.stdout);
  console.log('Generated JS bytes', (await stat(out)).size);
  const script = join(dir, 'child & test.mjs');
  const prompt = 'a "quoted" Ω & | < > %PATH% ^ $HOME ; `x` \\';
  await writeFile(script, `
    import {setTimeout as delay} from 'node:timers/promises';
    const [, , prompt, data, mode] = process.argv;
    console.error(prompt);
    const bytes = Buffer.from(data);
    const cr = bytes.indexOf(13);
    const split = bytes.indexOf('🌱');
    let offset = 0;
    if (cr >= 0 && mode === 'fragment') {
      offset = cr + 1;
      process.stdout.write(bytes.subarray(0, offset));
      await delay(180);
    }
    if (split >= 0) {
      process.stdout.write(bytes.subarray(offset, split + 1));
      await delay(30);
      process.stdout.write(bytes.subarray(split + 1));
    } else process.stdout.write(bytes);
    if (mode === 'signal') process.kill(process.pid, 'SIGTERM');
    if (mode === 'failure') process.exitCode = 7;
    if (mode === 'hang') setInterval(() => {}, 1000);
  `);
  function run(lines, expected = '', mode = '') {
    const command = mode === 'missing' ? join(dir, 'missing.exe') : process.execPath;
    const data = lines.map(x => typeof x === 'string' ? x : JSON.stringify(x)).join('\r\n');
    const child = spawnSync(process.execPath, [out, expected, command, script, prompt, data, mode],
      {encoding:'utf8', timeout:12000, killSignal:'SIGKILL', shell:false});
    assert.ifError(child.error);
    assert.equal(child.signal, null);
    assert.equal(child.status, 0, child.stderr);
    assert.equal(child.stderr, '');
    // spawnSync buffers the complete byte stream before UTF-8 decoding.
    const rows = child.stdout.trimEnd().split(/\r?\n/).map(x => JSON.parse(x));
    const {event, state} = rows.at(-1);
    assert.equal(event.kind, 'exit');
    if (mode === 'missing') {
      assert.equal(rows[0].event.kind, 'error');
      assert.match(rows[0].event.error, /ENOENT/);
    } else {
      const stream = name => rows.filter(r => r.event.stream === name).map(r => r.event.line);
      assert.deepEqual(stream('stderr'), [prompt]);
      assert.deepEqual(stream('stdout'), data ? data.split('\r\n') : []);
      if (mode === 'signal') assert.equal(event.error, 'SIGTERM');
      else if (mode === 'hang') assert.notEqual(event.exit, 0);
      else assert.equal(event.exit, mode === 'failure' ? 7 : 0);
    }
    return state;
  }
  const thread = {type:'thread.started', thread_id:'abc'};
  const start = {type:'turn.started'};
  const answer = {type:'item.completed', item:{type:'agent_message', phase:'final_answer', text:'🌱'}};
  const comment = {...answer, item:{...answer.item, phase:'commentary', text:'later'}};
  const done = {type:'turn.completed'};
  const ok = run([thread, thread, start, answer, answer, comment, {type:'future'}, done, done], 'abc', 'fragment');
  assert.equal(ok.phase, 'completed');
  assert.equal(ok.answer, '🌱');
  assert.equal(run([start,answer,done], 'abc').error, 'missing_thread');
  assert.equal(run([thread,start,answer,{...answer,item:{...answer.item,text:'different'}},done]).error, 'conflicting_final');
  assert.equal(run([thread,start,start,answer,done,{type:'turn.failed'}]).phase, 'completed');
  for (const type of ['approval.required','user_input.required'])
    assert.equal(run([thread,start,{type}]).error, type);
  const mismatch = run([thread], 'different');
  assert.equal(mismatch.thread, 'different');
  assert.equal(mismatch.error, 'thread_mismatch');
  for (const lines of [[], [thread, start, answer], [thread, start, comment, done],
    [thread, {...thread,thread_id:'xyz'}], [answer, done], [thread, answer, done], [thread, start, '{', answer, done],
    [{...thread,thread_id:42}], [thread, {...answer,item:null}], [thread, start, {type:'error'}]]) {
    const state = run(lines);
    assert.equal(state.phase, 'unknown');
    assert.equal(state.answer, '');
  }
  for (const mode of ['failure','missing','hang', ...process.platform === 'win32' ? [] : ['signal']])
    assert.equal(run([], '', mode).phase, 'unknown');
  assert.equal(run([thread,start,{type:'turn.failed'},done]).phase, 'failed');
  assert.equal(run([thread,start,{type:'turn.cancelled'}]).phase, 'cancelled');
  console.log('Process and reducer fixtures passed', process.platform);
} finally {await rm(dir,{recursive:true,force:true})}
