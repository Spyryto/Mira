// Measurements are data inputs to documentation, never a build side effect.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
export const measurementsPath=resolve(root,'dist/doc-measurements.json');
// Different measured reports at the same commit are different offline assets.
export function docMeasurementBuildId(baseId,bytes){
  return bytes===null?baseId:baseId+'-measured-'+createHash('sha256').update(bytes).digest('hex').slice(0,16);
}
export function measurementIdentity(){
  const revision=execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim();
  const sha=createHash('sha256');
  // Include tracked inputs, their current working-tree bytes and names. Do not
  // hash generated documentation or dist, which are outputs of the build.
  const paths=execFileSync('git',['ls-files','-z','--','src','lib','runtime','examples','scripts','test/fixtures','studio.hxml','package.json','docs/mira-doc'],{cwd:root,encoding:'utf8',maxBuffer:16*1024*1024}).split('\0').filter(Boolean).sort();
  for(const path of paths){
    sha.update(JSON.stringify(path));
    sha.update(createHash('sha256').update(readFileSync(resolve(root,path))).digest());
  }
  return {revision,inputsSha256:sha.digest('hex'),compilerSha256:createHash('sha256').update(readFileSync(resolve(root,'dist/studio/compiler.js'))).digest('hex')};
}
export function validateMeasurementIdentity(evidence,identity){
  assert.equal(evidence.schemaVersion,1,'Unknown measurement bundle schema');
  for(const key of ['revision','inputsSha256','compilerSha256'])
    assert.equal(evidence[key],identity[key],'Stale documentation measurements: '+key);
  for(const key of ['storage','json','text']){
    assert.equal(evidence[key]?.status,'measured','Missing measured '+key+' report');
    assert.equal(evidence[key].revision,identity.revision,'Report revision mismatch: '+key);
    if(evidence[key].environment?.revision!=null)
      assert.equal(evidence[key].environment.revision,identity.revision,'Environment revision mismatch: '+key);
  }
  return evidence;
}
export function readDocMeasurements(){
  return validateMeasurementIdentity(JSON.parse(readFileSync(measurementsPath,'utf8')),measurementIdentity());
}
