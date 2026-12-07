import {requirePortable} from './data-schema.mjs';

// Contract is the compiler's canonical interface report, not a hand-written schema.
export function hostType(schema){
  switch(schema.kind){
    case 'Number': case 'Text': case 'Boolean': return schema.kind;
    case 'List': return {list:hostType(schema.item)};
    case 'Record': return {record:Object.fromEntries(schema.fields.map(f=>[f.name,hostType(f.type)]))};
    default: throw Error('Unsupported JSON decoder type: '+schema.kind);
  }
}
export function generateJsonDecoder(report,config){
  const {service,selector,provider,capability}=config;
  const mod=report.interfaces.find(m=>m.module===service);
  const symbol=mod?.surface.symbols.find(s=>s.kind==='selector'&&s.name===selector);
  const signature=symbol?.schema;
  if(mod?.resolvedModule!==service||signature?.kind!=='Function'||signature.parameters.length!==1||signature.parameters[0].kind!=='Text')
    throw Error('JSON decoder requires an independent contract with signature (Text) -> concrete data');
  requirePortable(signature.result);
  const decoder={capability,schema:signature.result};
  const host={callables:[capability],types:{[capability]:{parameters:['Text'],result:hostType(decoder.schema)}},scopes:{[capability]:[provider]}};
  if(config.fallibleSelector!==undefined||config.fallibleCapability!==undefined){
    const name=config.fallibleCapability;
    const fallible=mod.surface.symbols.find(s=>s.kind==='selector'&&s.name===config.fallibleSelector)?.schema;
    const sum=fallible?.result;
    const ok=sum?.alternatives?.find(a=>a.tag==='Ok');
    const err=sum?.alternatives?.find(a=>a.tag==='Err');
    if(typeof name!=='string'||name===capability||fallible?.kind!=='Function'||fallible.parameters.length!==1||fallible.parameters[0].kind!=='Text'
      ||sum?.kind!=='Sum'||sum.name!==(config.resultType??'Data / Outcome / Result')||sum.alternatives.length!==2||!ok||err?.payload?.kind!=='Text'
      ||sum.arguments?.length!==2||JSON.stringify(ok.payload)!==JSON.stringify(signature.result)
      ||JSON.stringify(sum.arguments[0])!==JSON.stringify(ok.payload)||sum.arguments[1].kind!=='Text')
      throw Error('JSON fallible decoder must return the contract Result (decoded data, Text)');
    // Native capability returns only structural data. Mira constructs the
    // nominal sum itself, avoiding forged identities and dummy success values.
    decoder.fallibleCapability=name;
    host.callables.push(name);
    host.types[name]={parameters:['Text'],result:{record:{values:{list:hostType(decoder.schema)},error:'Text'}}};
    host.scopes[name]=[provider];
  }
  // Optional encoder capabilities use exactly the decoder's schema.
  // Never infer a wire type from the runtime value or duplicate it in JSON.
  const register=(name,parameters,result)=>{
    if(typeof name!=='string'||!name.trim()||name==='__proto__'||host.callables.includes(name))
      throw Error('JSON encoder requires a distinct nonempty capability name');
    host.callables.push(name);
    host.types[name]={parameters,result};
    host.scopes[name]=[provider];
  };
  if(config.encoderSelector!==undefined||config.encoderCapability!==undefined){
    const signatureOf=selector=>mod.surface.symbols.find(s=>s.kind==='selector'&&s.name===selector)?.schema;
    const enc=signatureOf(config.encoderSelector);
    const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
    const acceptsData=fn=>fn?.kind==='Function'&&fn.parameters.length===1&&same(fn.parameters[0],decoder.schema);
    if(!acceptsData(enc)||enc.result.kind!=='Text')
      throw Error('JSON encoder must have signature (decoded data) -> Text');
    register(config.encoderCapability,[hostType(decoder.schema)],'Text');
    decoder.encoderCapability=config.encoderCapability;
    if(config.fallibleEncoderSelector!==undefined||config.fallibleEncoderCapability!==undefined){
      const fn=signatureOf(config.fallibleEncoderSelector);
      const sum=fn?.result;
      const ok=sum?.alternatives?.find(a=>a.tag==='Ok');
      const err=sum?.alternatives?.find(a=>a.tag==='Err');
      if(!acceptsData(fn)||sum?.kind!=='Sum'||sum.name!==(config.resultType??'Data / Outcome / Result')
        ||sum.alternatives.length!==2||ok?.payload?.kind!=='Text'||err?.payload?.kind!=='Text'
        ||sum.arguments?.length!==2||sum.arguments.some(a=>a.kind!=='Text'))
        throw Error('JSON fallible encoder must return the contract Result (Text, Text)');
      register(config.fallibleEncoderCapability,[hostType(decoder.schema)],{record:{values:{list:'Text'},error:'Text'}});
      decoder.fallibleEncoderCapability=config.fallibleEncoderCapability;
    }
  } else if(config.fallibleEncoderSelector!==undefined||config.fallibleEncoderCapability!==undefined){
    throw Error('JSON fallible encoder requires an encoder contract');
  }
  return {decoder,host,bindings:{[service]:{provider}}};
}
