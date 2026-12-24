import {testCounter} from './sdk-counter.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import {sdkRevision,verifyPortable} from './sdk-release-gate.mjs';
import {execFileSync,spawnSync} from 'node:child_process';
import {chromium} from 'playwright';

const version=JSON.parse(fs.readFileSync('package.json')).version;
const {zip,sha}=verifyPortable('dist/sdk/portable',version,sdkRevision());
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'Mira clean '));
const sdk=path.join(tmp,'Portable SDK');
const home=path.join(tmp,'User home');
const windows=process.platform==='win32';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
try {
  fs.mkdirSync(home);
  if(windows)execFileSync('7z',['x',zip,'-o'+sdk]);
  else execFileSync('unzip',['-q',zip,'-d',sdk]);
  assert.deepEqual(fs.readdirSync(sdk).sort(),[
    'README.md','commands.json','compiler','console-host.json','docs','gui-entry.js',
    'gui-host.json','gui.html','help.txt','lib','mira','mira.cmd','mira.js','mira.php',
    'quickstart','runtime','sdk','sdk-version.json','ui-host.js'
  ].sort());
  assert.deepEqual(fs.readdirSync(path.join(sdk,'sdk')),['README.md']);
  for(const entry of ['mira.js','mira.php']){
    const cli=fs.readFileSync(path.join(sdk,entry),'utf8');
    assert.doesNotMatch(cli,/MIRA_HOME|MIRA_VERSION|mira-sdk\.json|\binstall\b|fetch\(|legacy-only|releases\/download/i);
  }
  const env={...process.env,HOME:home,USERPROFILE:home};
  for(const key of Object.keys(env))if(/^(MIRA_|HAXE)/i.test(key))delete env[key];
  const executables=['node','php'].map(bin=>execFileSync(bin,bin==='node'?['-p','process.execPath']:['-r','echo PHP_BINARY;'],{encoding:'utf8'}).trim());
  const dirs=executables.map(file=>path.dirname(file));
  // A restricted PATH excludes the checkout, compiler build tools and package managers.
  const bins=path.join(tmp,'bin');
  fs.mkdirSync(bins);
  if(!windows){
    for(const bin of ['node','php','dirname']){
      const file=execFileSync('which',[bin],{encoding:'utf8'}).trim();
      fs.symlinkSync(file,path.join(bins,bin));
    }
  }
  for(const key of Object.keys(env))if(key.toLowerCase()==='path')delete env[key];
  env.PATH=windows?[...dirs,path.join(process.env.SystemRoot,'System32')].join(';'):bins;
  const manual=fs.readFileSync(path.join(sdk,'README.md'),'utf8');
  for(const [,link] of manual.matchAll(/\]\((docs\/[^)#]+)/g))assert.ok(fs.existsSync(path.join(sdk,link)),link);
  for(const runtime of ['auto','php']){
    const cwd=path.join(tmp,'My project '+runtime);
    fs.mkdirSync(cwd);
    if(runtime==='php')env.MIRA_RUNTIME='php';
    function invoke(args,fail=false,extra={}){
      const command=windows?[process.env.ComSpec,'/d','/s','/c','""'+sdk+'\\mira.cmd" '+args.map(arg=>'"'+arg+'"').join(' ')+'"']:[path.join(sdk,'mira'),...args];
      const r=spawnSync(command[0],command.slice(1),{cwd,env:{...env,...extra},encoding:'utf8',windowsVerbatimArguments:windows,timeout:30000});
      assert.ifError(r.error);
      assert.equal(r.status,fail?1:0,args.join(' ')+' '+r.stderr+r.stdout);
      return (fail?r.stderr:r.stdout).trim();
    }
    const run=(...args)=>invoke(args);
    const reject=(...args)=>invoke(args,true);
    const file=name=>path.join(cwd,name);
    assert.equal(run('version'),version);
    assert.ok(run('help').includes('mira check FILE.mira [console|gui]'));
    assert.match(run('doctor'),runtime==='auto'?/Node .* OK/:/PHP .* OK/);
    assert.match(invoke(['doctor'],true,{PATH:cwd,MIRA_RUNTIME:'auto'}),/Node 22/);
    if(runtime==='auto'){
      const phpOnly=windows?dirs[1]:path.join(tmp,'php only');
      if(!windows){
        fs.mkdirSync(phpOnly);
        for(const name of ['php','dirname'])fs.symlinkSync(path.join(bins,name),path.join(phpOnly,name));
      }
      assert.match(invoke(['doctor'],false,{PATH:phpOnly}),/PHP .* OK/);
    }
    reject('install');
    reject('info');
    reject('run','hello.mira','unknown');
    reject('build');
    run('new','hello','hello.mira');
    reject('new','counter','hello.mira');
    assert.equal(run('check','hello.mira'),'OK');
    assert.equal(run('check','hello.mira','console'),'OK');
    assert.match(reject('check','hello.mira','../gui'),/Expected console or gui/);
    assert.equal(run('run','hello.mira'),'150');
    fs.writeFileSync(file('alert.mira'),'alert "hello";');
    for(const cmd of ['check','run','build']){
      assert.match(reject(cmd,'alert.mira'),/Unknown identifier.*1:1/);
    }
    assert.match(reject('check','alert.mira','console'),/Unknown identifier.*1:1/);
    assert.equal(run('check','alert.mira','gui'),'OK');
    run('web','alert.mira','alert-site');
    if(windows){
      const aliases=file('Runtime aliases');
      fs.mkdirSync(aliases);
      const aliasEnv={PATH:aliases,MIRA_RUNTIME:'auto'};
      // Only fixed probes may reach batch aliases. No program arguments.
      fs.writeFileSync(path.join(aliases,'php.bat'),'@echo off\r\nif not "%~1"=="-r" exit /b 9\r\n"'+executables[1]+'" %*\r\n');
      assert.match(invoke(['doctor'],false,aliasEnv),/PHP .* OK/);
      const source='My demo & tests.mira';
      invoke(['new','hello',source],false,aliasEnv);
      assert.equal(invoke(['run',source],false,aliasEnv),'150');
      assert.match(invoke(['run',source,'js'],true,aliasEnv),/Node 22/);
      fs.writeFileSync(path.join(aliases,'node.cmd'),'@echo off\r\nif not "%~1"=="-p" exit /b 9\r\n"'+executables[0]+'" %*\r\n');
      assert.match(invoke(['doctor'],false,aliasEnv),/Node .* OK/);
      assert.equal(invoke(['run',source,'php'],false,aliasEnv),'150');
      assert.equal(invoke(['run',source,'js'],false,{...aliasEnv,MIRA_RUNTIME:'php'}),'150');
      assert.equal(invoke(['build',source,'js','quoted & output.mjs'],false,aliasEnv),'quoted & output.mjs');
      assert.ok(fs.existsSync(file('quoted & output.mjs')));
    }
    fs.writeFileSync(file('bad.mira'),'value (Integer) = "wrong";');
    assert.match(reject('check','bad.mira','gui'),/expected Integer, got Text/);
    for(const cmd of ['check','run','web','serve'])assert.match(reject(cmd,'bad.mira',...cmd==='web'?['badsite']:[]),/expected Integer, got Text/);
    for(const target of ['js','php']){
      assert.equal(run('run','hello.mira',target),'150');
      const output=run('build','hello.mira',target);
      assert.equal(output,target==='js'?'hello.mjs':'hello.php');
      assert.equal(execFileSync(target==='js'?'node':'php',[output],{cwd,env,encoding:'utf8'}).trim(),'150');
      assert.match(reject('build','bad.mira',target,'failed'),/expected Integer, got Text/);
      assert.ok(!fs.existsSync(file('failed')));
      reject('build','hello.mira',target,'hello.mira');
    }
    run('new','counter','counter.mira');
    assert.equal(run('check','counter.mira','gui'),'OK');
    run('web','counter.mira','site');
    reject('web','counter.mira','site');
    reject('serve','counter.mira','80');
    const [bin,script]=runtime==='auto'?['node','mira.js']:['php','mira.php'];
    await testCounter(browser,bin,path.join(sdk,script),'counter.mira',env,cwd);
    fs.mkdirSync(file('lib'));
    fs.writeFileSync(file('lib/gui.mira'),'invalid = ;');
    reject('check','counter.mira','gui');
    if(!windows){
      fs.unlinkSync(file('lib/gui.mira'));
      fs.symlinkSync(path.join(sdk,'lib/gui.mira'),file('lib/gui.mira'));
      assert.match(reject('check','counter.mira','gui'),/symlinks/);
    }
    console.log(sha,runtime,'checked JS/PHP 150, diagnostic, local priority, GUI 0 -> 1 -> 2');
  }
  assert.ok(!fs.existsSync(path.join(home,'.mira')));
} finally {
  await browser.close();
  fs.rmSync(tmp,{recursive:true,force:true});
}
if(process.env.GITHUB_OUTPUT)fs.appendFileSync(process.env.GITHUB_OUTPUT,'sha256='+sha+'\n');
