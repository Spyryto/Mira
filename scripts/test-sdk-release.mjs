import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,rmSync,readFileSync,mkdirSync,renameSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyReleaseCI,verifyPortable} from './sdk-release-gate.mjs';
const sha='a'.repeat(40);
const run=(name,patch={})=>({id:1,path:'.github/workflows/'+name,head_sha:sha,head_branch:'main',event:'push',status:'completed',conclusion:'success',...patch});
const core=['ci.yml','fullstack.yml','studio-pages.yml'].map(name=>run(name));
const verify=(runs)=>verifyReleaseCI([{workflow_runs:runs}],sha);
test('release gate accepts exact green core and optional CI',()=>{
  assert.equal(verify(core),true);
  assert.equal(verify([...core,run('performance.yml'),run('reference.yml')]),true);
  assert.equal(verifyReleaseCI([{workflow_runs:core.slice(0,1)},{workflow_runs:core.slice(1)}],sha),true);
});
test('release gate rejects absent, foreign, or non-push core evidence',()=>{
  assert.throws(()=>verify(core.slice(1)),/Missing main push CI/);
  for(const patch of [{head_sha:'b'.repeat(40)},{head_branch:'feature'},{event:'pull_request'}])
    assert.throws(()=>verify([run('ci.yml',patch),...core.slice(1)]),/Missing main push CI/);
  assert.throws(()=>verifyReleaseCI([],sha),/Invalid release CI evidence/);
});
test('release gate rejects failed, skipped or pending applicable runs and stale success',()=>{
  for(const patch of [{conclusion:'failure'},{conclusion:'skipped'},{status:'in_progress',conclusion:null}])
    for(const name of ['ci.yml','performance.yml','reference.yml'])
      assert.throws(()=>verify([...core,run(name,{id:2,...patch})]),/not green/);
  assert.equal(verify([...core,run('ci.yml',{id:0,conclusion:'failure'})]),true);
});

test('release assets must match package version, revision and tested ZIP bytes',t=>{
  const root=mkdtempSync(join(tmpdir(),'sdk release '));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const dir=join(root,'assets');
  mkdirSync(dir);
  const version='0.110', zip=join(dir,'mira-sdk-'+version+'.zip');
  writeFileSync(join(root,'sdk-version.json'),JSON.stringify({version,revision:sha}));
  if(process.platform==='win32')execFileSync('7z',['a',zip,'sdk-version.json'],{cwd:root});
  else execFileSync('zip',['-q',zip,'sdk-version.json'],{cwd:root});
  const digest=createHash('sha256').update(readFileSync(zip)).digest('hex');
  writeFileSync(zip+'.sha256',digest);
  assert.equal(verifyPortable(dir,version,sha,digest).sha,digest);
  assert.throws(()=>verifyPortable(dir,version,'b'.repeat(40),digest),/provenance/);
  const renamed=join(dir,'mira-sdk-0.111.zip');
  for(const suffix of ['','.sha256'])renameSync(zip+suffix,renamed+suffix);
  assert.throws(()=>verifyPortable(dir,'0.111',sha,digest),/provenance/);
  for(const suffix of ['','.sha256'])renameSync(renamed+suffix,zip+suffix);
  assert.throws(()=>verifyPortable(dir,version,sha,''),/checksum/);
  writeFileSync(zip+'.sha256','0'.repeat(64));
  assert.throws(()=>verifyPortable(dir,version,sha),/checksum/);
  writeFileSync(zip+'.sha256',digest);
  writeFileSync(join(dir,'mira-sdk.json'),'{}');
  assert.throws(()=>verifyPortable(dir,version,sha),/Expected only/);
});
