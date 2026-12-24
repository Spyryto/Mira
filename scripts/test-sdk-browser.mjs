import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {testCounter} from './sdk-counter.mjs';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {chromium} from 'playwright';
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'mira-browser-sdk-'));
const version=JSON.parse(fs.readFileSync('package.json','utf8')).version;
const bundle=path.resolve('dist/sdk/legacy/mira-sdk.json');
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
try{
  for(const [bin,script] of [[process.execPath,'dist/sdk/legacy/mira.js'],['php','dist/sdk/legacy/mira.php']]){
    const home=path.join(tmp,path.basename(script));const env={...process.env,MIRA_HOME:home,MIRA_VERSION:version};
    const install=spawnSync(bin,[script,'install',bundle],{env,encoding:'utf8'});
    assert.equal(install.status,0,install.stderr);
    const source=path.join(home,'versions',version,'quickstart','counter.mira');
    await testCounter(browser,bin,script,source,env);
  }
}finally{await browser.close();fs.rmSync(tmp,{recursive:true,force:true});}
