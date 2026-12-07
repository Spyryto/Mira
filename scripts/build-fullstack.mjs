import {mkdirSync,readFileSync,writeFileSync,copyFileSync} from 'node:fs';
import {resolve,basename} from 'node:path';
import {fileURLToPath} from 'node:url';
import {runInNewContext} from 'node:vm';
import {generateRpcContract} from './rpc-contract.mjs';
import {buildQuoteClient} from './quote-client.mjs';
import {selectCommandAdapters} from './command-adapters.mjs';
import {loadProject,buildProject} from './project.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const target=resolve(root,process.argv[2] ?? 'dist/fullstack');
const pub=resolve(target,'public'), priv=resolve(target,'private');
mkdirSync(pub,{recursive:true}); mkdirSync(priv,{recursive:true});
const read=path=>readFileSync(resolve(root,path),'utf8');
const ctx={};
runInNewContext(read('dist/studio/compiler.js'),ctx);
const compiler=ctx.MiraStudioCompiler;
const client=read('examples/fullstack/ledger-client.mira');
const server=read('examples/fullstack/ledger-server.mira');
const manifest=JSON.stringify({callables:['start','send','quoteCommand']});
function compile(source,target,host){
  const result=compiler.compile(source,target,host);
  if(!result.ok)throw Error(result.message);
  return result.output;
}
const output=compile(client,'js',manifest);
compile(client,'php',manifest);
compile(server,'js');
writeFileSync(resolve(pub,'ledger-client-program.js'),'globalThis.MiraFullstackLedgerProgram = function(__miraHost) {\n'+output+'\n};\n');
writeFileSync(resolve(priv,'ledger-program.php'),compile(server,'php'));
const database=buildProject(compiler,loadProject(resolve(root,'examples/fullstack/database.project.json')));
writeFileSync(resolve(priv,'database-program.php'),database.php);
copyFileSync(resolve(root,'lib/database/database-host.php'),resolve(priv,'database-host.php'));
const contract=generateRpcContract(compiler,read('examples/fullstack/services.mira'),server);
const quote=buildQuoteClient(compiler,read('examples/fullstack/quote-client.mira'),read('lib/common/Data/Effects.mira'),contract);
// Keep the generated Mira contract inspectable alongside the private RPC schemas.
for(const [capability,entry] of Object.entries(quote.generated))writeFileSync(resolve(priv,capability+'-types.mira'),entry.source);
writeFileSync(resolve(pub,'quote-client-program.js'),'globalThis.MiraQuoteClientProgram = function(){\n'+quote.js+'\nreturn __miraModule_v_417070202F20726573756C74;\n};\n');
if(quote.commandSource)writeFileSync(resolve(priv,'rpc-commands.mira'),quote.commandSource);
writeFileSync(resolve(priv,'command-requirements.json'),JSON.stringify(quote.requirements,null,2)+'\n');
// The legacy ledger capability is explicitly required, not inferred from Cmd.
const schemas=JSON.parse(contract.schemas).methods;
const catalog=Object.fromEntries(Object.entries(contract.bindings).map(([name,method])=>
  [name,Object.hasOwn(schemas,method)?['runtime/js/typed-data.js']:[]]));
const plan=selectCommandAdapters(quote.requirements,catalog,['ledger']);
const clientBindings=Object.fromEntries(plan.capabilities.map(name=>[name,contract.bindings[name]]));
writeFileSync(resolve(priv,'command-adapters.json'),JSON.stringify(plan,null,2)+'\n');
writeFileSync(resolve(pub,'rpc-bindings.js'),contract.client+
  'globalThis.MiraRpcCommandTags = Object.freeze('+JSON.stringify(quote.requirements.tags)+');\n'+
  'globalThis.MiraRpcClientBindings = Object.freeze('+JSON.stringify(clientBindings)+');\n');
writeFileSync(resolve(priv,'rpc-methods.php'),contract.server);
writeFileSync(resolve(priv,'rpc-types.json'),contract.schemas);
copyFileSync(resolve(root,'runtime/php/Rpc.php'),resolve(priv,'Rpc.php'));
copyFileSync(resolve(root,'runtime/php/TypedData.php'),resolve(priv,'TypedData.php'));
for(const file of plan.files)copyFileSync(resolve(root,file),resolve(pub,basename(file)));
for(const file of ['ui-host.js','effects.js','styles.css','persistent-ledger.css'])copyFileSync(resolve(root,'studio',file),resolve(pub,file));
for(const file of ['index.html','ledger.php','ledger-client.js'])copyFileSync(resolve(root,'examples/fullstack',file),resolve(pub,file));
console.log('Full-stack bundle ready in '+target+' (serve public only)');
