import {readFileSync} from 'node:fs';

const fail=message=>{throw Error('Data schema: '+message);};
// Portable wire subset: closed, first-order data only. The checker, not this
// generator, specializes and unifies the actual function signature.
export function requirePortable(schema,depth=0){
  if(!schema||depth>30)fail('Type exceeds wire depth');
  switch(schema.kind){
    case 'Number': case 'Text': case 'Boolean': return;
    case 'List': return requirePortable(schema.item,depth+1);
    case 'Record':
      if(schema.tail!==null||!schema.fields.length)fail('Schema requires nonempty closed records');
      for(const field of schema.fields){
        if(field.optional===true)fail('Optional record fields are not portable: '+field.name);
        if(/^-?\d+$/.test(field.name))fail('nonportable record key '+field.name);
        requirePortable(field.type,depth+1);
      }
      return;
    default: fail('Schema requires concrete data types, got '+schema.kind);
  }
}

// Adapt the validated compiler JSON to the emitter's closed input record.
// Keep name checks here: this is the trusted source-emission boundary.
export function createDataTypeGraph(schema){
  requirePortable(schema);
  const nodes=[];
  function visit(node){
    const fields=node.kind==='Record'?node.fields.map(field=>{
      if(typeof field.name!=='string'||!/^[a-z][a-z0-9_]*( [a-z][a-z0-9_]*)*$/.test(field.name))
        fail('Unsupported Mira field name: '+field.name);
      return {name:field.name,child:visit(field.type)};
    }):[];
    const child=node.kind==='List'?visit(node.item):0;
    const ordinal=nodes.length;
    nodes.push({kind:node.kind,fields,child});
    return ordinal;
  }
  const root=visit(schema);
  return {root,nodes};
}

const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
export const dataTypeEmitterResultName='__miraModule_v_'+Buffer.from('Data Type Emitter / result').toString('hex').toUpperCase();
export function compileDataTypeEmitter(compiler,target='js'){
  const source=read('scripts/data-type-emitter.mira');
  const modules=JSON.stringify({
    'Services / Text':read('lib/text/Services/Text.mira'),
    'Providers / Text Extern':read('lib/text/Providers/Text Extern.mira')
  });
  const result=compiler.compile(source,target,JSON.stringify({allowExterns:true}),false,modules,true,true,
    JSON.stringify({'Services / Text':{provider:'Providers / Text Extern'}}));
  if(!result.ok)throw Error('Data type emitter: '+result.message);
  return result.output;
}
const emitters=new WeakMap();
export function miraDataType(schema,compiler){
  const graph=createDataTypeGraph(schema);
  let emit=emitters.get(compiler);
  if(!emit){
    const output=compileDataTypeEmitter(compiler);
    emit=new Function(output+'\nreturn '+dataTypeEmitterResultName+'.render;')();
    emitters.set(compiler,emit);
  }
  return emit(graph);
}
