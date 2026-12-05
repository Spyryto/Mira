import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {loadProject,buildProject} from '../scripts/project.mjs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');

test('Soil Text Set: opaque membership, quantifiers, exact keys and JS/PHP parity',()=>{
  const ctx={};runInNewContext(read('dist/studio/compiler.js'),ctx);
  const project=loadProject(fileURLToPath(new URL('../examples/soil-text-set/mira.project.json',import.meta.url)));
  const d=buildProject(ctx.MiraStudioCompiler,project);
  assert.equal(project.allowExterns,false);
  assert.ok(!d.js.includes('__miraHost')&&!d.php.includes('__miraHost'));
  const name='__miraModule_v_417070202F20726573756C74';
  const expected={present:true,absent:false,numeric:true,leading:true,different:false,emptyMember:true,special:true,unicode:true,all:true,notAll:false,any:true,notAny:false,allEmpty:true,anyEmpty:false,emptySet:false};
  assert.deepEqual(new Function(d.js+'\nreturn '+name+';')(),expected);
  const php=spawnSync('php',['-r',d.php.replace(/^<\?php/,'')+'\necho json_encode($'+name+',JSON_THROW_ON_ERROR);'],{encoding:'utf8'});
  assert.equal(php.status,0,php.stderr);assert.deepEqual(JSON.parse(php.stdout),expected);
  assert.match(d.js,/new Map\(/);
  for(const invalid of [
    'bad = roles ~ members;',
    'bad = set from: [1,2];',
    'bad = has member: 1, in: roles;',
    'bad = contains all members: [1], in: roles;',
    'bad = has member: "editor", in: ["editor"];'
  ]){
    assert.equal(ctx.MiraStudioCompiler.compile(project.source+'\n'+invalid,'js',d.host,false,d.modules,true,true,d.jsBindings).ok,false,invalid);
  }
  assert.match(read('dist/studio/docs/soil/index.html'),/Soil Text Set/);
});
