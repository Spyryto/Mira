import {requirePortable} from './data-schema.mjs';
import {textEmitter} from './text-emitter.mjs';

// The native build boundary validates, escapes and interns the schema DAG.
// The checked Mira emitter turns integer node identities into the source plan.
const phpKey=value=>'"'+Array.from(Buffer.from(value,'utf8'),b=>'\\x'+b.toString(16).padStart(2,'0')).join('')+'"';
export function createJsonValidatorGraph(schema){
  requirePortable(schema);
  const nodes=[],seen=new Map();
  function visit(type){
    const key=JSON.stringify(type);
    if(seen.has(key))return seen.get(key);
    const children=type.kind==='List'?[visit(type.item)]:type.kind==='Record'?type.fields.map(f=>{
      if(typeof f.name!=='string'||/[\uD800-\uDFFF]/u.test(f.name))throw Error('Nonportable JSON validator field');
      return visit(f.type);
    }):[];
    const ordinal=nodes.length;
    nodes.push({ordinal,kind:type.kind,children,
      fields:type.kind==='Record'?type.fields.map((f,i)=>({'js key':JSON.stringify(f.name),'php key':phpKey(f.name),child:children[i]})):[],
      child:type.kind==='List'?children[0]:0
    });
    seen.set(key,ordinal);return ordinal;
  }
  const root=visit(schema),source=JSON.stringify(schema);
  return {root,nodes,'schema js':source,'schema php':phpKey(source)};
}

const emitter=textEmitter({path:'scripts/json-validator-emitter.mira',module:'Validator Emitter',label:'JSON validator emitter'});
export const emitterResultName=emitter.resultName;
export const compileJsonValidatorEmitter=emitter.compile;
export function generateJsonValidator(schema,compiler){
  return emitter.render(compiler,createJsonValidatorGraph(schema));
}
