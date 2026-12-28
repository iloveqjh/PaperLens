'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const os=require('node:os');
const fs=require('node:fs/promises');
const {createApp}=require('../server');

test('emergency stop aborts running work, blocks new requests, survives a restart and restores', {timeout:10000}, async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pl-stop-'));
  const env={PL_ADMIN_DIR:dir,PL_QUOTA_DIR:dir,PL_ACCOUNT_DIR:dir};
  const servers=[];
  t.after(async()=>{
    for(const app of servers){
      app.closeAllConnections();
      await new Promise(r=>app.close(r));
    }
    await fs.rm(dir,{recursive:true,force:true});
  });
  let start,aborted=false,calls=0;
  const started=new Promise(r=>{start=r;});
  const engine={local:(payload,emit,{signal})=>new Promise((resolve,reject)=>{
    calls++;
    signal.addEventListener('abort',()=>{aborted=true;reject(signal.reason);},{once:true});
    start();
  })};
  let cookie,code;
  async function launch(){
    const app=createApp({env,engine,mailer:async(email,otp)=>{code=otp;}});servers.push(app);
    await new Promise(r=>app.listen(0,'127.0.0.1',r));
    const url='http://127.0.0.1:'+app.address().port;
    if(!cookie){
      const email='demo@example.org',headers={'Content-Type':'application/json',Origin:url};
      assert.equal((await fetch(url+'/api/register/code',{method:'POST',headers,body:JSON.stringify({email})})).status,200);
      const signed=await fetch(url+'/api/register',{method:'POST',headers,
        body:JSON.stringify({name:'测试账户',password:'Test only 123',email,code})});
      assert.equal(signed.status,200);
      cookie=signed.headers.get('set-cookie').split(';')[0];
    }
    if(!app.stopped())await (await fetch(url+'/api/plaza')).json();
    const submit=()=>fetch(url+'/api/analyze',{method:'POST',headers:{'Content-Type':'application/json',Cookie:cookie},
      body:JSON.stringify(require('./single-pdf.test').preview)});
    return {app,url,submit};
  }
  const first=await launch();
  const pending=first.submit().then(r=>r.text()).catch(()=>null);
  await Promise.race([started,pending.then(()=>{throw Error('job never started');})]);
  first.app.setStopped(true);
  await pending;
  assert.ok(aborted);
  assert.equal(first.app.activeJobs(),0);
  assert.equal((await first.submit()).status,503);
  assert.equal(calls,1);
  await new Promise(r=>first.app.close(r));
  const second=await launch();
  const resp=await fetch(second.url+'/api/health');
  assert.equal(resp.status,503);
  assert.equal((await resp.json()).code,'maintenance');
  second.app.setStopped(false);
  assert.equal((await fetch(second.url+'/api/health')).status,200);
  assert.ok(!(await launch()).app.stopped());
});
