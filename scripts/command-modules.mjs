import assert from 'node:assert/strict';
import {textEmitter} from './text-emitter.mjs';

const emitter=textEmitter({path:'scripts/command-module-emitter.mira',module:'Command Module Emitter',label:'Command module emitter'});
export const compileCommandModuleEmitter=emitter.compile;
export const commandModuleEmitterResultName=emitter.resultName;
export const renderCommandModule=emitter.render;

// Each entry names a checked Mira contract, not a transport or a URL.
// The caller supplies the corresponding module sources and host registration.
export function generateCommandModule(compiler,modules,entries){
  const commandTags={}, imports=new Map(), planEntries=[];
  const seen=new Set();
  for(const entry of [...entries].sort((a,b)=>a.capability.localeCompare(b.capability))){
    const {capability,module,parameters,reply}=entry;
    if(!/^[a-z][a-z0-9_]{0,47}$/.test(capability)||seen.has(capability))
      throw Error('Invalid or duplicate command capability '+capability);
    if(!/^[A-Z][A-Za-z0-9_]*( [A-Za-z_][A-Za-z0-9_]*)*( \/ [A-Z][A-Za-z0-9_]*( [A-Za-z_][A-Za-z0-9_]*)*)*$/.test(module)||
       ![parameters,reply].every(name=>typeof name==='string'&&/^[A-Z][A-Za-z0-9_]*( [A-Za-z_][A-Za-z0-9_]*)*$/.test(name))||
       !Object.hasOwn(modules,module))throw Error('Invalid command contract '+capability);
    seen.add(capability);
    const title=capability[0].toUpperCase()+capability.slice(1);
    const tag='Packed'+title;
    commandTags[tag]=capability;
    const names=imports.get(module)??new Set();
    names.add(parameters);names.add(reply);imports.set(module,names);
    planEntries.push({capability,tag,parameters,reply});
  }
  // Preserve the established RPC module identity for existing clients.
  // This module now contains any explicitly supplied service contracts.
  const name='Services / Rpc Commands';
  if(Object.hasOwn(modules,name))throw Error('Duplicate generated command module');
  const commandSource=planEntries.length?renderCommandModule(compiler,{
    entries:planEntries,imports:[...imports].map(([module,names])=>({'module name':module,names:[...names]}))
  }):null;
  if(commandSource){
    const checked=compiler.interfaces(commandSource,null,JSON.stringify({...modules,[name]:commandSource}));
    if(!checked.ok)throw Error('Command module: '+checked.message);
    const surface=JSON.parse(checked.output).interfaces.find(x=>x.module===name)?.surface;
    assert.ok(surface?.types.some(t=>t.name==='Cmd'),'Missing opaque Cmd');
    for(const capability of Object.values(commandTags)){
      const signature=surface.symbols.find(s=>s.name==='pack '+capability+' command:')?.schema;
      assert.equal(signature?.result.kind,'Opaque');
      assert.equal(signature.result.name,name+' / Cmd');
      assert.equal(signature.result.arguments?.length,1);
    }
  }
  return {commandSource,commandTags};
}
