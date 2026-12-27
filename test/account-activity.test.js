'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const {createHash}=require('node:crypto');
const {createAccounts,AccountError}=require('../lib/accounts');

const credentials={name:'同学_A',password:'local activity test input'};
const empty={shared:0,personal:0,rules:0,web:0};
const req=cookie=>({paperSecure:true,headers:{cookie},socket:{remoteAddress:'192.0.2.1'}});
const response=()=>({setHeader(k,v){assert.equal(k,'Set-Cookie');this.cookie=v.split(';')[0];}});
const status=code=>e=>e instanceof AccountError&&e.status===code;
async function fixture(t){
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'pl-account-activity-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const env={PL_ACCOUNT_DIR:root};
  const file=name=>path.join(root,'accounts-v1',createHash('sha256').update(name.toLowerCase()).digest('hex')+'.json');
  return {a:createAccounts(env),env,file};
}
async function register(a,name=credentials.name,mail='f'){
  const res=response();
  await a.register(req(),res,{...credentials,name},mail.repeat(64));
  return req(res.cookie);
}

test('登录时间只随成功认证更新，过期和未登录请求不记用量',async t=>{
  const {a}=await fixture(t);
  let now=Date.now();
  t.mock.method(Date,'now',()=>now);
  assert.deepEqual(await a.activity(),{total:0,page:1,pageSize:20,items:[]});
  const me=await register(a);
  const row={name:credentials.name,createdAt:now,lastLoginAt:now,lastReviewAt:0,
    historyCount:0,today:empty,lifetime:empty};
  assert.deepEqual((await a.activity()).items,[row]);
  now+=500;
  await assert.rejects(a.login(req(),response(),{...credentials,password:'wrong local input'}),status(401));
  assert.deepEqual((await a.activity()).items,[row]);
  const next=response();
  await a.login(me,next,credentials);
  row.lastLoginAt=now;
  const usage={kind:'shared',count:3,web:true};
  assert.equal(await a.note(me,usage),null);
  assert.equal(await a.note(req(),usage),null);
  assert.equal(await createAccounts({}).note(req(),usage),null);
  now+=8*86400000;
  assert.equal(await a.note(req(next.cookie),usage),null);
  assert.deepEqual((await a.activity()).items,[row]);
});

test('共享和自有 AI 分开按篇计数，联网按请求计数，北京零点重置今日统计并持久化',async t=>{
  const {a,env}=await fixture(t);
  let now=Date.parse('2026-01-31T15:59:59.999Z');
  t.mock.method(Date,'now',()=>now);
  const me=await register(a);
  assert.equal(await a.note(me,{kind:'shared',count:6,web:true}),true);
  assert.equal(await a.note(me,{kind:'personal',count:2,web:true}),true);
  assert.equal(await a.note(me,{kind:'rules',count:12}),true);
  const first=(await a.activity()).items[0];
  assert.equal(first.lastReviewAt,now);
  assert.equal(first.historyCount,0);
  assert.deepEqual(first.today,{shared:6,personal:2,rules:12,web:2});
  assert.deepEqual(first.lifetime,first.today);
  now++;
  const midnight=(await a.activity()).items[0];
  assert.deepEqual(midnight.today,empty);
  assert.deepEqual(midnight.lifetime,first.today);
  const restarted=createAccounts(env);
  assert.deepEqual((await restarted.activity()).items,[midnight]);
  await restarted.note(me,{kind:'shared',count:3});
  const next=(await restarted.activity()).items[0];
  assert.equal(next.lastReviewAt,now);
  assert.deepEqual(next.today,{shared:3,personal:0,rules:0,web:0});
  assert.deepEqual(next.lifetime,{shared:9,personal:2,rules:12,web:2});
  next.today.shared=100;
  next.lifetime.web=100;
  assert.equal((await restarted.activity()).items[0].today.shared,3);
  assert.equal((await restarted.activity()).items[0].lifetime.web,2);
});

