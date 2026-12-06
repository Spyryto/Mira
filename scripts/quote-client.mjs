import assert from 'node:assert/strict';
import {miraDataType} from './data-schema.mjs';

// Reuse compiler reports on both sides; no independently parsed type syntax.
// The server's existing portable schema and integer policy remain authoritative.
export function buildQuoteClient(compiler,source,effectSource,contract){
  const schema=JSON.parse(contract.schemas).methods['ledger.quote'];
  if(!schema)throw Error('Missing typed quote contract');
  const typesSource='module Services / Quote Types;\ninterface\n'+
    'Quote Parameters := '+miraDataType(schema.parameters)+';\n'+
    'Quote Reply := '+miraDataType(schema.result)+';\nimplementation\n';
  const modules=JSON.stringify({'Data / Effects':effectSource,'Services / Quote Types':typesSource});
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
  for(const target of ['js','php']){
    const compiled=compiler.compile(source,target,null,false,modules,true,true);
    if(!compiled.ok)throw Error('Quote client '+target+': '+compiled.message);
    output[target]=compiled.output;
  }
  return {...output,modules,typesSource};
}
