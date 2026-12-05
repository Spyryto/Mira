import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {generateJsonValidator} from '../scripts/json-validator.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const read=p=>readFileSync(resolve(root,p),'utf8');
const native={};new Function('globalThis','TextEncoder',read('runtime/js/typed-data.js'))(native,TextEncoder);
const leaf=kind=>({kind});
const list=item=>({kind:'List',item});
const record=fields=>({kind:'Record',tail:null,fields:Object.entries(fields).map(([name,type])=>({name,type}))});

test('generated validators preserve the interpreter result on closed portable data',()=>{
  const report=JSON.parse(read('dist/studio/docs/soil/json-validation.json'));
  const schema=report.schema;
  const generated=generateJsonValidator(schema);
  assert.equal(generated.js,read('dist/studio/docs/soil/json-validator.mjs'));
  assert.equal(generated.php,read('dist/studio/docs/soil/json-validator.php'));
  const fn=new Function(generated.js.replace(/^export default /,'return '))();
  const good={name:'Ada 🎸',hours:2.5,paid:false,tags:['jazz']};
  const sparse={...good,tags:Array(1)};
  const extraList={...good,tags:Object.assign(['a'],{extra:1})};
  const invalidProto=Object.assign(new (class Lesson{})(),good);
  const cases=[good,{...good,tags:[]},{...good,hours:9007199254740991},{...good,hours:-2.5},
    null,[],{}, {...good,hours:'2'}, {...good,hours:NaN}, {...good,hours:Infinity},
    {...good,hours:9007199254740992},{...good,name:'\uD800'},{...good,paid:0},{...good,tags:[1]},
    {...good,tags:['\uDC00']},{...good,extra:true},sparse,extraList,invalidProto,Object.assign(Object.create(null),good)];
  const expected=[true,true,true,true,false,false,false,false,false,false,false,false,false,false,false,false,false,false,false,true];
  assert.deepEqual(cases.map(fn),expected);
  assert.deepEqual(cases.map(v=>native.MiraTypedData.matchesType(v,schema)),expected);
  for(const target of ['js','php'])for(const s of report.workloads)for(const kind of ['interpreted','specialized']){
    const row=report.targets[target][s.id][kind];
    assert.equal(row.samplesNs.length,7);assert.ok(row.samplesNs.every(n=>Number.isFinite(n)&&n>0));assert.ok(row.medianNs>0);
  }
  for(const target of ['js','php'])for(const s of report.codecComparison.workloads)for(const kind of ['interpreted','specialized']){
    const row=report.codecComparison.targets[target][s.id][kind];
    assert.equal(row.samplesNs.length,7);assert.ok(row.samplesNs.every(n=>Number.isFinite(n)&&n>0));assert.ok(row.medianNs>0);
  }
  const nested=record(Object.fromEntries([['__proto__',leaf('Text')],['$x"\\\n🎸',list(record({n:leaf('Number')}))]]));
  const n=generateJsonValidator(nested);
  const nf=new Function(n.js.replace(/^export default /,'return '))();
  const item=Object.fromEntries([['__proto__','ok'],['$x"\\\n🎸',[{n:2}]]]);
  assert.equal(nf(item),true);assert.equal(nf({...item,extra:true}),false);
  assert.equal(native.MiraTypedData.matchesType(item,nested),true);
  assert.throws(()=>generateJsonValidator(record({})),/closed records/);
  assert.throws(()=>generateJsonValidator(record({'1':leaf('Text')})),/nonportable/);
  assert.throws(()=>generateJsonValidator(record({'\uD800':leaf('Text')})),/Nonportable/);
  assert.throws(()=>generateJsonValidator({kind:'Function'}),/concrete data/);
  assert.throws(()=>generateJsonValidator(Array.from({length:31}).reduce(s=>list(s),leaf('Text'))),/depth/);
  const dir=mkdtempSync(resolve(tmpdir(),'soil-json-validator-'));
  try{
    const a=resolve(dir,'lesson.php'),b=resolve(dir,'nested.php');writeFileSync(a,generated.php);writeFileSync(b,n.php);
    const code='require $argv[1];$fn=require $argv[2];$nested=require $argv[3];$schemas=json_decode($argv[4],true,512,JSON_THROW_ON_ERROR);'
      +'$good=["name"=>"Ada 🎸","hours"=>2.5,"paid"=>false,"tags"=>["jazz"]];'
      +'$cases=[$good,array_replace($good,["tags"=>[]]),array_replace($good,["hours"=>9007199254740991]),null,[],array_replace($good,["hours"=>"2"]),array_replace($good,["hours"=>NAN]),array_replace($good,["hours"=>INF]),array_replace($good,["hours"=>9007199254740992]),array_replace($good,["name"=>"\\xFF"]),array_replace($good,["paid"=>0]),array_replace($good,["tags"=>[1]]),$good+["extra"=>true],array_replace($good,["tags"=>[2=>"a"]])];'
      +'$a=array_map($fn,$cases);$b=array_map(fn($v)=>\\Mira\\TypedData\\matchesType($v,$schemas[0]),$cases);$item=json_decode($argv[5],true,512,JSON_THROW_ON_ERROR);'
      +'echo json_encode([$a,$b,$nested($item),\\Mira\\TypedData\\matchesType($item,$schemas[1])],JSON_THROW_ON_ERROR);';
    const r=spawnSync('php',['-r',code,resolve(root,'runtime/php/TypedData.php'),a,b,JSON.stringify([schema,nested]),JSON.stringify(item)],{encoding:'utf8'});
    assert.equal(r.status,0,r.stderr);
    const pe=[true,true,true,false,false,false,false,false,false,false,false,false,false,false];
    assert.deepEqual(JSON.parse(r.stdout),[pe,pe,true,true]);
  }finally{rmSync(dir,{recursive:true,force:true});}
  assert.match(read('dist/studio/docs/soil/index.html'),/Validazione specializzata/);
});
