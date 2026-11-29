// Compilation, process execution, serialization and timing only.
// All production graph operations and knowledge projection are Mira source.
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {performance} from 'node:perf_hooks';
import {resolve} from 'node:path';
export const outputDir=resolve('dist/knowledge');
export const library=readFileSync('lib/graph/graph.mira','utf8');
export const knowledgeModel=readFileSync('docs/knowledge/model.mira','utf8');
export const pilot=readFileSync('docs/knowledge/pilot.mira','utf8');
export function runProcess(command,args){
  const r=spawnSync(command,args,{encoding:'utf8',maxBuffer:16*1024*1024});
  if(r.error)throw r.error;
  return r;
}
export function compile(source,target,name){
  mkdirSync(outputDir,{recursive:true});
  const input=resolve(outputDir,name+'.mira');writeFileSync(input,source);
  const before=performance.now();
  const r=runProcess('node',['dist/mira.cjs',input,target,'--checked']);
  return {...r,compileMs:performance.now()-before};
}
export function execute(source,target,name){
  const c=compile(source,target,name);
  if(c.status!==0)throw Error(target+': '+c.stderr);
  const path=resolve(outputDir,name+(target==='js'?'.mjs':'.php'));
  writeFileSync(path,c.stdout+(target==='js'?'\nconsole.log(JSON.stringify(result));\n':'\necho json_encode($result, JSON_THROW_ON_ERROR);\n'));
  const before=performance.now();
  const r=runProcess(target==='js'?'node':'php',[path]);
  const processMs=performance.now()-before;
  if(r.status!==0)throw Error(target+': '+r.stderr);
  return {value:JSON.parse(r.stdout),compileMs:c.compileMs,processMs,bytes:Buffer.byteLength(c.stdout)};
}
