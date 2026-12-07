import assert from 'node:assert/strict';
import {generateRpcClientModules} from './rpc-client-modules.mjs';
import {commandRequirements} from './command-requirements.mjs';

// Reuse compiler reports on both sides; no independently parsed type syntax.
// The server's existing portable schema and integer policy remain authoritative.
export function buildQuoteClient(compiler,source,effectSource,contract){
  const schema=JSON.parse(contract.schemas).methods['ledger.quote'];
  if(!schema)throw Error('Missing typed quote contract');
  const {modules,generated,commandSource,commandTags}=generateRpcClientModules(compiler,contract,effectSource);
  const typesSource=generated.quote?.source;
  if(!typesSource)throw Error('Missing quote capability');
  const report=compiler.interfaces(source,null,modules);
  if(!report.ok)throw Error('Quote client: '+report.message);
  const surface=JSON.parse(report.output).interfaces.find(x=>x.module==='App')?.surface;
  if(!surface)throw Error('Missing checked quote client interface');
  const signature=name=>surface.symbols.find(s=>s.name===name)?.schema;
  const request=signature('quote request:'),reply=signature('quote total:');
  assert.equal(request?.kind,'Function','Quote request signature');
  assert.equal(reply?.kind,'Function','Quote reply signature');
  assert.deepEqual(request.parameters,[schema.parameters],'Quote request schema drift');
  assert.deepEqual(reply.parameters,[schema.result],'Quote reply schema drift');
  const output={};
  let requirements;
  for(const target of ['js','php']){
    const compiled=compiler.compile(source,target,null,true,modules,true,true);
    if(!compiled.ok)throw Error('Quote client '+target+': '+compiled.message);
    const current=commandRequirements(compiled,commandTags);
    if(requirements)assert.deepEqual(current,requirements,'Command requirements JS/PHP drift');
    else requirements=current;
    output[target]=compiled.output;
  }
  return {...output,modules,typesSource,generated,commandSource,commandTags,requirements};
}
