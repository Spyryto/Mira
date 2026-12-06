import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {loadProject,buildProject} from '../scripts/project.mjs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');

test('Soil HTTP: typed response policy, transport failures and JS/PHP parity without network',()=>{
  const ctx={};runInNewContext(read('dist/studio/compiler.js'),ctx);
  const project=loadProject(fileURLToPath(new URL('../examples/soil-http/mira.project.json',import.meta.url)));
  const d=buildProject(ctx.MiraStudioCompiler,project);
  assert.equal(project.allowExterns,false);
  assert.ok(!d.js.includes('__miraHost')&&!d.php.includes('__miraHost'));
  const name='__miraModule_v_417070202F20726573756C74';
  const p=new Function(d.js+'\nreturn '+name+';')();
  const statuses=[200,204,299,404,500,503];
  const codes=['http_transport','http_redirect','http_timeout','http_too_large','http_invalid_text','http_cancelled','invalid_http_payload','unexpected'];
  const tags=['HttpTransport','HttpRedirect','HttpTimeout','HttpTooLarge','HttpInvalidText','HttpCancelled','InvalidHttpPayload','UnknownHttpFailure'];
  const responses=statuses.map(status=>({status,body:status===204?'':'Caffè 🎸'}));
  const ok=value=>({tag:'Ok',value}),err=value=>({tag:'Err',value});
  const statusError=value=>({tag:'HttpStatus',value});
  const expected=[responses.map(r=>r.status<300?ok(r.body):err(statusError(r.status))),tags.map(tag=>({tag})),[...codes.slice(0,-1),'http_unknown'],'http_status'];
  const replies=[...responses.map(ok),...codes.map(err)];
  const unified=[...expected[0],...tags.map(tag=>err({tag}))];
  assert.deepEqual(replies.map(p.outcome),unified);
  const summaries=[...responses.map(r=>({outcome:r.status<300?'Ok':'Err',code:r.status<300?'':'http_status',status:r.status,body:r.status<300?r.body:''})),...codes.map((code,i)=>({outcome:'Err',code:expected[2][i],status:0,body:''}))];
  assert.deepEqual(replies.map(p.describe),summaries);
  const actual=[responses.map(p.body),codes.map(p.failure),codes.map(c=>p.code(p.failure(c))),p.code(statusError(404))];
  assert.deepEqual(actual,expected);
  const tail='\n$p=$'+name+';$input=json_decode($argv[1],true,512,JSON_THROW_ON_ERROR);$failures=array_map($p["failure"],$input["codes"]);echo json_encode([array_map($p["body"],$input["responses"]),$failures,array_map($p["code"],$failures),$p["code"](["tag"=>"HttpStatus","value"=>404]),array_map($p["outcome"],$input["replies"]),array_map($p["describe"],$input["replies"])],JSON_THROW_ON_ERROR);';
  const php=spawnSync('php',['-r',d.php.replace(/^<\?php/,'')+tail,JSON.stringify({responses,codes,replies})],{encoding:'utf8'});
  assert.equal(php.status,0,php.stderr);assert.deepEqual(JSON.parse(php.stdout),[...expected,unified,summaries]);
  for(const invalid of ['bad = body from response: {status: "200", body: ""};','bad = http failure code: "http_timeout";','bad = body from response: {status: 200};','bad = http outcome from: {status: 200, body: ""};','bad = describe reply: {status: 200, body: ""};']){
    const source=project.source+'\n'+invalid;
    assert.equal(ctx.MiraStudioCompiler.compile(source,'js',d.host,false,d.modules,true,true,d.jsBindings).ok,false,invalid);
  }
  assert.match(read('dist/studio/docs/soil/index.html'),/Soil HTTP/);
});

