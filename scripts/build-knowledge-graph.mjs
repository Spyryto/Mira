// I/O and typed boundary only. Graph entities, edges, uniqueness and audit
// are implemented in Mira and run on either target.
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {runInNewContext} from 'node:vm';
import {spawnSync} from 'node:child_process';
export function buildKnowledgeGraph(root,compiler,index,target='js',withView=false){
 const read=path=>readFileSync(resolve(root,path),'utf8');
 const source=['lib/graph/graph.mira','docs/knowledge/model.mira','docs/knowledge/pilot.mira','docs/knowledge/collections.mira','docs/knowledge/history.mira','docs/knowledge/planning.mira','docs/knowledge/usage.mira',...(withView?['docs/knowledge/view.mira']:[])].map(read).join('\n');
 const manifest=JSON.parse(read('catalog/manifest.json'));
 const evolution=JSON.parse(read('docs/evolution/data.json'));
 const evidence=JSON.parse(read('docs/evolution/evidence.json'));
 // Decode/rename source fields, including the nullable merge date.
 // No host constructs graph identities or edges.
 for(const p of evidence.pullRequest){
  if(!['integrata','aperta','chiusa-non-integrata'].includes(p.stato)||
    (p.stato==='integrata' ? typeof p.integrata!=='string'||!p.integrata : p.integrata!==null))
   throw Error('Invalid historical PR state/date: '+p.numero);
 }
 const journeys=JSON.parse(read('docs/journeys/paths.json'));
 const input={
  'historical era rows':evolution.ere.map(e=>({id:e.id,title:e.titolo,dates:e.date,range:e.intervallo,comment:e.commento,versions:e.versioni.map(v=>v.versione)})),
  'historical branch rows':evolution.albero.rami.map(b=>({id:b.id,origin:b.origine,anchor:b.ancoraggio,title:b.titolo,status:b.stato,planned:b.versioneIpotizzata??'',destination:b.destinazione,source:b.fonte,kind:b.tipo,note:b.nota??''})),
  'historical roadmap rows':evolution.roadmap.map(r=>({id:r.id,title:r.titolo,origin:r.origine,status:r.stato,achieved:r.realizzato,remaining:r.daCompletare})),
  'historical journey rows':journeys.percorsi.map(p=>({id:p.id,title:p.titolo,anchor:p.dopo,outcome:p.esito,order:p.ordine,source:p.fonte,prs:p.pr,steps:p.passi.map(s=>s.id)})),
  'historical step rows':journeys.percorsi.flatMap(p=>p.passi.map(s=>({id:s.id,title:s.titolo,questions:s.questioni,resumedBy:s.realizzatoPiuTardi}))),
  'historical branch prs':Object.entries(evidence.prPerRamo).flatMap(([branch,ns])=>ns.map(number=>({branch,number}))),
  'historical branch questions':Object.entries(evidence.questioniPerRamo).flatMap(([branch,qs])=>qs.map(code=>({branch,code}))),
  'historical versions':evolution.ere.flatMap(e=>e.versioni.map(v=>({number:v.versione,description:v.innovazione}))),
  'historical prs':evidence.pullRequest.map(p=>({number:p.numero,title:p.titolo,url:p.url,createdAt:p.creata,mergedAt:p.integrata??'',status:p.stato,version:p.versione,placement:p.collocazione})),
  'historical questions':evidence.questioni.map(q=>({code:q.id,status:q.statoStorico,origin:q.origine,description:q.testo,source:q.fonte})),
  'historical question links':Object.entries(evidence.questioniPerVersione).flatMap(([version,ids])=>ids.map(code=>({version,code}))),
  'indexed files':index.files.map(f=>({file:f.file,sha256:f.sha256,revision:f.revision??''})),
  'indexed occurrences':index.occurrences.map(r=>({occurrenceId:r.occurrenceId,file:r.file,symbolId:r.symbolId,symbol:r.symbol,category:r.category,kind:r.kind,caller:r.caller??'',line:r.line,column:r.column,features:r.features})),
  'indexed features':manifest.features.map(f=>({id:f.id,title:f.title,selectors:f.usageSelectors??[]}))
 };
 const compiled=compiler.compile(source,target,read('docs/knowledge/usage-host.json'),false,null,true);
 if(!compiled.ok)throw Error('Knowledge graph '+target+': '+compiled.message);
 let report;
 if(target==='php'){
  const prefix=String.raw`$GLOBALS["__miraHost"] = json_decode(stream_get_contents(STDIN), true, 512, JSON_THROW_ON_ERROR);
$GLOBALS["__miraHost"]["join text:"] = static fn($parts) => implode("", $parts);
$GLOBALS["__miraHost"]["anchor key:"] = static fn($value) => "node-" . rtrim(strtr(base64_encode($value), "+/", "-_"), "=");
$GLOBALS["__miraHost"]["fragment key:"] = static fn($value) => rawurlencode($value);
$GLOBALS["__miraHost"]["escape html:"] = static fn($value) => str_replace("&#039;", "&#39;", htmlspecialchars($value, ENT_QUOTES | ENT_SUBSTITUTE, "UTF-8"));
$GLOBALS["__miraHost"]["show number:"] = static fn($value) => (string)$value;`;
  const header=/^<\?php\s*declare\(strict_types=1\);/;
  if(!header.test(compiled.output))throw Error('Missing generated PHP strict-types header');
  const code=compiled.output.replace(header,'declare(strict_types=1);\n'+prefix)+(withView?'\n$combinedResult["html"] = $knowledgeHtml;':'')+'\necho json_encode($combinedResult, JSON_THROW_ON_ERROR);';
  // PHP source may exceed the OS limit for a single argv entry.
  // Keep the generated program in a temporary file; stdin carries JSON only.
  const dir=mkdtempSync(resolve(tmpdir(),'mira-knowledge-'));
  try {
   const file=resolve(dir,'graph.php');
   writeFileSync(file,'<?php\n'+code);
   const run=spawnSync('php',[file],{input:JSON.stringify(input),encoding:'utf8',maxBuffer:32*1024*1024,timeout:60000});
   if(run.error||run.status!==0)throw Error('Knowledge PHP: '+[run.error?.message,run.stderr].filter(Boolean).join('\n'));
   report=JSON.parse(run.stdout);
  } finally {rmSync(dir,{recursive:true,force:true});}
 }else{
  const context={__miraHost:{...input,'join text:':parts=>parts.join(''),
   'anchor key:':value=>'node-'+Buffer.from(value,'utf8').toString('base64url'),
   'fragment key:':value=>encodeURIComponent(value).replace(/[!'()*]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase()),
   'escape html:':value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'","&#39;"),
   'show number:':value=>String(value)
  }};
  report=JSON.parse(runInNewContext(compiled.output+(withView?'\nJSON.stringify({...combinedResult,html:knowledgeHtml})':'\nJSON.stringify(combinedResult)'),context,{timeout:30000}));
 }
 if(!report.valid)throw Error('Knowledge graph integrity: '+JSON.stringify(report.audit));
 return {schemaVersion:1,revision:index.revision,...report};
}
