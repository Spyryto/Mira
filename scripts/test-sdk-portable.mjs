import {testCounter} from './sdk-counter.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync,spawnSync} from 'node:child_process';
import {chromium} from 'playwright';

const version=JSON.parse(fs.readFileSync('package.json')).version;
const zip=path.resolve('dist/sdk/mira-sdk-'+version+'.zip');
const sha=createHash('sha256').update(fs.readFileSync(zip)).digest('hex');
assert.equal(sha,fs.readFileSync(zip+'.sha256','utf8').trim());
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'Mira clean '));
const sdk=path.join(tmp,'Portable SDK');
const home=path.join(tmp,'User home');
const windows=process.platform==='win32';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
try {
  fs.mkdirSync(home);
  if(windows)execFileSync('7z',['x',zip,'-o'+sdk]);
  else execFileSync('unzip',['-q',zip,'-d',sdk]);
  const env={...process.env,HOME:home,USERPROFILE:home};
  for(const key of Object.keys(env))if(/^(MIRA_|HAXE)/i.test(key))delete env[key];
  const dirs=['node','php'].map(bin=>path.dirname(execFileSync(bin,bin==='node'?['-p','process.execPath']:['-r','echo PHP_BINARY;'],{encoding:'utf8'})));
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
      const command=windows?[process.env.ComSpec,'/d','/s','/c','""'+sdk+'\\mira.cmd" '+args.join(' ')+'"']:[path.join(sdk,'mira'),...args];
      const r=spawnSync(command[0],command.slice(1),{cwd,env:{...env,...extra},encoding:'utf8',windowsVerbatimArguments:windows,timeout:30000});
      assert.ifError(r.error);
      assert.equal(r.status,fail?1:0,args.join(' ')+' '+r.stderr+r.stdout);
      return (fail?r.stderr:r.stdout).trim();
    }
    const run=(...args)=>invoke(args);
    const reject=(...args)=>invoke(args,true);
    const file=name=>path.join(cwd,name);
    assert.equal(run('version'),version);
    assert.match(run('help'),/mira check/);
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
    reject('run','hello.mira','unknown');
    reject('build');
    run('new','hello','hello.mira');
    reject('new','counter','hello.mira');
    assert.equal(run('check','hello.mira'),'OK');
    assert.equal(run('run','hello.mira'),'150');
    fs.writeFileSync(file('bad.mira'),'value (Integer) = "wrong";');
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
    run('check','counter.mira');
    run('web','counter.mira','site');
    reject('web','counter.mira','site');
    reject('serve','counter.mira','80');
    const [bin,script]=runtime==='auto'?['node','mira.js']:['php','mira.php'];
    await testCounter(browser,bin,path.join(sdk,script),'counter.mira',env,cwd);
    fs.mkdirSync(file('lib'));
    fs.writeFileSync(file('lib/gui.mira'),'invalid = ;');
    reject('check','counter.mira');
    if(!windows){
      fs.unlinkSync(file('lib/gui.mira'));
      fs.symlinkSync(path.join(sdk,'lib/gui.mira'),file('lib/gui.mira'));
      assert.match(reject('check','counter.mira'),/symlinks/);
    }
    console.log(sha,runtime,'checked JS/PHP 150, diagnostic, local priority, GUI 0 -> 1 -> 2');
  }
  assert.ok(!fs.existsSync(path.join(home,'.mira')));
} finally {
  await browser.close();
  fs.rmSync(tmp,{recursive:true,force:true});
}
