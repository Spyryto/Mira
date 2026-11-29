// Boundary only: adapt nullable JSON fields, split lines, bind string primitives.
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {runInNewContext} from 'node:vm';
export function renderUsage(root,compiler,index){
 const source=readFileSync(resolve(root,'docs/usage/view.mira'),'utf8');
 const host=readFileSync(resolve(root,'docs/usage/host.json'),'utf8');
 const rows=index.occurrences.map(row=>({
  symbolId:row.symbolId,symbol:row.symbol,category:row.category,kind:row.kind,
  caller:row.caller??'(espressione al livello principale)',file:row.file,line:row.line,column:row.column,
  contextStart:row.contextStart,lines:row.source.split('\n'),
  url:typeof row.url==='string'&&/^https:\/\/github\.com\/Spyryto\/Mira\/blob\/[0-9a-f]{40}\//.test(row.url)?row.url:''
 }));
 const compiled=compiler.compile(source,'js',host,false,null,true);
 if(!compiled.ok)throw Error('Mira Usage view: '+compiled.message);
 const context={__miraHost:{
  'usage rows':rows,
  'join text:':parts=>parts.join(''),
  'escape html:':value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'","&#39;"),
  'show number:':value=>String(value)
 }};
 const body=runInNewContext(compiled.output+'\nresult',context,{timeout:10000});
 if(typeof body!=='string')throw Error('Usage view must produce Text');
 return body;
}
