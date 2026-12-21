import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyReleaseCI} from './sdk-release-gate.mjs';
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
