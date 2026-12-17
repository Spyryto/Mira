import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn,execFileSync,spawnSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createServer} from 'node:net';
import {createServer as createHttpServer} from 'node:http';
import {performance} from 'node:perf_hooks';
import {runInNewContext} from 'node:vm';
import {generateRpcContract} from '../scripts/rpc-contract.mjs';
import {buildQuoteClient} from '../scripts/quote-client.mjs';
import {miraDataType,createDataTypeGraph,compileDataTypeEmitter,dataTypeEmitterResultName} from '../scripts/data-schema.mjs';
import {generateRpcClientModules} from '../scripts/rpc-client-modules.mjs';
import {compileCommandModuleEmitter,commandModuleEmitterResultName,renderCommandModule} from '../scripts/command-modules.mjs';
import {commandRequirements} from '../scripts/command-requirements.mjs';
import {selectCommandAdapters} from '../scripts/command-adapters.mjs';
import {loadProject,loadProjectConfig,buildProject} from '../scripts/project.mjs';
import {readApplicationProject} from '../scripts/application-project.mjs';
import {compileSQLiteTable} from '../scripts/sqlite-table-profile.mjs';
import {assembleRpcProject} from '../scripts/build-rpc-project.mjs';
import {readTableProtocol,compileTableProtocol,parameterizedTableReads,tableClientSource,tableCommandSource,tablePage} from '../scripts/rpc-table-profile.mjs';


test('Mira RPC declaration generates both registries without evaluating source',()=>{
  const context={};
  runInNewContext(readFileSync('dist/studio/compiler.js','utf8'),context);
  const compiler=context.MiraStudioCompiler;
  const source=readFileSync('examples/fullstack/services.mira','utf8');
  const server=readFileSync('examples/fullstack/ledger-server.mira','utf8');
  const contract=generateRpcContract(compiler,source,server);
  const client={};runInNewContext(contract.client,client);
  assert.deepEqual(JSON.parse(JSON.stringify(client.MiraRpcBindings)),{ledger:'ledger.command',quote:'ledger.quote'});
  assert.ok(Object.isFrozen(client.MiraRpcBindings));
  assert.match(contract.server, /ledgerCommand/);
  assert.match(contract.server, /static fn/);
  assert.deepEqual(generateRpcContract(compiler,source,server),contract);
  const schemas=JSON.parse(contract.schemas);
  assert.equal(schemas.version,1);
  assert.deepEqual(JSON.parse(JSON.stringify(client.MiraRpcTypes)),schemas.methods);
  assert.match(contract.server,/invokeTyped/);
  assert.deepEqual(Object.keys(schemas.methods),['ledger.quote']);
  assert.deepEqual(schemas.methods['ledger.quote'].parameters,{kind:'Record',fields:[{name:'hours',type:{kind:'Number'}}],tail:null});
  assert.deepEqual(schemas.methods['ledger.quote'].result,{kind:'Record',fields:[{name:'hours',type:{kind:'Number'}},{name:'total',type:{kind:'Number'}}],tail:null});
  assert.throws(()=>generateRpcContract(compiler,source.replace('name: "hours"','name: "minutes"'),server),/missing record field hours/);
  assert.throws(()=>generateRpcContract(compiler,source,server.replace('quote: params = {hours: (params ~ hours), total: (params ~ hours * 30)};','quote: params = {x | x};')),/Data schema: Schema requires concrete data types/);
  assert.throws(()=>generateRpcContract(compiler,source,server.replace('quote: params = {hours: (params ~ hours), total: (params ~ hours * 30)};','quote: params = [];')),/Data schema: Schema requires concrete data types/);
  assert.throws(()=>generateRpcContract(compiler,source.replace('handler: "quote"','handler: "missing"'),server),/unknown unary Mira selector/);
  assert.throws(()=>generateRpcContract(compiler,source.replace('capability: "quote"','capability: "ledger"'),server),/duplicate capability or method/);
  assert.throws(()=>generateRpcContract(compiler,source.replace('method: "ledger.quote"','method: "ledger.command"'),server),/duplicate capability or method/);
  assert.throws(()=>generateRpcContract(compiler,source.replace('min: 1','min: 20000'),server),/invalid integer parameter/);
  assert.throws(()=>generateRpcContract(compiler,'services = 1 + 2;',server),/only literal data/);
  const multi=generateRpcContract(compiler,source.replace('handler: "quote"','handler: "quote request"'),server.replace('quote: params','quote request: params'));
  assert.match(multi.server, /'quote_request'/);
});


test('checked RPC quote client agrees with server schema and preserves the scheduler ABI',()=>{
  const context={};runInNewContext(readFileSync('dist/studio/compiler.js','utf8'),context);
  const compiler=context.MiraStudioCompiler;
  const read=path=>readFileSync(path,'utf8');
  const source=read('examples/fullstack/quote-client.mira');
  const effects=read('lib/common/Data/Effects.mira');
  const server=read('examples/fullstack/ledger-server.mira'),services=read('examples/fullstack/services.mira');
  const contract=generateRpcContract(compiler,services,server);
  const d=buildQuoteClient(compiler,source,effects,contract);
  const name='__miraModule_v_417070202F20726573756C74';
  const p=new Function(d.js+'\nreturn '+name+';')();
  const expected=[{service:'quote',id:1,reply:'quote reply',payload:{hours:2}},60];
  assert.deepEqual([p.request({hours:2}),p.total({hours:2,total:60})],expected);
  assert.match(d.typesSource,/Quote Parameters := \{hours: Number\};/);
  assert.match(d.typesSource,/Quote Reply := \{hours: Number, total: Number\};/);
  assert.match(d.typesSource,/rpc quote request: with: :: \(Number, Quote Parameters\) -> Effect \(Quote Parameters\);/);
  assert.equal(JSON.parse(d.modules)['Services / Quote Types'],d.typesSource);
  assert.deepEqual(p.defaultRequest(),expected[0]);
  assert.deepEqual(d.requirements,{version:1,scope:'retained-generated-command-constructors',required:['quote'],unused:[],tags:{PackedQuote:'quote'}});
  const packedGui=p.guiCommand();
  assert.equal(d.commandTags[packedGui.tag],'quote');
  const gui=packedGui.value;
  assert.deepEqual(gui.effect,expected[0]);
  assert.deepEqual(gui.succeeded({hours:2,total:60}),{type:'quote completed',status:'Preventivo pronto',total:60});
  assert.deepEqual(gui.failed('offline'),{type:'quote completed',status:'offline',total:0});
  // Reconstruct the previous two-map consumer to check equivalence with
  // the fused source. The same contract and compiler drive both programs.
  const fusedGui='gui command = map reply command: default command, using: {message |\n  event = quote completed: message;\n  {type: "quote completed", status: (event ~ status), total: (event ~ total)}\n};';
  const previousGui='gui command = map reply command: completion command, using: {event |\n  {type: "quote completed", status: (event ~ status), total: (event ~ total)}\n};';
  assert.ok(source.includes(fusedGui));
  const previous=buildQuoteClient(compiler,source.replace(fusedGui,previousGui),effects,contract);
  const oldProgram=new Function(previous.js+'\nreturn '+name+';')();
  for(const reply of [{hours:2,total:60},{hours:0,total:0},{hours:1,total:30.5}]){
    assert.deepEqual(gui.succeeded(reply),oldProgram.guiCommand().value.succeeded(reply));
  }
  for(const error of ['offline','','Caffè 🎸']){
    assert.deepEqual(gui.failed(error),oldProgram.guiCommand().value.failed(error));
  }
  assert.deepEqual(gui.effect,oldProgram.guiCommand().value.effect);
  assert.deepEqual(d.requirements,previous.requirements);
  function phpGui(code){
    const run=spawnSync('php',['-r',code.replace(/^<\?php/,'')+'\n$p=$'+name+';$g=$p["guiCommand"]()["value"];echo json_encode([$g["effect"],$g["succeeded"](["hours"=>2,"total"=>60]),$g["succeeded"](["hours"=>1,"total"=>30.5]),$g["failed"]("offline"),$g["failed"]("")],JSON_THROW_ON_ERROR);'],{encoding:'utf8'});
    assert.equal(run.status,0,run.stderr);
    return JSON.parse(run.stdout);
  }
  assert.deepEqual(phpGui(d.php),phpGui(previous.php));
  assert.deepEqual(phpGui(d.php),[gui.effect,gui.succeeded({hours:2,total:60}),gui.succeeded({hours:1,total:30.5}),gui.failed('offline'),gui.failed('')]);
  const completed={status:'Preventivo pronto',total:60},failed={status:'offline',total:0};
  assert.deepEqual(p.success({hours:2,total:60}),completed);
  assert.deepEqual(p.failure('offline'),failed);
  assert.equal(miraDataType({kind:'Record',tail:null,fields:[
    {name:'next id',type:{kind:'Number'}},
    {name:'items',type:{kind:'List',item:{kind:'Record',tail:null,fields:[{name:'paid',type:{kind:'Boolean'}},{name:'student',type:{kind:'Text'}}]}}}
  ]},compiler),'{next id: Number, items: [{paid: Boolean, student: Text}]}');
  assert.throws(()=>miraDataType({kind:'Record',tail:null,fields:[{name:'x}; injected = 1; #',type:{kind:'Number'}}]},compiler),/Unsupported Mira field name/);
  assert.throws(()=>miraDataType({kind:'Function'},compiler),/concrete data types/);

  const php=spawnSync('php',['-r',d.php.replace(/^<\?php/,'')+'\n$p=$'+name+';echo json_encode([$p["request"](["hours"=>2]),$p["total"](["hours"=>2,"total"=>60]),$p["defaultRequest"](),$p["success"](["hours"=>2,"total"=>60]),$p["failure"]("offline")],JSON_THROW_ON_ERROR);'],{encoding:'utf8'});
  assert.equal(php.status,0,php.stderr);assert.deepEqual(JSON.parse(php.stdout),[...expected,expected[0],completed,failed]);
  for(const invalid of ['bad = quote request: {hours: "2"};','bad = quote total: {hours: 2, total: "60"};','bad = quote total: {hours: 2};']){
    for(const target of ['js','php'])assert.equal(compiler.compile(source+'\n'+invalid,target,null,false,d.modules,true,true).ok,false,invalid);
  }
  const drift=generateRpcContract(compiler,services,server.replace('total: (params ~ hours * 30)','cost: (params ~ hours * 30)'));
  assert.throws(()=>buildQuoteClient(compiler,source,effects,drift),/Quote client/);
  const extended=generateRpcContract(compiler,services,server.replace('total: (params ~ hours * 30)','total: (params ~ hours * 30), discount: 0'));
  const expanded=buildQuoteClient(compiler,source,effects,extended);
  assert.match(expanded.typesSource,/discount: Number/);
  const expandedProgram=new Function(expanded.js+'\nreturn '+name+';')();
  assert.equal(expandedProgram.total({hours:2,total:60,discount:0}),60);
  const renamed=generateRpcContract(compiler,services.replace('name: "hours"','name: "minutes"'),server.replace('quote: params = {hours: (params ~ hours), total: (params ~ hours * 30)};','quote: params = {hours: (params ~ minutes), total: (params ~ minutes * 30)};'));
  assert.throws(()=>buildQuoteClient(compiler,source,effects,renamed),/Quote client/);
});


