import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {runInNewContext} from 'node:vm';
import {requirePortable} from './data-schema.mjs';
import {hostType} from './json-contract.mjs';

// Static renderer owns HTML structure; host adapters own text operations.
// A conservative HTTPS subset, not a general URL parser or trust check.
export const docStaticManifest=JSON.stringify({
 selectors:['doc join:','doc escape:','doc https allowed:','doc anchor allowed:','doc count allowed:','doc whole text:'],
 types:{
  'doc join:':{parameters:[{list:'Text'}],result:'Text'},
  'doc escape:':{parameters:['Text'],result:'Text'},
  'doc https allowed:':{parameters:['Text'],result:'Boolean'},
  'doc anchor allowed:':{parameters:['Text'],result:'Boolean'},
  'doc count allowed:':{parameters:['Number'],result:'Boolean'},
  'doc whole text:':{parameters:['Number'],result:'Text'}
 }
});
// The chart domain is deliberately bounded for identical decimal formatting.
// Only the already-validated counts and normalized widths reach whole text.
export const docStaticHost=Object.freeze({
 'doc count allowed:':value=>Number.isInteger(value)&&value>=0&&value<=1000000000,
 'doc whole text:':value=>{if(!Number.isFinite(value)||value<0||value>1000000000)throw RangeError('doc whole text domain');return String(Math.floor(value+0.5));},
 'doc anchor allowed:':value=>/^[a-z]/.test(value)&&!/[^a-z0-9-]/.test(value),
 'doc join:':parts=>parts.join(''),
 'doc escape:':value=>value.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),
 'doc https allowed:':value=>!/[\x00-\x20\x7f\\]/.test(value)&&/^https:\/\/[A-Za-z0-9][A-Za-z0-9.-]*(?::[0-9]+)?(?:[/?#][\s\S]*)?$/.test(value)
});
export const docStaticPhpHost=String.raw`$GLOBALS["__miraHost"]=[
 "doc count allowed:"=>static fn(float $value):bool=>is_finite($value)&&$value>=0&&$value<=1000000000&&floor($value)===$value,
 "doc whole text:"=>static function(float $value):string{if(!is_finite($value)||$value<0||$value>1000000000)throw new \RangeException("doc whole text domain");return (string)(int)floor($value+0.5);},
 "doc anchor allowed:"=>static fn(string $value):bool=>preg_match('~^[a-z][a-z0-9-]*$~D',$value)===1,
 "doc join:"=>static fn(array $parts):string=>implode("",$parts),
 "doc escape:"=>static fn(string $value):string=>strtr($value,["&"=>"&amp;","<"=>"&lt;",">"=>"&gt;",'"'=>"&quot;","'"=>"&#39;"]),
 "doc https allowed:"=>static fn(string $value):bool=>!preg_match('~[\x00-\x20\x7f\\\\]~',$value)&&preg_match('~^https://[A-Za-z0-9][A-Za-z0-9.-]*(?::[0-9]+)?(?:[/?#].*)?$~Ds',$value)===1
];`;


// Derive the configuration schema from the exported, checked component value.
// Only a root View is accepted; the compiler's opaque GUI types are not forged.
function componentSchema(bridge,entry){
 const checked=bridge.check(entry.source,null,entry.modules);
 if(!checked.ok)throw Error('Doc component '+entry.key+': '+checked.message);
 const shape=JSON.parse(checked.output).find(x=>x.name==='result')?.schema;
 const fail=()=>{throw Error('Doc component '+entry.key+' must export accepts and a checked create or stateful initial/acceptsState/view contract');};
 const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 const fn=(value,parameters)=>value?.kind==='Function'&&value.parameters.length===parameters;
 const viewOf=(value,state)=>value?.kind==='Opaque'&&value.name==='#GUI.View'&&value.arguments?.length===1&&equal(value.arguments[0],state);
 if(shape?.kind!=='Record'||shape.tail!==null||shape.fields.some(f=>f.optional))fail();
 const field=name=>shape.fields.find(f=>f.name===name)?.type;
 const accepts=field('accepts');
 if(!fn(accepts,1)||accepts.result.kind!=='Boolean')fail();
 const schema=accepts.parameters[0];
 requirePortable(schema);
 if(shape.fields.length===2){
  const create=field('create');
  if(!fn(create,1)||!equal(create.parameters[0],schema)||!viewOf(create.result,{kind:'Opaque',name:'#GUI.NoState'}))fail();
  if(entry.stateVersion!==undefined)throw Error('Stateless component cannot declare state version');
  return {schema,stateSchema:null,stateVersion:null};
 }
 if(shape.fields.length!==4)fail();
 const initial=field('initial'),acceptsState=field('acceptsState'),view=field('view');
 if(!fn(initial,1)||!equal(initial.parameters[0],schema))fail();
 const stateSchema=initial.result;
 requirePortable(stateSchema);
 if(!fn(acceptsState,2)||!equal(acceptsState.parameters,[schema,stateSchema])||acceptsState.result.kind!=='Boolean'||
    !fn(view,2)||!equal(view.parameters,[schema,stateSchema])||!viewOf(view.result,stateSchema))fail();
 if(!Number.isSafeInteger(entry.stateVersion)||entry.stateVersion<1)throw Error('Stateful component requires a positive integer state version');
 return {schema,stateSchema,stateVersion:entry.stateVersion};
}

export function createDocStaticEnvironment(bridge,entries){
 const codecSource=readFileSync(new URL('../runtime/js/typed-data.js',import.meta.url),'utf8');
 const context={TextEncoder};
 runInNewContext(codecSource,context);
 const manifest=JSON.parse(docStaticManifest);
 const adapters={...docStaticHost};
 const phpPath=fileURLToPath(new URL('../runtime/php/TypedData.php',import.meta.url));
 const phpString=s=>"'"+s.replaceAll('\\','\\\\').replaceAll("'","\\'")+"'";
 let phpHost=docStaticPhpHost+'\nrequire_once '+phpString(phpPath)+';\n';
 const programs=Object.create(null);
 for(const entry of entries){
  if(typeof entry.key!=='string'||!/^[a-z][a-z0-9]*(?:-[a-z][a-z0-9]*)*$/.test(entry.key)||Object.hasOwn(programs,entry.key))
   throw Error('Invalid or duplicate Doc component key: '+entry.key);
  const {schema,stateSchema,stateVersion}=componentSchema(bridge,entry);
  const selector='doc encode '+entry.key.replaceAll('-',' ')+':';
  if(Object.hasOwn(manifest.types,selector))throw Error('Duplicate Doc encoder: '+selector);
  const js=bridge.compile(entry.source,'js',null,false,entry.modules,true);
  const php=bridge.compile(entry.source,'php',null,false,entry.modules,true);
  if(!js.ok||!php.ok)throw Error('Doc component compilation '+entry.key+': '+(js.message||php.message));
  manifest.selectors.push(selector);
  manifest.types[selector]={parameters:[hostType(schema)],result:'Text'};
  adapters[selector]=value=>context.MiraTypedData.encodeJson(value,schema);
  phpHost+='$GLOBALS["__miraHost"]['+phpString(selector)+']=static fn(mixed $value):string=>\\Mira\\TypedData\\encodeJson($value,json_decode('+phpString(JSON.stringify(schema))+',true,512,JSON_THROW_ON_ERROR));\n';
  programs[entry.key]={schema,stateSchema,stateVersion,selector,js:js.output,php:php.output};
 }
 // A small generated catalog contains only keys and fixed relative assets.
 // Each independent asset registers exactly its own checked program.
 const catalog=Object.create(null),bundles=Object.create(null);
 for(const [key,p] of Object.entries(programs)){
  const asset='island-'+key+'.js';
  catalog[key]=asset;
  bundles[key]='globalThis.MiraDocPrograms['+JSON.stringify(key)+']=Object.freeze({schema:'+JSON.stringify(p.schema)+',stateSchema:'+JSON.stringify(p.stateSchema)+',stateVersion:'+JSON.stringify(p.stateVersion)+',factory:function(){\n'+p.js+'\nreturn result;\n}});\n';
 }
 const catalogScript='globalThis.MiraDocPrograms=Object.create(null);\nglobalThis.MiraDocCatalog=Object.freeze('+JSON.stringify(catalog)+');\n';
 return {docStaticManifest:JSON.stringify(manifest),docStaticHost:Object.freeze(adapters),docStaticPhpHost:phpHost,programs,codecSource,catalog,catalogScript,bundles};
}

// One validation path for every registered component, with bounded wire data.
export function validateDocIslands(environment,references){
 if(!Array.isArray(references))throw Error('Missing document island references');
 runInNewContext(environment.codecSource+'\n'+environment.catalogScript+Object.values(environment.bundles).join('\n')+
 'const identities=new Set();\n'+
 'for(const ref of islandReferences){\n'+
 ' if(!Object.hasOwn(MiraDocPrograms,ref.program))throw Error("Unregistered Mira Doc island program: "+ref.program);\n'+
 ' const registered=MiraDocPrograms[ref.program];\n'+
 ' const initial=MiraTypedData.decodeJson(ref.initial,registered.schema);\n'+
 ' const program=registered.factory();\n'+
 ' if(!program.accepts(initial))throw Error("Invalid Mira Doc island initial parameter: "+ref.program);\n'+
 ' if(registered.stateSchema){const state=program.initial(initial);if(!MiraTypedData.matchesType(state,registered.stateSchema)||!program.acceptsState(initial,state))throw Error("Invalid Mira Doc initial state: "+ref.program);}\n'+
 ' if(ref.suspend===true&&!registered.stateSchema)throw Error("Mira Doc suspension requires a stateful component: "+ref.program);\n'+
 ' if(ref.storageKey){if(!registered.stateSchema||!/^[a-z][a-z0-9-]*$/.test(ref.storageKey))throw Error("Invalid Mira Doc persistence key: "+ref.program);const identity=ref.program+":"+ref.storageKey;if(identities.has(identity))throw Error("Duplicate Mira Doc persistence key: "+identity);identities.add(identity);}\n'+
 '}\n',{islandReferences:references,TextEncoder},{timeout:2000});
}
