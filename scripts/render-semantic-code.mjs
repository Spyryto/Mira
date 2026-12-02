// Host-side projection only: the compiler owns every range and category.
// Ranges refer to the unchanged JS source string (one-based UTF-16 columns).
const kinds=new Set(['comment','string','number','boolean','placeholder','word','operator','punctuation','selector-native','selector-declared','selector-host','selector-declaration','binding-parameter','binding-local','binding-global']);
const escape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function renderSemanticCode(source,report,{idPrefix}={}){
 if(idPrefix!==undefined&&(!/^[A-Za-z][A-Za-z0-9_-]*$/.test(idPrefix)))throw Error('Invalid semantic block id');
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
 // Links target only verified declaration ranges in this exact snippet.
 const key=d=>d&&d.file===null&&Number.isInteger(d.line)&&Number.isInteger(d.column)?d.line+':'+d.column:null;
 const targetId=d=>idPrefix+'-decl-'+d.line+'-'+d.column;
 const targets=new Map();
 if(idPrefix)for(const range of report.ranges){
  const k=key(range.declaration);
  if(k&&range.usage==='declaration'&&range.line===range.declaration.line&&range.column===range.declaration.column){
   if(targets.has(k))throw Error('Duplicate semantic declaration');
   targets.set(k,range);
  }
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
  const target=targets.get(key(range.declaration));
  const destination=target&&target.symbol===range.symbol?targetId(target.declaration):null;
  const isDefinition=destination&&target===range;
  const isLink=destination&&range.usage!=='declaration'&&(range.kind==='selector-declared'||range.kind.startsWith('binding-'));
  // Stable only within this source snapshot. Binding IDs distinguish shadowing;
  // selectors share canonical identity across their declaration and uses.
  const category=range.kind==='selector-declaration'?'selector-declared':range.kind;
  const semanticKey=typeof range.bindingId==='string'?JSON.stringify(['binding',range.bindingId]):
    category.startsWith('selector-')&&typeof range.symbol==='string'?JSON.stringify([category,range.symbol]):null;
  const location=range.declaration;
  const metadata=idPrefix&&semanticKey&&typeof range.symbol==='string'?{
   key:semanticKey,symbol:range.symbol,role:range.kind+' · '+range.usage,
   type:typeof range.inferredType==='string'?'Tipo ('+range.typeRole+'): '+range.inferredType:'',
   declaration:location?'Dichiarazione: '+(location.file??'questo sorgente')+' · '+location.line+':'+location.column:''
  }:null;
  const data=metadata?Object.entries(metadata).map(([k,v])=>' data-semantic-'+k+'="'+escape(v)+'"').join(''):'';
  const attrs=' class="mira-semantic-'+range.kind+'"'+(title?' title="'+escape(title)+'"':'')+data;
  if(isLink)parts.push('<a'+attrs+' href="#'+destination+'">'+value+'</a>');
  else if(range.kind==='word'&&!title&&!isDefinition)parts.push(value);
  else parts.push('<span'+attrs+(isDefinition?' id="'+destination+'" tabindex="-1"':'')+'>'+value+'</span>');
  last=end;
 }
 parts.push(escape(source.slice(last)));
 return parts.join('');
}
