import assert from 'node:assert/strict';
import {miraDataType} from './data-schema.mjs';
import {generateCommandModule} from './command-modules.mjs';

// The same validated registry and compiler-derived schema drive both the
// existing wire adapters and ordinary checked Mira client modules.
export function generateRpcClientModules(compiler,contract,effectSource,additional=[]){
  const schemas=JSON.parse(contract.schemas).methods;
  const modules={'Data / Effects':effectSource}, generated={};
  for(const [capability,method] of Object.entries(contract.bindings).sort(([a],[b])=>a.localeCompare(b))){
    if(!Object.hasOwn(schemas,method))continue; // legacy host service
    if(!/^[a-z][a-z0-9_]{0,47}$/.test(capability))throw Error('Invalid RPC capability');
    const schema=schemas[method], title=capability[0].toUpperCase()+capability.slice(1);
    const module='Services / '+title+' Types', params=title+' Parameters', reply=title+' Reply';
    const selector='rpc '+capability+' request:', command='rpc '+capability+' command';
    const source='module '+module+';\ninterface\n'+
      params+' := '+miraDataType(schema.parameters,compiler)+';\n'+
      reply+' := '+miraDataType(schema.result,compiler)+';\n'+
      selector+' with: :: (Number, '+params+') -> Effect ('+params+');\n'+
      command+' (Message): with: on success: on failure: :: (Number, '+params+', ('+reply+') -> Message, (Text) -> Message) -> Reply Command ('+params+', '+reply+', Message);\n'+
      'import Data / Effects { Effect; Reply Command; };\nimplementation\n'+
      selector+' id, with: params = {service: "'+capability+'", id: id, reply: "'+capability+' reply", payload: params};\n'+
      command+': id, with: params, on success: success, on failure: failure = {effect: ('+selector+' id, with: params), succeeded: success, failed: failure};\n';
    modules[module]=source;generated[capability]={module,source,method};
  }
  if(Object.keys(generated).length!==Object.keys(schemas).length)
    throw Error('RPC schema/registry mismatch');
  const entries=Object.entries(generated).map(([capability,entry])=>{
    const title=capability[0].toUpperCase()+capability.slice(1);
    return {capability,module:entry.module,parameters:title+' Parameters',reply:title+' Reply'};
  });
  const addedModules=new Map();
  for(const entry of additional){
    if(Object.hasOwn(modules,entry.module)){
      if(!addedModules.has(entry.module)||addedModules.get(entry.module)!==entry.source)
        throw Error('Conflicting command module '+entry.module);
    }else{
      modules[entry.module]=entry.source;
      addedModules.set(entry.module,entry.source);
    }
    entries.push(entry);
  }
  const {commandSource,commandTags}=generateCommandModule(compiler,modules,entries);
  if(commandSource)modules['Services / Rpc Commands']=commandSource;
  const modulesJson=JSON.stringify(modules);
  // Check even modules that the current application does not import yet.
  for(const [capability,entry] of Object.entries(generated)){
    const checked=compiler.interfaces(entry.source,null,modulesJson);
    if(!checked.ok)throw Error('RPC client module '+entry.module+': '+checked.message);
    const surface=JSON.parse(checked.output).interfaces.find(x=>x.module===entry.module)?.surface;
    const title=capability[0].toUpperCase()+capability.slice(1), schema=schemas[entry.method];
    const alias=name=>surface?.aliases.find(a=>a.name===name)?.schema;
    assert.deepEqual(alias(title+' Parameters'),schema.parameters,'RPC parameter alias roundtrip');
    assert.deepEqual(alias(title+' Reply'),schema.result,'RPC reply alias roundtrip');
    const signature=surface?.symbols.find(s=>s.name==='rpc '+capability+' request:with:')?.schema;
    assert.equal(signature?.kind,'Function');
    assert.deepEqual(signature.parameters,[{kind:'Number'},schema.parameters]);
    assert.deepEqual(signature.result,{kind:'Record',fields:[
      {name:'id',type:{kind:'Number'}},{name:'payload',type:schema.parameters},
      {name:'reply',type:{kind:'Text'}},{name:'service',type:{kind:'Text'}}
    ],tail:null});
    const paired=surface?.symbols.find(s=>s.name==='rpc '+capability+' command:with:on success:on failure:')?.schema;
    assert.equal(paired?.kind,'Function');
    assert.deepEqual(paired.parameters.slice(0,2),signature.parameters);
    assert.deepEqual(paired.parameters[2].parameters,[schema.result]);
    assert.deepEqual(paired.parameters[3].parameters,[{kind:'Text'}]);
    assert.deepEqual(paired.parameters[2].result,paired.parameters[3].result);
  }
  return {modules:modulesJson,generated,commandSource,commandTags};
}