test('RPC emits checked client modules and executes heterogeneous typed commands',async()=>{
  const context={};runInNewContext(readFileSync('dist/studio/compiler.js','utf8'),context);
  const compiler=context.MiraStudioCompiler;
  const read=path=>readFileSync(path,'utf8');
  const services=read('examples/fullstack/services.mira').replace('\n];',',\n  {capability: "estimate", method: "ledger.estimate", kind: "mira", handler: "estimate", parameters: [{name: "students", type: "integer", min: 1, max: 100}]}\n];');
  const server=read('examples/fullstack/ledger-server.mira')+'\nestimate: params = {students: (params ~ students), fee: (params ~ students * 20)};\n';
  const contract=generateRpcContract(compiler,services,server);
  const effects=read('lib/common/Data/Effects.mira');
  const additional=[{capability:'http_text',module:'Services / Http Command',
    parameters:'Http Parameters',reply:'Http Reply',source:read('lib/http/Services/Http Command.mira')},
    ...['read','save'].map(action=>({capability:'storage_'+action,module:'Services / Storage Command',
      parameters:'Storage '+action[0].toUpperCase()+action.slice(1)+' Parameters',
      reply:'Storage '+action[0].toUpperCase()+action.slice(1)+' Reply',
      source:read('lib/storage/Services/Storage Command.mira')}))];
  const data=generateRpcClientModules(compiler,contract,effects,additional);
  assert.throws(()=>generateRpcClientModules(compiler,contract,effects,[{...additional[0],capability:'quote'}]),/duplicate command capability/);
  assert.deepEqual(Object.keys(data.generated),['estimate','quote']);
  assert.deepEqual(data.commandTags,{PackedEstimate:'estimate',PackedHttp_text:'http_text',PackedQuote:'quote',PackedStorage_read:'storage_read',PackedStorage_save:'storage_save'});
  assert.match(data.commandSource,/Cmd \(Message\);/);
  assert.throws(()=>generateRpcClientModules(compiler,contract,effects,[...additional,{...additional[1],capability:'other',source:additional[1].source+'\n# conflicting source'}]),/Conflicting command module/);
  assert.deepEqual(data,generateRpcClientModules(compiler,contract,effects,additional));

  // A program using HTTP and Storage, despite the available RPC registry.
  // Importing a packer is not the same thing as retaining its implementation.
  const selectedSource='module App; interface result; '+
    'import Services / Rpc Commands { Cmd; pack quote command: ; pack http_text command: ; pack storage_save command: ; }; '+
    'import Services / Http Command { http text command: on success: on failure: ; }; '+
    'import Services / Storage Command { storage save command: with: on success: on failure: ; }; implementation\n'+
    'result ([Cmd (Number)]) = [(pack http_text command: (http text command: 1, on success: {reply | reply ~ status}, on failure: {error | 0})), '+
    '(pack storage_save command: (storage save command: 2, with: {key: "note", value: "x"}, on success: {reply | 1}, on failure: {error | 0}))];';
  const indirectSource='module App; interface result; '+
    'import Services / Rpc Commands { Cmd; pack quote command: ; }; '+
    'import Services / Quote Types { rpc quote command: with: on success: on failure: ; }; implementation\n'+
    'packer = (pack quote command: _); '+
    'result (Cmd (Number)) = (rpc quote command: 1, with: {hours: 2}, on success: {reply | reply ~ total}, on failure: {error | 0}) >> packer;';
  for(const target of ['js','php']){
    const selected=compiler.compile(selectedSource,target,null,true,data.modules,true,true);
    assert.equal(selected.ok,true,selected.message);
    assert.deepEqual(commandRequirements(selected,data.commandTags),{
      version:1,scope:'retained-generated-command-constructors',
      required:['http_text','storage_save'],unused:['estimate','quote','storage_read'],
      tags:{PackedHttp_text:'http_text',PackedStorage_save:'storage_save'}
    });
    const indirect=compiler.compile(indirectSource,target,null,true,data.modules,true,true);
    assert.equal(indirect.ok,true,indirect.message);
    assert.deepEqual(commandRequirements(indirect,data.commandTags).required,['quote']);
    const empty=compiler.compile('module App; interface result; implementation result = 42;',target,null,true,data.modules,true,true);
    assert.equal(empty.ok,true,empty.message);
    assert.deepEqual(commandRequirements(empty,data.commandTags).required,[]);
    const noLocations=compiler.compile(selectedSource,target,null,false,data.modules,true,true);
    assert.equal(noLocations.ok,true,noLocations.message);
    assert.throws(()=>commandRequirements(noLocations,data.commandTags),/need checked tree-shaken compilation with locations/);
    const noPruning=compiler.compile(selectedSource,target,null,true,data.modules,true,false);
    assert.equal(noPruning.ok,true,noPruning.message);
    assert.throws(()=>commandRequirements(noPruning,data.commandTags),/need checked tree-shaken compilation with locations/);
  }


  // An actual restricted build: load only the two selected native adapters.
  const selectedBuild=compiler.compile(selectedSource,'js',null,true,data.modules,true,true);
  assert.equal(selectedBuild.ok,true,selectedBuild.message);
  const selectedRequirements=commandRequirements(selectedBuild,data.commandTags);
  const catalog={
    estimate:['runtime/js/typed-data.js'],
    quote:['runtime/js/typed-data.js'],
    http_text:['lib/http/http-host.js'],
    storage_read:['lib/storage/storage-host.js'],
    storage_save:['lib/storage/storage-host.js']
  };
  const plan=selectCommandAdapters(selectedRequirements,catalog);
  assert.deepEqual(plan,{version:1,capabilities:['http_text','storage_save'],
    files:['lib/http/http-host.js','lib/storage/storage-host.js']});
  assert.deepEqual(selectCommandAdapters(selectedRequirements,catalog,['quote','estimate']).files,
    ['lib/http/http-host.js','lib/storage/storage-host.js','runtime/js/typed-data.js']);
  assert.throws(()=>selectCommandAdapters(selectedRequirements,{http_text:catalog.http_text}),/No authorized adapter for storage_save/);
  assert.throws(()=>selectCommandAdapters(selectedRequirements,catalog,['unknown']),/No authorized adapter for unknown/);
  assert.throws(()=>selectCommandAdapters({...selectedRequirements,required:['constructor']},catalog),/No authorized adapter for constructor/);
  assert.deepEqual(selectCommandAdapters({...selectedRequirements,required:[]},catalog),
    {version:1,capabilities:[],files:[]});
  const restricted={AbortController,TextEncoder,TextDecoder,URL,setTimeout,clearTimeout};
  for(const file of ['studio/effects.js',...plan.files])runInNewContext(read(file),restricted);
  assert.equal(restricted.MiraTypedData,undefined);
  const commands=new Function(selectedBuild.output+'\nreturn __miraModule_v_417070202F20726573756C74;')();
  const storage=new Map();
  const factories={
    http_text:()=>restricted.MiraHttpHost.textService('https://example.test/lesson',{
      fetcher:async()=>new Response('text',{status:200})}),
    storage_save:()=>restricted.MiraStorageHost.commandServices({
      getItem:key=>storage.get(key)??null,setItem:(key,value)=>storage.set(key,value)
    },'selected').storage_save
  };
  const handlers=Object.fromEntries(plan.capabilities.map(name=>[name,factories[name]()]));
  assert.deepEqual(Object.keys(handlers),['http_text','storage_save']);
  let selectedModel=[];
  const selectedErrors=[];
  const selectedApp=restricted.MiraEffects.createCommandApp({
    renderState(view,initial){
      selectedModel=initial;
      return {isActive:()=>true,getState:()=>selectedModel,dispatch(fn){selectedModel=fn(selectedModel);return true;}};
    }
  },{
    initial:[],view:()=>null,
    update:(model,message)=>message==='start'?{model,effects:commands}:{model:[...model,message],effects:[]}
  },handlers,error=>selectedErrors.push(String(error)),selectedRequirements.tags);
  try{
    selectedApp.dispatch('start');
    await new Promise(resolve=>setImmediate(resolve));
    assert.deepEqual([...selectedApp.getState()].sort((a,b)=>a-b),[1,200]);
    assert.equal(storage.get('mira:kv:selected:note'),'x');
    assert.deepEqual(selectedErrors,[]);
  }finally{selectedApp.stop();}

  const source='module App; interface result; implementation\n'+
    'import Services / Quote Types { rpc quote request: with: ; rpc quote command: with: on success: on failure: ; Quote Reply; };\n'+
    'import Services / Estimate Types { rpc estimate request: with: ; Estimate Reply; };\n'+
    'estimate total: reply (Estimate Reply) -> Number = reply ~ fee;\n'+
    'paired = rpc quote command: 9, with: {hours: 2}, on success: {reply | reply ~ total}, on failure: {error | 0};\n'+
    'result = {quote: (rpc quote request: 7, with: {hours: 2}), estimate: (rpc estimate request: 8, with: {students: 3}), paired: (paired ~ effect), success: ({hours: 2, total: 60} >> (paired ~ succeeded)), failure: ("offline" >> (paired ~ failed))};';
  const expected={quote:{service:'quote',id:7,reply:'quote reply',payload:{hours:2}},estimate:{service:'estimate',id:8,reply:'estimate reply',payload:{students:3}},paired:{service:'quote',id:9,reply:'quote reply',payload:{hours:2}},success:60,failure:0};
  const name='__miraModule_v_417070202F20726573756C74';
  for(const target of ['js','php']){
    const compiled=compiler.compile(source,target,null,false,data.modules,true,true);
    assert.equal(compiled.ok,true,compiled.message);
    if(target==='js')assert.deepEqual(new Function(compiled.output+'\nreturn '+name+';')(),expected);
    else{
      const php=spawnSync('php',['-r',compiled.output.replace(/^<\?php/,'')+'\necho json_encode($'+name+',JSON_THROW_ON_ERROR);'],{encoding:'utf8'});
      assert.equal(php.status,0,php.stderr);assert.deepEqual(JSON.parse(php.stdout),expected);
    }
    for(const invalid of ['bad = rpc quote request: 1, with: {students: 3};','bad = rpc estimate request: "id", with: {students: 3};','bad = rpc estimate request: 1, with: {students: "3"};','bad = rpc quote command: 1, with: {hours: 2}, on success: (estimate total: _), on failure: {error | 0};','bad = rpc quote command: 1, with: {hours: 2}, on success: {reply | reply ~ total}, on failure: {error | error};']){
      assert.equal(compiler.compile(source+'\n'+invalid,target,null,false,data.modules,true,true).ok,false,invalid);
    }
  }

  // Both services retain their own payload and reply types inside a closed
  // command sum. Only the resulting application message type is shared.
  const batchSource=read('test/fixtures/rpc-command-batch.mira');
  const batchExpected={
    quote:{service:'quote',id:7,reply:'quote reply',payload:{hours:2}},
    estimate:{service:'estimate',id:8,reply:'estimate reply',payload:{students:3}},
    successes:[
      {tag:'QuoteEvent',value:{tag:'QuoteValue',value:60}},
      {tag:'EstimateEvent',value:{tag:'EstimateValue',value:60}}
    ],
    failures:[
      {tag:'QuoteEvent',value:{tag:'QuoteError',value:'offline'}},
      {tag:'EstimateEvent',value:{tag:'EstimateError',value:'timeout'}}
    ]
  };
  for(const target of ['js','php']){
    const compiled=compiler.compile(batchSource,target,null,false,data.modules,true,true);
    assert.equal(compiled.ok,true,compiled.message);
    if(target==='js')assert.deepEqual(new Function(compiled.output+'\nreturn '+name+';')(),batchExpected);
    else{
      const php=spawnSync('php',['-r',compiled.output.replace(/^<\?php/,'')+'\necho json_encode($'+name+',JSON_THROW_ON_ERROR);'],{encoding:'utf8'});
      assert.equal(php.status,0,php.stderr);assert.deepEqual(JSON.parse(php.stdout),batchExpected);
    }
    for(const invalid of [
      'bad (Batch Command) = QuoteWork: estimate mapped;',
      'bad = map reply command: quote part, using: {n (Number) | n};',
      'bad ([Batch Command]) = [quote mapped, estimate mapped];',
      'bad (Cmd (Batch Message)) = pack quote command: estimate mapped;',
      'bad ([Cmd (Batch Message)]) = [(pack quote command: quote part), (pack estimate command: estimate mapped)];',
      'bad = (pack quote command: quote mapped) ~ value;',
      'bad = pack http_text command: quote mapped;',
      'bad = pack quote command: http command;',
      'bad = pack storage_save command: read command;',
      'bad = storage save command: 1, with: {key: "note", value: 42}, on success: {reply | StorageSaved: reply}, on failure: {error | StorageFailed: error};'
    ])assert.equal(compiler.compile(batchSource+'\n'+invalid,target,null,false,data.modules,true,true).ok,false,invalid);
  }

  // A real scheduler and real typed RPC adapter; only fetch and the renderer
  // are test doubles. Functions remain in the compiled application.
  const executable=compiler.compile(batchSource,'js',null,true,data.modules,true,true);
  assert.equal(executable.ok,true,executable.message);
  const requirements=commandRequirements(executable,data.commandTags);
  assert.deepEqual(requirements.required,['estimate','http_text','quote','storage_read','storage_save']);
  assert.deepEqual(requirements.unused,[]);
  const program=new Function(executable.output+'\nreturn __miraModule_v_417070202F20657865637574696F6E;')();
  assert.deepEqual(program.packed.map(c=>c.tag),['PackedQuote','PackedEstimate']);
  assert.deepEqual(program.packed.map(c=>c.value.effect),[program.requests.quote,program.requests.estimate]);
  const runtime={AbortController,TextEncoder,TextDecoder,URL,setTimeout,clearTimeout};
  for(const path of ['runtime/js/typed-data.js','studio/effects.js','lib/http/http-host.js','lib/storage/storage-host.js'])runInNewContext(read(path),runtime);
  const schemas=JSON.parse(contract.schemas).methods;
  const plain=value=>JSON.parse(JSON.stringify(value));
  const flush=()=>new Promise(resolve=>setImmediate(resolve));
  const success=value=>({ok:true,status:200,text:async()=>JSON.stringify({ok:true,value})});
  function mount(commands=program.packed,optIn=true,store=new Map(),failStorage=false){
    let model,active=true;
    const calls=[],errors=[];
    const renderer={renderState(view,initial){
      model=initial;
      view(model);
      return {isActive:()=>active,getState:()=>model,dispatch(fn){model=fn(model);view(model);return true;}};
    }};
    const fetcher=(url,options)=>new Promise((resolve,reject)=>{
      assert.ok(url==='/rpc'||url==='https://example.test/lesson');
      assert.equal(model.started,true,'effects must start after commit');
      calls.push({request:options.method==='GET'?{method:'GET',url}:JSON.parse(options.body),signal:options.signal,resolve,reject});
    });
    const adapters=Object.fromEntries(['quote','estimate'].map(capability=>{
      const method=contract.bindings[capability];
      return [capability,runtime.MiraEffects.rpcService('/rpc',method,fetcher,schemas[method])];
    }));
    adapters.http_text=runtime.MiraHttpHost.textService('https://example.test/lesson',{fetcher});
    Object.assign(adapters,runtime.MiraStorageHost.commandServices({
      getItem:key=>store.get(key)??null,
      setItem:(key,value)=>{if(failStorage)throw Error('quota');store.set(key,value);}
    },'batch'));
    const create=optIn?(renderer,spec,adapters,onError)=>runtime.MiraEffects.createCommandApp(renderer,spec,adapters,onError,requirements.tags):runtime.MiraEffects.createApp;
    const app=create(renderer,{
      initial:{started:false,events:program.initial},view:()=>null,
      update(state,message){
        if(message.type==='start'){
          assert.equal(state.started,false);
          return {model:{...state,started:true},effects:commands};
        }
        return {model:{...state,events:program.record(state.events,message)},effects:[]};
      }
    },adapters,error=>errors.push(String(error)));
    return {app,calls,errors,store,unmount:()=>{active=false;}};
  }
  const first=mount();
  try{
    first.app.dispatch({type:'start'});
    assert.equal(first.calls.length,0);
    await flush();
    assert.deepEqual(first.calls.map(c=>c.request),[
      {method:'ledger.quote',params:{hours:2}},
      {method:'ledger.estimate',params:{students:3}}
    ]);
    first.calls[1].resolve(success({students:3,fee:63}));
    await flush();
    assert.deepEqual(plain(first.app.getState().events),[{tag:'EstimateEvent',value:{tag:'EstimateValue',value:63}}]);
    first.calls[0].resolve(success({hours:2,total:60}));
    await flush();
    assert.deepEqual(plain(first.app.getState().events),[
      {tag:'EstimateEvent',value:{tag:'EstimateValue',value:63}},
      {tag:'QuoteEvent',value:{tag:'QuoteValue',value:60}}
    ]);
    assert.deepEqual(first.errors,[]);
  }finally{first.app.stop();}

  const second=mount();
  try{
    second.app.dispatch({type:'start'});await flush();
    // Wrong service's reply shape is rejected by the RPC adapter, not cast.
    second.calls[0].resolve(success({students:3,fee:63}));
    second.calls[1].reject(Error('offline'));
    await flush();
    const events=plain(second.app.getState().events);
    assert.equal(events.length,2);
    assert.deepEqual(events.find(e=>e.tag==='QuoteEvent'),{tag:'QuoteEvent',value:{tag:'QuoteError',value:'RPC invalid result type'}});
    assert.deepEqual(events.find(e=>e.tag==='EstimateEvent'),{tag:'EstimateEvent',value:{tag:'EstimateError',value:'offline'}});
    assert.deepEqual(second.errors,[]);
  }finally{second.app.stop();}

  const third=mount();
  try{
    third.app.dispatch({type:'start'});await flush();
    assert.equal(third.calls.length,2);
    third.app.stop();
    assert.ok(third.calls.every(c=>c.signal.aborted));
    third.calls[0].resolve(success({hours:2,total:60}));
    third.calls[1].resolve(success({students:3,fee:63}));
    await flush();
    assert.deepEqual(plain(third.app.getState().events),[]);
    assert.equal(third.app.dispatch({type:'start'}),false);
    assert.deepEqual(third.errors,[]);
  }finally{third.app.stop();}

  // Same service, same id, different callbacks: routing belongs to the
  // launch, not to an application-wide map keyed by strings or IDs.
  const fourth=mount([
    {...program.commands.quote,succeeded:reply=>({tag:'QuoteEvent',value:{tag:'QuoteValue',value:reply.total+100}})},
    {...program.commands.quote,succeeded:reply=>({tag:'QuoteEvent',value:{tag:'QuoteValue',value:reply.total+200}})}
  ]);
  try{
    fourth.app.dispatch({type:'start'});await flush();
    assert.equal(fourth.calls.length,2);
    fourth.calls[1].resolve(success({hours:2,total:60}));await flush();
    fourth.calls[0].resolve(success({hours:2,total:60}));await flush();
    assert.deepEqual(plain(fourth.app.getState().events),[
      {tag:'QuoteEvent',value:{tag:'QuoteValue',value:260}},
      {tag:'QuoteEvent',value:{tag:'QuoteValue',value:160}}
    ]);
    assert.deepEqual(fourth.errors,[]);
  }finally{fourth.app.stop();}

  const malformed=mount([{...program.commands.quote,failed:null}]);
  try{
    assert.throws(()=>malformed.app.dispatch({type:'start'}),/Invalid reply command/);
    await flush();
    assert.equal(malformed.app.getState().started,false);
    assert.equal(malformed.calls.length,0);
  }finally{malformed.app.stop();}

  let failureInvocations=0;
  const throwing=mount([{...program.commands.quote,
    succeeded(){throw Error('callback failed');},
    failed(){failureInvocations++;return program.quoteFailure('unexpected');}
  }]);
  try{
    throwing.app.dispatch({type:'start'});await flush();
    throwing.calls[0].resolve(success({hours:2,total:60}));await flush();
    assert.deepEqual(throwing.errors,['Error: callback failed']);
    assert.equal(failureInvocations,0);
    assert.deepEqual(plain(throwing.app.getState().events),[]);
  }finally{throwing.app.stop();}

  for(const invalid of [
    {tag:'UnknownCommand',value:program.commands.quote},
    {tag:program.packed[0].tag,value:program.commands.estimate},
    {tag:program.packed[0].tag,value:{...program.commands.quote,failed:null}}
  ]){
    const bad=mount([invalid]);
    try{
      assert.throws(()=>bad.app.dispatch({type:'start'}),/Invalid packed command|Invalid reply command/);
      await flush();
      assert.equal(bad.app.getState().started,false);
      assert.equal(bad.calls.length,0);
    }finally{bad.app.stop();}
  }

  // RPC and HTTP share one checked Cmd list but retain distinct transports.
  const mixed=mount(program.mixed);
  try{
    mixed.app.dispatch({type:'start'});await flush();
    assert.deepEqual(mixed.calls.map(c=>c.request),[
      {method:'ledger.quote',params:{hours:2}},
      {method:'GET',url:'https://example.test/lesson'}
    ]);
    mixed.calls[1].resolve(new Response('lesson text',{status:200}));await flush();
    assert.deepEqual(plain(mixed.app.getState().events),[{tag:'HttpReady',value:{status:200,body:'lesson text'}}]);
    mixed.calls[0].resolve(success({hours:2,total:60}));await flush();
    assert.deepEqual(plain(mixed.app.getState().events),[
      {tag:'HttpReady',value:{status:200,body:'lesson text'}},
      {tag:'QuoteEvent',value:{tag:'QuoteValue',value:60}}
    ]);
    assert.deepEqual(mixed.errors,[]);
  }finally{mixed.app.stop();}
  const mixedFailure=mount(program.mixed);
  try{
    mixedFailure.app.dispatch({type:'start'});await flush();
    mixedFailure.calls[1].reject(Error('network'));await flush();
    assert.deepEqual(plain(mixedFailure.app.getState().events),[{tag:'HttpFailed',value:'http_transport'}]);
    mixedFailure.calls[0].resolve(success({hours:2,total:60}));await flush();
    assert.equal(mixedFailure.app.getState().events.length,2);
    assert.deepEqual(mixedFailure.errors,[]);
  }finally{mixedFailure.app.stop();}

  // A local write can finish while both remote requests are still pending.
  const all=mount(program.all);
  try{
    all.app.dispatch({type:'start'});await flush();
    assert.equal(all.calls.length,2);
    assert.deepEqual(plain(all.app.getState().events),[{tag:'StorageSaved',value:true}]);
    assert.equal(all.store.get('mira:kv:batch:note'),'Caffè 🎸');
    all.calls[1].resolve(new Response('lesson text',{status:200}));await flush();
    all.calls[0].resolve(success({hours:2,total:60}));await flush();
    assert.deepEqual(plain(all.app.getState().events),[
      {tag:'StorageSaved',value:true},
      {tag:'HttpReady',value:{status:200,body:'lesson text'}},
      {tag:'QuoteEvent',value:{tag:'QuoteValue',value:60}}
    ]);
    assert.deepEqual(all.errors,[]);
  }finally{all.app.stop();}

  // Reads are subsequent operations, not dependent on batch launch order.
  for(const [seed,expected] of [
    [[],[]],
    [[''],['']],
    [['Caffè 🎸'],['Caffè 🎸']]
  ]){
    const reader=mount([program.read],true,new Map(seed.map(value=>['mira:kv:batch:note',value])));
    try{
      reader.app.dispatch({type:'start'});await flush();
      assert.deepEqual(plain(reader.app.getState().events),[{tag:'StorageRead',value:expected}]);
      assert.equal(reader.calls.length,0);assert.deepEqual(reader.errors,[]);
    }finally{reader.app.stop();}
  }

  const localFailure=mount(program.all,true,new Map(),true);
  try{
    localFailure.app.dispatch({type:'start'});await flush();
    assert.deepEqual(plain(localFailure.app.getState().events),[{tag:'StorageFailed',value:'storage_failure'}]);
    assert.equal(localFailure.store.size,0);
    localFailure.calls[1].resolve(new Response('lesson text',{status:200}));await flush();
    localFailure.calls[0].resolve(success({hours:2,total:60}));await flush();
    assert.equal(localFailure.app.getState().events.length,3);
    assert.deepEqual(localFailure.errors,[]);
  }finally{localFailure.app.stop();}

  const badKey=mount([program.invalidSave]);
  try{
    badKey.app.dispatch({type:'start'});await flush();
    assert.deepEqual(plain(badKey.app.getState().events),[{tag:'StorageFailed',value:'invalid_key'}]);
    assert.equal(badKey.store.size,0);
    assert.deepEqual(badKey.errors,[]);
  }finally{badKey.app.stop();}
  const rawStorage=runtime.MiraStorageHost.commandServices({
    getItem:()=>null,setItem:()=>{throw Error('must not write');}
  },'test');
  assert.throws(()=>rawStorage.storage_save({key:'note',value:'valid',extra:true}),/invalid_storage_payload/);
  assert.throws(()=>rawStorage.storage_save({key:'note',value:'x'.repeat(65537)}),/value_too_large/);
  assert.throws(()=>rawStorage.storage_save({key:'note',value:'\uD800'}),/invalid_text/);

  const legacy=mount([program.commands.quote],false);
  try{
    assert.throws(()=>legacy.app.dispatch({type:'start'}),/Expected acyclic JSON data/);
    await flush();assert.equal(legacy.calls.length,0);
  }finally{legacy.app.stop();}
});


