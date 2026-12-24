import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'mira-sdk-test-'));
const version=JSON.parse(fs.readFileSync('package.json','utf8')).version;
const bundle=path.resolve('dist/sdk/legacy/mira-sdk.json');
const archive=JSON.parse(fs.readFileSync(bundle,'utf8'));
const catalog=JSON.parse(fs.readFileSync('catalog/manifest.json','utf8'));
assert.equal(archive.version,version);
assert.equal(archive.files['lib/gui.mira'],fs.readFileSync('lib/gui.mira','utf8').replaceAll('\r\n','\n'));
assert.equal(archive.files['quickstart/lib/gui.mira'],archive.files['lib/gui.mira']);
assert.equal(catalog.version,version);
assert.ok(archive.files['docs/reference/language.md'].startsWith('# Guida a Mira '+version+'\n'));
assert.match(archive.files['docs/reference/language.md'],/Altre funzionalità documentate/);
for(const item of catalog.additionalCapabilities??[]){
  const [doc]=item.doc.split('#');
  assert.ok(archive.files[doc], 'Missing offline capability documentation: '+doc);
  assert.ok(archive.files['docs/reference/language.md'].includes('../'+item.doc.slice(5)), 'Missing capability reference link: '+item.id);
}
for(const name of ['README.md','sdk/README.md','docs/reference/README.md','docs/reference/examples.md','docs/reference/api.md','docs/externs.md','docs/ci.md','quickstart/extern.mira','quickstart/extern-host.json','quickstart/numeric.mira']){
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
  for(const [bin,script] of [[process.execPath,'dist/sdk/legacy/mira.js'],['php','dist/sdk/legacy/mira.php']]){
    const home=path.join(tmp,path.basename(script));const env={...process.env,MIRA_HOME:home,MIRA_VERSION:version};
    const defaultEnv={...env}; delete defaultEnv.MIRA_VERSION;
    const info=call(bin,[script,'info'],defaultEnv).trim();
    const separator=info.indexOf(' ');
    assert.equal(info.slice(0,separator),version);
    assert.equal(path.normalize(info.slice(separator+1)),path.join(home,'versions',version));
    // Keep an older version cache untouched; explicit selection does not install or update.
    const previous='0.109';
    assert.notEqual(version,previous);
    const oldRoot=path.join(home,'versions',previous);
    fs.mkdirSync(oldRoot,{recursive:true});
    const oldMarker=path.join(oldRoot,'keep.txt');
    fs.writeFileSync(oldMarker,'retain previous cache');
    const oldInfo=call(bin,[script,'info'],{...env,MIRA_VERSION:previous}).trim();
    assert.equal(oldInfo.slice(0,oldInfo.indexOf(' ')),previous);
    assert.equal(path.normalize(oldInfo.slice(oldInfo.indexOf(' ')+1)),oldRoot);
    call(bin,[script,'install',bundle],defaultEnv);
    assert.equal(fs.readFileSync(oldMarker,'utf8'),'retain previous cache');
    const installed=path.join(home,'versions',version);
    const quick=path.join(installed,'quickstart');
    // Compare the actual installed compilers, not the checkout's dist/ build.
    // This also permits testing the exact Linux publication artifact on Windows.
    for(const [file,manifest] of [[path.resolve('examples/arithmetic.mira'),null],[path.join(quick,'hello.mira'),path.join(installed,'console-host.json')]]){
      for(const target of ['js','php']){
        const args=[file,target,...(manifest?['--host',manifest]:[])];
        assert.equal(call('php',[path.join(installed,'compiler/php/index.php'),...args],env).replace(/\r\n/g,'\n'),call(process.execPath,[path.join(installed,'compiler/mira.cjs'),...args],env).replace(/\r\n/g,'\n'));
      }
    }
    for(const [name,content] of Object.entries(archive.files).filter(([name])=>name.endsWith('.md')||name.startsWith('quickstart/'))){
      assert.equal(fs.readFileSync(path.join(installed,name),'utf8'),content,'Installed file differs: '+name);
    }
    // Use the documented direct compiler entry points on installed files only.
    // The local archive and manifest are sufficient; no checkout or network.
    const host=path.join(quick,'extern-host.json');
    const source=path.join(quick,'extern.mira');
    const bad=path.join(home,'bad.mira');
    fs.writeFileSync(bad,fs.readFileSync(source,'utf8').replace('with: [3]','with: ["wrong"]'));
    const numeric=path.join(quick,'numeric.mira'),numericSource=fs.readFileSync(numeric,'utf8');
    const nominalBad=path.join(home,'numeric-nominal-bad.mira'),boundBad=path.join(home,'numeric-bound-bad.mira');
    const unmigrated=numericSource.replace('value (Option (Number)) = Some: whole;','value = Some: whole;');
    assert.notEqual(unmigrated,numericSource);
    fs.writeFileSync(nominalBad,unmigrated);
    fs.writeFileSync(boundBad,numericSource+'\nbad = left: 4.5;\n');
    const mixedExtern=path.join(home,'mixed-extern.mira');
    fs.writeFileSync(mixedExtern,fs.readFileSync(source,'utf8')+'\nmixed = native print: (native concat: [1,2], with: [3.5]);\n');
    const sharedSignature='(Integer) -> {a: Integer, b: Number, n: Number}';
    const numericTypes={whole:'Integer',decimal:'Number',exact:'Integer',fraction:'Number',mixed:'[Number]',reverse:'[Number]',value:'Option (Number)',result:'Number','left:':sharedSignature,'right:':sharedSignature};
    const emittedByTarget=new Map();
    const checkTypes=(report,expected)=>{
      assert.equal(report.ok,true,JSON.stringify(report));
      const types=new Map(report.types.map(row=>[row.name,row.type]));
      for(const [name,type] of Object.entries(expected))assert.equal(types.get(name),type,'Unexpected type: '+name);
    };
    for(const [compiler,entry] of [[process.execPath,'compiler/mira.cjs'],['php','compiler/php/index.php']]){
      const compilerPath=path.join(installed,entry);
      const checked=JSON.parse(call(compiler,[compilerPath,source,'--check-json','--host',host],env));
      checkTypes(checked,{numbers:'[Integer]',texts:'[Text]'});
      checkTypes(JSON.parse(call(compiler,[compilerPath,numeric,'--check-json','--host',host],env)),numericTypes);
      checkTypes(JSON.parse(call(compiler,[compilerPath,mixedExtern,'--check-json','--host',host],env)),{numbers:'[Integer]',texts:'[Text]',mixed:'[Number]'});
      for(const invalid of [nominalBad,boundBad]){
        const failure=reject(compiler,[compilerPath,invalid,'--check-json','--host',host],env);
        const diagnostic=JSON.parse(failure.stdout);
        assert.equal(diagnostic.ok,false);assert.ok(diagnostic.diagnostics.length>0);
        for(const target of ['js','php'])reject(compiler,[compilerPath,invalid,target,'--checked','--host',host],env);
      }
      const failure=reject(compiler,[compilerPath,bad,'--check-json','--host',host],env);
      assert.equal(JSON.parse(failure.stdout).ok,false);
      for(const target of ['js','php']){
        const output=path.join(home,target==='js'?'extern.mjs':'extern.php');
        call(compiler,[compilerPath,source,target,output,'--checked','--host',host],env);
        const lines=call(target==='js'?process.execPath:'php',[output],env).trim().replace(/\r\n/g,'\n').split('\n');
        assert.deepEqual(lines,['[1,2,3]','["a","b"]']);
        // The package ships two independent compiler hosts. For every target and
        // checked mode, compare emitted sources and run the actual target.
        for(const [fixture,expected] of [[numeric,[2,3,2.5,4,2.5]],[mixedExtern,[[1,2,3],['a','b'],[1,2,3.5]]]]){
          for(const shake of [false,true]){
            const out=path.join(home,path.basename(fixture,'.mira')+(shake?'-shaken':'')+(target==='js'?'.mjs':'.php'));
            const flags=['--checked',...(shake?['--tree-shake']:[]),'--host',host];
            call(compiler,[compilerPath,fixture,target,out,...flags],env);
            const generated=fs.readFileSync(out,'utf8').replace(/\r\n/g,'\n');
            const key=[fixture,target,shake].join(':');
            if(emittedByTarget.has(key))assert.equal(generated,emittedByTarget.get(key),'Compiler host output differs: '+key);
            else emittedByTarget.set(key,generated);
            const values=call(target==='js'?process.execPath:'php',[out],env).trim().replace(/\r\n/g,'\n').split('\n').map(line=>JSON.parse(line));
            assert.deepEqual(values,expected);
          }
        }
        reject(compiler,[compilerPath,source,target,'--checked'],env);
        reject(compiler,[compilerPath,source,target,'--host',host],env);
      }
    }
    console.log(script+': numeric/extern migration, checked JS/PHP compiler parity, rejection and previous-cache preservation verified');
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
