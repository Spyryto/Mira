import assert from 'node:assert/strict';

// Each entry names a checked Mira contract, not a transport or a URL.
// The caller supplies the corresponding module sources and host registration.
export function generateCommandModule(compiler,modules,entries){
  const commandTags={}, imports=new Map(), declarations=[], variants=[], implementations=[];
  const single=entries.length===1, seen=new Set();
  for(const entry of [...entries].sort((a,b)=>a.capability.localeCompare(b.capability))){
    const {capability,module,parameters,reply}=entry;
    if(!/^[a-z][a-z0-9_]{0,47}$/.test(capability)||seen.has(capability))
      throw Error('Invalid or duplicate command capability '+capability);
    if(!/^[A-Z][A-Za-z0-9_]*( [A-Za-z_][A-Za-z0-9_]*)*( \/ [A-Z][A-Za-z0-9_]*( [A-Za-z_][A-Za-z0-9_]*)*)*$/.test(module)||
       ![parameters,reply].every(name=>typeof name==='string'&&/^[A-Z][A-Za-z0-9_]*( [A-Za-z_][A-Za-z0-9_]*)*$/.test(name))||
       !Object.hasOwn(modules,module))throw Error('Invalid command contract '+capability);
    seen.add(capability);
    const title=capability[0].toUpperCase()+capability.slice(1);
    const tag='Packed'+title, typed='Reply Command ('+parameters+', '+reply+', Message)';
    commandTags[tag]=capability;
    const names=imports.get(module)??new Set();
    names.add(parameters);names.add(reply);imports.set(module,names);
    declarations.push('pack '+capability+' command (Message): :: ('+typed+') -> Cmd (Message);');
    variants.push(single?'{tag: Text, value: '+typed+'}':tag+' ('+typed+')');
    implementations.push('pack '+capability+' command: command = '+(single?'{tag: "'+tag+'", value: command}':tag+': command')+';');
  }
  // Preserve the established RPC module identity for existing clients.
  // This module now contains any explicitly supplied service contracts.
  const name='Services / Rpc Commands';
  if(Object.hasOwn(modules,name))throw Error('Duplicate generated command module');
  const commandSource=variants.length?
    ['module '+name+';','interface','Cmd (Message);',...declarations,
      'import Data / Effects { Reply Command; };',
      ...[...imports].map(([module,names])=>'import '+module+' { '+[...names].map(n=>n+';').join(' ')+' };'),
      'implementation','Cmd (Message) :: '+variants.join(' | ')+';',...implementations,''].join('\n'):null;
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
