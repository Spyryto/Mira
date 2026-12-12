import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {loadProject,buildProject} from '../scripts/project.mjs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');

test('Soil Lists: generic search and count, stable order, no host and JS/PHP parity',()=>{
  const ctx={};runInNewContext(read('dist/studio/compiler.js'),ctx);
  const project=loadProject(fileURLToPath(new URL('../examples/soil-lists/mira.project.json',import.meta.url)));
  const d=buildProject(ctx.MiraStudioCompiler,project);
  assert.equal(project.allowExterns,false);
  assert.ok(!d.js.includes('__miraHost')&&!d.php.includes('__miraHost'));
  const name='__miraModule_v_417070202F20726573756C74';
  const some=value=>({tag:'Some',value}),none={tag:'None'};
  const expected={firstLesson:some({name:'Ada',hours:2}),countLessons:2,firstNumber:some(2),firstText:some('b'),absent:none,empty:true,nonempty:false,countEmpty:0,concatNumbers:[1,2,2,0,-3],concatText:['a','','a','é'],concatRecords:[{name:'Ada',hours:2},{name:'Mira',hours:1},{name:'Ada',hours:3},{name:'Ada',hours:2}],concatNested:[[1,2],[],[3],[1,2]],flattenNumbers:[1,2,2,0,-3],flattenText:['a','','é'],flattenNested:[[1],[],[2,3]],concatEmpty:[1],flattenEmpty:[]};
  const p=new Function(d.js+'\nreturn '+name+';')();
  const {find,count,...values}=p;
  assert.deepEqual(values,expected);
  const trace=[],items=[1,2,3,2];
  const found=find(items,x=>{trace.push(x);return x===2;});
  assert.deepEqual(found,some(2));assert.deepEqual(trace,[1,2]);
  trace.length=0;
  assert.equal(count(items,x=>{trace.push(x);return x===2;}),2);
  assert.deepEqual(trace,items);assert.deepEqual(items,[1,2,3,2]);
  assert.deepEqual(find([],()=>{throw Error('empty predicate called')}),none);
  const tail='\n$p=$'+name+';$find=$p["find"];$count=$p["count"];unset($p["find"],$p["count"]);$items=[1,2,3,2];$trace=[];'
    +'$found=$find($items,function($x)use(&$trace){$trace[]=$x;return $x===2;});$first=$trace;$trace=[];'
    +'$total=$count($items,function($x)use(&$trace){$trace[]=$x;return $x===2;});'
    +'$empty=$find([],function(){throw new RuntimeException("empty predicate called");});'
    +'echo json_encode([$p,$found,$first,$total,$trace,$items,$empty],JSON_THROW_ON_ERROR);';
  const php=spawnSync('php',['-r',d.php.replace(/^<\?php/,'')+tail],{encoding:'utf8'});
  assert.equal(php.status,0,php.stderr);
  assert.deepEqual(JSON.parse(php.stdout),[expected,some(2),[1,2],2,items,items,none]);
  for(const invalid of [
    'bad = find first: [1,2], satisfying: {x | x+1};',
    'bad (Option (Text)) = find first: [1,2], satisfying: (_ > 0);',
    'bad = concat: [1], with: ["a"];',
    'bad = flatten: [1,2];',
    'bad ([Text]) = concat: [1], with: [2];',
    'bad ([Number]) = flatten: [[[1]]];'
  ]){
    const source=project.source.replace('implementation','import Data / Outcome { Option; };\nimplementation')+'\n'+invalid;
    for(const target of ['js','php'])assert.equal(ctx.MiraStudioCompiler.compile(source,target,d.host,false,d.modules,true,true,target==='js'?d.jsBindings:d.phpBindings).ok,false,invalid+' '+target);
  }
  assert.match(read('dist/studio/docs/soil/index.html'),/Soil Collections/);
});