test('HTTP Lab checked nominal messages and pure reducer have JS/PHP parity',()=>{
  const ctx={};runInNewContext(read('dist/studio/compiler.js'),ctx);
  const project=loadProject(fileURLToPath(new URL('../examples/soil-http/mira.project.json',import.meta.url)));
  const d=buildProject(ctx.MiraStudioCompiler,project);
  const name='__miraModule_v_417070202F20726573756C74';
  const p=new Function(d.js+'\nreturn '+name+';')();
  const messages=[
    {tag:'CancelLab'},{tag:'LoadReal'},{tag:'LoadMissing'},
    {tag:'LoadedLab',value:{id:1,reply:{tag:'Ok',value:{status:200,body:'obsolete'}}}},
    {tag:'LoadedLab',value:{id:2,reply:{tag:'Ok',value:{status:404,body:'missing'}}}},
    {tag:'LoadSlow'},{tag:'CancelLab'},{tag:'IgnoreLab'},
    {tag:'LoadedLab',value:{id:3,reply:{tag:'Err',value:'http_cancelled'}}},
    {tag:'LoadTimeout'},{tag:'FailedLab',value:{id:4,error:'scheduler_failure'}},
    {tag:'LoadReal'},{tag:'LoadedLab',value:{id:5,reply:{tag:'Ok',value:{status:200,body:'Caffè 🎸'}}}}
  ];
  let model=p.initial;
  const typedTrace=[];
  const trace=messages.map(message=>{
    const typed=p.advanceTyped(model,message);
    typedTrace.push(typed);
    const step=p.advance(model,message);
    assert.deepEqual(p.lower(typed),step);
    model=step.model;return step;
  });
  assert.deepEqual(typedTrace[1].effects,[{tag:'FetchLab',value:{id:1,source:{tag:'RealSource'}}}]);
  assert.deepEqual(typedTrace[2].effects,[{tag:'FetchLab',value:{id:2,source:{tag:'MissingSource'}}}]);
  assert.deepEqual(typedTrace[5].effects,[{tag:'FetchLab',value:{id:3,source:{tag:'SlowSource'}}}]);
  assert.deepEqual(typedTrace[6].effects,[{tag:'AbortLab',value:3}]);
  assert.deepEqual(typedTrace[9].effects,[{tag:'FetchLab',value:{id:4,source:{tag:'TimeoutSource'}}}]);
  assert.equal(trace[0].model.pending,false);assert.deepEqual(trace[0].effects,[]);
  assert.deepEqual(trace[1].effects,[{service:'http real',id:1,reply:'http loaded',payload:true}]);
  assert.deepEqual(trace[3].model,trace[2].model);
  assert.equal(trace[4].model.code,'http_status');assert.equal(trace[4].model.status,404);
  assert.equal(trace[6].effects[0].service,'http cancel');assert.equal(trace[6].effects[0].id,3);
  assert.deepEqual(trace[7].model,trace[6].model);
  assert.equal(trace[8].model.code,'http_cancelled');assert.equal(trace[8].model.pending,false);
  assert.equal(trace[10].model.outcome,'Errore scheduler');assert.equal(trace[10].model.code,'scheduler_failure');
  assert.equal(model.body,'Caffè 🎸');assert.equal(model.outcome,'Ok');assert.equal(model.pending,false);
  const tail='\n$p=$'+name+';$model=$p["initial"];$trace=[];$typed=[];foreach(json_decode($argv[1],true,512,JSON_THROW_ON_ERROR) as $msg){$typed[]=$p["advanceTyped"]($model,$msg);$step=$p["advance"]($model,$msg);$trace[]=$step;$model=$step["model"];}echo json_encode([$trace,$typed],JSON_THROW_ON_ERROR);';
  const php=spawnSync('php',['-r',d.php.replace(/^<\?php/,'')+tail,JSON.stringify(messages)],{encoding:'utf8'});
  assert.equal(php.status,0,php.stderr);assert.deepEqual(JSON.parse(php.stdout),[trace,typedTrace]);
  for(const invalid of ['bad = advance lab: lab initial, message: "load";','bad = advance lab: lab initial, message: (LoadedLab: {id: 1, reply: "bad"});','bad = advance lab: {request: 1}, message: LoadReal;','bad = load lab: lab initial, source: "http real";','bad = lower command: (FetchLab: {id: 1, source: "http real"});','bad = lower command: (AbortLab: true);','bad (Lab Change) = {model: lab initial, effects: [{service: "http real", id: 1, reply: "cancel acknowledged", payload: true}]};']){
    for(const target of ['js','php'])assert.equal(ctx.MiraStudioCompiler.compile(project.source+'\n'+invalid,target,d.host,false,d.modules,true,true,d[target+'Bindings']).ok,false,invalid);
  }
});


