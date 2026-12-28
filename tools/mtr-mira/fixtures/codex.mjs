import {appendFileSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import assert from 'node:assert/strict';

assert.equal(process.env.OPENAI_API_KEY, undefined);
assert.equal(process.env.GITHUB_TOKEN, undefined);
const {root,mode} = JSON.parse(readFileSync('fixture.json','utf8'));
const args=process.argv.slice(2);
if (args.join(' ') === '--version') {
  console.log('codex-cli 0.180.0');
  process.exit(0);
}
if (['exec --help','exec resume --help'].includes(args.join(' '))) {
  console.log(mode==='no-cloud' ? '--cloudy --json' :
    mode==='no-json' && args.includes('resume') ? '--cloud --jsonl' : '--cloud  Cloud execution\n  --json  JSONL');
  process.exit(0);
}
const base = join(root, '410');
const run = join(base, readFileSync(join(base, 'current'), 'utf8'));
const state = () => JSON.parse(readFileSync(join(run, 'state.json'), 'utf8'));
appendFileSync(join(base, 'calls'), JSON.stringify(process.argv.slice(2)) + '\n');
assert.equal(state().phase, 'submitted');
assert.equal(readFileSync(join(run, 'prompt.txt'), 'utf8'), process.argv.at(-1));

if (mode === 'crash') {
  await delay(500);
} else if (mode === 'before') {
  console.error('Error: app-server stream disconnected: Cloud stream ended.');
  process.exitCode = 1;
} else {
  const thread = {type:'thread.started', thread_id:mode === 'mismatch' ? 'wrong' : 'thread-410'};
  const started = {type:'turn.started'};
  const item = {id:'item_0', type:'agent_message', phase:'final_answer', text:'done 🌱 ' + mode};
  const answer = {type:'item.completed', item};
  const complete = {type:'turn.completed', usage:{input_tokens:0,output_tokens:0}};
  const line = event => JSON.stringify(event) + '\r\n';
  process.stdout.write(line(thread));
  if (mode === 'pause') {
    for (let i=0; i<100 && state().thread !== thread.thread_id; i++) await delay(50);
    assert.equal(state().thread, thread.thread_id);
    console.error('bound');
    await delay(1200);
  }
  process.stdout.write(line(started));
  if (mode === 'cancel') console.log('{"type":"turn.cancelled"}');
  else if (mode === 'malformed') console.log('{');
  else {
    const bytes = Buffer.from(line(answer));
    const offset = bytes.indexOf('🌱') + 1;
    process.stdout.write(bytes.subarray(0,offset));
    await delay(20);
    process.stdout.write(bytes.subarray(offset));
    if (mode === 'partial') console.error('Error: app-server stream disconnected: Cloud stream ended.');
    else if (mode !== 'missing') {
      console.error('diagnostic');
      process.stdout.write(line({type:'future'}) + line(answer) + JSON.stringify(complete));
    }
  }
}
