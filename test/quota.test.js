'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {createQuota,normalize,addressResolver}=require('../lib/quota');
const mockKey='sk-'+'demo'.repeat(10);
const req=(address='198.51.100.35',xff='')=>({socket:{remoteAddress:address},headers:{'x-forwarded-for':xff}});
async function setup(t,extra={}){
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pl-test-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const env={PL_QUOTA_DIR:dir,QINIU_API_KEY:mockKey,...extra};
  let now=Date.parse('2026-12-12T06:00:00+08:00')/1000;
  const create=()=>createQuota(env,{clock:()=>now});
  return {store:create(),env,dir,create,move:n=>{now+=n;}};
}
test('可信代理与 IPv4、IPv6 归一',()=>{
  assert.equal(normalize('::ffff:c000:201'),'192.0.2.1');
  assert.equal(normalize('[2001:0db8:0::1]:444'),'2001:db8::1');
  assert.equal(normalize('unknown'),'');
  const strict=addressResolver();
  assert.equal(strict(req('198.51.100.35','203.0.113.100')),'198.51.100.35');
  const forwarded=addressResolver('10.2.0.0/16,127.0.0.1,::1');
  assert.equal(forwarded(req('::ffff:127.0.0.1','192.0.2.9, 198.51.100.2, 10.2.0.3')),'198.51.100.2');
  assert.equal(forwarded(req('::1','192.0.2.1, none')),'');
  assert.equal(forwarded(req('10.2.0.1','')),'');
  assert.throws(()=>addressResolver('0.0.0.0/0'));
});
test('并发与重启间仅扣一次，磁盘不保留 IP 和 Key',async t=>{
  const {store,create,dir}=await setup(t);
  const list=await Promise.allSettled(Array.from({length:20},()=>create().debit(req(),3)));
  assert.equal(list.filter(i=>i.status==='fulfilled').length,1);
  assert.equal(list.filter(i=>i.reason?.code==='cooldown').length,19);
  const a=await store.status(req());
  assert.equal(a.remaining,7);assert.equal(a.wait,300);
  assert.equal((await create().status(req('::ffff:198.51.100.35'))).used,3);
  const raw=await fs.readFile(path.join(dir,'usage-v1.json'),'utf8');
  assert.ok(!raw.includes('198.51.100.35')&&!raw.includes(mockKey));
});
test('冷却严格为 300 秒，每日上限 10 篇，超额整批拒绝，IP 独立',async t=>{
  const {store,move}=await setup(t);
  assert.equal((await store.debit(req(),4)).used,4);
  move(299);await assert.rejects(()=>store.debit(req(),1),{code:'cooldown',status:429});
  move(1);await assert.rejects(()=>store.debit(req(),7),{code:'daily',status:429});
  assert.equal((await store.debit(req(),6)).remaining,0);
  move(301);await assert.rejects(()=>store.debit(req(),1),{code:'daily'});
  assert.equal((await store.debit(req('203.0.113.9'),10)).used,10);
  assert.equal((await store.status(req('203.0.113.10'))).used,0);
});
test('同一请求逐篇扣款，仅首篇启动冷却，跨请求不能续扣',async t=>{
  const {store,move,create}=await setup(t);
  const send=store.batch(req(),3);
  assert.equal((await store.status(req())).used,0);
  assert.equal((await send()).wait,300);
  move(50);
  await assert.rejects(store.batch(req(),1)(),{code:'cooldown'});
  const s=await send();
  assert.equal(s.used,2);assert.equal(s.wait,250);
  move(250);
  const next=create().batch(req(),1);
  assert.equal((await next()).used,3);
  await assert.rejects(send(),{code:'superseded'});
  await assert.rejects(next(),RangeError);
  assert.equal((await store.status(req())).used,3);
});
test('连续送审每篇仍检查全站限额、暂停、动态 IP 日限与换日',async t=>{
  const {store,move,env}=await setup(t,{PL_DAILY_SITE_LIMIT:'4'});
  const send=store.batch(req(),6);
  move(18*3600-10);
  await send();
  await store.setLimit(1);
  await assert.rejects(send(),{code:'daily'});
  await store.setLimit(10);
  env.PL_SHARED_OFF='1';
  await assert.rejects(send(),{code:'unavailable'});
  env.PL_SHARED_OFF='0';
  await store.debit(req('198.51.100.36'),3);
  await assert.rejects(send(),{code:'site'});
  assert.equal((await store.status(req())).used,1);
  move(10);
  await assert.rejects(send(),{code:'superseded'});
  const nextDay=await store.status(req());
  assert.equal(nextDay.used,0);assert.equal(nextDay.wait,290);
});
test('Redis 续扣需匹配第一笔扣款时间，不能延长冷却或加入另一批',async()=>{
  const now=1800000000,commands=[];
  const store=createQuota({UPSTASH_REDIS_REST_URL:'https://redis.invalid',UPSTASH_REDIS_REST_TOKEN:'test',QINIU_API_KEY:mockKey},
    {transport:async(_,opts)=>{
      commands.push(JSON.parse(opts.body));
      const n=commands.length;
      return {ok:true,json:async()=>({result:n===3?['superseded',now+330,3,now+300,3]:['ok',now+50*(n-1),n,now,n]})};
    }});
  const send=store.batch(req(),3);
  await send();assert.equal((await send()).wait,250);
  await assert.rejects(send(),{code:'superseded'});
  assert.deepEqual(commands.map(c=>c.slice(5)),[[1,0,10],[1,0,10,now],[1,0,10,now]]);
  assert.match(commands[1][1],/last~=batchStart/);
});
test('北京时间零点重算天数，跨日仍须冷却，支持全站日上限',async t=>{
  const {store,move}=await setup(t,{PL_DAILY_SITE_LIMIT:'6'});
  move(18*3600-20);
  const s=await store.debit(req(),6);
  assert.equal(s.resetAt-s.serverTime,20);
  await assert.rejects(()=>store.debit(req('203.0.113.25'),1),{code:'site'});
  move(20);
  const day=await store.status(req());
  assert.equal(day.remaining,10);assert.equal(day.wait,280);
  await assert.rejects(()=>store.debit(req(),3),{code:'cooldown'});
  move(280);assert.equal((await store.debit(req(),4)).siteRemaining,2);
});
test('断网、损坏、云端临时盘、缺失配置一律禁用共享',async t=>{
  const {dir,env,store}=await setup(t);
  await fs.writeFile(path.join(dir,'usage-v1.json'),'bad');
  for(const q of [store,createQuota({}),createQuota({...env,PL_SHARED_OFF:'1'}),createQuota({...env,PL_FUNCTION_WEB:'1'}),
    createQuota({...env,UPSTASH_REDIS_REST_URL:'https://redis.invalid',UPSTASH_REDIS_REST_TOKEN:'fake'},{transport:async()=>{throw Error('offline');}})]){
    assert.equal((await q.status(req())).available,false);
    await assert.rejects(()=>q.debit(req(),2),{code:'unavailable'});
  }
});
test('修改 IP 日限额不清空已用篇数、冷却和全站消耗，重启仍生效',async t=>{
  const {store,create,dir,move}=await setup(t,{PL_DAILY_SITE_LIMIT:'14'});
  assert.equal(store.getLimit(),10);
  await store.debit(req(),8);
  const file=path.join(dir,'usage-v1.json');
  const before=await fs.readFile(file,'utf8');
  assert.equal(await store.setLimit(3),3);
  assert.equal(store.getLimit(),3);
  assert.equal(await fs.readFile(file,'utf8'),before);
  const q=await store.status(req());
  assert.deepEqual([q.used,q.remaining,q.limit,q.wait,q.siteRemaining],[8,0,3,300,6]);
  await assert.rejects(store.debit(req(),1),{code:'daily'});
  const restart=create();
  assert.equal(restart.getLimit(),3);
  assert.deepEqual(await restart.status(req()),q);
  assert.equal((await restart.status(req('203.0.113.12'))).remaining,3);
  await restart.setLimit(15);
  await assert.rejects(restart.debit(req(),1),{code:'cooldown'});
  move(300);
  await assert.rejects(restart.debit(req(),7),{code:'site'});
  assert.equal((await restart.debit(req(),6)).remaining,1);
  move(86400);
  assert.equal((await create().status(req())).remaining,15);
});
test('管理员限额只接受整数，多个更新顺序落盘，暂停共享时仍可设置',async t=>{
  const {store,env,create,dir}=await setup(t,{PL_SHARED_OFF:'1'});
  for(const v of [undefined,null,false,'20',[],{},-1,0,1.5,1001,Infinity,NaN]){
    await assert.rejects(store.setLimit(v),RangeError);
  }
  assert.equal(store.getLimit(),10);
  await Promise.all([store.setLimit(1),store.setLimit(8),store.setLimit(1000)]);
  assert.equal(store.getLimit(),1000);
  assert.equal(create().getLimit(),1000);
  assert.equal((await store.status(req())).available,false);
  assert.deepEqual(await fs.readdir(dir),['ip-limit-v1.json']);
  env.PL_SHARED_OFF='0';
  assert.equal((await store.status(req())).remaining,1000);
  await store.setLimit(1);
  await assert.rejects(store.debit(req(),2),{code:'daily'});
  assert.equal((await store.debit(req(),1)).remaining,0);
  await assert.rejects(createQuota({}).setLimit(3),/PL_QUOTA_DIR/);
  await assert.rejects(createQuota({...env,PL_FUNCTION_WEB:'1'}).setLimit(3),/PL_QUOTA_DIR/);
});
test('限额文件损坏时关闭共享，管理员显式修复后恢复，原有用量不变',async t=>{
  const {store,create,dir}=await setup(t);
  await store.debit(req(),2);
  for(const raw of ['bad','null','{}','{"limit":"2"}','{"limit":0}','{"limit":1001}']){
    await fs.writeFile(path.join(dir,'ip-limit-v1.json'),raw);
    const q=create();
    assert.equal(q.getLimit(),0);
    assert.equal((await q.status(req())).available,false);
    await assert.rejects(q.debit(req(),1),{code:'unavailable'});
  }
  const repaired=create();
  await repaired.setLimit(5);
  assert.equal((await repaired.status(req())).remaining,3);
  assert.equal(create().getLimit(),5);
});
test('落盘失败明确报错，内存限额不变，随后可重新保存',async t=>{
  const {store,dir,create}=await setup(t);
  const file=path.join(dir,'ip-limit-v1.json');
  await fs.mkdir(file);
  await assert.rejects(store.setLimit(900));
  assert.equal(store.getLimit(),10);
  assert.equal(create().getLimit(),0);
  assert.deepEqual(await fs.readdir(dir),['ip-limit-v1.json']);
  await fs.rmdir(file);
  await store.setLimit(7);
  assert.equal(create().getLimit(),7);
});
test('Redis 使用默认或管理员配置的上限，降低后允许查询超额用量并阻止扣款',async t=>{
  const {env}=await setup(t);
  const redis={UPSTASH_REDIS_REST_URL:'https://redis.invalid',UPSTASH_REDIS_REST_TOKEN:'test'};
  let used=0,last=0;
  const time=1800000000,calls=[];
  const transport=async(_,opts)=>{
    const command=JSON.parse(opts.body);
    calls.push(command);
    const [, , , , ,n, ,limit]=command;
    const code=n&&used+n>limit?'daily':'ok';
    if(n&&code==='ok'){used+=n;last=time;}
    return {ok:true,json:async()=>({result:[code,time,used,last,used]})};
  };
  const serverless=createQuota({...redis,QINIU_API_KEY:mockKey},{transport});
  assert.equal((await serverless.status(req())).limit,10);
  assert.equal((await serverless.debit(req(),8)).remaining,2);
  const server=createQuota({...env,...redis},{transport});
  await server.setLimit(4);
  const status=await server.status(req());
  assert.deepEqual([status.limit,status.used,status.remaining,status.wait],[4,8,0,300]);
  await assert.rejects(server.debit(req(),1),{code:'daily'});
  assert.equal(used,8);
  assert.deepEqual(calls.map(c=>c.slice(5)),[[0,0,10],[8,0,10],[0,0,4],[1,0,4]]);
  assert.match(calls[0][1],/local limit=tonumber\(ARGV\[3\]\)/);
  assert.match(calls[0][1],/if not owner and used\+n>limit then code='daily'/);
  assert.match(calls[0][1],/local owner=ARGV\[5\]=='1'/);
  assert.match(calls[0][1],/elseif cap>0 and total\+n>cap then code='site'/);
});