test('checked database contract runs registered relational statements in actual SQLite',()=>{
  const context={};runInNewContext(readFileSync('dist/studio/compiler.js','utf8'),context);
  const compiler=context.MiraStudioCompiler;
  const project=loadProject(resolve('examples/fullstack/database.project.json'));
  const source='module App; interface result; import Services / Database { query rows: with: ; execute statement: with: ; }; import Data / Database Outcome { database error code: ; }; implementation result = {query: {name,params | query rows: name, with: params}, write: {name,params | execute statement: name, with: params}, code: (database error code: _)};';
  const built=buildProject(compiler,{...project,source});
  const bad=compiler.compile(source.replace('query rows: name, with: params','query rows: name, with: [1]'),'php',built.host,false,built.modules,true,true,built.phpBindings);
  assert.equal(bad.ok,false,'Number is not a Text parameter');
  const denied=compiler.compile('module App; result = sqlite query: "list", with: [];','php',built.host,false,built.modules,true,true,built.phpBindings);
  assert.equal(denied.ok,false,'Provider-only host capability');
  const php=built.php.replace(/^<\?php/,'')+'\n'+"require $argv[1];\n$db=new PDO('sqlite::memory:',null,null,[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION]);\n$db->exec('CREATE TABLE notes (body TEXT UNIQUE NOT NULL)');\n$GLOBALS['__miraHost']=Mira\\Database\\statements($db,[\n  'add'=>['sql'=>'INSERT INTO notes VALUES (?)','mode'=>'execute','arity'=>1],\n  'list'=>['sql'=>'SELECT body FROM notes ORDER BY rowid','mode'=>'query','arity'=>0],\n  'find'=>['sql'=>'SELECT body FROM notes WHERE body = ?','mode'=>'query','arity'=>1],\n  'badrow'=>['sql'=>'SELECT NULL','mode'=>'query','arity'=>0]\n]);\n$p=$__miraModule_v_417070202F20726573756C74;\n$q=$p['query'];$w=$p['write'];$code=$p['code'];\n$describe=static fn($r)=>$r['tag']==='Ok'?$r:['tag'=>'Err','code'=>$code($r['value'])];\n$attack=\"x'); DROP TABLE notes; -- 🎸\";\n$results=[$describe($q('list',[])),$describe($w('add',[$attack])),$describe($q('find',[$attack])),$describe($q('find',['missing'])),$describe($w('add',[$attack])),$describe($q('add',[])),$describe($q('missing',[])),$describe($w('add',[])),$describe($q('badrow',[]))];\n$db->exec('BEGIN IMMEDIATE');\n$results[]=$describe($w('add',['rollback']));\n$db->exec('ROLLBACK');\n$results[]=$describe($q('list',[]));\necho json_encode($results,JSON_THROW_ON_ERROR|JSON_UNESCAPED_UNICODE);";
  const run=spawnSync('php',['-r',php,resolve('lib/database/database-host.php')],{encoding:'utf8'});
  assert.equal(run.status,0,run.stderr);
  const ok=value=>({tag:'Ok',value}),err=code=>({tag:'Err',code});
  const attack="x'); DROP TABLE notes; -- 🎸";
  assert.deepEqual(JSON.parse(run.stdout),[ok([]),ok(1),ok([[attack]]),ok([]),err('database_failure'),err('invalid_statement'),err('invalid_statement'),err('invalid_parameters'),err('invalid_result'),ok(1),ok([[attack]])]);
});


test('relational lessons application persists joins, aggregates and atomic enrollment across PHP processes',()=>{
  const context={};runInNewContext(readFileSync('dist/studio/compiler.js','utf8'),context);
  const built=buildProject(context.MiraStudioCompiler,loadProjectConfig(resolve('examples/relational-lessons'),readApplicationProject(context.MiraStudioCompiler,resolve('examples/relational-lessons/Project.mira')).project));
  const dir=mkdtempSync(join(tmpdir(),'mira-relational-'));
  try{
    const bundle=join(dir,'bundle');
    assembleRpcProject(context.MiraStudioCompiler,resolve('examples/relational-lessons/Project.mira'),bundle);
    const program=join(bundle,'private','program.php'),db=join(dir,'lessons.sqlite');
    assert.equal(readFileSync(program,'utf8'),built.php);
    function call(status,...args){
      const p=spawnSync('php',[join(bundle,'private','run.php'),db,...args],{encoding:'utf8',timeout:15000});
      assert.equal(p.status,status,p.stderr+' '+p.stdout);
      return JSON.parse(p.stdout);
    }
    const ok=value=>({tag:'Ok',value}),err={tag:'Err',code:'database_failure'};
    assert.deepEqual(call(0,'students'),ok([]));
    // Exercise the runtime read-only guard even with a misdeclared read handler.
    const guarded=spawnSync('php',['-r',"require $argv[1].'/SQLiteTable.php';\nrequire $argv[1].'/program.php';\n$app=$__miraModule_v_417070202F20726573756C74;\n$__miraModule_v_417070202F20726573756C74['students']=static fn()=>$app['addStudent']('forbidden','Forbidden');\n$c=Mira\\SQLiteTable\\config();\n$t=Mira\\RpcTable\\contract($argv[1].'/rpc-table-contract.json');\necho json_encode(Mira\\SQLiteTable\\execute($c,$t,$argv[2],'students',[]),JSON_THROW_ON_ERROR);\n",join(bundle,'private'),db],{encoding:'utf8'});
    assert.equal(guarded.status,0,guarded.stderr);
    assert.deepEqual(JSON.parse(guarded.stdout),err);
    assert.deepEqual(call(0,'students'),ok([]));
    assert.deepEqual(call(0,'enroll','ada','Ada 🎸','l1','60'),ok(1));
    assert.deepEqual(call(0,'lesson','l2','ada','45'),ok(1));
    assert.deepEqual(call(0,'student','bea','Bea'),ok(1));
    assert.deepEqual(call(0,'pay','l1'),ok(1));
    assert.deepEqual(call(0,'lessons'),ok([['l1','Ada 🎸','60','1'],['l2','Ada 🎸','45','0']]));
    assert.deepEqual(call(0,'totals'),ok([['ada','Ada 🎸','2','105','45'],['bea','Bea','0','0','0']]));
    assert.deepEqual(call(1,'lesson','orphan','missing','30'),err);
    assert.deepEqual(call(1,'lesson','invalid','ada','0'),err);
    assert.deepEqual(call(1,'lesson','invalid','ada','1.5'),err);
    assert.deepEqual(call(1,'remove-student','ada'),err);
    // Duplicate lesson ID makes the second insert fail, after student insert succeeded.
    assert.deepEqual(call(1,'enroll','rollback','Rollback','l1','30'),err);
    assert.deepEqual(call(1,'enroll','badtime','Bad time','l3','601'),err);
    assert.deepEqual(call(0,'students'),ok([['ada','Ada 🎸'],['bea','Bea']]));
    assert.deepEqual(call(0,'remove-lesson','l2'),ok(1));
    assert.deepEqual(call(0,'remove-lesson','l1'),ok(1));
    assert.deepEqual(call(0,'remove-student','ada'),ok(1));
    assert.deepEqual(call(0,'remove-student','missing'),ok(0));
    assert.deepEqual(call(0,'totals'),ok([['bea','Bea','0','0','0']]));
    assert.ok(existsSync(db));
  }finally{rmSync(dir,{recursive:true,force:true});}
});


