import {readFileSync} from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {pinnedToolchain,runtimeErrors} from '../scripts/codex-environment.mjs';

const fixture = "node-version: '22'\nhaxe-version: '4.3.7'\nphp-version: '8.3'\n";
const expected = {node:'22',haxe:'4.3.7',php:'8.3'};
const correct = {node:'22.19.0',haxe:'4.3.7',php:'8.3.15',sqlite:true};

test('reads pins from real CI workflows and accepts their declared version shapes',()=>{
  const pins=pinnedToolchain();
  assert.match(pins.node,/^\d+$/);
  assert.match(pins.haxe,/^\d+\.\d+\.\d+$/);
  assert.match(pins.php,/^\d+\.\d+$/);
  assert.deepEqual(pinnedToolchain(()=>fixture),expected);
});

test('missing, dynamic or divergent runtime pins fail instead of guessing',()=>{
  assert.throws(()=>pinnedToolchain(name=>name==='ci.yml'?fixture.replace("node-version: '22'\n",''):fixture),/Missing CI pin/);
  assert.throws(()=>pinnedToolchain(name=>name==='ci.yml'?fixture.replace("'22'","latest"):fixture),/Non-literal CI pin/);
  assert.throws(()=>pinnedToolchain(name=>name==='fullstack.yml'?fixture.replace("'8.3'","'8.4'"):fixture),/inconsistent CI pin/);
});

test('Haxe patch is exact; Node major and PHP minor follow CI; SQLite is required',()=>{
  assert.deepEqual(runtimeErrors(expected,correct),[]);
  assert.match(runtimeErrors(expected,{...correct,node:'24.0.0'})[0],/Node.js 22/);
  assert.match(runtimeErrors(expected,{...correct,haxe:'4.3.6'})[0],/Haxe 4.3.7/);
  assert.match(runtimeErrors(expected,{...correct,php:'8.4.0'})[0],/PHP 8.3/);
  assert.match(runtimeErrors(expected,{...correct,sqlite:false})[0],/PDO SQLite/);
  assert.equal(runtimeErrors(expected,{}).length,4);
});

test('Cloud setup shares CI packages but downloads the pinned browser only on explicit opt-in',()=>{
  const scripts=JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8')).scripts;
  const installer='node scripts/ci-install-browser.mjs';
  const actions=name=>scripts[name].split(' && ').flatMap(command=>{
    const ref=/^npm run (\S+)$/.exec(command);
    return ref ? actions(ref[1]) : [command];
  });
  const packages=actions('ci:studio-packages');
  assert.equal(packages.length,1);
  assert.match(packages[0],/^npm install\b/);
  assert.match(packages[0],/\bplaywright@\d/);
  assert.deepEqual(actions('ci:studio-deps'),[...packages,installer]);
  const setup=actions('codex:setup');
  assert.deepEqual(setup,[...actions('codex:verify'),...packages,...actions('ci:ui-comparison-deps')]);
  assert.ok(!setup.includes(installer));
  assert.deepEqual(actions('codex:setup:browser'),[...setup,installer]);
});

test('level 1 executes the shared compiler suite; level 2 adds fullstack without browser setup',()=>{
  const scripts=JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8')).scripts;
  assert.equal(scripts['codex:core'],'npm run codex:verify && npm run build && npm run docs && npm run ci:core');
  assert.equal(scripts['codex:smoke'],'npm run codex:core && npm run test:fullstack');
});
