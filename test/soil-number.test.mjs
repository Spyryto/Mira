import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {loadProject,buildProject} from '../scripts/project.mjs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');

test('Soil Number: native boundaries, Mira composition, parity and typed opt-in',()=>{
  const ctx={};runInNewContext(read('dist/studio/compiler.js'),ctx);
  const project=loadProject(fileURLToPath(new URL('../examples/soil-number/mira.project.json',import.meta.url)));
  const d=buildProject(ctx.MiraStudioCompiler,project);
  assert.throws(()=>buildProject(ctx.MiraStudioCompiler,{...project,allowExterns:false}),/permission/);
  const name='__miraModule_v_417070202F20726573756C74';
  assert.ok(!d.js.includes('__miraHost')&&!d.php.includes('__miraHost'));
  const p=new Function(d.js+'\nreturn '+name+';')();
  const finite=[0,-3.5,9007199254740991,1e100,NaN,Infinity,-Infinity,'2',null,true];
  const safe=[0,-3,3.5,9007199254740991,9007199254740992,NaN,Infinity,'2',null,true];
  const some=value=>({tag:'Some',value}),none={tag:'None'};
  const expected={
    finite:[true,true,true,true,false,false,false,false,false,false],
    safe:[true,true,false,true,false,false,false,false,false,false],
    abs:[3.5,0],floor:[-4,3],ceiling:[-3,4],min:[-2,2],max:[3,2],
    clamp:[some(0),some(5),some(10),some(2),none,none,none],
    dayCount:[true,true,false,false,false,false]
  };
  const actual={
    finite:finite.map(p.finite),safe:safe.map(p.safe),abs:[p.abs(-3.5),p.abs(0)],
    floor:[p.floor(-3.5),p.floor(3.5)],ceiling:[p.ceiling(-3.5),p.ceiling(3.5)],
    min:[p.min(-2,3),p.min(2,2)],max:[p.max(-2,3),p.max(2,2)],
    clamp:[p.clamp(-2,0,10),p.clamp(5,0,10),p.clamp(11,0,10),p.clamp(1,2,2),p.clamp(1,3,2),p.clamp(NaN,0,10),p.clamp(1,0,Infinity)],
    dayCount:[0,-3652058,3652059,0.5,Infinity,'1'].map(p.dayCount)
  };
  assert.deepEqual(actual,expected);
  for(const bad of [NaN,Infinity,'2',null,true]){
    for(const f of [p.abs,p.floor,p.ceiling])assert.throws(()=>f(bad),/Expected finite portable Number/);
    for(const f of [p.min,p.max])assert.throws(()=>f(1,bad),/Expected finite portable Number/);
  }
  const tail='\n$p=$'+name+';'
    +'$finite=[0,-3.5,9007199254740991,1e100,NAN,INF,-INF,"2",null,true];$safe=[0,-3,3.5,9007199254740991,9007199254740992,NAN,INF,"2",null,true];'
    +'$r=["finite"=>array_map($p["finite"],$finite),"safe"=>array_map($p["safe"],$safe),'
    +'"abs"=>[$p["abs"](-3.5),$p["abs"](0)],"floor"=>[$p["floor"](-3.5),$p["floor"](3.5)],"ceiling"=>[$p["ceiling"](-3.5),$p["ceiling"](3.5)],'
    +'"min"=>[$p["min"](-2,3),$p["min"](2,2)],"max"=>[$p["max"](-2,3),$p["max"](2,2)],'
    +'"clamp"=>[$p["clamp"](-2,0,10),$p["clamp"](5,0,10),$p["clamp"](11,0,10),$p["clamp"](1,2,2),$p["clamp"](1,3,2),$p["clamp"](NAN,0,10),$p["clamp"](1,0,INF)],'
    +'"dayCount"=>array_map($p["dayCount"],[0,-3652058,3652059,0.5,INF,"1"])];'
    +'foreach([NAN,INF,"2",null,true,PHP_INT_MAX] as $bad){foreach(["abs","floor","ceiling","min","max"] as $key){try{if($key==="min"||$key==="max")$p[$key](1,$bad);else $p[$key]($bad);throw new RuntimeException("accepted invalid");}catch(InvalidArgumentException $e){if($e->getMessage()!=="Expected finite portable Number")throw $e;}}}'
    +'echo json_encode($r,JSON_THROW_ON_ERROR);';
  const php=spawnSync('php',['-r',d.php.replace(/^<\?php/,'')+tail],{encoding:'utf8'});
  assert.equal(php.status,0,php.stderr);assert.deepEqual(JSON.parse(php.stdout),expected);
  const wrong=project.source.replace('absolute value: value','absolute value: "invalid"');
  assert.equal(ctx.MiraStudioCompiler.compile(wrong,'js',d.host,false,d.modules,true,true,d.jsBindings).ok,false);
  assert.match(read('dist/studio/docs/soil/index.html'),/Soil Number/);
});
