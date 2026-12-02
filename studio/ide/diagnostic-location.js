// Compiler locations are one-based; a file may be the logical module key
// supplied to the compiler or an exact workspace path. Never match basenames.
export function diagnosticPath(diagnostic,active,files,logical){
 if(!diagnostic)return null;
 if(!diagnostic.file)return active;
 const matches=files.filter(f=>f.path===diagnostic.file||logical(f.path)===diagnostic.file);
 return matches.length===1?matches[0].path:null;
}
export function diagnosticRange(doc,d){
 if(!d)return null;
 function offset(line,column){
  if(!Number.isInteger(line)||line<1||line>doc.lines||!Number.isInteger(column)||column<1)return null;
  const row=doc.line(line);
  return column<=row.length+1?row.from+column-1:null;
 }
 const from=offset(d.line,d.column);
 if(from===null)return null;
 const end=offset(d.endLine,d.endColumn);
 return {from,to:end!==null&&end>=from?end:from};
}

// Only propose a change to the actual field-access operator identified by the
// checker anchor and the canonical lexer. Never scan text for a lookalike.
export function optionalAccessEdit(doc,diagnostic,tokens){
 if(diagnostic?.kind!=='optional_field_access'||!Array.isArray(tokens))return null;
 const i=tokens.findIndex(t=>t.line===diagnostic.line&&t.column===diagnostic.column);
 if(i<=0)return null;
 const key=tokens[i],op=tokens[i-1];
 if(!['Word','Text'].includes(key.kind)||op.kind!=='Symbol'||op.value!=='~')return null;
 const range=diagnosticRange(doc,{line:op.line,column:op.column,endLine:op.line,endColumn:op.column+1});
 if(!range||doc.sliceString(range.from,range.to)!=='~')return null;
 return {...range,insert:'~?'};
}
