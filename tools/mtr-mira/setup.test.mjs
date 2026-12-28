import assert from 'node:assert/strict';
import fs from 'node:fs';
import {execFileSync,spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {join,resolve,dirname} from 'node:path';

const win=process.platform==='win32';
const dir=resolve(process.argv[2]);
const home=fs.mkdtempSync(join(dirname(dir),'MTR setup Ω & '));
const bin=join(home,win?'.mtr-bin':'.local/bin');
const config=join(home,'.mtr-mira.json');
const state=join(home,'.mtr-mira');
const program=join(home,'verified Ω','codex.mjs');
const env={...process.env,HOME:home,USERPROFILE:home,CI:'true'};
for(const k of Object.keys(env))if(/^(MTR_|MIRA_|NODE_OPTIONS|PATH$)/i.test(k))delete env[k];
env.PATH=[home,dirname(process.execPath),bin,...win?[]:['/usr/bin']].join(win?';':':');
const invoke=(cmd,args,input='',code=0,vars=env)=>{
  const r=spawnSync(cmd,args,{input,env:vars,cwd:home,encoding:'utf8',timeout:20000,windowsVerbatimArguments:cmd===process.env.ComSpec});
  assert.ifError(r.error);
  assert.equal(r.status,code,r.stdout+r.stderr);
  return r.stdout;
};
const install=(reply,code,vars=env,folder=dir)=>win?
  invoke(process.env.ComSpec,['/d','/s','/c','""'+join(folder,'install.bat')+'""'],reply+'\n',code,vars):
  invoke('/bin/sh',[join(folder,'install.sh')],reply+'\n',code,vars);
const read=file=>fs.readFileSync(file,'utf8');
try{
  fs.mkdirSync(dirname(program));
  fs.writeFileSync(program,[
    "import fs from 'node:fs';",
    "const k=process.argv.slice(2).join(' ');",
    "fs.appendFileSync('probes',k+'\\n');",
    "if(k==='--version')console.log('codex-cli 0.180.0');",
    "else if(['exec --help','exec resume --help'].includes(k))console.log('--cloud --json');",
    "else process.exit(9);"
  ].join('\n'));
  if(win)fs.writeFileSync(join(home,'codex.bat'),'@echo off\r\necho BAD>executed\r\nnode "'+program+'" %*\r\n');
  else fs.symlinkSync(program,join(home,'codex'));
  const before=fs.readdirSync(home);
  assert.match(install('',1),/Cancelled/);
  assert.deepEqual(fs.readdirSync(home),before);
  const damaged=join(home,'damaged');
  fs.mkdirSync(damaged);
  for(const name of fs.readdirSync(dir))fs.copyFileSync(join(dir,name),join(damaged,name));
  fs.appendFileSync(join(damaged,'QUICKSTART.txt'),'rem tampered');
  assert.match(install('INSTALL',1,env,damaged),/checksum failed/);
  assert.ok(!fs.existsSync(config) && !fs.existsSync(join(home,'probes')));
  fs.writeFileSync(join(home,'blocked'),'');
  assert.match(install('INSTALL',1,{...env,MTR_STATE_DIR:join(home,'blocked')}),/access|directory/i);
  const output=install('INSTALL',0);
  assert.ok(output.includes(program),output);
  assert.ok(!fs.existsSync(state));
  assert.equal(JSON.parse(read(config)).codex,program);
  assert.equal(read(join(bin,'mtr.mjs')),read(join(dir,'mtr.mjs')));
  if(!win)assert.equal(fs.statSync(config).mode & 0o077,0);
  const old=fs.statSync(config).mtimeMs;
  fs.mkdirSync(state);
  fs.writeFileSync(join(state,'keep'),'unchanged');
  install('INSTALL',0);
  assert.equal(fs.statSync(config).mtimeMs,old);
  assert.equal(read(join(state,'keep')),'unchanged');
  assert.equal(fs.existsSync(join(home,'executed')),false);
  assert.equal(fs.existsSync(join(home,'.git')),false);
  const missing={...env,PATH:[home,dirname(process.execPath),...win?[]:['/usr/bin']].join(win?';':':')};
  if(win){
    // Exercise the real PowerShell update twice against an isolated, temporary key.
    const key='Software\\MTR-test-'+randomUUID();
    const ps=script=>execFileSync(join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe'),
      ['-NoProfile','-NonInteractive','-Command',"$ErrorActionPreference='Stop';$r=[Microsoft.Win32.Registry]::CurrentUser;"+script],
      {env:{...process.env,MTR_BIN:bin}});
    const hook=join(home,'isolate.cjs');
    fs.writeFileSync(hook,[
      "const cp=require('node:child_process'),run=cp.spawnSync;",
      "cp.spawnSync=(exe,args,opts)=>{",
      " if(opts?.env?.MTR_USER_BIN){",
      "   exe=exe.replace(process.env.SystemRoot,process.env.TEST_SYSTEM);opts.env.SystemRoot=process.env.TEST_SYSTEM;",
      "   if(!args[3].includes(\"CreateSubKey('Environment')\"))throw Error('unexpected script');",
      "   args[3]=args[3].replace(\"CreateSubKey('Environment')\",\"CreateSubKey('"+key.replaceAll('\\','\\\\')+"')\");",
      " } return run(exe,args,opts);",
      "};"
    ].join('\n'));
    // Even without the hook, there is no executable at this path.
    missing.TEST_SYSTEM=process.env.SystemRoot;
    for(const k of Object.keys(missing))if(/^systemroot$/i.test(k))delete missing[k];
    missing.SystemRoot=home;
    missing.NODE_OPTIONS='--require "'+hook.replaceAll('\\','/')+'"';
    assert.match(install('INSTALL',1,missing),/Cancelled/);
    try{
      ps("$r.CreateSubKey('"+key+"').SetValue('Path','%USERPROFILE%\\keep;D:\\tools','ExpandString')");
      for(let i=0;i<2;i++)assert.match(install('INSTALL PATH',0,missing),/refresh user PATH/);
      ps("$k=$r.OpenSubKey('"+key+"');if($k.GetValueKind('Path') -ne 'ExpandString' -or $k.GetValue('Path','','DoNotExpandEnvironmentNames') -cne ('%USERPROFILE%\\keep;D:\\tools;'+$env:MTR_BIN)){exit 1}");
    }finally{ps("$r.DeleteSubKey('"+key+"',$false)")}
  }else assert.match(install('INSTALL',0,missing),/export PATH/);
  const git=(...args)=>execFileSync('git',args,{cwd:home});
  git('init','-q');
  git('remote','add','origin','https://github.com/Spyryto/Mira.git');
  const normal={...env,PATH:bin+(win?';':':')+process.env.PATH};
  const doctor=win?invoke(process.env.ComSpec,['/d','/s','/c','"mtr doctor"'],'',0,normal):
    invoke('mtr',['doctor'],'',0,normal);
  assert.match(doctor,/codex-cli 0.180.0/);
  assert.match(invoke(process.execPath,[join(dir,'mtr.mjs'),'doctor'],'',0,normal),/origin Spyryto.Mira: OK/);
  fs.writeFileSync(join(bin,'mtr.mjs'),'existing user file');
  assert.match(install('INSTALL',1),/conflicting files/);
  assert.equal(read(join(bin,'mtr.mjs')),'existing user file');
  assert.equal(read(join(home,'probes')),'--version\nexec --help\nexec resume --help\n'.repeat(win?6:5));
  console.log('Offline setup: cancel, integrity, configured restart, PATH, doctor, conflicts, portable OK',process.platform);
}finally{fs.rmSync(home,{recursive:true,force:true,maxRetries:5});}
