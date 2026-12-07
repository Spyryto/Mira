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

// Render only the existing portable data algebra. This is a source emission
// boundary, not a second type checker. The compiler checks the emitted module.
export function miraDataType(schema){
  requirePortable(schema);
  function emit(node){
    switch(node.kind){
      case 'Number': case 'Text': case 'Boolean': return node.kind;
      case 'List': return '['+emit(node.item)+']';
      case 'Record': return '{'+node.fields.map(field=>{
        // Fail closed on keys outside the supported Mira field-name syntax.
        // Reserved tokens and all other syntax are checked by the compiler.
        if(typeof field.name!=='string'||!/^[a-z][a-z0-9_]*( [a-z][a-z0-9_]*)*$/.test(field.name))
          fail('Unsupported Mira field name: '+field.name);
        return field.name+': '+emit(field.type);
      }).join(', ')+'}';
      default: fail('Unsupported Mira data type: '+node.kind);
    }
  }
  return emit(schema);
}
