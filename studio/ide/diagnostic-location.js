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
