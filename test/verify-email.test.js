'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const {createEmailVerification}=require('../lib/verify-email');
const {createApp}=require('../server');
const {createAccounts,AccountError}=require('../lib/accounts');

const address='student@example.org',ip='192.0.2.5',nextIp='192.0.2.9';
const status=n=>err=>err instanceof AccountError&&err.status===n;
const save=mail=>mail;
const midnight=Date.parse('2026-01-06T00:00:00+08:00')/1000;
async function fixture(t){
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'pl-email-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const sent=[];
  let time=midnight+10;
  const clock=()=>time,mailer=async(email,code)=>sent.push({email,code});
  function service(delivery=mailer){return createEmailVerification({root,clock,mailer:delivery});}
  return {root,clock,service,mailer,sent,advance:n=>{time+=n;}};
}

test('验证邮件只返回计时信息，拒绝无效地址，重发仅保留新码，成功后不可再次使用',async t=>{
  const {service,sent,advance}=await fixture(t);
  const a=service();
  for(const malformed of [null,{},1,'a','x@@example.com','x@localhost','test@.example.com','a..b@example.org',
    'x@example.com\r\nCc:y@example.org','x@-example.org','a'.repeat(65)+'@example.org']){
    await assert.rejects(a.send(malformed,ip),status(400));
  }
  assert.equal(sent.length,0);
  assert.deepEqual(await a.send(' STUdent@EXAMPLE.org ',ip),{expiresIn:300,retryAfter:60});
  const first=sent[0];
  assert.equal(first.email,address);
  assert.match(first.code,/^\d{6}$/);
  await assert.rejects(a.verify('different@example.org',first.code,save),status(400));
  advance(60);
  await a.send(address,ip);
  const second=sent[1];
  assert.notEqual(first.code,second.code);
  await assert.rejects(a.verify(address,first.code,save),status(400));
  const mail=await a.verify(address.toUpperCase(),second.code,save);
  assert.match(mail,/^[0-9a-f]{64}$/);
  await assert.rejects(a.verify(address,second.code,save),status(400));
});

test('五次错误作废、过期不得注册；密码或名字校验失败可修正后重试',async t=>{
  const {service,sent,advance}=await fixture(t);
  const a=service();
  await a.send(address,ip);
  const code=sent[0].code,bad=code==='111111'?'111112':'111111';
  for(let i=0;i<5;i++)await assert.rejects(a.verify(address,bad,save),status(400));
  await assert.rejects(a.verify(address,code,save),status(400));
  advance(60);await a.send(address,ip);
  advance(300);await assert.rejects(a.verify(address,sent[1].code,save),status(400));
  await a.send(address,ip);
  const valid=sent[2].code;
  await assert.rejects(a.verify(address,valid,async()=>{throw new AccountError('该用户名已被使用。',409);}),status(409));
  await a.verify(address,valid,save);
});

test('发信并发预约、验证并发消费，按地址和 IP 限速，重启保留额度但不保留验证码',async t=>{
  const {service,advance,sent,root}=await fixture(t);
  const a=service();
  const deliveries=await Promise.allSettled([a.send(address,ip),a.send(address,nextIp),a.send('other@example.org',ip)]);
  assert.equal(deliveries.filter(r=>r.status==='fulfilled').length,1);
  assert.ok(deliveries.filter(r=>r.status==='rejected').every(r=>status(429)(r.reason)));
  assert.equal(sent.length,1);
  const {code}=sent[0];
  const verify=()=>a.verify(address,code,async()=>{await Promise.resolve();return true;});
  const results=await Promise.allSettled([verify(),verify()]);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
  advance(60);await a.send(address,ip);
  const b=service();
  await assert.rejects(b.send('other@example.org',ip),status(429));
  await assert.rejects(b.verify(address,sent[1].code,save),status(400));
  advance(25);
  await assert.rejects(b.send(address,nextIp),e=>status(429)(e)&&e.retryAfter===35);
  const ledger=JSON.parse(await fs.readFile(path.join(root,'mail-usage-v1.json'),'utf8'));
  assert.equal(ledger.length,2);
  for(const row of ledger){
    assert.deepEqual(Object.keys(row).sort(),['ip','mail','time']);
    assert.match(row.mail,/^[0-9a-f]{64}$/);
    assert.match(row.ip,/^[0-9a-f]{64}$/);
  }
});