test('checked relational application is packaged as a reusable RPC project and called over HTTP', {timeout:30000},async()=>{
  const context={};runInNewContext(readFileSync('dist/studio/compiler.js','utf8'),context);
  const root=mkdtempSync(join(tmpdir(),'mira-relational-rpc-')),bundle=join(root,'bundle');
  let php;
  try{
    const manifest=resolve('examples/relational-lessons/Project.mira');
    const files=assembleRpcProject(context.MiraStudioCompiler,manifest,bundle);
    assert.deepEqual(files.public.sort(),['client-program.js','effects.js','index.html','persistent-ledger.css','rpc-bindings.js','rpc-table-bootstrap.js','rpc-table-config.js','rpc.php','styles.css','typed-data.js','ui-host.js']);
    assert.throws(()=>assembleRpcProject(context.MiraStudioCompiler,manifest,bundle),/must not exist/);
    const privateContract=JSON.parse(readFileSync(join(bundle,'private','rpc-table-contract.json'),'utf8'));
    assert.deepEqual(privateContract.commands.enroll,{handler:'enroll',arity:4,columns:0});
    const config={};runInNewContext(readFileSync(join(bundle,'public','rpc-table-config.js'),'utf8'),config);
    assert.equal(config.MiraRpcTableConfig.arities.enroll,4);
    assert.ok(!JSON.stringify(config.MiraRpcTableConfig).includes('addStudent'));
    const p=await port(),origin='http://127.0.0.1:'+p;
    const url=origin+'/rpc.php';
    async function start(){
      php=startProcess('php',['-S','127.0.0.1:'+p,'-t',join(bundle,'public')]);
      await until(async()=> (await fetch(url,{signal:AbortSignal.timeout(500)})).status===405,'relational RPC ready');
    }
    await start();
    const browser={AbortController,AbortSignal,TextEncoder,fetch};
    for(const asset of ['typed-data.js','effects.js','rpc-bindings.js']){
      const response=await fetch(origin+'/'+asset);assert.equal(response.status,200);
      runInNewContext(await response.text(),browser);
    }
    assert.equal(browser.MiraRpcBindings.lessons,'lessons.command');
    assert.deepEqual(Object.keys(browser.MiraRpcTypes),[]);
    const remote=browser.MiraEffects.rpcServices(url,browser.MiraRpcBindings,5000,browser.MiraRpcTypes).lessons;
    const call=async(action,...args)=>JSON.parse(JSON.stringify(await remote({action,arguments:args},new AbortController().signal)));
    const ok=value=>({tag:'Ok',value}),err={tag:'Err',code:'database_failure'};
    assert.deepEqual(await call('enroll','ada','Ada 🎸','l1','60'),ok(1));
    assert.deepEqual(await call('lesson','l2','ada','45'),ok(1));
    assert.deepEqual(await call('pay','l1'),ok(1));
    assert.deepEqual(await call('enroll','rollback','Rollback','l1','30'),err);
    assert.deepEqual(await call('students'),ok([['ada','Ada 🎸']]));
    assert.deepEqual(await call('totals'),ok([['ada','Ada 🎸','2','105','45']]));
    await assert.rejects(call('phpinfo'),/HTTP 400: invalid_parameters/);
    await assert.rejects(call('lesson','x','ada',60),/HTTP 400: invalid_parameters/);
    await assert.rejects(call('students','extra'),/HTTP 400: invalid_parameters/);
    await assert.rejects(remote({action:'students',arguments:[],extra:true},new AbortController().signal),/HTTP 400: invalid_parameters/);
    const unknown=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({method:'phpinfo',params:[]})});
    assert.equal(unknown.status,404);
    for(const path of ['/program.php','/schema.sql','/lessons.sqlite','/private/lessons.sqlite','/../private/program.php','/rpc-table-contract.json','/RpcTable.php','/sqlite-table.json','/SQLiteTable.php','/run.php'])
      assert.equal((await fetch(origin+path)).status,404);
    await stop(php);php=null;await start();
    assert.deepEqual(await call('lessons'),ok([['l1','Ada 🎸','60','1'],['l2','Ada 🎸','45','0']]));
    // CLI and RPC operate on the exact same application and database.
    const cli=spawnSync('php',[join(bundle,'private','run.php'),join(bundle,'private','lessons.sqlite'),'totals'],{encoding:'utf8'});
    assert.equal(cli.status,0,cli.stderr);
    assert.deepEqual(JSON.parse(cli.stdout),await call('totals'));
    assert.deepEqual(await call('remove-lesson','l2'),ok(1));
    assert.deepEqual(await call('totals'),ok([['ada','Ada 🎸','1','60','0']]));
  }finally{await stop(php);rmSync(root,{recursive:true,force:true});}
});


test('RPC table profile is declarative, reusable and rejects invalid metadata',()=>{
  const context={};runInNewContext(readFileSync('dist/studio/compiler.js','utf8'),context);
  const compiler=context.MiraStudioCompiler;
  const source='protocol = {title: "Inventario", capability: "stock", initial: "items", reads: [{action: "items", columns: 3}], writes: ["add"], errors: ["invalid_item"], maxRows: 20};';
  const binding={stock:'stock.command'};
  const p=readTableProtocol(compiler,source,binding);
  assert.equal(p.title,'Inventario');assert.equal(p.initial,'items');assert.equal(p.reads[0].columns,3);
  assert.throws(()=>readTableProtocol(compiler,source,{}),/invalid protocol/);
  assert.throws(()=>readTableProtocol(compiler,source.replace('initial: "items"','initial: "add"'),binding),/initial action/);
  assert.throws(()=>readTableProtocol(compiler,source.replace('writes: ["add"]','writes: ["items"]'),binding),/invalid write/);
  assert.throws(()=>readTableProtocol(compiler,source.replace('columns: 3','columns: 7'),binding),/invalid read/);
  assert.throws(()=>readTableProtocol(compiler,source.replace('maxRows: 20','maxRows: 101'),binding),/invalid protocol/);
  assert.throws(()=>readTableProtocol(compiler,source.replace('maxRows: 20','maxRows: 10 + 10'),binding),/only literal data/);
  assert.ok(tablePage('<script>bad</script>').includes('&lt;script&gt;bad&lt;/script&gt;'));
  const calls=[], messages=[], errors=[];
  let stopped=false,service,listener;
  const fake={
    MiraRpcTableConfig:JSON.parse(JSON.stringify(p)),MiraRpcBindings:binding,MiraRpcTypes:{},
    document:{getElementById:()=>({set textContent(v){errors.push(v)}})},
    MiraUiHost:{createUiHost:()=>({})},
    MiraEffects:{
      rpcServices:()=>({stock:async payload=>{calls.push(payload);return payload.action==='items'?{tag:'Ok',value:[['a','Chitarra','2']]}:{tag:'Ok',value:1}}}),
      createApp(_renderer,spec,services){service=services.stock;return {dispatch(msg){spec.update({},msg);return true},stop(){stopped=true}}}
    },
    MiraRpcClientProgram(host){host.start({initial:{},view:()=>{},update:(_model,msg)=>messages.push(msg)});},
    window:{addEventListener(_name,fn){listener=fn}}
  };
  runInNewContext(readFileSync('sdk/rpc-table-bootstrap.js','utf8'),fake);
  assert.equal(messages[0].action,'items');assert.deepEqual(errors,[]);
  listener({persisted:false});assert.equal(stopped,true);
  return (async()=>{
    assert.deepEqual(JSON.parse(JSON.stringify(await service({action:'items',arguments:[]},null))),{ok:true,rows:[{key:'items:a',cells:['a','Chitarra','2']}],status:''});
    assert.equal((await service({action:'add',arguments:['a']},null)).status,'Operazione riuscita');
    await assert.rejects(service({action:'unknown',arguments:[]},null),/non registrata/);
    assert.equal(calls.length,2);
  })();
});


test('shared table contract derives public and private projections and checks exported Mira signatures',()=>{
  const context={};runInNewContext(readFileSync('dist/studio/compiler.js','utf8'),context);
  const compiler=context.MiraStudioCompiler;
  const server=buildProject(compiler,loadProjectConfig(resolve('examples/relational-lessons'),readApplicationProject(compiler,resolve('examples/relational-lessons/Project.mira')).project));
  const source=readFileSync('examples/relational-lessons/Protocol.mira','utf8');
  const bindings={lessons:'lessons.command'};
  const contract=compileTableProtocol(compiler,source,bindings,server);
  assert.equal(contract.server.commands.student.handler,'addStudent');
  assert.equal(contract.client.arities.student,2);
  assert.deepEqual(contract.client.reads.map(r=>r.action),['students','lessons','totals']);
  assert.throws(()=>compileTableProtocol(compiler,source.replace('handler: "addStudent"','handler: "missing"'),bindings,server),/handler signature mismatch/);
  assert.throws(()=>compileTableProtocol(compiler,source.replace('handler: "enroll", arity: 4','handler: "enroll", arity: 3'),bindings,server),/handler signature mismatch/);
  assert.throws(()=>compileTableProtocol(compiler,source.replace('handler: "pay", arity: 1, columns: 0','handler: "pay", arity: 1, columns: 2'),bindings,server),/handler signature mismatch/);
  assert.throws(()=>compileTableProtocol(compiler,source.replace('handler: "students", arity: 0','handler: "students", arity: 1').replace('initial: "totals"','initial: "students"'),bindings,server),/initial action/);
});


