import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {generateJsonValidator,createJsonValidatorGraph,compileJsonValidatorEmitter,emitterResultName} from '../scripts/json-validator.mjs';
import {referenceJsonValidator} from './fixtures/json-validator-reference.mjs';
import {runInNewContext} from 'node:vm';
const root=fileURLToPath(new URL('../',import.meta.url));
const read=p=>readFileSync(resolve(root,p),'utf8');
const native={};new Function('globalThis','TextEncoder',read('runtime/js/typed-data.js'))(native,TextEncoder);
const ctx={};runInNewContext(read('dist/studio/compiler.js'),ctx);
const compiler=ctx.MiraStudioCompiler;
const generate=schema=>generateJsonValidator(schema,compiler);
const leaf=kind=>({kind});
const list=item=>({kind:'List',item});
const record=fields=>({kind:'Record',tail:null,fields:Object.entries(fields).map(([name,type])=>({name,type}))});

test('generated validators preserve the interpreter result on closed portable data',()=>{
  const report=JSON.parse(read('dist/studio/docs/soil/json-validation.json'));
  const schema=report.schema;
  const generated=generate(schema);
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
  if(process.env.MIRA_MEASURE_DOCS==='true'){
  assert.equal(report.status,'measured');
  for(const target of ['js','php'])for(const s of report.workloads)for(const kind of ['interpreted','specialized']){
    const row=report.targets[target][s.id][kind];
    assert.equal(row.samplesNs.length,7);assert.ok(row.samplesNs.every(n=>Number.isFinite(n)&&n>0));assert.ok(row.medianNs>0);
  }
  for(const target of ['js','php'])for(const s of report.codecComparison.workloads)for(const kind of ['interpreted','specialized']){
    const row=report.codecComparison.targets[target][s.id][kind];
    assert.equal(row.samplesNs.length,7);assert.ok(row.samplesNs.every(n=>Number.isFinite(n)&&n>0));assert.ok(row.medianNs>0);
  }
  }else{
    assert.equal(report.status,'not-measured');
    assert.equal(report.targets,undefined);
    assert.equal(report.generated.jsBytes,Buffer.byteLength(generated.js));
    assert.equal(report.generated.phpBytes,Buffer.byteLength(generated.php));
  }
  const nested=record(Object.fromEntries([['__proto__',leaf('Text')],['$x"\\\n🎸',list(record({n:leaf('Number')}))]]));
  const n=generate(nested);
  const nf=new Function(n.js.replace(/^export default /,'return '))();
  const item=Object.fromEntries([['__proto__','ok'],['$x"\\\n🎸',[{n:2}]]]);
  assert.equal(nf(item),true);assert.equal(nf({...item,extra:true}),false);
  assert.equal(native.MiraTypedData.matchesType(item,nested),true);
  assert.throws(()=>generate(record({})),/closed records/);
  assert.throws(()=>generate(record({'1':leaf('Text')})),/nonportable/);
  assert.throws(()=>generate(record({'\uD800':leaf('Text')})),/Nonportable/);
  assert.throws(()=>generate({kind:'Function'}),/concrete data/);
  assert.throws(()=>generate(Array.from({length:31}).reduce(s=>list(s),leaf('Text'))),/depth/);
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


test('Mira emitter is byte-identical to frozen JS reference on both execution targets',()=>{
  const report=JSON.parse(read('dist/studio/docs/soil/json-validation.json'));
  const schemas=[
    report.schema,leaf('Number'),leaf('Boolean'),leaf('Text'),
    list(list(leaf('Text'))),
    record({a:leaf('Text'),b:leaf('Text'),c:list(leaf('Text'))}),
    record(Object.fromEntries(Array.from({length:64},(_,i)=>['field '+i,i%3===0?list(leaf('Text')):i%3===1?leaf('Boolean'):leaf('Text')]))),
    record(Object.fromEntries([['__proto__',leaf('Text')],['$x"\\\n🎸',list(record({n:leaf('Number')}))]])),
    Array.from({length:30}).reduce(s=>list(s),leaf('Text'))
  ];
  const graph=createJsonValidatorGraph(record({a:leaf('Text'),b:leaf('Number'),c:leaf('Text')}));
  assert.deepEqual(graph.nodes.map(n=>n.ordinal),[0,1,2]);
  assert.equal(graph.root,2);
  assert.deepEqual(graph.nodes[2].children,[0,1,0]);
  assert.ok(graph.nodes.every(n=>!Object.hasOwn(n,'captures')&&!Object.hasOwn(n,'name')));
  const expected=schemas.map(referenceJsonValidator);
  assert.deepEqual(schemas.map(generate),expected);
  const php=compileJsonValidatorEmitter(compiler,'php');
  const tail='\n$render=$'+emitterResultName+'["render"];echo json_encode(array_map($render,json_decode($argv[1],true,512,JSON_THROW_ON_ERROR)),JSON_THROW_ON_ERROR);';
  const r=spawnSync('php',['-r',php.replace(/^<\?php/,'')+tail,JSON.stringify(schemas.map(createJsonValidatorGraph))],{encoding:'utf8',maxBuffer:4*1024*1024});
  assert.equal(r.status,0,r.stderr);assert.deepEqual(JSON.parse(r.stdout),expected);
});
