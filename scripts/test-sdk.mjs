import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'mira-sdk-test-'));
const version=JSON.parse(fs.readFileSync('package.json','utf8')).version;
const bundle=path.resolve('dist/sdk/mira-sdk.json');
const archive=JSON.parse(fs.readFileSync(bundle,'utf8'));
const catalog=JSON.parse(fs.readFileSync('catalog/manifest.json','utf8'));
assert.equal(archive.version,version);
assert.equal(catalog.version,version);
assert.ok(archive.files['docs/reference/language.md'].startsWith('# Guida a Mira '+version+'\n'));
assert.match(archive.files['docs/reference/language.md'],/Altre funzionalità documentate/);
for(const item of catalog.additionalCapabilities??[]){
  const [doc]=item.doc.split('#');
  assert.ok(archive.files[doc], 'Missing offline capability documentation: '+doc);
  assert.ok(archive.files['docs/reference/language.md'].includes('../'+item.doc.slice(5)), 'Missing capability reference link: '+item.id);
}
for(const name of ['README.md','sdk/README.md','docs/reference/README.md','docs/reference/examples.md','docs/reference/api.md','docs/externs.md','docs/ci.md','quickstart/extern.mira','quickstart/extern-host.json']){
  assert.ok(archive.files[name]?.length,'Missing offline SDK file: '+name);
}
for(const [,link] of archive.files['README.md'].matchAll(/\]\((docs\/[^)#]+)(?:#[^)]*)?\)/g)){
  assert.ok(archive.files[link], 'Broken SDK manual link: '+link);
}
const reject=(bin,args,env)=>{
  const r=spawnSync(bin,args,{encoding:'utf8',env});
  assert.notEqual(r.status,0,'Unexpected success: '+args.join(' '));
  assert.equal(r.error,undefined);
  return r;
};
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
    const defaultEnv={...env}; delete defaultEnv.MIRA_VERSION;
    const info=call(bin,[script,'info'],defaultEnv).trim();
    const separator=info.indexOf(' ');
    assert.equal(info.slice(0,separator),version);
    assert.equal(path.normalize(info.slice(separator+1)),path.join(home,'versions',version));
    call(bin,[script,'install',bundle],defaultEnv);
    const installed=path.join(home,'versions',version);
    const quick=path.join(installed,'quickstart');
    for(const [name,content] of Object.entries(archive.files).filter(([name])=>name.endsWith('.md')||name.startsWith('quickstart/'))){
      assert.equal(fs.readFileSync(path.join(installed,name),'utf8'),content,'Installed file differs: '+name);
    }
    // Use the documented direct compiler entry points on installed files only.
    // The local archive and manifest are sufficient; no checkout or network.
    const host=path.join(quick,'extern-host.json');
    const source=path.join(quick,'extern.mira');
    const bad=path.join(home,'bad.mira');
    fs.writeFileSync(bad,fs.readFileSync(source,'utf8').replace('with: [3]','with: ["wrong"]'));
    for(const [compiler,entry] of [[process.execPath,'compiler/mira.cjs'],['php','compiler/php/index.php']]){
      const compilerPath=path.join(installed,entry);
      const checked=JSON.parse(call(compiler,[compilerPath,source,'--check-json','--host',host],env));
      assert.equal(checked.ok,true,JSON.stringify(checked));
      const failure=reject(compiler,[compilerPath,bad,'--check-json','--host',host],env);
      assert.equal(JSON.parse(failure.stdout).ok,false);
      for(const target of ['js','php']){
        const output=path.join(home,target==='js'?'extern.mjs':'extern.php');
        call(compiler,[compilerPath,source,target,output,'--checked','--host',host],env);
        const lines=call(target==='js'?process.execPath:'php',[output],env).trim().replace(/\r\n/g,'\n').split('\n');
        assert.deepEqual(lines,['[1,2,3]','["a","b"]']);
        reject(compiler,[compilerPath,source,target,'--checked'],env);
        reject(compiler,[compilerPath,source,target,'--host',host],env);
      }
    }
    for(const target of ['js','php'])assert.match(call(bin,[script,'run',path.join(quick,'hello.mira'),target],env),/150\s*$/);
    const polymorphic=path.join(home,'poly.mira');
    fs.writeFileSync(polymorphic,'n = log 2; s = log "hello"; log (n + 3); log s;');
    for(const target of ['js','php']){
      const lines=call(bin,[script,'run',polymorphic,target],env).trimEnd().replace(/\r\n/g,'\n').split('\n');
      // The SDK announces its existing installation before running a program.
      // Check that exact boundary and all program output, not merely a suffix.
      assert.match(lines.shift(),/^Already installed: .+/);
      assert.deepEqual(lines,['2','hello','5','hello']);
    }
    const site=path.join(home,'site');
    call(bin,[script,'web',path.join(quick,'counter.mira'),site],env);
    assert.match(fs.readFileSync(path.join(site,'app.js'),'utf8'),/Mira counter/);
    call(process.execPath,['--check',path.join(site,'app.js')],env);
    assert.ok(fs.existsSync(path.join(site,'ui-host.js')));
  }
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