test('Project.mira legacy native path and generated profile preserve checked assembly',()=>{
  const context={};runInNewContext(readFileSync('dist/studio/compiler.js','utf8'),context);
  const compiler=context.MiraStudioCompiler,app=resolve('examples/relational-lessons');
  const dir=mkdtempSync(join(tmpdir(),'mira-project-parity-'));
  try{
    // Independent copy of the previous explicit JSON descriptors, relocated
    // using absolute paths so their meaning is unchanged in the temp directory.
    const old={"mira.project.json":{"format":1,"entry":"App.mira","moduleRoots":[{"root":"../../lib/common","include":["Data/Outcome.mira"]},{"root":"../../lib/database","include":["Data","Services","Providers"]}],"hosts":["../../lib/database/host.json"],"targets":{"php":{"bindings":["../../lib/database/bindings-sqlite.json"]}},"treeShake":true},"client.project.json":{"format":1,"entry":"Client.mira","hosts":["../../sdk/rpc-table-host.json"],"targets":{"js":{}},"treeShake":true},"rpc.project.json":{"project":"mira.project.json","services":"services.mira","endpoint":"rpc.php","privateFiles":{"application.php":"application.php","schema.sql":"schema.sql","database-host.php":"../../lib/database/database-host.php"},"client":{"project":"client.project.json","profile":"rpc-table","protocol":"Protocol.mira"}}};
    for(const name of ['mira.project.json','client.project.json']){
      const p=old[name];
      p.entry=resolve(app,p.entry);
      if(p.moduleRoots)for(const m of p.moduleRoots)m.root=resolve(app,m.root);
      p.hosts=p.hosts.map(x=>resolve(app,x));
      for(const options of Object.values(p.targets))if(options.bindings)options.bindings=options.bindings.map(x=>resolve(app,x));
      writeFileSync(join(dir,name),JSON.stringify(p));
    }
    // Retain the former native path as an independent compatibility fixture.
    const legacyApp="<?php\ndeclare(strict_types=1);\n\n// Shared application boundary, independent of CLI or HTTP.\nfunction lessonCommand(array $contract, string $path, string $command, array $arguments): array {\n    if (!Mira\\RpcTable\\accepts($contract,$command,$arguments)) throw new InvalidArgumentException('invalid command');\n    $write = $contract['commands'][$command]['columns'] === 0;\n    $db = new PDO('sqlite:' . $path, null, null, [PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION]);\n    $db->exec('PRAGMA foreign_keys = ON');\n    $db->exec('PRAGMA busy_timeout = 3000');\n    $db->exec(file_get_contents(__DIR__ . '/schema.sql'));\n    $GLOBALS['__miraHost'] = Mira\\Database\\statements($db, [\n        'add_student'=>['mode'=>'execute','arity'=>2,'sql'=>'INSERT INTO students(code,name) VALUES (?,?)'],\n        'add_lesson'=>['mode'=>'execute','arity'=>3,'sql'=>'INSERT INTO lessons(code,student_code,minutes) VALUES (?,?,?)'],\n        'pay_lesson'=>['mode'=>'execute','arity'=>1,'sql'=>'UPDATE lessons SET paid=1 WHERE code=?'],\n        'remove_lesson'=>['mode'=>'execute','arity'=>1,'sql'=>'DELETE FROM lessons WHERE code=?'],\n        'remove_student'=>['mode'=>'execute','arity'=>1,'sql'=>'DELETE FROM students WHERE code=?'],\n        'students'=>['mode'=>'query','arity'=>0,'sql'=>'SELECT code,name FROM students ORDER BY code'],\n        'lessons'=>['mode'=>'query','arity'=>0,'sql'=>'SELECT l.code,s.name,CAST(l.minutes AS TEXT),CAST(l.paid AS TEXT) FROM lessons l JOIN students s ON s.code=l.student_code ORDER BY l.code'],\n        'totals'=>['mode'=>'query','arity'=>0,'sql'=>'SELECT s.code,s.name,CAST(COUNT(l.code) AS TEXT),CAST(COALESCE(SUM(l.minutes),0) AS TEXT),CAST(COALESCE(SUM(CASE WHEN l.paid=0 THEN l.minutes ELSE 0 END),0) AS TEXT) FROM students s LEFT JOIN lessons l ON l.student_code=s.code GROUP BY s.code,s.name ORDER BY s.code']\n    ]);\n    global $__miraModule_v_417070202F20726573756C74;\n    $app = $__miraModule_v_417070202F20726573756C74;\n    if ($write) $db->exec('BEGIN IMMEDIATE');\n    try {\n        $result = Mira\\RpcTable\\invoke($contract,$app,$command,$arguments);\n        $ok = $result['tag'] === 'Ok';\n        // Result errors are data, not exceptions: they too cause rollback.\n        if ($write) $db->exec($ok ? 'COMMIT' : 'ROLLBACK');\n    } catch (Throwable $e) {\n        if ($write) $db->exec('ROLLBACK');\n        throw $e;\n    }\n    return $result;\n}\n";
    const legacyRpc="<?php\ndeclare(strict_types=1);\n// Local demo only. Never serve the private directory.\nrequire __DIR__ . '/../private/Rpc.php';\nrequire __DIR__ . '/../private/RpcTable.php';\nrequire __DIR__ . '/../private/database-host.php';\nrequire __DIR__ . '/../private/application.php';\nrequire __DIR__ . '/../private/program.php';\n\nfunction lessonsRpc(mixed $params): array {\n    $contract = Mira\\RpcTable\\contract(__DIR__ . '/../private/rpc-table-contract.json');\n    if (!is_array($params) || count($params) !== 2 ||\n        !array_key_exists('action',$params) || !array_key_exists('arguments',$params) ||\n        !Mira\\RpcTable\\accepts($contract,$params['action'],$params['arguments']))\n        throw new Mira\\Rpc\\Fault(400,'invalid_parameters');\n    return lessonCommand($contract,__DIR__ . '/../private/lessons.sqlite',$params['action'],$params['arguments']);\n}\nMira\\Rpc\\serve(require __DIR__ . '/../private/rpc-methods.php');\n";
    const legacyServices="services = [\n  {capability: \"lessons\", method: \"lessons.command\", kind: \"host\", handler: \"lessonsRpc\"}\n];\n";
    writeFileSync(join(dir,'application.php'),legacyApp);
    writeFileSync(join(dir,'rpc.php'),legacyRpc);
    writeFileSync(join(dir,'services.mira'),legacyServices);
    const legacyProject="project = {\n  format: 1,\n  profile: \"sqlite-rpc-table\",\n  client: \"Client.mira\",\n  server: \"App.mira\",\n  protocol: \"Protocol.mira\",\n  services: \"services.mira\",\n  schema: \"schema.sql\",\n  application: \"application.php\",\n  endpoint: \"rpc.php\"\n};\n".replace('"Client.mira"',JSON.stringify(join(app,'Client.mira'))).replace('"App.mira"',JSON.stringify(join(app,'App.mira'))).replace('"Protocol.mira"',JSON.stringify(join(app,'Protocol.mira'))).replace('"schema.sql"',JSON.stringify(join(app,'schema.sql')));
    writeFileSync(join(dir,'Legacy.mira'),legacyProject);
    const rpc=old['rpc.project.json'];
    rpc.services=join(dir,'services.mira');rpc.endpoint=join(dir,'rpc.php');
    rpc.client.protocol=resolve(app,rpc.client.protocol);
    for(const name of Object.keys(rpc.privateFiles))rpc.privateFiles[name]=name==='application.php'?join(dir,name):resolve(app,rpc.privateFiles[name]);
    const oldPath=join(dir,'rpc.project.json');writeFileSync(oldPath,JSON.stringify(rpc));
    const a=join(dir,'mira'),b=join(dir,'json');
    const first=assembleRpcProject(compiler,join(dir,'Legacy.mira'),a);
    const second=assembleRpcProject(compiler,oldPath,b);
    assert.deepEqual(first,second);
    for(const folder of ['public','private'])for(const name of first[folder])
      assert.deepEqual(readFileSync(join(a,folder,name)),readFileSync(join(b,folder,name)),folder+'/'+name);
    const generated=join(dir,'generated');
    const current=assembleRpcProject(compiler,join(app,'Project.mira'),generated);
    for(const name of ['program.php','rpc-table-contract.json','schema.sql','database-host.php'])
      assert.deepEqual(readFileSync(join(a,'private',name)),readFileSync(join(generated,'private',name)),name);
    for(const name of first.public.filter(name=>name!=='rpc.php'))
      assert.deepEqual(readFileSync(join(a,'public',name)),readFileSync(join(generated,'public',name)),name);
    assert.ok(current.private.includes('SQLiteTable.php')&&current.private.includes('run.php'));
    assert.ok(!current.private.includes('application.php'));
    const config=JSON.parse(readFileSync(join(generated,'private','sqlite-table.json'),'utf8'));
    assert.equal(config.database,'lessons.sqlite');
    assert.equal(Object.keys(config.statements).length,8);
    const statements=readFileSync(join(app,'Statements.mira'),'utf8');
    const dbSpec={database:'inventory.sqlite',statements:'Statements.mira'};
    assert.equal(compileSQLiteTable(compiler,dbSpec,statements).statements.add_student.arity,2);
    assert.throws(()=>compileSQLiteTable(compiler,{...dbSpec,database:'../outside.sqlite'},statements),/invalid database/);
    assert.throws(()=>compileSQLiteTable(compiler,dbSpec,statements.replace('name: "add_lesson"','name: "add_student"')),/duplicate statement/);
    assert.throws(()=>compileSQLiteTable(compiler,dbSpec,statements.replace('arity: 2','arity: 65')),/invalid or duplicate/);
    const source=readFileSync(join(app,'Project.mira'),'utf8');
    const bad=join(dir,'Bad.mira');
    for(const [value,pattern] of [
      [source.replace('format: 1','format: 2'),/expected format/],
      [source.replace('sqlite-rpc-table','unknown-profile'),/expected format/],
      [source.replace('schema.sql','schema.php'),/invalid schema path/],
      [source.replace('format: 1','format: 0 + 1'),/only literal data/],
      [source.replace('format: 1','extra: true, format: 1'),/expected format/]
    ]){
      writeFileSync(bad,value);
      assert.throws(()=>assembleRpcProject(compiler,bad,join(dir,'bad-output')),pattern);
      assert.equal(existsSync(join(dir,'bad-output')),false);
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});

const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn, label) {
  let last;
  for(let i=0;i<150;i++){
    try {const v=await fn(); if(v)return v;}catch(e){last=e;}
    await pause(50);
  }
  throw Error('Timeout: '+label+(last?' ('+last.message+')':''));
}
async function port(){
  const s=createServer();
  await new Promise((r,j)=>{s.once('error',j);s.listen(0,'127.0.0.1',r);});
  const p=s.address().port;
  await new Promise(r=>s.close(r));return p;
}
function startProcess(command,args){
  const child=spawn(command,args,{stdio:'ignore'});
  child.on('error',()=>{});
  return child;
}
async function stop(child){
  if(!child?.pid||child.exitCode!==null||child.signalCode!==null)return;
  const done=new Promise(r=>child.once('close',r));
  child.kill(); await done;
}
async function connect(url){
  const ws=new WebSocket(url);
  await new Promise((r,j)=>{ws.addEventListener('open',r,{once:true});ws.addEventListener('error',j,{once:true});});
  let next=0;const waiting=new Map();
  ws.addEventListener('message',event=>{
    const msg=JSON.parse(event.data);
    if(!waiting.has(msg.id))return;
    const {resolve,reject}=waiting.get(msg.id);waiting.delete(msg.id);
    if(msg.error)reject(Error(msg.error.message));else resolve(msg.result);
  });
  ws.addEventListener('close',()=>{for(const {reject} of waiting.values())reject(Error('CDP closed'));waiting.clear();});
  return {close:()=>ws.close(), call(method,params={}){
    return new Promise((resolve,reject)=>{
      const id=++next;waiting.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));
    });
  }};
}
test('full-stack ledger: actual Chromium, compiled Mira JS/PHP and SQLite', {timeout:120000},async()=>{
  const dir=mkdtempSync(join(tmpdir(),'mira-fullstack-'));
  const report=resolve('dist/fullstack-report');
  mkdirSync(report,{recursive:true});
  let php,chrome,cdp,profile;
  try {
    execFileSync('node',['scripts/build-fullstack.mjs',dir],{stdio:'inherit'});
    assert.deepEqual(JSON.parse(readFileSync(join(dir,'private','command-requirements.json'),'utf8')).required,['quote']);
    const bindings={};runInNewContext(readFileSync(join(dir,'public','rpc-bindings.js'),'utf8'),bindings);
    assert.deepEqual(JSON.parse(JSON.stringify(bindings.MiraRpcCommandTags)),{PackedQuote:'quote'});
    assert.deepEqual(JSON.parse(JSON.stringify(bindings.MiraRpcBindings)),{ledger:'ledger.command',quote:'ledger.quote'});
    assert.deepEqual(JSON.parse(JSON.stringify(bindings.MiraRpcClientBindings)),{ledger:'ledger.command',quote:'ledger.quote'});
    assert.deepEqual(JSON.parse(readFileSync(join(dir,'private','command-adapters.json'),'utf8')),{version:1,capabilities:['ledger','quote'],files:['runtime/js/typed-data.js']});
    const serverPort=await port();
    const origin='http://127.0.0.1:'+serverPort;
    const endpoint=origin+'/ledger.php';
    async function server(){
      php=startProcess('php',['-S','127.0.0.1:'+serverPort,'-t',join(dir,'public')]);
      await until(async()=> (await fetch(endpoint,{signal:AbortSignal.timeout(500)})).status===405,'PHP ready');
    }
    async function rpc(method, params){
      const r=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({method,params}),signal:AbortSignal.timeout(5000)});
      const envelope=await r.json();
      assert.equal(envelope.ok,r.ok);
      return {status:r.status,body:r.ok?envelope.value:envelope.error};
    }
    const post=body=>rpc('ledger.command',body);
    await server();
    assert.deepEqual(await rpc('ledger.quote',{hours:2}),{status:200,body:{hours:2,total:60}});
    assert.deepEqual(await rpc('ledger.quote',{hours:2,extra:true}),{status:400,body:{code:'invalid_parameters'}});
    assert.deepEqual(await rpc('ledger.quote',{hours:-1}),{status:400,body:{code:'invalid_hours'}});
    assert.deepEqual(await rpc('ledger.quote',{hours:'2'}),{status:400,body:{code:'invalid_hours'}});
    assert.deepEqual(await rpc('ledger.quote',{hours:1.5}),{status:400,body:{code:'invalid_hours'}});
    assert.deepEqual(await rpc('phpinfo',[]),{status:404,body:{code:'unknown_method'}});
    assert.deepEqual(await rpc('ledger.quote',{}),{status:400,body:{code:'empty_record'}});
    assert.deepEqual(await rpc('ledger.quote',{hours:2,'1':3}),{status:400,body:{code:'numeric_key'}});
    const exe=[process.env.CHROME_BIN,'google-chrome','chromium','chromium-browser'].filter(Boolean).find(cmd=>spawnSync(cmd,['--version'],{encoding:'utf8'}).status===0);
    assert.ok(exe,'Chromium required');
    // Only browser startup is retried, never application assertions.
    for(let attempt=0;attempt<3;attempt++){
      profile=mkdtempSync(join(tmpdir(),'mira-browser-'));
      let diagnostics='';
      chrome=spawn(exe,['--headless','--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--no-first-run','--remote-debugging-port=0','--user-data-dir='+profile,'--window-size=440,900',origin+'/'],{stdio:['ignore','ignore','pipe']});
      chrome.on('error',error=>{diagnostics+=error.message;});
      chrome.stderr.on('data',chunk=>{diagnostics=(diagnostics+chunk).slice(-8000);});
      try{
        const portFile=join(profile,'DevToolsActivePort');
        const deadline=Date.now()+15000;
        while(!existsSync(portFile)&&Date.now()<deadline&&chrome.exitCode===null)await pause(100);
        assert.ok(existsSync(portFile),'Chromium debugging port missing');
        const chromePort=readFileSync(portFile,'utf8').split('\n')[0];
        const target=await until(async()=>{
          const r=await fetch('http://127.0.0.1:'+chromePort+'/json/list',{signal:AbortSignal.timeout(500)});
          return (await r.json()).find(x=>x.type==='page');
        },'Chromium CDP');
        cdp=await connect(target.webSocketDebuggerUrl);
        break;
      }catch(error){
        console.log('Chromium startup attempt '+(attempt+1)+': '+error.message+'\n'+diagnostics);
        await stop(chrome);
        rmSync(profile,{recursive:true,force:true,maxRetries:10,retryDelay:150});
        profile=null;
        if(attempt===2)throw error;
      }
    }
    async function js(expression){
      const r=await cdp.call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
      if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);
      return r.result.value;
    }
    const text=()=>js('document.querySelector("#mount")?.innerText ?? ""');
    const waitText=value=>until(async()=> (await text()).includes(value),value);
    const button=label=>js('(()=>{const b=[...document.querySelectorAll("button")].find(b=>b.textContent==='+JSON.stringify(label)+');if(!b)return false;b.click();return true})()');
    async function click(label){assert.equal(await button(label),true,'missing '+label);}
    const fill=name=>js('(()=>{const el=document.querySelector("input");el.value='+JSON.stringify(name)+';el.dispatchEvent(new Event("input",{bubbles:true}));return el.value})()');
    await cdp.call('Page.enable');
    await cdp.call('Page.navigate',{url:origin+'/'});
    await waitText('Sincronizzato');
    await click('Calcola preventivo');await waitText('Preventivo pronto');
    assert.match(await text(),/60/);
    assert.deepEqual((await post({action:'load'})).body,{revision:0,'next id':1,lessons:[]});
    assert.equal(await fill('Ada'), 'Ada');
    await click('Aggiungi lezione');await waitText('Ada');await waitText('Sincronizzato');
    assert.equal((await post({action:'load'})).body.lessons[0].hours,1);
    await click('+1 ora');await waitText('Sincronizzato');
    await click('Saldato / non saldato');await waitText('Sincronizzato');
    let saved=(await post({action:'load'})).body;
    assert.deepEqual(saved,{revision:3,'next id':2,lessons:[{id:1,student:'Ada',hours:2,paid:true}]});
    assert.match(await text(),/Compenso totale \(€\)\s+60/);
    const screenshot=await cdp.call('Page.captureScreenshot',{format:'png'});
    writeFileSync(join(report,'ledger.png'),Buffer.from(screenshot.data,'base64'));
    assert.ok(existsSync(join(dir,'private','ledger.sqlite')));
    assert.equal((await fetch(origin+'/../private/ledger.sqlite')).status,404);
    await stop(php);php=null;
    await click('Ricarica dal server');
    await until(async()=>!(await text()).includes('Attesa server')&&!(await text()).includes('Sincronizzato'),'network error');
    assert.equal(await button('Aggiungi lezione'),false);
    await server();
    await click('Ricarica dal server');await waitText('Sincronizzato');
    assert.deepEqual((await post({action:'load'})).body,saved);
    // Two clients using one revision: exactly one write is accepted.
    const concurrent=await Promise.all([post({action:'hours',id:1,revision:3}),post({action:'hours',id:1,revision:3})]);
    assert.deepEqual(concurrent.map(x=>x.status).sort(),[200,409]);
    await click('Rimuovi');await waitText('HTTP 409');
    assert.equal(await button('Rimuovi'),false);
    await click('Ricarica dal server');await waitText('Sincronizzato');
    await click('Rimuovi');await waitText('Sincronizzato');
    saved=(await post({action:'load'})).body;
    assert.deepEqual(saved,{revision:5,'next id':2,lessons:[]});
    assert.equal((await post({action:'add',student:'',revision:5})).status,400);
    assert.equal((await post({action:'remove',id:999,revision:5})).status,404);
    assert.deepEqual((await post({action:'load'})).body,saved);
    await cdp.call('Page.reload');await waitText('Sincronizzato');
    assert.ok(!(await text()).includes('Ada'));
    // Observational read latency only: includes HTTP, PHP and SQLite.
    for(let i=0;i<5;i++)await post({action:'load'});
    const samples=[];
    for(let i=0;i<30;i++){const t=performance.now();assert.equal((await post({action:'load'})).status,200);samples.push(performance.now()-t);}
    samples.sort((a,b)=>a-b);
    const metrics={kind:'localhost sequential read latency',samples:30,medianMs:(samples[14]+samples[15])/2,p95Ms:samples[28],samplesMs:samples};
    writeFileSync(join(report,'latency.json'),JSON.stringify(metrics,null,2));
    console.log('FULLSTACK_LEDGER '+JSON.stringify(metrics));

    // Real browser, actual Studio assets and localStorage, not just a DOM stub.
    await stop(php);php=null;
    const studioPort=await port(),studioOrigin='http://127.0.0.1:'+studioPort;
    php=startProcess('php',['-S','127.0.0.1:'+studioPort,'-t',resolve('dist/studio')]);
    await until(async()=> (await fetch(studioOrigin+'/lesson-import.html',{signal:AbortSignal.timeout(500)})).ok,'Studio ready');
    await cdp.call('Page.navigate',{url:studioOrigin+'/lesson-import.html'});
    const status=()=>js('document.querySelector("#status")?.textContent ?? ""');
    const waitStatus=value=>until(async()=> (await status()).includes(value),value);
    const clickId=id=>js('(()=>{const b=document.getElementById('+JSON.stringify(id)+');if(!b||b.disabled)return false;b.click();return true})()');
    await waitStatus('Pronto');
    await until(()=>js('typeof MiraLessonImportProgram === "function" && typeof MiraHttpHost === "object"'),'Studio scripts');
    assert.equal(await clickId('load'),true);await waitStatus('Lezione verificata');
    assert.equal(await js('document.getElementById("student").textContent'),'Ada');
    assert.match(await js('document.getElementById("total").textContent'),/45,00/);
    assert.equal(await clickId('save'),true);await waitStatus('Salvata');
    await cdp.call('Page.reload');await waitStatus('Pronto');
    await until(()=>js('typeof MiraLessonImportProgram === "function"'),'Studio reloaded');
    assert.equal(await clickId('restore'),true);await waitStatus('Recuperata');
    assert.equal(await js('document.getElementById("student").textContent'),'Ada');
    await js('(()=>{const e=document.getElementById("raw");e.value="bad";e.dispatchEvent(new Event("input",{bubbles:true}));})()');
    assert.equal(await clickId('inspect'),true);await waitStatus('invalid_json_data');
    assert.equal(await js('document.getElementById("save").disabled'),true);
    assert.equal(await clickId('restore'),true);await waitStatus('Recuperata');
    const lessonScreenshot=await cdp.call('Page.captureScreenshot',{format:'png'});
    writeFileSync(join(report,'lesson-import.png'),Buffer.from(lessonScreenshot.data,'base64'));

    // Local GUI sentinel: compiled Mira, actual browser storage, reload,
    // rejection of invalid input and preservation of unreadable archives.
    await cdp.call('Page.navigate',{url:studioOrigin+'/persistent-ledger.html'});
    const localStatus=()=>js('document.getElementById("storage-status")?.textContent ?? ""');
    const waitLocal=value=>until(async()=> (await localStatus()).includes(value),value);
    const localKey='mira:apps:lesson-ledger';
    const archive=()=>js('localStorage.getItem('+JSON.stringify(localKey)+')');
    const savedLocal=async()=>JSON.parse(await archive()).data;
    await waitLocal('Nessun dato salvato');
    await click('Aggiungi lezione');
    assert.ok(!(await text()).includes('Saldato / non saldato'));
    await fill('Ada');
    await click('Aggiungi lezione');
    await waitText('Ada');await waitLocal('Salvato su questo dispositivo');
    await click('+1 ora');
    await click('Saldato / non saldato');
    assert.deepEqual(await savedLocal(),{draft:'','next id':2,lessons:[{id:1,student:'Ada',hours:2,paid:true}]});
    await cdp.call('Page.reload');await waitLocal('Dati ripristinati');await waitText('Ada');
    assert.match(await text(),/Compenso totale \(€\)\s+60/);
    await click('Rimuovi');
    assert.deepEqual(await savedLocal(),{draft:'','next id':2,lessons:[]});
    await cdp.call('Page.reload');await waitLocal('Dati ripristinati');
    assert.ok(!(await text()).includes('Ada'));
    const broken='broken JSON sentinel';
    await js('localStorage.setItem('+JSON.stringify(localKey)+','+JSON.stringify(broken)+')');
    await cdp.call('Page.reload');await waitLocal('Archivio non leggibile');
    await fill('Non sovrascrivere');
    await click('Aggiungi lezione');
    assert.equal(await archive(),broken);
    await js('localStorage.removeItem('+JSON.stringify(localKey)+')');
    await cdp.call('Page.reload');await waitLocal('Nessun dato salvato');
    const localScreenshot=await cdp.call('Page.captureScreenshot',{format:'png'});
    writeFileSync(join(report,'local-ledger.png'),Buffer.from(localScreenshot.data,'base64'));

    // Real network sentinel: the existing compiled Mira demo with actual
    // HTTP transport. The loopback server holds responses until the test
    // releases them, so ordering and cancellation do not rely on timers.
    const requests=[];
    const assets=new Set(['styles.css','persistent-ledger.css','ui-host.js','typed-data.js',
      'effects.js','http-host.js','effects-demo-program.js']);
    const network=createHttpServer((req,res)=>{
      const path=req.url;
      if(['/slow','/fast','/failure'].includes(path)){
        const record={path,res,closed:false,aborted:false};
        requests.push(record);
        res.on('close',()=>{record.closed=true;record.aborted=!res.writableEnded;});
        return;
      }
      const file=path==='/'?'test/fixtures/network-sentinel.html':
        path==='/network-sentinel.js'?'test/fixtures/network-sentinel.js':
        assets.has(path.slice(1))?'dist/studio/'+path.slice(1):null;
      if(!file){res.writeHead(404);res.end();return;}
      const type=file.endsWith('.html')?'text/html':file.endsWith('.css')?'text/css':'text/javascript';
      res.writeHead(200,{'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store'});
      res.end(readFileSync(file));
    });
    try{
      await new Promise((ok,fail)=>{network.once('error',fail);network.listen(0,'127.0.0.1',ok);});
      const networkOrigin='http://127.0.0.1:'+network.address().port;
      await cdp.call('Page.navigate',{url:networkOrigin+'/'});
      await waitText('Pronto');
      await until(()=>js('typeof networkSentinel==="object"'),'network sentinel ready');
      const state=()=>js('networkSentinel.state()');
      const waitRequest=(index,path)=>until(()=>{
        const request=requests[index];
        return request?.path===path?request:false;
      },'HTTP '+path+' #'+index);
      const release=(request,body,status=200)=>{
        assert.equal(request.closed,false);
        request.res.writeHead(status,{'Content-Type':'text/plain; charset=utf-8'});
        request.res.end(body);
      };
      const waitSettled=count=>until(()=>js('networkSentinel.settled().length==='+count),'settled '+count);
      await click('Richiesta riuscita');const slow=await waitRequest(0,'/slow');
      await waitText('Caricamento');
      await click('Incrementa');
      assert.equal((await state()).count,1);
      await click('Richiesta riuscita');const fast=await waitRequest(1,'/fast');
      release(fast,'Risposta nuova');await waitText('Risposta nuova');
      release(slow,'Risposta obsoleta');await waitSettled(2);
      assert.deepEqual(await state(),{request:2,count:1,status:'Risposta nuova'});
      assert.ok(!(await text()).includes('Risposta obsoleta'));
      await click('Richiesta fallita');
      const failure=await waitRequest(2,'/failure');release(failure,'Errore di prova',503);
      await waitText('HTTP 503');await waitSettled(3);
      assert.deepEqual(await state(),{request:3,count:1,status:'HTTP 503'});
      const networkScreenshot=await cdp.call('Page.captureScreenshot',{format:'png'});
      writeFileSync(join(report,'network-sentinel.png'),Buffer.from(networkScreenshot.data,'base64'));
      await click('Richiesta riuscita');const pending=await waitRequest(3,'/fast');
      await waitText('Caricamento');
      const beforeStop=await state();
      await js('networkSentinel.stop()');
      await until(()=>pending.closed&&pending.aborted,'HTTP socket aborted by stop');
      await waitSettled(4);
      assert.deepEqual(await js('networkSentinel.settled().at(-1)'),{request:4,aborted:true});
      await click('Incrementa');
      assert.deepEqual(await state(),beforeStop);
      assert.equal(await js('document.getElementById("effect-error").textContent'),'');
      assert.equal(requests.length,4);
    }finally{
      network.closeAllConnections();
      await new Promise(resolve=>network.close(resolve));
    }

    // Actual Chromium layout at a narrow viewport. Reducing its height
    // simulates the lost visual space, not an actual iOS software keyboard.
    await cdp.call('Emulation.setDeviceMetricsOverride',{width:390,height:780,deviceScaleFactor:1,mobile:true});
    await cdp.call('Page.navigate',{url:studioOrigin+'/projection-lab.html'});
    await until(()=>js('!!document.querySelector("#projection-code [data-node]")'),'Projection Lab');
    await js('(()=>{const s=document.getElementById("projection-sample");s.value="match";s.dispatchEvent(new Event("change",{bubbles:true}));document.querySelector("#projection-code [aria-pressed=true]").click();const i=document.querySelector(".inline-editor input");i.value="mat";i.dispatchEvent(new Event("input",{bubbles:true}));[...document.querySelectorAll(".inline-option")].find(b=>b.textContent.startsWith("match: payment")).click();})()');
    await until(()=>js('document.activeElement===document.querySelector(".inline-editor input")'),'First match hole focused');
    await cdp.call('Emulation.setDeviceMetricsOverride',{width:390,height:300,deviceScaleFactor:1,mobile:true});
    await until(()=>js('(()=>{const a=document.querySelector(".inline-editor").getBoundingClientRect(),v=visualViewport;return a.top>=v.offsetTop-1&&a.bottom<=v.offsetTop+v.height+1&&document.activeElement===document.querySelector(".inline-editor input")})()'),'Inline editor and suggestions above reduced viewport');
    assert.equal(await js('document.querySelectorAll(".inline-editor").length'),1);
    assert.equal(await js('document.querySelector(".inline-choices").scrollHeight<=document.querySelector(".inline-choices").clientHeight+1'),true);
    assert.equal(await js('document.querySelector(".inline-slot").closest(".match-case")!==null'),true);
    const projectionScreenshot=await cdp.call('Page.captureScreenshot',{format:'png'});
    writeFileSync(join(report,'projection-mobile-viewport.png'),Buffer.from(projectionScreenshot.data,'base64'));
    // Same native input and unchanged sibling survive each confirmation.
    assert.equal(await js('(()=>{window.savedInput=document.querySelector(".inline-editor input");window.savedDefinition=document.querySelector(".projection-surface .definition:not(.prefix)");window.blurs=0;savedInput.addEventListener("blur",()=>blurs++);window.firstSlot=document.querySelector(".inline-slot").dataset.slot;return document.activeElement===savedInput})()'),true);
    const confirmNumber=value=>js('(()=>{const i=document.querySelector(".inline-editor input");i.value='+JSON.stringify(value)+';i.dispatchEvent(new Event("input",{bubbles:true}));i.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",bubbles:true,cancelable:true}));})()');
    await confirmNumber("1");
    assert.equal(await js('savedInput===document.activeElement && savedInput.isConnected && blurs===0 && document.querySelector(".inline-slot").dataset.slot!==firstSlot && savedDefinition===document.querySelector(".projection-surface .definition:not(.prefix)")'),true);
    await until(()=>js('(()=>{const a=document.querySelector(".inline-editor").getBoundingClientRect(),v=visualViewport;return a.top>=v.offsetTop-1&&a.bottom<=v.offsetTop+v.height+1})()'),'Next hole above reduced viewport');
    await confirmNumber("2");
    assert.equal(await js('savedInput===document.activeElement && blurs===0 && document.querySelectorAll(".inline-slot").length===1'),true);
    await confirmNumber("3");
    assert.equal(await js('document.querySelector(".inline-editor").hidden && !document.querySelector(".inline-slot") && document.getElementById("projection-check").textContent.includes("superata")'),true);
    await cdp.call('Emulation.clearDeviceMetricsOverride');

    // The relational client and server both come from checked projects.
    {
      await stop(php);php=null;
      const relational=join(dir,'relational');
      const context={};runInNewContext(readFileSync('dist/studio/compiler.js','utf8'),context);
      assembleRpcProject(context.MiraStudioCompiler,resolve('examples/relational-lessons/Project.mira'),relational);
      const relPort=await port(),relOrigin='http://127.0.0.1:'+relPort;
      async function relationalServer(){
        php=startProcess('php',['-S','127.0.0.1:'+relPort,'-t',join(relational,'public')]);
        await until(async()=> (await fetch(relOrigin+'/rpc.php',{signal:AbortSignal.timeout(500)})).status===405,'relational GUI server ready');
      }
      await relationalServer();
      await cdp.call('Page.navigate',{url:relOrigin+'/'});
      await waitText('Sincronizzato');
      const enabled=label=>js('(()=>{const b=[...document.querySelectorAll("button")].find(b=>b.textContent==='+JSON.stringify(label)+');return !!b&&!b.disabled})()');
      async function fillLabel(label,value){
        assert.equal(await js('(()=>{const el=[...document.querySelectorAll("input")].find(e=>e.getAttribute("aria-label")==='+JSON.stringify(label)+');if(!el)return false;el.value='+JSON.stringify(value)+';el.dispatchEvent(new Event("input",{bubbles:true}));return el.value})()'),value);
      }
      async function command(label){
        assert.equal(await enabled(label),true,label+' enabled');
        await click(label);await waitText('Sincronizzato');
      }
      const relRpc=async(action,...args)=>{
        const r=await fetch(relOrigin+'/rpc.php',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({method:'lessons.command',params:{action,arguments:args}})});
        assert.equal(r.status,200);return (await r.json()).value;
      };
      await fillLabel('Codice allievo','ada');await fillLabel('Nome allievo','Ada 🎸');
      await fillLabel('Codice lezione','l1');await fillLabel('Minuti','60');
      await command('Iscrivi con prima lezione');
      await waitText('Ada 🎸');
      assert.deepEqual(await relRpc('totals'),{tag:'Ok',value:[['ada','Ada 🎸','1','60','60']]});
      await fillLabel('Codice lezione','l2');await fillLabel('Minuti','45');
      await command('Aggiungi lezione');
      assert.deepEqual(await relRpc('totals'),{tag:'Ok',value:[['ada','Ada 🎸','2','105','105']]});
      await command('Segna saldata');
      assert.deepEqual(await relRpc('totals'),{tag:'Ok',value:[['ada','Ada 🎸','2','105','60']]});
      await command('Lezioni');await waitText('l2');
      const relScreenshot=await cdp.call('Page.captureScreenshot',{format:'png'});
      writeFileSync(join(report,'relational-ledger.png'),Buffer.from(relScreenshot.data,'base64'));
      await fillLabel('Codice allievo','rollback');await fillLabel('Nome allievo','Rollback');
      await click('Iscrivi con prima lezione');await waitText('database_failure');
      assert.deepEqual(await relRpc('students'),{tag:'Ok',value:[['ada','Ada 🎸']]});
      await stop(php);php=null;
      await click('Riepilogo');
      await until(async()=>!(await enabled('Aggiungi lezione'))&&!(await text()).includes('Attesa server'),'relational network failure');
      await relationalServer();
      await command('Riepilogo');await waitText('105');
      await cdp.call('Page.reload');await waitText('Sincronizzato');await waitText('Ada 🎸');
      await fillLabel('Codice lezione','l2');await command('Rimuovi lezione');
      assert.deepEqual(await relRpc('totals'),{tag:'Ok',value:[['ada','Ada 🎸','1','60','60']]});
      assert.equal(await js('document.getElementById("error").textContent'),'');
    }


    // Independent domain: assemble from seven Mira/SQL sources only.
    {
      await stop(php);php=null;
      const inventory=join(dir,'inventory'),context={};
      runInNewContext(readFileSync('dist/studio/compiler.js','utf8'),context);
      // Use the sources published by Mira Docs, copied to a fresh directory.
      const published=resolve('dist/studio/docs/applications/source'),fresh=join(dir,'inventory-sources');
      mkdirSync(fresh);
      for(const name of ['Project.mira','Client.mira','App.mira','Protocol.mira','services.mira','Statements.mira','schema.sql']){
        const source=readFileSync(join(published,name));
        assert.deepEqual(source,readFileSync(resolve('examples/inventory',name)),name);
        writeFileSync(join(fresh,name),source);
      }
      const built=assembleRpcProject(context.MiraStudioCompiler,join(fresh,'Project.mira'),inventory);
      for(const name of ['rpc.php','rpc-table-bootstrap.js','ui-host.js','effects.js','typed-data.js'])
        assert.deepEqual(readFileSync(join(inventory,'public',name)),readFileSync(join(dir,'relational','public',name)),name);
      for(const name of ['SQLiteTable.php','RpcTable.php','database-host.php','run.php'])
        assert.deepEqual(readFileSync(join(inventory,'private',name)),readFileSync(join(dir,'relational','private',name)),name);
      assert.ok(!built.private.includes('application.php'));
      const invPort=await port(),origin='http://127.0.0.1:'+invPort;
      php=startProcess('php',['-S','127.0.0.1:'+invPort,'-t',join(inventory,'public')]);
      await until(async()=> (await fetch(origin+'/rpc.php',{signal:AbortSignal.timeout(500)})).status===405,'inventory server ready');
      await cdp.call('Page.navigate',{url:origin+'/'});
      await waitText('Sincronizzato');
      const fill=async(label,value)=>assert.equal(await js('(()=>{const el=[...document.querySelectorAll("input")].find(e=>e.getAttribute("aria-label")==='+JSON.stringify(label)+');if(!el)return false;el.value='+JSON.stringify(value)+';el.dispatchEvent(new Event("input",{bubbles:true}));return el.value})()'),value);
      const command=async label=>{await click(label);await waitText('Sincronizzato');};
      const rpc=async(action,...args)=>{
        const r=await fetch(origin+'/rpc.php',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({method:'stock.command',params:{action,arguments:args}})});
        assert.equal(r.status,200);return (await r.json()).value;
      };
      const ok=value=>({tag:'Ok',value}),err={tag:'Err',code:'database_failure'};
      await fill('Codice articolo','guitar');await fill('Nome articolo','Chitarra 🎸');
      await command('Registra articolo');
      await waitText('Chitarra 🎸');
      await fill('Codice movimento','m1');await fill('Variazione','10');
      await command('Registra movimento');
      assert.deepEqual(await rpc('items'),ok([['guitar','Chitarra 🎸','10']]));
      await fill('Codice movimento','m2');await fill('Variazione','-3');
      await command('Registra movimento');
      assert.deepEqual(await rpc('items'),ok([['guitar','Chitarra 🎸','7']]));
      await fill('Codice movimento','m3');await fill('Variazione','-8');
      await click('Registra movimento');await waitText('database_failure');
      assert.deepEqual(await rpc('items'),ok([['guitar','Chitarra 🎸','7']]));
      assert.deepEqual(await rpc('movements'),ok([['m1','guitar','Chitarra 🎸','10'],['m2','guitar','Chitarra 🎸','-3']]));
      // Retry the rolled-back ID with a valid quantity.
      await fill('Variazione','-2');await command('Registra movimento');
      assert.deepEqual(await rpc('items'),ok([['guitar','Chitarra 🎸','5']]));
      assert.deepEqual(await rpc('move','m4','guitar','1.5'),err);
      assert.deepEqual(await rpc('move','m4','missing','1'),err);
      assert.deepEqual(await rpc('move','m4','guitar','0'),err);
      assert.deepEqual(await rpc('move','m1','guitar','2'),err);
      assert.deepEqual(await rpc('items'),ok([['guitar','Chitarra 🎸','5']]));
      await command('Movimenti');await waitText('m3');
      assert.ok(!(await text()).includes('m4'));
      const screenshot=await cdp.call('Page.captureScreenshot',{format:'png'});
      writeFileSync(join(report,'inventory.png'),Buffer.from(screenshot.data,'base64'));
      await cdp.call('Page.reload');await waitText('Sincronizzato');await waitText('Chitarra 🎸');
      const cli=spawnSync('php',[join(inventory,'private','run.php'),join(inventory,'private','inventory.sqlite'),'items'],{encoding:'utf8'});
      assert.equal(cli.status,0,cli.stderr);
      assert.deepEqual(JSON.parse(cli.stdout),await rpc('items'));
      assert.deepEqual(await rpc('movements'),ok([['m1','guitar','Chitarra 🎸','10'],['m2','guitar','Chitarra 🎸','-3'],['m3','guitar','Chitarra 🎸','-2']]));
      assert.equal(await js('document.getElementById("error").textContent'),'');
    }

  } finally {
    if(cdp){try{await cdp.call('Browser.close');}catch{} cdp.close();}
    await stop(chrome);await stop(php);
    if(profile)rmSync(profile,{recursive:true,force:true,maxRetries:10,retryDelay:150});
    rmSync(dir,{recursive:true,force:true,maxRetries:10,retryDelay:150});
  }
});


