import net from 'node:net';
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
async function freePort(){
  const server=net.createServer();
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  const port=server.address().port;
  await new Promise(resolve=>server.close(resolve));return port;
}
async function stop(child){
  if(child.exitCode!==null||child.signalCode!==null)return;
  const exit=new Promise(resolve=>child.once('exit',resolve));
  if(process.platform==='win32')spawnSync('taskkill',['/PID',String(child.pid),'/T','/F']);
  else try{process.kill(-child.pid,'SIGTERM');}catch{}
  await Promise.race([exit,new Promise(resolve=>setTimeout(resolve,3000))]);
  if(child.exitCode===null&&child.signalCode===null)child.kill('SIGKILL');
}
export async function testCounter(browser,bin,script,source,env,cwd){
    const port=await freePort(), url='http://127.0.0.1:'+port+'/';
    const child=spawn(bin,[script,'serve',source,String(port)],{cwd,env,detached:process.platform!=='win32',stdio:['ignore','pipe','pipe']});
    let logs='';child.stdout.on('data',d=>logs+=d);child.stderr.on('data',d=>logs+=d);
    let page;
    try{
      let ready=false;
      for(let i=0;i<100;i++){
        if(child.exitCode!==null)throw Error(logs);
        try{ready=(await fetch(url,{signal:AbortSignal.timeout(500)})).ok;}catch{}
        if(ready)break;await new Promise(r=>setTimeout(r,100));
      }
      assert.ok(ready,logs);
      page=await browser.newPage();
      const errors=[];page.on('pageerror',e=>errors.push(e.message));
      await page.goto(url);
      await page.getByText('Mira counter',{exact:true}).waitFor();
      const button=page.getByRole('button',{name:'+1',exact:true});
      await page.getByText('0',{exact:true}).waitFor();
      await button.click();
      await page.getByText('1',{exact:true}).waitFor();
      await button.click();
      await page.getByText('2',{exact:true}).waitFor();
      assert.equal(await page.locator('#error').textContent(),'');
      assert.deepEqual(errors,[]);
      assert.equal((await fetch(url+'../README.md')).status,404);
      console.log(script+': actual browser counter 0 -> 1 -> 2');
    }finally{if(page)await page.close();await stop(child);}
}
