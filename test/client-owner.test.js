'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {randomBytes}=require('node:crypto');
const {provision}=require('../lib/provision-client');
const {service,studies}=require('./http-fixture.cjs');
const fs=require('node:fs/promises'),path=require('node:path');
const newOwner=()=>({name:'LocalTester',password:randomBytes(18).toString('hex')});
const {preview:material,binding}=require('./single-pdf.test');
async function run(post,cookie,extra={}){
  const preview=await post('analyze',material,cookie);
  assert.equal(preview.type,'full-preview');
  return post('analyze',{...binding,previewId:preview.previewId,mode:'shared',fullText:'confirm',allowExcerpts:true,...extra},cookie);
}
test('本机建立的前台站长免 IP 次数和冷却，普通用户在同一地址的用量独立',async t=>{
  const {post,app,base,cookie,folder,calls}=await service(t);
  await app.setLimit(1);
  const quota=async val=>(await (await fetch(base+'/api/quota',{headers:{Cookie:val}})).json()).data;
  const who=newOwner();
  assert.equal(await provision(folder,who),'CREATED');
  const files=await fs.readdir(path.join(folder,'accounts-v1'));
  for(const f of files){
    const raw=await fs.readFile(path.join(folder,'accounts-v1',f),'utf8');
    assert.ok(!raw.includes(who.password));
    const account=JSON.parse(raw);
    if(account.name===who.name)assert.deepEqual(account.sessions,[]);
  }
  assert.equal(await provision(folder,{...newOwner(),name:who.name.toLowerCase()}),'CONFLICT');
  assert.equal(await provision(folder,{...newOwner(),name:'测试学生'}),'CONFLICT');
  const signed=await post('login',who,'');
  assert.equal(signed.data.unlimited,true);
  const owner=signed.headers.get('set-cookie').split(';')[0];
  assert.equal((await quota(owner)).unlimited,true);
  assert.ok(!(await quota(cookie)).unlimited);
  for(let i=0;i<2;i++){
    const a=await run(post,owner);
    assert.ok(a.result.aiEnabled&&a.result.quota.unlimited);
    assert.equal(a.result.quota.wait,0);
  }
  assert.equal((await quota(cookie)).used,0);
  assert.equal((await run(post,cookie,{unlimited:true})).status,400);
  assert.ok((await run(post,cookie)).result.aiEnabled);
  assert.equal((await run(post,cookie)).status,429);
  assert.equal((await quota(cookie)).wait,300);
  assert.ok((await run(post,owner)).result.aiEnabled);
  assert.equal((await quota(owner)).used,3);
  assert.equal((await quota(cookie)).used,1);
  assert.equal(calls.length,4);
  const rows=await app.accountActivity({query:who.name});
  assert.equal(rows.items[0].lifetime.shared,3);
  await post('logout',{},owner);
  assert.ok(!(await quota(owner)).unlimited);
  assert.equal((await post('login',{name:'测试学生',password:'Test only 123',clientRole:'owner',unlimited:true},'')).data.unlimited,undefined);
});
test('站长遵守共享总开关及全站硬上限，既有账号不会被覆盖',async t=>{
  const {post,folder,env,calls}=await service(t,{env:{PL_DAILY_SITE_LIMIT:'1'}});
  const who=newOwner();
  assert.equal(await provision(folder,{...who,password:'short'}),'INVALID');
  assert.equal(await provision(folder,who),'CREATED');
  const owner=(await post('login',who,'')).headers.get('set-cookie').split(';')[0];
  env.PL_SHARED_OFF='1';
  assert.equal((await run(post,owner)).status,503);
  env.PL_SHARED_OFF='0';
  assert.equal(calls.length,0);
  assert.ok((await run(post,owner)).result.aiEnabled);
  assert.equal((await run(post,owner)).status,429);
  assert.equal(calls.length,1);
});
