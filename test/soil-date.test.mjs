import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {loadProject,buildProject} from '../scripts/project.mjs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');

test('Soil Date Safe: Number preflight, Gregorian boundaries and public Result parity',()=>{
  const ctx={};runInNewContext(read('dist/studio/compiler.js'),ctx);
  const project=loadProject(fileURLToPath(new URL('../examples/soil-date/mira.project.json',import.meta.url)));
  const current=buildProject(ctx.MiraStudioCompiler,project);
  const historical=buildProject(ctx.MiraStudioCompiler,{...project,targets:Object.fromEntries(['js','php'].map(t=>[t,[{'Services / Date Safe':{provider:'Providers / Date Safe Native'}}]]))});
  const name='__miraModule_v_417070202F20726573756C74';
  const date=iso=>({iso}),ok=iso=>({tag:'Ok',value:date(iso)}),err=tag=>({tag:'Err',value:{tag}});
  const sources=['2024-02-29','2023-02-29','1900-02-29','2000-02-29','0000-01-01','0001-01-01','9999-12-31','2024-2-29','2024-01-01T00:00:00Z',''];
  const cases=[[1,'2024-02-28'],[-1,'2024-03-01'],[0,'2000-02-29'],[1,'9999-12-31'],[-1,'0001-01-01'],[3652058,'0001-01-01'],[-3652058,'9999-12-31'],[3652059,'2024-01-01'],[0.5,'2024-01-01'],[Infinity,'2024-01-01'],[NaN,'2024-01-01'],['1','2024-01-01'],[null,'2024-01-01'],[0.5,'not-a-date'],[1,'not-a-date']];
  const expected=[
    [ok('2024-02-29'),err('InvalidDate'),err('InvalidDate'),ok('2000-02-29'),err('InvalidDate'),ok('0001-01-01'),ok('9999-12-31'),err('InvalidDate'),err('InvalidDate'),err('InvalidDate')],
    [ok('2024-02-29'),ok('2024-02-29'),ok('2000-02-29'),err('DateOutOfRange'),err('DateOutOfRange'),ok('9999-12-31'),ok('0001-01-01'),err('InvalidDayCount'),err('InvalidDayCount'),err('InvalidDayCount'),err('InvalidDayCount'),err('InvalidDayCount'),err('InvalidDayCount'),err('InvalidDate'),err('InvalidDate')]
  ];
  const native={};new Function('globalThis',read('lib/date/date-host.js'))(native);
  for(const [kind,d] of [['legacy',historical],['soil',current]]){
    let additions=0;
    const host={...native.MiraDateHost,'native try add days:to:':(...args)=>{additions++;return native.MiraDateHost['native try add days:to:'](...args)}};
    const p=new Function('__miraHost',d.js+'\nreturn '+name+';')(host);
    assert.deepEqual(JSON.parse(JSON.stringify([sources.map(p.from),cases.map(([n,s])=>p.add(n,date(s)))])),expected);
    assert.equal(additions,kind==='soil'?8:15);
    const phpInputs='[[1,"2024-02-28"],[-1,"2024-03-01"],[0,"2000-02-29"],[1,"9999-12-31"],[-1,"0001-01-01"],[3652058,"0001-01-01"],[-3652058,"9999-12-31"],[3652059,"2024-01-01"],[0.5,"2024-01-01"],[INF,"2024-01-01"],[NAN,"2024-01-01"],["1","2024-01-01"],[null,"2024-01-01"],[0.5,"not-a-date"],[1,"not-a-date"]]';
    const prefix='declare(strict_types=1);$GLOBALS["__miraHost"]=require $argv[1];$raw=$GLOBALS["__miraHost"]["native try add days:to:"];$calls=0;$GLOBALS["__miraHost"]["native try add days:to:"]=function(...$args)use($raw,&$calls){$calls++;return $raw(...$args);};';
    const tail='\n$p=$'+name+';$sources=json_decode($argv[2],true,512,JSON_THROW_ON_ERROR);$cases='+phpInputs+';$r=[];foreach($cases as [$n,$iso])$r[]=$p["add"]($n,["iso"=>$iso]);echo json_encode([[array_map($p["from"],$sources),$r],$calls],JSON_THROW_ON_ERROR);';
    const r=spawnSync('php',['-r',d.php.replace(/^<\?php/,'').replace('declare(strict_types=1);',prefix)+tail,fileURLToPath(new URL('../lib/date/date-host.php',import.meta.url)),JSON.stringify(sources)],{encoding:'utf8'});
    assert.equal(r.status,0,r.stderr);
    assert.deepEqual(JSON.parse(r.stdout),[expected,kind==='soil'?8:15]);
  }
  assert.ok(current.js.includes('Number.isSafeInteger'));
  assert.ok(!current.js.includes('native try checked date'));
  assert.ok(!historical.js.includes('Number.isSafeInteger'));
  const bad=project.source+'\nleak = native try add days: 1, to: "2024-01-01";';
  assert.equal(ctx.MiraStudioCompiler.compile(bad,'js',current.host,false,current.modules,true,true,current.jsBindings).ok,false);
  assert.match(read('dist/studio/docs/soil/index.html'),/Soil Date Safe/);
});
