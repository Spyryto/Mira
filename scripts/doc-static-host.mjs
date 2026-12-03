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


// The wire schema comes from the actual checked Mira selector, not a second
// description of the fields. The existing codecs own all serialization.
export function createDocStaticEnvironment(bridge,model){
 const modules=JSON.stringify({'docs/mira-doc/checkpoint-model.mira':model});
 const checked=bridge.check('import "docs/mira-doc/checkpoint-model.mira"; result = checkpoint accepts config: {elements: 10000, versions: "100"};',null,modules);
 if(!checked.ok)throw Error('Checkpoint contract: '+checked.message);
 const signature=JSON.parse(checked.output).find(x=>x.name==='checkpoint accepts config:')?.schema;
 if(signature?.kind!=='Function'||signature.parameters.length!==1||signature.result.kind!=='Boolean')throw Error('Invalid checkpoint contract signature');
 const schema=signature.parameters[0];
 requirePortable(schema);
 const codecSource=readFileSync(new URL('../runtime/js/typed-data.js',import.meta.url),'utf8');
 const context={TextEncoder};
 runInNewContext(codecSource,context);
 const manifest=JSON.parse(docStaticManifest);
 manifest.selectors.push('doc encode checkpoint:');
 manifest.types['doc encode checkpoint:']={parameters:[hostType(schema)],result:'Text'};
 const phpPath=fileURLToPath(new URL('../runtime/php/TypedData.php',import.meta.url));
 const phpString=s=>"'"+s.replaceAll('\\','\\\\').replaceAll("'","\\'")+"'";
 const phpHost=docStaticPhpHost+'\nrequire_once '+phpString(phpPath)+';\n'+
  '$GLOBALS["__miraHost"]["doc encode checkpoint:"]=static fn(array $value):string=>\\Mira\\TypedData\\encodeJson($value,json_decode('+phpString(JSON.stringify(schema))+',true,512,JSON_THROW_ON_ERROR));\n';
 return {docStaticManifest:JSON.stringify(manifest),docStaticHost:Object.freeze({...docStaticHost,'doc encode checkpoint:':value=>context.MiraTypedData.encodeJson(value,schema)}),docStaticPhpHost:phpHost,schema,codecSource};
}
