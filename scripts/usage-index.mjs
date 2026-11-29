// Host boundary: compose the same source units as their executable fixtures,
// map compiler anchors to original files, attach provenance and deduplicate.
// No selector discovery by textual search.
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';

export function buildUsageIndex(root,compiler){
 const read=file=>readFileSync(resolve(root,file),'utf8');
 const manifest=JSON.parse(read('catalog/manifest.json'));
 const units=[
  {id:'graph',files:['lib/graph/graph.mira']},
  {id:'knowledge',files:['lib/graph/graph.mira','docs/knowledge/model.mira','docs/knowledge/pilot.mira']},
  {id:'usage-view',files:['docs/usage/view.mira'],host:'docs/usage/host.json'},
  ...manifest.examples.map(e=>({id:'catalog:'+e.id,files:[...(e.library?[e.library]:[]),e.path],host:e.host,feature:e.feature,negative:e.expect.kind==='error'}))
 ];
 const git=spawnSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'});
 const revision=git.status===0&&/^[0-9a-f]{40}$/.test(git.stdout.trim())?git.stdout.trim():null;
 const files=new Map(),occurrences=new Map(),coverage=[];
 function load(file){
  if(files.has(file))return files.get(file);
  const source=read(file),lines=source.split(/\r?\n/);
  const sha256=createHash('sha256').update(source,'utf8').digest('hex');
  const snapshot=revision?spawnSync('git',['show',revision+':'+file],{cwd:root,encoding:'utf8'}):null;
  const pinned=snapshot?.status===0&&snapshot.stdout===source?revision:null;
  const entry={file,source,lines,sha256,revision:pinned,occurrences:0};
  files.set(file,entry);return entry;
 }
 for(const unit of units){
  if(unit.negative){coverage.push({id:unit.id,status:'expected-invalid',files:unit.files});continue}
  // Each preceding fragment is followed by one newline, just as in the
  // catalog and knowledge harness. Empty trailing lines remain significant.
  let offset=0;
  const spans=unit.files.map(file=>{const data=load(file),span={data,start:offset+1,end:offset+data.lines.length};offset+=data.lines.length;return span});
  const source=spans.map(s=>s.data.source).join('\n');
  const response=compiler.usages(source,unit.host?read(unit.host):undefined);
  if(!response.ok)throw Error('Usage index '+unit.id+': '+response.message);
  const report=JSON.parse(response.output);
  if(report.schemaVersion!==1||!Array.isArray(report.occurrences))throw Error('Invalid usage report '+unit.id);
  function locate(anchor){
   if(anchor.file!==null){
    // The bridge resolves these built-in legacy resources by exact path.
    // Reject unmapped module names rather than inventing physical paths.
    if(!['lib/gui.mira','lib/gui-typed-styles.mira','lib/grammar.mira'].includes(anchor.file))throw Error('Unmapped imported source '+anchor.file+' in '+unit.id);
    return {data:load(anchor.file),line:anchor.line};
   }
   const span=spans.find(s=>anchor.line>=s.start&&anchor.line<=s.end);
   if(!span)throw Error('Unmapped composed source line '+anchor.line+' in '+unit.id);
   return {data:span.data,line:anchor.line-span.start+1};
  }
  for(const row of report.occurrences){
   const {data,line}=locate(row),{file,lines,sha256,revision:pinned}=data;
   if(!Number.isInteger(line)||line<1||line>lines.length||!Number.isInteger(row.column)||row.column<1)throw Error('Invalid source anchor '+file);
   const contextStart=Math.max(1,line-5),contextEnd=Math.min(lines.length,line+5);
   const decl=row.declaration===null?null:locate(row.declaration);
   const declaration=decl===null?null:{...row.declaration,file:decl.data.file,line:decl.line};
   const symbolId=row.category==='native'?'native:'+row.symbol
       :row.category==='declared'&&declaration?'declared:'+declaration.file+':'+row.symbol
       :row.category+':'+(unit.host??file)+':'+row.symbol;
   const key=JSON.stringify([file,line,row.column,row.kind,symbolId,row.caller]);
   const feature=unit.feature&&file===unit.files.at(-1)?unit.feature:null;
   if(occurrences.has(key)){
    const prev=occurrences.get(key);prev.units.push(unit.id);
    if(feature&&!prev.features.includes(feature))prev.features.push(feature);
    continue;
   }
   data.occurrences++;
   occurrences.set(key,{...row,occurrenceId:key,file,line,endLine:line+(row.endLine-row.line),declaration,symbolId,revision:pinned,sha256,contextStart,contextEnd,
    source:lines.slice(contextStart-1,contextEnd).join('\n'),
    url:pinned?'https://github.com/Spyryto/Mira/blob/'+pinned+'/'+file+'#L'+contextStart+'-L'+contextEnd:null,
    units:[unit.id],features:feature?[feature]:[]});
  }
  coverage.push({id:unit.id,status:'parsed',files:unit.files});
 }
 const result={schemaVersion:2,scope:'catalog-and-real-programs',revision,files:[...files.values()].map(({source,lines,...file})=>file),coverage,occurrences:[...occurrences.values()]};
 console.log('Usage Index: '+result.files.length+' source files, '+result.occurrences.length+' unique occurrences; '+coverage.filter(x=>x.status==='parsed').length+' parsed units, '+coverage.filter(x=>x.status==='expected-invalid').length+' expected-invalid.');
 return result;
}
