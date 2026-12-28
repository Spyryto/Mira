import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,readdirSync,mkdtempSync,rmSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import * as sdk from './release-sdk.mjs';

const dir=resolve(process.argv[2]);
const read=name=>readFileSync(join(dir,name));
const files=["mtr.mjs","mtr","mtr.cmd","install.sh","install.bat","QUICKSTART.txt","build.json"];
assert.deepEqual(readdirSync(dir).sort(),[...files,'SHA256SUMS'].sort());
const sums=files.map(name=>createHash('sha256').update(read(name)).digest('hex')+'  '+name+'\n').join('');
assert.equal(read('SHA256SUMS').toString(),sums);
const meta=JSON.parse(read('build.json'));
assert.ok(read('QUICKSTART.txt').toString().includes(meta.guide));
if(process.env.MTR_PR_HEAD)assert.ok(meta.guide.includes('/'+meta.head+'-') && meta.guide.endsWith('/docs/mtr/'));
if(process.env.MTR_TRUSTED_SUMS!==undefined)
  assert.equal(createHash('sha256').update(read('SHA256SUMS')).digest('hex'),process.env.MTR_TRUSTED_SUMS);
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
