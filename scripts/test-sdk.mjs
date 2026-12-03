import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'mira-sdk-test-'));
const version=JSON.parse(fs.readFileSync('package.json','utf8')).version;
const bundle=path.resolve('dist/sdk/mira-sdk.json');
const call=(bin,args,env=process.env)=>{const r=spawnSync(bin,args,{encoding:'utf8',env});assert.equal(r.status,0,r.stderr+'\n'+r.stdout);return r.stdout;};
try{
  // Differential compiler output, independent of the bootstrap.
  for(const file of ['examples/arithmetic.mira','sdk/quickstart/hello.mira']){
    for(const target of ['js','php']){
      const args=[file,target,...(file.includes('hello')?['--host','sdk/console-host.json']:[])];
      assert.equal(call('php',['dist/compiler-php/index.php',...args]).replace(/\r\n/g,'\n'),call(process.execPath,['dist/mira.cjs',...args]).replace(/\r\n/g,'\n'));
    }
  }
  for(const [bin,script] of [[process.execPath,'dist/sdk/mira.js'],['php','dist/sdk/mira.php']]){
    const home=path.join(tmp,path.basename(script));const env={...process.env,MIRA_HOME:home,MIRA_VERSION:version};
    call(bin,[script,'install',bundle],env);
    const quick=path.join(home,'versions',version,'quickstart');
    for(const target of ['js','php'])assert.match(call(bin,[script,'run',path.join(quick,'hello.mira'),target],env),/150\s*$/);
    const polymorphic=path.join(home,'poly.mira');
    fs.writeFileSync(polymorphic,'n = log 2; s = log "hello"; log (n + 3); log s;');
    for(const target of ['js','php']){
      const lines=call(bin,[script,'run',polymorphic,target],env).trimEnd().replace(/\r\n/g,'\n').split('\n');
      assert.deepEqual(lines,['2','hello','5','hello']);
    }
    // A project contains only its own source: no copied GUI library or JSON.
    const workspace=path.join(home,'project with spaces');fs.mkdirSync(workspace);
    const app=path.join(workspace,'App.mira');
    assert.match(call(bin,[script,'new','gui',app],env),/App\.mira/);
    assert.equal(fs.existsSync(path.join(workspace,'lib')),false);
    assert.notEqual(spawnSync(bin,[script,'new','gui',app],{env}).status,0);
    const site=path.join(home,'site');
    call(bin,[script,'web',app,site],env);
    assert.match(fs.readFileSync(path.join(site,'app.js'),'utf8'),/Mira counter/);
    call(process.execPath,['--check',path.join(site,'app.js')],env);
    assert.ok(fs.existsSync(path.join(site,'ui-host.js')));
  }
  // Portable mode works from another cwd, with spaces, and without the network.
  const portable=path.join(tmp,'portable sdk'), work=path.join(tmp,'another project');
  fs.mkdirSync(portable);fs.mkdirSync(work);
  for(const name of ['mira','mira.cmd','mira.js','mira.php','mira-sdk.json','mira-sdk.json.sha256'])
    fs.copyFileSync(path.resolve('dist/sdk',name),path.join(portable,name));
  fs.chmodSync(path.join(portable,'mira'),0o755);
  const env={...process.env,MIRA_VERSION:version,PATH:portable+path.delimiter+process.env.PATH};
  delete env.MIRA_HOME;
  const launch=(runtime,args)=>{
    const options={encoding:'utf8',cwd:work,env:{...env,MIRA_RUNTIME:runtime}};
    const r=process.platform==='win32'?spawnSync('cmd.exe',['/d','/c','mira.cmd',...args],options):spawnSync('mira',args,options);
    assert.equal(r.status,0,r.stderr+'\n'+r.stdout);return r.stdout;
  };
  assert.match(launch('auto',['doctor']),/Runtime: Node/);
  assert.match(launch('node',['doctor']),/not installed/);
  assert.equal(fs.existsSync(path.join(portable,'.mira')),false);
  assert.match(launch('php',['doctor']),/Runtime: PHP/);
  launch('node',['new','hello','hello.mira']);
  assert.match(launch('php',['run','hello.mira']),/^150\s*$/);
  assert.ok(fs.existsSync(path.join(portable,'.mira','versions',version)));
  assert.match(launch('node',['run','hello.mira']),/^150\s*$/);
  // A local lib/ file intentionally overrides the bundled fallback.
  fs.mkdirSync(path.join(work,'lib'));
  fs.writeFileSync(path.join(work,'lib','gui.mira'),'sentinel = 42;');
  fs.writeFileSync(path.join(work,'local.mira'),'import "lib/gui.mira"; log sentinel;');
  for(const runtime of ['node','php'])assert.match(launch(runtime,['run','local.mira']),/^42\s*$/);
  // Old archives do not advertise --sdk-root; do not pass it to their compiler.
  fs.unlinkSync(path.join(portable,'.mira','versions',version,'sdk-library-root.txt'));
  for(const runtime of ['node','php'])assert.match(launch(runtime,['run','hello.mira']),/^150\s*$/);
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
