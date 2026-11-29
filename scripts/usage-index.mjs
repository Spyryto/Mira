// Host adapter: source I/O, snapshot provenance and exact context slicing.
// Semantic reference identities/positions come exclusively from the compiler.
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';

export const usageFiles=[
 'lib/graph/graph.mira',
 'catalog/examples/sequence-native-length.mira',
 'catalog/examples/sequence-native-quantifiers.mira',
 'catalog/examples/sequence-native-index.mira',
 'catalog/examples/sequence-native-fold.mira'
];

export function buildUsageIndex(root,compiler){
 const git=spawnSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'});
 const revision=git.status===0&&/^[0-9a-f]{40}$/.test(git.stdout.trim())?git.stdout.trim():null;
 const files=[],occurrences=[];
 for(const file of usageFiles){
  const source=readFileSync(resolve(root,file),'utf8'),lines=source.split(/\r?\n/);
  const sha256=createHash('sha256').update(source,'utf8').digest('hex');
  // Only a byte-identical tracked source gets an immutable Git link.
  const snapshot=revision?spawnSync('git',['show',revision+':'+file],{cwd:root,encoding:'utf8'}):null;
  const pinned=snapshot?.status===0&&snapshot.stdout===source?revision:null;
  const response=compiler.usages(source);
  if(!response.ok)throw Error('Usage index '+file+': '+response.message);
  const report=JSON.parse(response.output);
  if(report.schemaVersion!==1||!Array.isArray(report.occurrences))throw Error('Invalid usage report '+file);
  files.push({file,sha256,revision:pinned,occurrences:report.occurrences.length});
  for(const row of report.occurrences){
   // Pilot inputs are standalone. Fail rather than misattribute an import.
   if(row.file!==null)throw Error('Unexpected imported source '+row.file);
   if(!Number.isInteger(row.line)||row.line<1||row.line>lines.length||!Number.isInteger(row.column)||row.column<1)throw Error('Invalid source anchor '+file);
   const contextStart=Math.max(1,row.line-5),contextEnd=Math.min(lines.length,row.line+5);
   const declaration=row.declaration===null?null:{...row.declaration,file:row.declaration.file??file};
   const symbolId=row.category==='native'?'native:'+row.symbol
       :row.category==='declared'&&declaration?'declared:'+declaration.file+':'+row.symbol
       :row.category+':'+file+':'+row.symbol;
   occurrences.push({...row,file,declaration,symbolId,revision:pinned,sha256,contextStart,contextEnd,
    source:lines.slice(contextStart-1,contextEnd).join('\n'),
    url:pinned?'https://github.com/Spyryto/Mira/blob/'+pinned+'/'+file+'#L'+contextStart+'-L'+contextEnd:null});
  }
 }
 return {schemaVersion:1,scope:'pilot-standalone',revision,files,occurrences};
}
