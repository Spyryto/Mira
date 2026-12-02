// Host-side projection only: the compiler owns every range and category.
// Ranges refer to the unchanged JS source string (one-based UTF-16 columns).
const kinds=new Set(['comment','string','number','boolean','placeholder','word','operator','punctuation','selector-native','selector-declared','selector-host','binding-parameter','binding-local','binding-global']);
const escape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function renderSemanticCode(source,report){
 if(report?.schemaVersion!==1||!Array.isArray(report.ranges))throw Error('Invalid semantic report');
 const starts=[0];
 for(let i=0;i<source.length;i++)if(source[i]==='\n')starts.push(i+1);
 function offset(line,column){
  if(!Number.isInteger(line)||line<1||line>starts.length||!Number.isInteger(column)||column<1)throw Error('Invalid semantic position');
  const end=line<starts.length?starts[line]-1:source.length;
  const at=starts[line-1]+column-1;
  if(at>end)throw Error('Semantic column out of bounds');
  return at;
 }
 let last=0;
 const parts=[];
 for(const range of report.ranges){
  if(!kinds.has(range.kind))throw Error('Invalid semantic category');
  const start=offset(range.line,range.column),end=offset(range.endLine,range.endColumn);
  if(start<last||end<=start)throw Error('Invalid or overlapping semantic range');
  parts.push(escape(source.slice(last,start)));
  const value=escape(source.slice(start,end));
  const title=[typeof range.symbol==='string'?range.symbol:null,typeof range.inferredType==='string'?'Tipo ('+range.typeRole+'): '+range.inferredType:null].filter(Boolean).join(' · ');
  if(range.kind==='word'&&!title)parts.push(value);
  else parts.push('<span class="mira-semantic-'+range.kind+'"'+(title?' title="'+escape(title)+'"':'')+'>'+value+'</span>');
  last=end;
 }
 parts.push(escape(source.slice(last)));
 return parts.join('');
}
