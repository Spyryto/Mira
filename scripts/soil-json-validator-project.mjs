// Deterministic generation, independent of all timing workloads.
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {loadProject,buildProject} from './project.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
export function buildSoilJsonValidator(compiler){
  const project=loadProject(resolve(root,'examples/soil-json/mira.project.json'));
  const {decoder,validator:generated}=buildProject(compiler,project);
  assert.ok(generated,'Expected explicit specialization in the example project');
  return {decoder,generated};
}