test('shared RPC table transition preserves both application models and baseline behavior',t=>{
  const context={};runInNewContext(readFileSync('dist/studio/compiler.js','utf8'),context);
  const compiler=context.MiraStudioCompiler;
  const dir=mkdtempSync(join(tmpdir(),'mira-table-transition-'));
  // Independent historical transition, before extracting the shared helper.
  const baseline="unchanged: model (Model) -> Change = {model: model, effects: []};\nrequest: model (Model), action: action (Text), arguments: args ([Text]) -> Change = {\n  model: (update: model, with: {busy: true, serial: (model ~ serial + 1), pending: action, status: \"Attesa server…\"}),\n  effects: [{service: \"stock\", id: (model ~ serial + 1), reply: \"reply\", payload: {action: action, arguments: args}}]\n};\n\ntransition: model (Model), message: msg (Message) -> Change =\n  if (msg ~ type == \"reply\") then (\n    if ((model ~ busy) AND (msg ~ id == model ~ serial)) then (\n      if (msg ~ ok) then (\n        if (is read: (model ~ pending)) then (\n          unchanged: (update: model, with: {busy: false, ready: true, screen: (model ~ pending), rows: (msg ~ rows), status: \"Sincronizzato\"})\n        ) else (\n          request: (update: model, with: {notice: (msg ~ status)}), action: (model ~ screen), arguments: []\n        )\n      ) else (\n        unchanged: (update: model, with: {busy: false, ready: (if (msg ~ transport) then false else (model ~ ready)), status: (msg ~ status), notice: \"\"})\n      )\n    ) else (unchanged: model)\n  ) else (\n    if (model ~ busy) then (unchanged: model) else (\n      if ((model ~ ready) OR (is read: (msg ~ action))) then (\n        request: (update: model, with: {notice: \"\"}), action: (msg ~ action), arguments: (msg ~ arguments)\n      ) else (unchanged: model)\n    )\n  );\n\n";
  try{
    for(const [app,service,read,write] of [['inventory','stock','items','register'],['relational-lessons','lessons','students','student']]){
      const root=resolve('examples',app),bundle=join(dir,app);
      const descriptor=join(root,'Project.mira');
      assembleRpcProject(compiler,descriptor,bundle);
      const js=readFileSync(join(bundle,'public','client-program.js'),'utf8');
      let candidate;
      const vm={};runInNewContext(js,vm);
      vm.MiraRpcClientProgram({start(spec){candidate=spec;return true;},send(){return true;}});
      assert.ok(candidate);
      const project=loadProjectConfig(root,readApplicationProject(compiler,descriptor).client.project);
      const start=project.source.indexOf('transition: model (Model)');
      const end=project.source.indexOf('display row:');
      const initial=project.source.indexOf('initial (Model)');
      const historicalViews={"inventory":"display row: item (Display Row) -> View (Model) =\n  row: (collect: (item ~ cells), with: {cell | text: cell});\n\nview: model (Model) -> View (Model) = () >> {|\n  idle = if (model ~ busy) then false else true;\n  editable = idle AND (model ~ ready);\n  column: [\n    title: \"Inventario\",\n    text: (model ~ status),\n    text: (model ~ notice),\n    row: [\n      button: \"Articoli\", enabled: idle, on click: {| send ({action: \"items\", arguments: []})},\n      button: \"Movimenti\", enabled: idle, on click: {| send ({action: \"movements\", arguments: []})}\n    ],\n    title: (if (model ~ screen == \"items\") then \"Codice · Nome · Giacenza\" else \"Movimento · Articolo · Nome · Variazione\"),\n    column: (each: (model ~ rows), identified by: (_ ~ key), view: (display row: _)),\n    title: \"Nuovo articolo\",\n    text input: \"Codice articolo\", value: (model ~ item), update: {old, entered | update: old, with: {item: entered}},\n    text input: \"Nome articolo\", value: (model ~ name), update: {old, entered | update: old, with: {name: entered}},\n    button: \"Registra articolo\", enabled: editable, on click: {| send ({action: \"register\", arguments: [(model ~ item), (model ~ name)]})},\n    title: \"Carico e scarico\",\n    text: \"Quantità positiva per il carico, negativa per lo scarico.\",\n    text input: \"Codice movimento\", value: (model ~ movement), update: {old, entered | update: old, with: {movement: entered}},\n    text input: \"Variazione\", value: (model ~ delta), update: {old, entered | update: old, with: {delta: entered}},\n    button: \"Registra movimento\", enabled: editable, on click: {| send ({action: \"move\", arguments: [(model ~ movement), (model ~ item), (model ~ delta)]})}\n  ]\n};\n","relational-lessons":"display row: item (Display Row) -> View (Model) =\n  styled: (row: (collect: (item ~ cells), with: {cell | text: cell})), with: [{gap: 12, padding: 8, wrap: \"wrap\", background: \"#eef4ff\", color: \"#172744\", radius: 8}];\n\nview: model (Model) -> View (Model) = () >> {|\n  idle = if (model ~ busy) then false else true;\n  editable = idle AND (model ~ ready);\n  column: [\n    title: \"Registro relazionale\",\n    text: (model ~ status),\n    text: (model ~ notice),\n    row: [\n      button: \"Allievi\", enabled: idle, on click: {| send ({action: \"students\", arguments: []})},\n      button: \"Lezioni\", enabled: idle, on click: {| send ({action: \"lessons\", arguments: []})},\n      button: \"Riepilogo\", enabled: idle, on click: {| send ({action: \"totals\", arguments: []})}\n    ],\n    title: (if (model ~ screen == \"students\") then \"Codice · Nome\" else (\n      if (model ~ screen == \"lessons\") then \"Lezione · Allievo · Minuti · Pagato (1/0)\" else \"Codice · Nome · Lezioni · Minuti · Non saldati\")),\n    column: (each: (model ~ rows), identified by: (_ ~ key), view: (display row: _)),\n    title: \"Gestione\",\n    text input: \"Codice allievo\", value: (model ~ student), update: {old, entered | update: old, with: {student: entered}},\n    text input: \"Nome allievo\", value: (model ~ name), update: {old, entered | update: old, with: {name: entered}},\n    text input: \"Codice lezione\", value: (model ~ lesson), update: {old, entered | update: old, with: {lesson: entered}},\n    text input: \"Minuti\", value: (model ~ minutes), update: {old, entered | update: old, with: {minutes: entered}},\n    button: \"Iscrivi con prima lezione\", enabled: editable, on click: {| send ({action: \"enroll\", arguments: [(model ~ student), (model ~ name), (model ~ lesson), (model ~ minutes)]})},\n    button: \"Aggiungi allievo\", enabled: editable, on click: {| send ({action: \"student\", arguments: [(model ~ student), (model ~ name)]})},\n    button: \"Aggiungi lezione\", enabled: editable, on click: {| send ({action: \"lesson\", arguments: [(model ~ lesson), (model ~ student), (model ~ minutes)]})},\n    button: \"Segna saldata\", enabled: editable, on click: {| send ({action: \"pay\", arguments: [(model ~ lesson)]})},\n    button: \"Rimuovi lezione\", enabled: editable, on click: {| send ({action: \"remove-lesson\", arguments: [(model ~ lesson)]})},\n    button: \"Rimuovi allievo\", enabled: editable, on click: {| send ({action: \"remove-student\", arguments: [(model ~ student)]})}\n  ]\n};\n"};
      assert.ok(start>=0&&end>start&&initial>end);
      const historicalRead=app==='inventory'?'is read: action = (action == "items" OR action == "movements");\n':'is read: action = (action == "students" OR action == "lessons" OR action == "totals");\n';
      project.source=(project.source.slice(0,start)+historicalRead+baseline.replace('service: "stock"','service: "'+service+'"')+historicalViews[app]+project.source.slice(initial))
        .replace('import "sdk/rpc-table-transition.mira";\n','')
        .replace('import "sdk/rpc-table-commands.mira";\n','')
        .replace('import "sdk/rpc-table-protocol.mira";\n','')
        .replace('screen: rpc table initial','screen: "'+(app==='inventory'?'items':'totals')+'"');
      const invalid=loadProjectConfig(root,readApplicationProject(compiler,descriptor).client.project);
      invalid.modules['sdk/rpc-table-transition.mira']=readFileSync('sdk/rpc-table-transition.mira','utf8');
      const protocol=JSON.parse(readFileSync(join(bundle,'public','rpc-table-config.js'),'utf8').replace('globalThis.MiraRpcTableConfig = ','').trim().replace(/;$/,''));
      invalid.modules['sdk/rpc-table-protocol.mira']=tableClientSource(protocol);
      invalid.modules['sdk/rpc-table-commands.mira']=tableCommandSource(protocol);
      invalid.source=invalid.source.replace('read with: (rpc table is read: _)','read with: {value | "not a Boolean"}');
      assert.ok(invalid.source.includes('not a Boolean'));
      assert.throws(()=>buildProject(compiler,invalid),/js:/i);
      const original=buildProject(compiler,project).js;
      const baselineJs='globalThis.MiraRpcClientProgram = function(__miraHost){\n'+original+'\n};\n';
      let reference;
      const baselineVm={};runInNewContext(baselineJs,baselineVm);
      baselineVm.MiraRpcClientProgram({start(spec){reference=spec;return true;},send(){return true;}});
      assert.ok(reference);
      const plain=x=>JSON.parse(JSON.stringify(x));
      assert.deepEqual(plain(candidate.initial),plain(reference.initial));
      const message=(type,extra={})=>({type,action:'',arguments:[],id:0,ok:false,transport:false,rows:[],status:'',...extra});
      const req=(action,args=[])=>message('request',{action,arguments:args});
      const reply=(id,extra={})=>message('reply',{id,ok:true,...extra});
      let model=candidate.initial,oldModel=reference.initial;
      function step(msg){
        const actual=candidate.update(model,msg),expected=reference.update(oldModel,msg);
        assert.deepEqual(plain(actual),plain(expected),app+' '+JSON.stringify(msg));
        model=actual.model;oldModel=expected.model;return actual;
      }
      assert.equal(step(req(write,['a','b'])).effects.length,0);
      assert.equal(step(req(read)).effects[0].service,service);
      assert.equal(step(req(read)).effects.length,0);
      assert.equal(step(reply(0)).model.busy,true);
      assert.equal(step(reply(1,{rows:[{key:'a',cells:['a','b']}]})).model.ready,true);
      const ready=model,oldReady=oldModel;
      assert.equal(step(req(write,['a','b'])).effects.length,1);
      const refresh=step(reply(2,{status:'OK'}));
      assert.equal(refresh.effects[0].payload.action,read);
      assert.equal(refresh.model.notice,'OK');
      step(reply(3));
      step(req(write,['a','b']));
      assert.equal(step(reply(4,{ok:false,status:'application error'})).model.ready,true);
      step(req(write,['a','b']));
      const failed=step(reply(5,{ok:false,transport:true,status:'network error'}));
      assert.equal(failed.model.ready,false);assert.equal(failed.effects.length,0);
      assert.equal(step(req(write,['a','b'])).effects.length,0);
      step(req(read));assert.equal(step(reply(6)).model.ready,true);
      assert.equal(step(reply(6)).effects.length,0);
      for(const field of app==='inventory'?['item','name','movement','delta']:['student','name','lesson','minutes'])
        assert.equal(model[field],candidate.initial[field]);
      const event=req(write,['a','b']);
      const measure=(spec,state)=>{for(let i=0;i<1000;i++)spec.update(state,event);const began=performance.now();for(let i=0;i<10000;i++)spec.update(state,event);return performance.now()-began;};
      t.diagnostic(JSON.stringify({app,baselineBytes:Buffer.byteLength(baselineJs),candidateBytes:Buffer.byteLength(js),sample:'10000 pure request transitions; diagnostic only',baselineMs:measure(reference,oldReady),candidateMs:measure(candidate,ready)}));
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('RPC table client metadata is generated from validated literal protocol',()=>{
  const context={};runInNewContext(readFileSync('dist/studio/compiler.js','utf8'),context);
  const compiler=context.MiraStudioCompiler;
  const source='protocol = {title: "Probe", capability: "probe", initial: "read-one", reads: [{action: "read-one", columns: 1},{action: "read_two", columns: 2}], writes: ["write"], errors: ["failed"], maxRows: 20};';
  const binding={probe:'probe.command'};
  const protocol=readTableProtocol(compiler,source,binding);
  const generated=tableClientSource(protocol);
  const modules=JSON.stringify({'sdk/rpc-table-protocol.mira':generated});
  const program='import "sdk/rpc-table-protocol.mira"; result = {capability: rpc table capability, initial: rpc table initial, first: (rpc table is read: "read-one"), second: (rpc table is read: "read_two"), write: (rpc table is read: "write"), other: (rpc table is read: "unknown")};';
  const out=compiler.compile(program,'js',null,false,modules,true);
  assert.equal(out.ok,true,out.message);
  assert.deepEqual(JSON.parse(JSON.stringify(runInNewContext(out.output+'\nresult',{}))),{capability:'probe',initial:'read-one',first:true,second:true,write:false,other:false});
  assert.equal(tableClientSource(protocol),generated);
  const changed=readTableProtocol(compiler,source.replaceAll('read-one','new-read'),binding);
  assert.match(tableClientSource(changed),/action == "new-read"/);
  assert.doesNotMatch(tableClientSource(changed),/read-one/);
  assert.throws(()=>readTableProtocol(compiler,source.replace('initial: "read-one"','initial: "write"'),binding),/initial action/);
});

test('parameterized reads are valid in the table profile but cannot import the parameterless refresh helper',()=>{
  const context={};runInNewContext(readFileSync('dist/studio/compiler.js','utf8'),context);
  const compiler=context.MiraStudioCompiler;
  const dir=mkdtempSync(join(tmpdir(),'mira-table-refresh-'));
  try{
    const app=join(dir,'app');mkdirSync(app);
    for(const name of ['Project.mira','Client.mira','App.mira','Protocol.mira','services.mira','Statements.mira','schema.sql'])
      writeFileSync(join(app,name),readFileSync(resolve('examples/inventory',name)));
    const read=name=>readFileSync(join(app,name),'utf8');
    const edit=(name,old,value)=>{const source=read(name);assert.ok(source.includes(old),name);writeFileSync(join(app,name),source.replace(old,value));};
    edit('Protocol.mira','handler: "movements", arity: 0','handler: "movements", arity: 1');
    edit('App.mira','movements: {| query rows: "movements", with: []}','movements: {item | query rows: "movements", with: [item]}');
    edit('Statements.mira','name: "movements", mode: "query", arity: 0','name: "movements", mode: "query", arity: 1');
    edit('Statements.mira','JOIN items i ON i.code=m.item_code ORDER BY m.code','JOIN items i ON i.code=m.item_code WHERE m.item_code=? ORDER BY m.code');
    edit('Client.mira','send (rpc command movements)','send (rpc command movements: (model ~ item))');
    const manifest=join(app,'Project.mira');
    const server=buildProject(compiler,loadProjectConfig(app,readApplicationProject(compiler,manifest).project));
    const contract=compileTableProtocol(compiler,read('Protocol.mira'),{stock:'stock.command'},server);
    assert.deepEqual(parameterizedTableReads(contract.client),['movements']);
    assert.equal(contract.client.arities.movements,1);
    assert.deepEqual(parameterizedTableReads({reads:[{action:'legacy'}]}),[]);
    assert.deepEqual(parameterizedTableReads({...contract.client,arities:{...contract.client.arities,movements:0}}),[]);
    const denied=join(dir,'denied');
    assert.throws(()=>assembleRpcProject(compiler,manifest,denied),/rpc-table-transition\.mira requires parameterless reads; incompatible: movements/);
    assert.equal(existsSync(denied),false);
    // A custom transition is not subject to the helper's restriction.
    // Keep the generated protocol import and all existing view/model types.
    edit('Client.mira','import "sdk/rpc-table-transition.mira";\n','');
    edit('Client.mira','rpc table transition: model, message: msg, service: rpc table capability, read with: (rpc table is read: _);','{model: model, effects: []};');
    const allowed=join(dir,'allowed');
    assembleRpcProject(compiler,manifest,allowed);
    const privateContract=JSON.parse(readFileSync(join(allowed,'private','rpc-table-contract.json'),'utf8'));
    assert.equal(privateContract.commands.movements.arity,1);
    const config={};runInNewContext(readFileSync(join(allowed,'public','rpc-table-config.js'),'utf8'),config);
    assert.equal(config.MiraRpcTableConfig.arities.movements,1);
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('generated table commands have checked names, arities and Text parameters',()=>{
  const context={};runInNewContext(readFileSync('dist/studio/compiler.js','utf8'),context);
  const compiler=context.MiraStudioCompiler;
  // Include zero-argument reads, one/two/four-argument commands and
  // distinct valid action names that could collide under naive normalization.
  const protocol={arities:{items:0,register:2,enroll:4,'remove-lesson':1,'remove_lesson':1,'a-1':1,'a_h1':1}};
  const generated=tableCommandSource(protocol);
  assert.equal(tableCommandSource(protocol),generated);
  assert.equal(tableCommandSource({reads:[{action:'legacy'}]}),null);
  const modules=JSON.stringify({'sdk/rpc-table-commands.mira':generated});
  const pre='import "sdk/rpc-table-commands.mira"; result = ';
  const valid='[rpc command items, (rpc command register: "c", with: "name"), (rpc command enroll: "s", with: "n", argument3: "l", argument4: "60"), (rpc command remove lesson: "l"), (rpc command remove_ulesson: "l"), (rpc command a_h1: "x"), (rpc command a_uh1: "y")];';
  const out=compiler.compile(pre+valid,'js',null,false,modules,true);
  assert.equal(out.ok,true,out.message);
  assert.deepEqual(JSON.parse(JSON.stringify(runInNewContext(out.output+'\nresult',{}))),[
    {action:'items',arguments:[]},{action:'register',arguments:['c','name']},
    {action:'enroll',arguments:['s','n','l','60']},{action:'remove-lesson',arguments:['l']},
    {action:'remove_lesson',arguments:['l']},{action:'a-1',arguments:['x']},{action:'a_h1',arguments:['y']}
  ]);
  for(const bad of [
    'rpc command missing;',
    'rpc command register: "c";',
    'rpc command register: "c", with: 7;',
    'rpc command register: "c", with: "n", argument3: "extra";',
    'rpc command items: "extra";'
  ]){
    const checked=compiler.compile(pre+bad,'js',null,false,modules,true);
    assert.equal(checked.ok,false,bad);
  }
  const changed=tableCommandSource({arities:{renamed:2}});
  assert.equal(compiler.compile(pre+'rpc command register: "c", with: "n";','js',null,false,JSON.stringify({'sdk/rpc-table-commands.mira':changed}),true).ok,false);
});

test('checked Mira type emitter preserves source formatting and rejects invalid wire schemas',()=>{
  const context={};runInNewContext(readFileSync('dist/studio/compiler.js','utf8'),context);
  const compiler=context.MiraStudioCompiler;
  const number={kind:'Number'},text={kind:'Text'},bool={kind:'Boolean'};
  const list=item=>({kind:'List',item});
  const record=fields=>({kind:'Record',tail:null,fields});
  const nested=record([{name:'next id',type:number},{name:'items',type:list(record([{name:'paid',type:bool},{name:'student',type:text}]))}]);
  let deep=number;for(let i=0;i<30;i++)deep=list(deep);
  const cases=[[number,'Number'],[text,'Text'],[bool,'Boolean'],[list(list(text)),'[[Text]]'],[nested,'{next id: Number, items: [{paid: Boolean, student: Text}]}'],[deep,'['.repeat(30)+'Number'+']'.repeat(30)]];
  const php=compileDataTypeEmitter(compiler,'php');
  for(const [schema,expected] of cases){
    assert.equal(miraDataType(schema,compiler),expected);
    const graph=createDataTypeGraph(schema);
    const encoded=Buffer.from(JSON.stringify(graph)).toString('base64');
    const run=spawnSync('php',['-r',php.replace(/^<\?php/,'')+'\n$g=json_decode(base64_decode("'+encoded+'"),true,512,JSON_THROW_ON_ERROR);echo $'+dataTypeEmitterResultName+'["render"]($g);'],{encoding:'utf8'});
    assert.equal(run.status,0,run.stderr);
    assert.equal(run.stdout,expected);
  }
  for(const [schema,error] of [
    [list(deep),/wire depth/],[record([]),/nonempty closed records/],
    [{...nested,tail:{}},/nonempty closed records/],
    [record([{name:'value',type:number,optional:true}]),/Optional record fields/],
    [record([{name:'123',type:text}]),/nonportable record key/],
    [record([{name:'x}; injected = 1; #',type:text}]),/Unsupported Mira field name/],
    [{kind:'Function'},/concrete data types/]
  ])assert.throws(()=>miraDataType(schema,compiler),error);
});

test('checked Mira command emitter preserves historical single and sum module text in JS and PHP',()=>{
  const context={};runInNewContext(readFileSync('dist/studio/compiler.js','utf8'),context);
  const compiler=context.MiraStudioCompiler;
  const quote={capability:'quote',tag:'PackedQuote',parameters:'Quote Parameters',reply:'Quote Reply'};
  const estimate={capability:'estimate',tag:'PackedEstimate',parameters:'Estimate Parameters',reply:'Estimate Reply'};
  const imports=[{'module name':'Services / Quote Types',names:['Quote Parameters','Quote Reply']}];
  const multiImports=[...imports,{'module name':'Services / Estimate Types',names:['Estimate Parameters','Estimate Reply']}];
  // Fixed historical formatting, including the final newline.
  const single=[
    'module Services / Rpc Commands;','interface','Cmd (Message);',
    'pack quote command (Message): :: (Reply Command (Quote Parameters, Quote Reply, Message)) -> Cmd (Message);',
    'import Data / Effects { Reply Command; };',
    'import Services / Quote Types { Quote Parameters; Quote Reply; };',
    'implementation','Cmd (Message) :: {tag: Text, value: Reply Command (Quote Parameters, Quote Reply, Message)};',
    'pack quote command: command = {tag: "PackedQuote", value: command};',''
  ].join('\n');
  const multi=[
    'module Services / Rpc Commands;','interface','Cmd (Message);',
    'pack quote command (Message): :: (Reply Command (Quote Parameters, Quote Reply, Message)) -> Cmd (Message);',
    'pack estimate command (Message): :: (Reply Command (Estimate Parameters, Estimate Reply, Message)) -> Cmd (Message);',
    'import Data / Effects { Reply Command; };',
    'import Services / Quote Types { Quote Parameters; Quote Reply; };',
    'import Services / Estimate Types { Estimate Parameters; Estimate Reply; };',
    'implementation','Cmd (Message) :: PackedQuote (Reply Command (Quote Parameters, Quote Reply, Message)) | PackedEstimate (Reply Command (Estimate Parameters, Estimate Reply, Message));',
    'pack quote command: command = PackedQuote: command;',
    'pack estimate command: command = PackedEstimate: command;',''
  ].join('\n');
  const php=compileCommandModuleEmitter(compiler,'php');
  for(const [plan,expected] of [
    [{entries:[quote],imports},single],
    [{entries:[quote,estimate],imports:multiImports},multi],
    [{entries:[],imports:[]},'']
  ]){
    assert.equal(renderCommandModule(compiler,plan),expected);
    const encoded=Buffer.from(JSON.stringify(plan)).toString('base64');
    const run=spawnSync('php',['-r',php.replace(/^<\?php/,'')+'\n$g=json_decode(base64_decode("'+encoded+'"),true,512,JSON_THROW_ON_ERROR);echo $'+commandModuleEmitterResultName+'["render"]($g);'],{encoding:'utf8'});
    assert.equal(run.status,0,run.stderr);
    assert.equal(run.stdout,expected);
  }
});
