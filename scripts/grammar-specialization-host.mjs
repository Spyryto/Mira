// Transitional build transport only. All plan construction, AST generation,
// printing and dispatch semantics are owned by Mira.
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {runInNewContext} from 'node:vm';
import {loadProject,buildProject} from './project.mjs';

export const grammarSpecializationPath='lib/syntax-grammar-specialization.mira';
export const grammarGeneratedPath='generated/rtn-dispatch.mira';
export const grammarCompiledPath='lib/syntax-grammar-compiled.mira';

export function buildGrammarSpecialization(root,bridge,modules){
  const supplied=typeof modules==='string'?JSON.parse(modules):modules;
  const source=readFileSync(resolve(root,grammarSpecializationPath),'utf8');
  const planModules=JSON.stringify({...supplied,[grammarSpecializationPath]:source});
  const fixture=readFileSync(resolve(root,'test/fixtures/syntax-grammar-dispatch-plan.mira'),'utf8');
  const compiled=bridge.compile(fixture,'js','{}',false,planModules,true,true);
  if(!compiled.ok)throw Error('Grammar dispatch plan: '+compiled.message);
  const plan=JSON.parse(JSON.stringify(runInNewContext(compiled.output+'\nresult',{})));
  if(plan.issue)throw Error('Grammar dispatch plan: '+plan.issue);
  const project=buildProject(bridge,loadProject(resolve(root,'test/fixtures/grammar-specialization/mira.project.json')));
  const name='__miraModule_v_417070202F20726573756C74';
  const generate=runInNewContext(project.js+'\n'+name,{TextEncoder});
  const generated=JSON.parse(JSON.stringify(generate(plan)));
  if(generated.issue||!generated.source||!generated.moduleSource)throw Error('Grammar AST generation: '+generated.issue);
  return {plan,generated,project,name,modules:JSON.stringify({...JSON.parse(planModules),[grammarGeneratedPath]:generated.moduleSource,[grammarCompiledPath]:readFileSync(resolve(root,grammarCompiledPath),'utf8')})};
}