test('shared effect and change aliases specialize without runtime or host code',()=>{
  const ctx={};runInNewContext(read('dist/studio/compiler.js'),ctx);
  const compiler=ctx.MiraStudioCompiler;
  const modules=JSON.stringify({'Data / Effects':read('lib/common/Data/Effects.mira')});
  const header='module App; interface result; import Data / Effects { Effect; Change; }; implementation\n';
  const typed=header+
    'flag (Effect (Boolean)) = {service: "http text", id: 1, reply: "loaded", payload: true};\n'+
    'rpc (Effect ({name: Text, hours: Number})) = {service: "rpc", id: 2, reply: "saved", payload: {name: "Ada", hours: 2}};\n'+
    'first (Change (Number, Effect (Boolean))) = {model: 1, effects: [flag]};\n'+
    'second (Change (Text, Effect ({name: Text, hours: Number}))) = {model: "ready", effects: [rpc]};\n'+
    'result = {first: first, second: second};';
  const plain=typed.replace('import Data / Effects { Effect; Change; }; ','')
    .replace(' (Effect (Boolean))','').replace(' (Effect ({name: Text, hours: Number}))','')
    .replace(' (Change (Number, Effect (Boolean)))','').replace(' (Change (Text, Effect ({name: Text, hours: Number})))','');
  for(const target of ['js','php']){
    const compiled=compiler.compile(typed,target,null,false,modules,true,true);
    const baseline=compiler.compile(plain,target,null,false,modules,true,true);
    assert.equal(compiled.ok,true,compiled.message);assert.equal(baseline.ok,true,baseline.message);
    assert.equal(compiled.output,baseline.output,'transparent aliases must not change emitted code');
    for(const invalid of [
      'bad (Effect (Boolean)) = {service: "http text", id: 1, reply: "loaded", payload: "bad"};',
      'bad (Change (Text, Effect (Boolean))) = {model: 1, effects: [flag]};',
      'bad (Change (Number, Effect (Boolean))) = {model: 1, effects: [rpc]};'
    ]){
      const checked=compiler.compile(typed+'\n'+invalid,target,null,false,modules,true,true);
      assert.equal(checked.ok,false,invalid);
    }
  }
});

test('Soil HTTP opt-in host Result composes with the existing effect scheduler',async()=>{
  const ctx={URL,AbortController,TextDecoder,setTimeout,clearTimeout};
  for(const path of ['dist/studio/compiler.js','lib/http/http-host.js','studio/effects.js'])runInNewContext(read(path),ctx);
  const project=loadProject(fileURLToPath(new URL('../examples/soil-http/mira.project.json',import.meta.url)));
  const d=buildProject(ctx.MiraStudioCompiler,project);
  const p=new Function(d.js+'\nreturn __miraModule_v_417070202F20726573756C74;')();
  const plain=x=>JSON.parse(JSON.stringify(x));
  let responseStatus=200,fail=false;
  const service=ctx.MiraHttpHost.textOutcomeService('https://example.test/lesson',{fetcher:async()=>{
    if(fail)throw Error('network');return new Response('body',{status:responseStatus});
  }});
  assert.deepEqual(plain(p.outcome(await service(true))),{tag:'Ok',value:'body'});
  responseStatus=404;
  assert.deepEqual(plain(p.outcome(await service(true))),{tag:'Err',value:{tag:'HttpStatus',value:404}});
  fail=true;
  assert.deepEqual(plain(p.outcome(await service(true))),{tag:'Err',value:{tag:'HttpTransport'}});
  assert.deepEqual(plain(p.outcome(await service(false))),{tag:'Err',value:{tag:'InvalidHttpPayload'}});
  let model,deliver;const done=new Promise(resolve=>{deliver=resolve;});
  const renderer={renderState(view,initial){model=initial;return {isActive:()=>true,getState:()=>model,dispatch(fn){model=fn(model);return true;}};}};
  const app=ctx.MiraEffects.createApp(renderer,{initial:null,view:()=>null,update(state,msg){
    if(msg.type==='load')return {model:state,effects:[{service:'http text',id:7,reply:'http loaded',payload:true}]};
    assert.equal(msg.type,'http loaded');assert.equal(msg.id,7);assert.equal(msg.ok,true);
    const result=p.outcome(msg.value);deliver(plain(result));return {model:result,effects:[]};
  }},{'http text':service},error=>deliver({unexpected:String(error)}));
  try{app.dispatch({type:'load'});assert.deepEqual(await done,{tag:'Err',value:{tag:'HttpTransport'}});}finally{app.stop();}
  const php=spawnSync('php',['-r','require $argv[1];$f=\\Mira\\Http\\textOutcomeService("https://example.test/lesson");echo json_encode($f(false),JSON_THROW_ON_ERROR);',fileURLToPath(new URL('../lib/http/http-host.php',import.meta.url))],{encoding:'utf8'});
  assert.equal(php.status,0,php.stderr);assert.deepEqual(JSON.parse(php.stdout),{tag:'Err',value:'invalid_http_payload'});
});

test('Lesson Import uses the Soil HTTP response policy without changing its public error code',()=>{
  const source=read('examples/lesson-import/App.mira');
  assert.match(source,/match: \(body from response: response\)/);
  assert.match(source,/failure: \(http failure code: error\)/);
});
