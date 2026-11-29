// Boundary only: adapt nullable JSON fields, split lines, bind string primitives.
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {runInNewContext} from 'node:vm';
import {spawnSync} from 'node:child_process';
export function renderUsage(root,compiler,index,target='js'){
 const source=readFileSync(resolve(root,'docs/usage/view.mira'),'utf8');
 const host=readFileSync(resolve(root,'docs/usage/host.json'),'utf8');
 const rows=index.occurrences.map(row=>({
  symbolId:row.symbolId,symbol:row.symbol,category:row.category,kind:row.kind,
  caller:row.caller??'(espressione al livello principale)',file:row.file,line:row.line,column:row.column,
  contextStart:row.contextStart,lines:row.source.split('\n'),
  url:typeof row.url==='string'&&/^https:\/\/github\.com\/Spyryto\/Mira\/blob\/[0-9a-f]{40}\//.test(row.url)?row.url:''
 }));
 const compiled=compiler.compile(source,target,host,false,null,true);
 if(!compiled.ok)throw Error('Mira Usage view: '+compiled.message);
 if(target==='php'){
  // JSON travels via stdin, never through command-line arguments.
  const prefix=String.raw`$GLOBALS["__miraHost"] = [
    "usage rows" => json_decode(stream_get_contents(STDIN), true, 512, JSON_THROW_ON_ERROR),
    "join text:" => static fn($parts) => implode("", $parts),
    "escape html:" => static fn($value) => str_replace("&#039;", "&#39;", htmlspecialchars($value, ENT_QUOTES | ENT_SUBSTITUTE, "UTF-8")),
    "show number:" => static fn($value) => (string)$value
  ];`;
  const header=/^<\?php\s*declare\(strict_types=1\);/;
  if(!header.test(compiled.output))throw Error('Missing generated PHP strict-types header');
  const code=compiled.output.replace(header,'declare(strict_types=1);\n'+prefix)+'\necho $result;';
  const run=spawnSync('php',['-r',code],{input:JSON.stringify(rows),encoding:'utf8',maxBuffer:32*1024*1024});
  if(run.error||run.status!==0)throw Error('PHP Usage view: '+[run.error?.message,run.stderr].filter(Boolean).join('\n'));
  return run.stdout;
 }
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
