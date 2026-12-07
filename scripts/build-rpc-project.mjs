import {mkdirSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {runInNewContext} from 'node:vm';
import {loadProject,buildProject} from './project.mjs';
import {generateRpcContract} from './rpc-contract.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);

// Trusted local build descriptor, not a package manager or a user-upload API.
// Only explicit files are copied; all application data belongs outside public.
export function assembleRpcProject(compiler,filename,destination){
  const base=dirname(resolve(filename));
  const spec=JSON.parse(readFileSync(filename,'utf8'));
  if(!object(spec)||!['endpoint,privateFiles,project,services','client,endpoint,privateFiles,project,services'].includes(Object.keys(spec).sort().join(','))||
     !object(spec.privateFiles))throw Error('Invalid RPC project descriptor');
  const read=path=>{
    if(typeof path!=='string'||!path.trim())throw Error('Expected source path');
    return readFileSync(resolve(base,path));
  };
  if(typeof spec.project!=='string'||!spec.project.trim())throw Error('Expected project path');
  const project=loadProject(resolve(base,spec.project));
  if(Object.keys(project.targets).join(',')!=='php')throw Error('RPC server project requires only PHP target');
  const compiled=buildProject(compiler,project);
  // Host-registered methods use the existing registry generator. No fake
  // unary server function or unchecked recompilation of the checked project.
  const contract=generateRpcContract(compiler,read(spec.services).toString('utf8'));
  const priv=new Map([
    ['program.php',compiled.php],['rpc-methods.php',contract.server],['rpc-types.json',contract.schemas],
    ['Rpc.php',readFileSync(join(root,'runtime/php/Rpc.php'))],
    ['TypedData.php',readFileSync(join(root,'runtime/php/TypedData.php'))]
  ]);
  for(const [name,path] of Object.entries(spec.privateFiles)){
    if(!/^[a-zA-Z0-9][a-zA-Z0-9_-]*\.(php|sql|json)$/.test(name)||priv.has(name))
      throw Error('Invalid or reserved private output name '+name);
    priv.set(name,read(path));
  }
  const pub=new Map([
    ['rpc.php',read(spec.endpoint)],['rpc-bindings.js',contract.client],
    ['typed-data.js',readFileSync(join(root,'runtime/js/typed-data.js'))],
    ['effects.js',readFileSync(join(root,'studio/effects.js'))]
  ]);
  if(Object.hasOwn(spec,'client')){
    const client=spec.client;
    if(!object(client)||Object.keys(client).sort().join(',')!=='files,project'||
       typeof client.project!=='string'||!client.project.trim()||!object(client.files))
      throw Error('Invalid RPC client descriptor');
    const project=loadProject(resolve(base,client.project));
    if(Object.keys(project.targets).join(',')!=='js')throw Error('RPC client project requires only JS target');
    const compiled=buildProject(compiler,project);
    pub.set('client-program.js','globalThis.MiraRpcClientProgram = function(__miraHost){\n'+compiled.js+'\n};\n');
    for(const [name,path] of Object.entries(client.files)){
      if(!/^[a-zA-Z0-9][a-zA-Z0-9_-]*\.(html|js|css)$/.test(name)||pub.has(name))
        throw Error('Invalid or reserved public output name '+name);
      pub.set(name,read(path));
    }
  }
  // Validate/compile/read everything before writing. Require a fresh output
  // directory so stale executable/public assets cannot silently survive.
  const dest=resolve(destination);
  if(existsSync(dest))throw Error('RPC output directory must not exist');
  for(const [folder,files] of [['private',priv],['public',pub]]){
    const dir=join(dest,folder);mkdirSync(dir,{recursive:true});
    for(const [name,content] of files)writeFileSync(join(dir,name),content,{flag:'wx'});
  }
  return {public: [...pub.keys()],private: [...priv.keys()]};
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const [filename,destination,...extra]=process.argv.slice(2);
  if(!filename||!destination||extra.length)throw Error('Usage: node scripts/build-rpc-project.mjs <rpc.project.json> <new-output-dir>');
  const ctx={};runInNewContext(readFileSync(join(root,'dist/studio/compiler.js'),'utf8'),ctx);
  assembleRpcProject(ctx.MiraStudioCompiler,filename,destination);
  console.log('RPC project built: '+resolve(destination)+' (serve public only)');
}
