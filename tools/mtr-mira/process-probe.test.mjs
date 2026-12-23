import {spawn,spawnSync} from 'node:child_process';
import {mkdir,readFile,writeFile,rm} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import assert from 'node:assert/strict';
const root=resolve(import.meta.dirname,'../..');
const sdk=process.env.MIRA_SDK||'/home/agent/.mira/versions/0.110';
const dir=join(root,'tools/mtr-mira',`.tmp-${process.pid}`); await mkdir(dir,{recursive:true});
try {
  const out=join(dir,'probe.mjs');
  const c=spawnSync(process.execPath,[`${sdk}/compiler/mira.cjs`,resolve(root,'tools/mtr-mira/ProcessProbe.mira'),'js',out,'--checked','--host',resolve(root,'tools/mtr-mira/process-host.json'), '--module-root',resolve(root,'tools/mtr-mira'),'--module-root',resolve(root,'lib/common')],{encoding:'utf8'});
  assert.equal(c.status,0,c.stderr||c.stdout);
  const code='const __miraHost={log:value=>{console.log(JSON.stringify(value));return value;}};\n'+await readFile(out,'utf8');
  await writeFile(out,code);
  const events=[];
  const child=spawn(process.execPath,[out],{stdio:['ignore','pipe','pipe']});
  let stderr=''; child.stderr.on('data',b=>stderr+=b);
  const done=new Promise((resolveDone,reject)=>{child.stdout.setEncoding('utf8');child.stdout.on('data',b=>{for(const line of b.split(/\r?\n/)){if(line)try{events.push(JSON.parse(line))}catch(e){reject(e)}}});child.on('error',reject);child.on('close',resolveDone)});
  await done; assert.equal(stderr,'');
  assert.deepEqual(events.filter(x=>x.kind==='line'&&x.stream==='stdout').map(x=>x.line),['alpha','beta']);
  assert.deepEqual(events.filter(x=>x.kind==='line'&&x.stream==='stderr').map(x=>x.line),['warning']);
  assert.equal(events.at(-1).kind,'exit'); assert.equal(events.at(-1).exit,0);
  console.log(JSON.stringify({process:'spawned',stdout:['alpha','beta'],stderr:['warning'],exit:0}));
} finally {await rm(dir,{recursive:true,force:true})}
