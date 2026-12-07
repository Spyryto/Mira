// Scope: generated opaque Cmd constructors in a checked, tree-shaken build.
// Definition locations are emitted by the compiler, not inferred from JS/PHP text.
// A packer may be forwarded to its private sum constructor, so retain either.
export function commandRequirements(compiled,commandTags){
  if(!compiled?.ok||!compiled.optimization||!Array.isArray(compiled.locations))
    throw Error('Command requirements need checked tree-shaken compilation with locations');
  const retained=new Set(compiled.locations.map(location=>location.name));
  const prefix='Services / Rpc Commands / ';
  const required=[],unused=[],tags={};
  for(const [tag,capability] of Object.entries(commandTags).sort((a,b)=>a[1].localeCompare(b[1]))){
    const symbols=[prefix+'pack '+capability+' command:',prefix+tag+':'];
    if(symbols.some(symbol=>retained.has(symbol))){
      required.push(capability);
      tags[tag]=capability;
    }else unused.push(capability);
  }
  return {version:1,scope:'retained-generated-command-constructors',required,unused,tags};
}
