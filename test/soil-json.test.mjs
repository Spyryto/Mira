import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {loadProject,buildProject} from '../scripts/project.mjs';
import {generateJsonDecoder} from '../scripts/json-contract.mjs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');

test('Soil JSON: one canonical schema for both directions, typed Results and JS/PHP parity',()=>{
  const ctx={};runInNewContext(read('dist/studio/compiler.js'),ctx);
  const project=loadProject(fileURLToPath(new URL('../examples/soil-json/mira.project.json',import.meta.url)));
  const d=buildProject(ctx.MiraStudioCompiler,project);
  const schema=d.decoder.schema,host=JSON.parse(d.host);
  assert.equal(schema.kind,'Record');
  const enc=project.decoder.encoderCapability,fallible=project.decoder.fallibleEncoderCapability;
  assert.deepEqual(host.types[enc].parameters[0],host.types[project.decoder.capability].result);
  assert.deepEqual(host.types[enc].result,'Text');
  assert.deepEqual(host.scopes[enc],[project.decoder.provider]);
  assert.deepEqual(host.types[fallible].result,{record:{values:{list:'Text'},error:'Text'}});
  const native={TextEncoder};
  for(const path of ['runtime/js/typed-data.js','lib/json/json-host.js'])new Function('globalThis','TextEncoder',read(path))(native,TextEncoder);
  const name='__miraModule_v_417070202F20726573756C74';
  const p=new Function('__miraHost',d.js+'\nreturn '+name+';')(native.MiraJsonDecoder.host(d.decoder));
  const lesson={name:'Ada 🎸',hours:2.5,paid:false,tags:['chitarra','jazz']};
  const err={tag:'Err',value:'invalid_json_data'};
  assert.deepEqual(JSON.parse(p.source),lesson);assert.deepEqual(p.roundtrip,lesson);
  assert.deepEqual(p.tryDecode(p.encode(lesson)),{tag:'Ok',value:lesson});
  assert.deepEqual(JSON.parse(p.tryEncode(lesson).value),lesson);
  for(const invalid of [{...lesson,hours:'2'},{...lesson,extra:true},{...lesson,name:'\uD800'},{...lesson,hours:NaN},{...lesson,hours:9007199254740992},{...lesson,name:'é'.repeat(8192)}]){
    assert.deepEqual(p.tryEncode(invalid),err);
    assert.throws(()=>p.encode(invalid),/invalid_json_data/);
  }
  for(const invalid of ['null','[]','{}','not json','{"name":"Ada","hours":"2","paid":false,"tags":[]}'])
    assert.deepEqual(p.tryDecode(invalid),err);
  // Unexpected faults must not be hidden by the fallible adapter.
  const original=native.MiraTypedData;
  native.MiraTypedData={...original,encodeJson:()=>{throw Error('unexpected');}};
  const faulty=native.MiraJsonDecoder.host(d.decoder);
  assert.throws(()=>faulty[fallible](lesson),/unexpected/);
  const prefix='declare(strict_types=1);require $argv[1];$GLOBALS["__miraHost"]=\\Mira\\Json\\host(json_decode($argv[2],true,512,JSON_THROW_ON_ERROR));';
  const tail='\n$p=$'+name+';$lesson=$p["roundtrip"];$ok=$p["tryEncode"]($lesson);'
    +'$bad=[];foreach([array_replace($lesson,["hours"=>"2"]),$lesson+["extra"=>true],array_replace($lesson,["name"=>"\\xFF"]),array_replace($lesson,["hours"=>NAN]),array_replace($lesson,["hours"=>9007199254740992]),array_replace($lesson,["name"=>str_repeat("é",8192)])] as $v){$bad[]=$p["tryEncode"]($v);try{$p["encode"]($v);throw new RuntimeException("accepted invalid");}catch(\\Mira\\TypedData\\DataFault $e){}}'
    +'echo json_encode([json_decode($p["source"],true),$lesson,$p["tryDecode"]($p["encode"]($lesson)),json_decode($ok["value"],true),$bad,array_map($p["tryDecode"],["null","[]","{}","not json","{\\"name\\":\\"Ada\\",\\"hours\\":\\"2\\",\\"paid\\":false,\\"tags\\":[]}"])],JSON_THROW_ON_ERROR);';
  const php=spawnSync('php',['-r',d.php.replace(/^<\?php/,'').replace('declare(strict_types=1);',prefix)+tail,fileURLToPath(new URL('../lib/json/json-host.php',import.meta.url)),JSON.stringify(d.decoder)],{encoding:'utf8'});
  assert.equal(php.status,0,php.stderr);
  assert.deepEqual(JSON.parse(php.stdout),[lesson,lesson,{tag:'Ok',value:lesson},lesson,Array(6).fill(err),Array(5).fill(err)]);
  const report=ctx.MiraStudioCompiler.interfaces(project.source,null,JSON.stringify(project.modules));
  assert.equal(report.ok,true,report.message);
  const data=JSON.parse(report.output),config=project.decoder;
  for(const bad of [
    {...config,encoderSelector:'decode lesson:'},
    {...config,encoderCapability:config.capability},
    {...config,encoderCapability:''},
    {...config,encoderCapability:'__proto__'},
    {...config,fallibleEncoderSelector:'try decode lesson:'},
    {...config,fallibleEncoderCapability:config.encoderCapability}
  ])assert.throws(()=>generateJsonDecoder(data,bad),/JSON .*encoder/);
  const decoderOnly={...config};
  for(const key of ['encoderSelector','encoderCapability','fallibleEncoderSelector','fallibleEncoderCapability'])delete decoderOnly[key];
  const legacy=generateJsonDecoder(data,decoderOnly);
  assert.deepEqual(Object.keys(legacy.decoder).sort(),['capability','fallibleCapability','schema'].sort());
  assert.equal(legacy.host.callables.length,2);
  assert.throws(()=>generateJsonDecoder(data,{...decoderOnly,fallibleEncoderSelector:config.fallibleEncoderSelector,fallibleEncoderCapability:fallible}),/requires an encoder/);
  const changed=structuredClone(data);
  const mod=changed.interfaces.find(m=>m.module===config.service);
  const signature=mod.surface.symbols.find(s=>s.name===config.encoderSelector).schema;
  signature.parameters[0]={kind:'Text'};
  assert.throws(()=>generateJsonDecoder(changed,config),/decoded data/);
  for(const invalid of ['bad = encode lesson: "wrong";','leak = native encode lesson codec lesson;']){
    assert.equal(ctx.MiraStudioCompiler.compile(project.source+'\n'+invalid,'js',d.host,false,d.modules,true,true,d.jsBindings).ok,false);
  }
  assert.match(read('dist/studio/docs/soil/index.html'),/Soil JSON/);
});
