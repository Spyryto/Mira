import {mkdirSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {runInNewContext} from 'node:vm';
import {loadProject,loadProjectConfig,buildProject} from './project.mjs';
import {readApplicationProject} from './application-project.mjs';
import {generateRpcContract,readLiteralDeclaration} from './rpc-contract.mjs';
import {compileTableProtocol,parameterizedTableReads,tableClientSource,tableCommandSource,tablePage} from './rpc-table-profile.mjs';
import {compileSQLiteTable} from './sqlite-table-profile.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);

// Trusted local build descriptor, not a package manager or a user-upload API.
// Only explicit files are copied; all application data belongs outside public.
export function assembleRpcProject(compiler,filename,destination){
  const base=dirname(resolve(filename));
  const spec=readApplicationProject(compiler,filename);
  const load=value=>typeof value==='string'?loadProject(resolve(base,value)):loadProjectConfig(base,value);
  if(!object(spec)||!['endpoint,privateFiles,project,services','client,endpoint,privateFiles,project,services','client,endpoint,privateFiles,project,services,sqlite'].includes(Object.keys(spec).sort().join(','))||
     !object(spec.privateFiles))throw Error('Invalid RPC project descriptor');
  const read=path=>{
    if(typeof path!=='string'||!path.trim())throw Error('Expected source path');
    return readFileSync(resolve(base,path));
  };
  if(!(typeof spec.project==='string'&&spec.project.trim())&&!object(spec.project))throw Error('Expected project descriptor');
  const project=load(spec.project);
  if(Object.keys(project.targets).join(',')!=='php')throw Error('RPC server project requires only PHP target');
  const compiled=buildProject(compiler,project);
  const serverCompiled=compiled;
  // Host-registered methods use the existing registry generator. No fake
  // unary server function or unchecked recompilation of the checked project.
  const servicesSource=read(spec.services).toString('utf8');
  const contract=generateRpcContract(compiler,servicesSource);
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
  if(Object.hasOwn(spec,'sqlite')){
    if(spec.client?.profile!=='rpc-table')throw Error('SQLite table profile requires rpc-table client');
    if(!object(spec.sqlite)||typeof spec.sqlite.statements!=='string')throw Error('Invalid SQLite table descriptor');
    const config=compileSQLiteTable(compiler,spec.sqlite,read(spec.sqlite.statements).toString('utf8'));
    if(priv.has('sqlite-table.json'))throw Error('Reserved SQLite table output name');
    priv.set('sqlite-table.json',JSON.stringify(config,null,2)+'\n');
  }
  if(Object.hasOwn(spec,'client')){
    const client=spec.client;
    const profile=client?.profile==='rpc-table';
    if(!object(client)||Object.keys(client).sort().join(',')!==(profile?'profile,project,protocol':'files,project')||
       (!(typeof client.project==='string'&&client.project.trim())&&!object(client.project))||(!profile&&!object(client.files)))
      throw Error('Invalid RPC client descriptor');
    const project=load(client.project);
    if(Object.keys(project.targets).join(',')!=='js')throw Error('RPC client project requires only JS target');
    let table=null,parameterizedReads=[];
    const transitionModule='sdk/rpc-table-transition.mira';
    if(profile){
      const declarations=readLiteralDeclaration(compiler,servicesSource,'services');
      const bindings=Object.fromEntries(declarations.map(s=>[s.capability,s.method]));
      table=compileTableProtocol(compiler,read(client.protocol).toString('utf8'),bindings,serverCompiled);
      const protocol=table.client;
      if(Object.hasOwn(spec,'sqlite')&&(!table.server||declarations.length!==1||
        declarations[0].kind!=='host'||declarations[0].handler!=='miraTableRpc'||
        declarations[0].capability!==protocol.capability))
        throw Error('SQLite table profile requires one shared table contract and miraTableRpc');
      // Both file imports are explicitly selected by the client. Generate only
      // from the same validated projection used for the browser bootstrap.
      parameterizedReads=parameterizedTableReads(protocol);
      for(const name of [transitionModule,'sdk/rpc-table-protocol.mira','sdk/rpc-table-commands.mira'])
        if(Object.hasOwn(project.modules,name))throw Error('Reserved RPC table module '+name);
      // Let the compiler resolve imports, including unused/transitive imports.
      // Custom clients with parameterized reads keep the metadata module and
      // their own transition; the zero-argument refresh helper is unavailable.
      if(!parameterizedReads.length)
        project.modules[transitionModule]=readFileSync(join(root,transitionModule),'utf8');
      project.modules['sdk/rpc-table-protocol.mira']=tableClientSource(protocol);
      const commands=tableCommandSource(protocol);
      if(commands!==null)project.modules['sdk/rpc-table-commands.mira']=commands;
    }
    let compiled;
    try{compiled=buildProject(compiler,project);}
    catch(error){
      if(parameterizedReads.length&&String(error.message).includes('Module not found: '+transitionModule))
        throw Error('RPC table profile: '+transitionModule+' requires parameterless reads; incompatible: '+parameterizedReads.join(', '));
      throw error;
    }
    pub.set('client-program.js','globalThis.MiraRpcClientProgram = function(__miraHost){\n'+compiled.js+'\n};\n');
    if(profile){
      const protocol=table.client;
      if(table.server){
        if(priv.has('rpc-table-contract.json')||priv.has('RpcTable.php'))throw Error('Reserved table contract output name');
        priv.set('rpc-table-contract.json',JSON.stringify(table.server,null,2)+'\n');
        priv.set('RpcTable.php',readFileSync(join(root,'runtime/php/RpcTable.php')));
      }
      // Verify that the checked source uses the exact shared profile ABI.
      const expected=JSON.parse(readFileSync(join(root,'sdk/rpc-table-host.json'),'utf8'));
      const actual=JSON.parse(compiled.host);
      const canonical=value=>JSON.stringify(value,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
      for(const name of expected.callables)
        if(!actual.callables.includes(name)||canonical(actual.types[name])!==canonical(expected.types[name]))
          throw Error('RPC table profile host mismatch: '+name);
      pub.set('index.html',tablePage(protocol.title));
      pub.set('rpc-table-config.js','globalThis.MiraRpcTableConfig = '+JSON.stringify(protocol)+';\n');
      pub.set('rpc-table-bootstrap.js',readFileSync(join(root,'sdk/rpc-table-bootstrap.js')));
      for(const name of ['ui-host.js','styles.css','persistent-ledger.css'])
        pub.set(name,readFileSync(join(root,'studio',name)));
    }
    for(const [name,path] of Object.entries(client.files??{})){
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
  if(!filename||!destination||extra.length)throw Error('Usage: node scripts/build-rpc-project.mjs <Project.mira|rpc.project.json> <new-output-dir>');
  const ctx={};runInNewContext(readFileSync(join(root,'dist/studio/compiler.js'),'utf8'),ctx);
  assembleRpcProject(ctx.MiraStudioCompiler,filename,destination);
  console.log('RPC project built: '+resolve(destination)+' (serve public only)');
}
