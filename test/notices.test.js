'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs/promises'),path=require('node:path');
const {setTimeout:sleep}=require('node:timers/promises');
const {service}=require('./http-fixture.cjs');
const {createNotices}=require('../lib/notices');
const {createNoticeSender}=require('../lib/mail');
const draft={subject:'维护时间说明',text:'周末调整开放时间',audience:'all',names:[]};
const address='student@example.org';
async function setup(t){
  const sent=[];
  const api=await service(t,{noticeSender:async(...args)=>sent.push(args)});
  const action=(type,input={},session='S')=>api.app.notices.action(type,session,input,()=>{});
  const status=async()=>{
    let job;
    for(let i=0;i<40;i++){job=await action('status');if(!job?.active)break;await sleep(10);}
    return job;
  };
  return {...api,sent,action,status};
}
test('老账号只能验证原邮箱，订阅验证码不能注册，预览不发送，退订使待送失效并移除密文',async t=>{
  const {folder,lastCode,advance,post,sent,action,status,base,cookie}=await setup(t);
  const me=async()=>(await (await fetch(base+'/api/me',{headers:{Cookie:cookie}})).json()).data.user;
  const sub='notices/subscribe',code='notices/code';
  assert.equal((await me()).notices,false);
  assert.equal((await action('preview',draft)).recipients,0);
  advance(65);
  assert.equal((await post(code,{email:'other@example.org'})).status,400);
  assert.equal((await post(code,{email:address},'')).status,401);
  assert.equal((await post(code,{email:address})).status,200);
  const otp={email:address,code:lastCode()};
  assert.equal((await post('register',{...otp,name:'new',password:'12345678901'})).status,400);
  assert.equal((await post(sub,otp)).status,200);
  assert.equal((await me()).notices,true);
  const users=path.join(folder,'accounts-v1');
  const account=path.join(users,(await fs.readdir(users))[0]);
  const source=await fs.readFile(account,'utf8');
  assert.ok(!source.includes(address)&&!!JSON.parse(source).noticeAddress);
  const p=await action('preview',draft);
  assert.equal(p.recipients,1);assert.equal(sent.length,0);
  assert.equal((await post('notices/unsubscribe',{})).data.notices,false);
  assert.ok(!JSON.parse(await fs.readFile(account,'utf8')).noticeAddress);
  await action('send',{previewId:p.previewId});
  assert.equal((await status()).skipped,1);
  assert.equal(sent.length,0);
});
test('新用户主动订阅，指定名单去重、会话绑定和防重，返回及磁盘无原始邮箱',async t=>{
  const {lastCode,post,action,status,sent,folder,app,advance}=await setup(t);
  const email='new-user@example.org';
  advance(65);
  assert.equal((await post('register/code',{email},'')).status,200);
  const result=await post('register',{email,code:lastCode(),name:'NEW',password:'only synthetic',notices:true},'');
  assert.equal(result.status,200);
  assert.equal((await app.accountActivity({query:'NEW'})).items[0].notices,true);
  const selected={...draft,audience:'selected',names:['NEW','new','测试学生','unknown']};
  await assert.rejects(action('preview',{...selected,subject:'注入\r\nBcc: a@example.org'}),{status:400});
  const first=await action('preview',selected);
  assert.equal(first.recipients,1);assert.equal(first.skipped,2);
  assert.ok(!JSON.stringify(first).includes(email));
  advance(121);
  await assert.rejects(action('send',{previewId:first.previewId}),{status:409});
  const {previewId}=await action('preview',selected);
  await assert.rejects(action('send',{previewId},'other'),{status:409});
  const attempts=await Promise.allSettled([action('send',{previewId}),action('send',{previewId})]);
  assert.equal(attempts.filter(r=>r.status==='fulfilled').length,1);
  assert.equal((await status()).sent,1);
  await assert.rejects(action('send',{previewId}),{status:409});
  assert.deepEqual(sent,[[email,draft.subject,draft.text]]);
  const raw=await fs.readFile(path.join(folder,'notices-daily.json'),'utf8');
  assert.ok(!raw.includes(email)&&!raw.includes(draft.subject));
  assert.equal((await action('preview',selected)).remaining,99);
  app.setStopped(true);
  await assert.rejects(action('preview',draft),{status:409});
});
test('逐封发送，停止时跳过剩余地址，额度预留跨重启生效，次日恢复',async t=>{
  const {folder}=await setup(t);
  let now=1797100000,calls=0,stopped=false;
  const start=()=>createNotices({dir:folder,accounts:{noticeTargets:async()=>({targets:Array.from({length:100},(_,i)=>i),skipped:0}),
    noticeMailbox:async()=>({})},email:{enabled:true,unseal:async()=>address},
    sender:async()=>{calls++;stopped=true;},pause:async()=>{},clock:()=>now,stopped:()=>stopped});
  const actions=start(),call=(n,b)=>actions.action(n,'s',b,()=>{});
  const p=await call('preview',draft);
  await call('send',{previewId:p.previewId});await sleep(5);
  const state=await call('status');
  assert.equal(calls,1);assert.equal(state.sent,1);assert.equal(state.skipped,99);
  stopped=false;
  const q=await start().action('preview','new',draft,()=>{});
  assert.equal(q.remaining,0);assert.equal(q.previewId,'');
  now+=86400;
  assert.equal((await call('preview',draft)).remaining,100);
});
test('邮件单收件人投递且正文按纯文本发送，附退订说明',async()=>{
  let item;
  const send=createNoticeSender({PL_QQ_MAIL_USER:'sender@qq.com',PL_QQ_MAIL_AUTH:'x'.repeat(16)},
    ()=>({sendMail:async opts=>{item=opts;return {accepted:[address]};}}));
  await send(address,'测试标题','测试正文');
  assert.deepEqual(item.envelope.to,[address]);assert.equal(item.html,undefined);
  assert.ok(!item.cc&&!item.bcc);assert.match(item.text,/取消订阅/);
});