test('并发复核与历史提交不丢计数，清除摘要不清除用量，各账号独立且只投影公开字段',async t=>{
  const {a,env,file}=await fixture(t);
  const me=await register(a),other=await register(a,'同学_B','e');
  const result={papers:1,source:'doi',items:[{title:'private-title'}],query:'private-query'};
  await Promise.all([a.activity(),a.activity(),a.note(other,{kind:'personal',count:2}),
    ...Array.from({length:13},()=>a.record(me,result)),
    ...Array.from({length:12},()=>a.note(me,{kind:'shared',count:3,web:true,
      body:'private-body',key:'private-key',query:'private-query',email:'private@example.com'}))]);
  const rows=await a.activity({query:' 同学_ａ '});
  assert.equal(rows.total,1);
  const first=rows.items[0];
  assert.deepEqual(Object.keys(first).sort(),['createdAt','historyCount','lastLoginAt','lastReviewAt','lifetime','name','today']);
  assert.equal(first.historyCount,10);
  assert.deepEqual(first.lifetime,{shared:36,personal:0,rules:0,web:12});
  assert.equal((await a.history(me)).length,10);
  assert.doesNotMatch(JSON.stringify(rows),/private|192\.0\.2\.1|[a-f0-9]{32}|@/);
  assert.doesNotMatch(await fs.readFile(file(credentials.name),'utf8'),/private-(body|key|query)|example\.com|192\.0\.2\.1/);
  await a.clear(me);
  assert.deepEqual((await a.activity({query:'_a'})).items,[{...first,historyCount:0}]);
  const stored=createAccounts(env);
  assert.deepEqual((await stored.activity({query:'_a'})).items,[{...first,historyCount:0}]);
  assert.deepEqual((await stored.activity({query:'_b'})).items[0].lifetime,{...empty,personal:2});
  assert.equal((await stored.activity({query:'private-title'})).total,0);
});

test('旧账号不根据摘要臆测历史用量，分页稳定，更新后按最近活动排序',async t=>{
  const {a,env,file}=await fixture(t);
  const me=await register(a);
  await a.record(me,{source:'doi',papers:8,aiEnabled:true});
  const old=JSON.parse(await fs.readFile(file(credentials.name),'utf8'));
  delete old.createdAt;
  delete old.lastLoginAt;
  await fs.writeFile(file(old.name),JSON.stringify(old));
  for(let i=0;i<23;i++){
    const name='分页_'+String(i).padStart(2,'0');
    const user={name,salt:'0'.repeat(32),hash:'0'.repeat(64),version:1,sessions:[],history:[],
      activity:{day:0,lifetime:{shared:'invalid',personal:-5,rules:'private-text',web:0,secret:'private-text'}},
      createdAt:100+i,lastLoginAt:100+i};
    await fs.writeFile(file(name),JSON.stringify(user));
  }
  const b=createAccounts(env);
  const legacy=await b.activity({query:'同学'});
  assert.deepEqual(legacy.items,[{name:credentials.name,createdAt:0,lastLoginAt:0,lastReviewAt:0,
    historyCount:1,today:empty,lifetime:empty}]);
  const p1=await b.activity({query:'分页',page:0});
  const p2=await b.activity({query:'分页',page:'2'});
  assert.equal(p1.total,23);
  assert.equal(p1.pageSize,20);
  assert.equal(p1.items.length,20);
  assert.deepEqual(p1.items[0].lifetime,empty);
  assert.equal(p1.items[0].name,'分页_22');
  assert.deepEqual(p2.items.map(u=>u.name),['分页_02','分页_01','分页_00']);
  assert.deepEqual(await b.activity({query:'分页',page:100}),p2);
  assert.deepEqual(await b.activity({query:'没有匹配',page:2}),{total:0,page:1,pageSize:20,items:[]});
  await b.note(me,{kind:'rules',count:1});
  const current=(await b.activity()).items[0];
  assert.equal(current.name,credentials.name);
  assert.deepEqual(current.lifetime,{...empty,rules:1});
  assert.equal(current.createdAt,0);
  assert.equal(current.lastLoginAt,0);
  assert.ok(current.lastReviewAt>0);
});

test('非整篇计数、未知复核类型和非法联网标记不会写入账号',async t=>{
  const {a}=await fixture(t);
  const me=await register(a);
  const initial=await a.activity();
  for(const input of [{kind:'web',count:1},{kind:'rules',count:1,web:true},
    {kind:'rules',count:0},{kind:'personal',count:2.5},{kind:'shared',count:1,web:'yes'},
    {kind:'personal',count:-1},{kind:'shared',count:Number.MAX_SAFE_INTEGER+1}]){
    await assert.rejects(a.note(me,input),status(400));
  }
  assert.deepEqual(await a.activity(),initial);
});
