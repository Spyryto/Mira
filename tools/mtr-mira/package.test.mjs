import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,readdirSync,mkdtempSync,rmSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import * as sdk from './release-sdk.mjs';

const dir=resolve(process.argv[2]);
const read=name=>readFileSync(join(dir,name));
const files=['mtr.mjs','mtr','mtr.cmd','QUICKSTART.txt','build.json'];
assert.deepEqual(readdirSync(dir).sort(),[...files,'SHA256SUMS'].sort());
const sums=files.map(name=>createHash('sha256').update(read(name)).digest('hex')+'  '+name+'\n').join('');
assert.equal(read('SHA256SUMS').toString(),sums);
const meta=JSON.parse(read('build.json'));
assert.deepEqual(meta.sdk,{...sdk});
if(process.env.GITHUB_SHA)assert.equal(meta.revision,process.env.GITHUB_SHA);
if(process.env.MTR_PR_HEAD)assert.equal(meta.head,process.env.MTR_PR_HEAD);
const cwd=mkdtempSync(join(tmpdir(),'MTR clean Ω '));
try{
  const env={...process.env,HOME:cwd,USERPROFILE:cwd};
  for(const name of Object.keys(env))if(/^(MIRA_|MTR_|NODE_OPTIONS)/i.test(name))delete env[name];
  const r=spawnSync(process.execPath,[join(dir,'mtr.mjs'),'status','123'],{env,cwd,encoding:'utf8'});
  assert.equal(r.status,1,r.stderr);
  assert.match(r.stdout,/No local submission/);
  assert.deepEqual(readdirSync(cwd),[]);
  console.log('Clean workspace OK',process.platform,meta.head,meta.revision,sums);
}finally{rmSync(cwd,{recursive:true,force:true});}
