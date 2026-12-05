import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {loadProject,buildProject} from '../scripts/project.mjs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');

test('Soil Dictionary: opaque generic values, exact keys, duplicate policy and parity',()=>{
  const ctx={};runInNewContext(read('dist/studio/compiler.js'),ctx);
  const project=loadProject(fileURLToPath(new URL('../examples/soil-dictionary/mira.project.json',import.meta.url)));
  const d=buildProject(ctx.MiraStudioCompiler,project);
  assert.equal(project.allowExterns,false);
  assert.ok(!d.js.includes('__miraHost')&&!d.php.includes('__miraHost'));
  const name='__miraModule_v_417070202F20726573756C74';
  const some=value=>({tag:'Some',value}),none={tag:'None'};
  const expected={one:some(60),leading:some(20),special:some(30),emptyKey:some(40),unicode:some(50),absent:none,present:true,missing:false,text:some('Mira'),emptyValue:some(''),lesson:some({hours:2,rate:30}),empty:none};
  assert.deepEqual(new Function(d.js+'\nreturn '+name+';')(),expected);
  const php=spawnSync('php',['-r',d.php.replace(/^<\?php/,'')+'\necho json_encode($'+name+',JSON_THROW_ON_ERROR);'],{encoding:'utf8'});
  assert.equal(php.status,0,php.stderr);assert.deepEqual(JSON.parse(php.stdout),expected);
  assert.match(d.js,/new Map\(/);
  // Public nominal identity and key type must survive compilation.
  for(const invalid of [
    'bad = numbers ~ lookup;',
    'bad (Dictionary (Text)) = numbers;',
    'bad = lookup key: 1, in: numbers;',
    'bad (Dictionary (Number)) = {lookup: {key | []}};'
  ]){
    const source=project.source+'\n'+invalid;
    assert.equal(ctx.MiraStudioCompiler.compile(source,'js',d.host,false,d.modules,true,true,d.jsBindings).ok,false,invalid);
  }
  assert.match(read('dist/studio/docs/soil/index.html'),/Soil Dictionary/);
});