test('按北京时间跨日重置，午夜前的间隔仍有效，单地址、单 IP、站点日限额均生效',async t=>{
  const {service,advance,sent}=await fixture(t);
  const a=service();
  for(let n=0;n<5;n++){await a.send(address,ip);advance(60);}
  await assert.rejects(a.send(address,nextIp),status(429));
  for(let n=5;n<20;n++){await a.send('q'+n+'@example.org',ip);advance(60);}
  await assert.rejects(a.send('unseen@example.org',ip),status(429));
  for(let n=20;n<99;n++){
    await a.send('q'+n+'@example.org','192.0.2.'+(n+10));advance(60);
  }
  advance(86400-10-99*60-15);
  await a.send('last@example.org',nextIp);
  await assert.rejects(a.send('new@example.org','192.0.2.202'),e=>status(429)(e)&&e.retryAfter===15);
  assert.equal(sent.length,100);
  advance(15);
  await assert.rejects(a.send('last@example.org',ip),e=>status(429)(e)&&e.retryAfter===45);
  await a.send(address,ip);
  assert.equal(sent.length,101);
});

test('发信失败隐藏上游详情，不签发验证码并仍受限速，异常记录拒绝重置',async t=>{
  const {service,root}=await fixture(t);
  let failed;
  const a=service(async(mail,code)=>{failed=code;throw Error('模拟上游异常 '+mail+' '+code);});
  await assert.rejects(a.send(address,ip),e=>status(503)(e)&&!e.message.includes(address)&&!e.message.includes(failed));
  await assert.rejects(a.verify(address,failed,save),status(400));
  await assert.rejects(a.send(address,ip),status(429));
  await fs.writeFile(path.join(root,'mail-usage-v1.json'),'invalid');
  await assert.rejects(service().send(address,ip),status(503));
});

async function api(t,fixture,mailer){
  const env={PL_ACCOUNT_DIR:fixture.root,PL_MAX_AUTH:'1'};
  const app=createApp({env,mailer,clock:fixture.clock});
  await new Promise(r=>app.listen(0,'127.0.0.1',r));
  t.after(async()=>{app.closeAllConnections();await new Promise(r=>app.close(r));});
  const base='http://127.0.0.1:'+app.address().port;
  return async(route,body,origin=base)=>{
    const response=await fetch(base+'/api/'+route,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',Origin:origin},body:body?JSON.stringify(body):undefined});
    return {status:response.status,retry:response.headers.get('Retry-After'),body:await response.json()};
  };
}
const person={name:'注册示例',password:'unit test only 123'};
test('HTTP 注册不可略过邮箱验证，防跨站，邮箱去重且注册不回显邮箱、摘要或验证码',async t=>{
  const f=await fixture(t),call=await api(t,f,f.mailer);
  const payload={...person,email:address};
  assert.equal((await call('register/code',{email:address},'https://foreign.example')).status,403);
  assert.equal(f.sent.length,0);
  assert.equal((await call('register',{...payload,mailId:'a'.repeat(64)})).status,400);
  assert.equal((await call('register/code',{email:address})).status,200);
  const again=await call('register/code',{email:address});
  assert.equal(again.status,429);assert.equal(again.retry,'60');
  const registered=await call('register',{...payload,code:f.sent[0].code});
  assert.deepEqual(registered.body,{ok:true,data:{name:person.name}});
  const folder=path.join(f.root,'accounts-v1');
  const raw=await fs.readFile(path.join(folder,(await fs.readdir(folder))[0]),'utf8');
  assert.ok(!raw.includes(address));assert.match(JSON.parse(raw).mailId,/^[0-9a-f]{64}$/);
  const second=await api(t,f,f.mailer);f.advance(60);
  assert.equal((await second('register/code',{email:address.toUpperCase()})).status,200);
  assert.equal((await second('register',{...payload,name:'另一个账号',code:f.sent[1].code})).status,409);
  assert.equal((await fs.readdir(folder)).length,1);
});

test('未配置发件服务时两注册入口均 503，旧版无邮箱账号仍可登录',async t=>{
  const f=await fixture(t);
  const account=createAccounts({PL_ACCOUNT_DIR:f.root});
  await account.register({headers:{}},{setHeader(){}},person,'1'.repeat(64));
  const folder=path.join(f.root,'accounts-v1');
  const file=path.join(folder,(await fs.readdir(folder))[0]);
  const old=JSON.parse(await fs.readFile(file,'utf8'));delete old.mailId;
  await fs.writeFile(file,JSON.stringify(old));
  const call=await api(t,f,null);
  const me=(await call('me')).body.data;
  assert.ok(me.enabled&&!me.registrationEnabled);
  assert.equal((await call('register/code',{email:address})).status,503);
  assert.equal((await call('register',person)).status,503);
  assert.deepEqual((await call('login',person)).body,{ok:true,data:{name:person.name}});
});
