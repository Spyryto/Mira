import {requirePortable} from '../../scripts/data-schema.mjs';

// Trusted canonical compiler schema, never data supplied by the JSON sender.
// Generate standalone validators and optional schema-bound host modules.
const phpKey=value=>'"'+Array.from(Buffer.from(value,'utf8'),b=>'\\x'+b.toString(16).padStart(2,'0')).join('')+'"';
export function referenceJsonValidator(schema){
  requirePortable(schema);
  const nodes=[],seen=new Map();
  function visit(type){
    const key=JSON.stringify(type);
    if(seen.has(key))return seen.get(key);
    const children=type.kind==='List'?[visit(type.item)]:type.kind==='Record'?type.fields.map(f=>{
      if(typeof f.name!=='string'||/[\uD800-\uDFFF]/u.test(f.name))throw Error('Nonportable JSON validator field');
      return visit(f.type);
    }):[];
    const name='v'+nodes.length;
    nodes.push({name,type,children});seen.set(key,name);return name;
  }
  const root=visit(schema);
  const js=[],php=[];
  for(const {name,type,children} of nodes){
    let j,p;
    switch(type.kind){
      case 'Number':
        j='return typeof value==="number"&&Number.isFinite(value)&&(!Number.isInteger(value)||Number.isSafeInteger(value));';
        p='return (is_int($value)||is_float($value))&&is_finite((float)$value)&&(floor((float)$value)!==(float)$value||abs($value)<=9007199254740991);';
        break;
      case 'Text':
        j='return typeof value==="string"&&!/[\\uD800-\\uDFFF]/u.test(value);';
        p="return is_string($value)&&preg_match('//u',$value)===1;";
        break;
      case 'Boolean':
        j='return typeof value==="boolean";';p='return is_bool($value);';break;
      case 'List':
        j='if(!Array.isArray(value)||Object.keys(value).length!==value.length)return false;for(let i=0;i<value.length;i++)if(!Object.hasOwn(value,i)||!'+children[0]+'(value[i]))return false;return true;';
        p='if(!is_array($value)||!array_is_list($value))return false;foreach($value as $item)if(!$'+children[0]+'($item))return false;return true;';
        break;
      case 'Record': {
        const jc=type.fields.map((f,i)=>{const k=JSON.stringify(f.name);return 'Object.hasOwn(value,'+k+')&&'+children[i]+'(value['+k+'])';});
        const pc=type.fields.map((f,i)=>{const k=phpKey(f.name);return 'array_key_exists('+k+',$value)&&$'+children[i]+'($value['+k+'])';});
        j='if(value===null||typeof value!=="object"||Array.isArray(value))return false;const proto=Object.getPrototypeOf(value);return (proto===null||Object.getPrototypeOf(proto)===null)&&Object.keys(value).length==='+type.fields.length+'&&'+jc.join('&&')+';';
        p='return is_array($value)&&!array_is_list($value)&&count($value)==='+type.fields.length+'&&'+pc.join('&&')+';';
        break;
      }
      default:throw Error('Unsupported JSON validator type '+type.kind);
    }
    const captures=[...new Set(children)].map(n=>'$'+n);
    js.push('  function '+name+'(value){'+j+'}');
    php.push('    $'+name+'=static function($value)'+(captures.length?' use ('+captures.join(',')+')':'')+': bool {'+p+'};');
  }
  const standalone={
    js:'export default (()=>{\n'+js.join('\n')+'\n  return '+root+';\n})();\n',
    php:'<?php\ndeclare(strict_types=1);\nreturn (static function(){\n'+php.join('\n')+'\n    return $'+root+';\n})();\n',
    nodes:nodes.length
  };
  // The trusted module carries the exact schema used at generation time.
  // The host rejects a mismatched bundle before exposing capabilities.
  return {...standalone,
    jsBundle:'const validate = '+standalone.js.replace(/^export default /,'')+'export default {schema:'+JSON.stringify(schema)+',validate};\n',
    phpBundle:standalone.php.replace('return (static function(){','$validate = (static function(){')+'return ["schema"=>json_decode('+phpKey(JSON.stringify(schema))+',true,512,JSON_THROW_ON_ERROR),"validate"=>$validate];\n'
  };
}
