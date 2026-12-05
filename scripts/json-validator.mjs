import {requirePortable} from './data-schema.mjs';
import {readFileSync} from 'node:fs';

// The build boundary validates and normalizes the canonical schema.
// Only fixed, escaped literals and internally assigned names enter the Mira emitter.
const phpKey=value=>'"'+Array.from(Buffer.from(value,'utf8'),b=>'\\x'+b.toString(16).padStart(2,'0')).join('')+'"';
export function createJsonValidatorPlan(schema){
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
    nodes.push({
      name,kind:type.kind,'field count':String(type.kind==='Record'?type.fields.length:0),
      fields:type.kind==='Record'?type.fields.map((f,i)=>({'js key':JSON.stringify(f.name),'php key':phpKey(f.name),child:children[i]})):[],
      child:type.kind==='List'?children[0]:'',
      captures:[...new Set(children)].map(n=>'$'+n)
    });
    seen.set(key,name);return name;
  }
  const root=visit(schema),source=JSON.stringify(schema);
  return {root,nodes,'schema js':source,'schema php':phpKey(source)};
}

const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
export const emitterResultName='__miraModule_v_'+Buffer.from('Validator Emitter / result').toString('hex').toUpperCase();
export function compileJsonValidatorEmitter(compiler,target='js'){
  const source=read('scripts/json-validator-emitter.mira');
  const modules=JSON.stringify({
    'Services / Text':read('lib/text/Services/Text.mira'),
    'Providers / Text Extern':read('lib/text/Providers/Text Extern.mira')
  });
  const result=compiler.compile(source,target,JSON.stringify({allowExterns:true}),false,modules,true,true,
    JSON.stringify({'Services / Text':{provider:'Providers / Text Extern'}}));
  if(!result.ok)throw Error('JSON validator emitter: '+result.message);
  return result.output;
}
const emitters=new WeakMap();
export function generateJsonValidator(schema,compiler){
  const plan=createJsonValidatorPlan(schema);
  let emit=emitters.get(compiler);
  if(!emit){
    const output=compileJsonValidatorEmitter(compiler);
    emit=new Function(output+'\nreturn '+emitterResultName+'.render;')();
    emitters.set(compiler,emit);
  }
  return emit(plan);
}
