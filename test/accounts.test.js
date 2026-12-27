'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {createAccounts,AccountError}=require('../lib/accounts');

const auth={name:'示例_A',password:'local test only 123'};
// The storage layer accepts only a verified identifier supplied by the server.
const mailId='a'.repeat(64);
const req=(cookie='',secure=true)=>({headers:{cookie},paperSecure:secure});
function response(){
  return {setHeader(k,v){assert.equal(k,'Set-Cookie');this.value=v;this.cookie=v.split(';')[0];}};
}
const status=code=>e=>e instanceof AccountError&&e.status===code;
async function fixture(t){
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'paperlens-account-test-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const env={PL_ACCOUNT_DIR:root};
  return {env,accounts:createAccounts(env),dir:path.join(root,'accounts-v1')};
}
async function accountFile(dir){
  const files=await fs.readdir(dir);
  assert.equal(files.length,1);
  assert.match(files[0],/^[a-f0-9]{64}\.json$/);
  return path.join(dir,files[0]);
}

test('缺少独立存储时禁用账号，未登录操作不留记录',async()=>{
  const a=createAccounts({});
  assert.equal(a.enabled,false);
  assert.equal(await a.current(req()),null);
  assert.equal(await a.record(req(),{papers:1}),null);
  await assert.rejects(a.register(req(),response(),auth),status(503));
  assert.throws(()=>createAccounts({PL_ACCOUNT_DIR:'relative'}),status(503));
});

test('注册后持久化，登录轮换会话，退出和到期后不可访问记录',async t=>{
  const {accounts:a,env,dir}=await fixture(t);
  const res=response();
  await assert.rejects(a.register(req(),res,{...auth,mailId}),status(400));
  assert.deepEqual(await a.register(req(),res,auth,mailId),{name:auth.name});
  assert.match(res.value,/^__Host-pl_sid=/);
  for(const part of ['HttpOnly','Secure','SameSite=Lax','Path=/','Max-Age=604800'])assert.ok(res.value.split('; ').includes(part));
  const logged=req('other=1; '+res.cookie), b=createAccounts(env);
  assert.deepEqual(await b.current(logged),{name:auth.name});
  assert.equal(await b.current(req(res.cookie,false)),null);
  assert.equal(await b.current(req(res.cookie+'; '+res.cookie)),null);
  const file=await accountFile(dir),raw=await fs.readFile(file,'utf8');
  assert.ok(!raw.includes(auth.password)&&!raw.includes(res.cookie.split('.').at(-1)));
  if(process.platform!=='win32'){
    assert.equal((await fs.stat(dir)).mode&0o777,0o700);
    assert.equal((await fs.stat(file)).mode&0o777,0o600);
  }
  const next=response();
  await b.login(logged,next,{...auth,name:'  示例_ａ '});
  assert.notEqual(next.cookie,res.cookie);
  assert.equal(await b.current(logged),null);
  assert.deepEqual(await b.current(req(next.cookie)),{name:auth.name});
  const local=response();
  await b.login(req('',false),local,auth);
  assert.doesNotMatch(local.value,/; Secure/);
  const out=response();
  await b.logout(req(next.cookie),out);
  assert.match(out.value,/Max-Age=0;/);
  assert.equal(await b.current(req(next.cookie)),null);
  assert.deepEqual(await b.current(req(local.cookie,false)),{name:auth.name});
  const future=Date.now()+8*86400000;
  t.mock.method(Date,'now',()=>future);
  assert.equal(await b.current(req(local.cookie,false)),null);
  await assert.rejects(b.history(req(local.cookie,false)),status(401));
});

test('用户名规范化、密码限制、错误消息及并发注册上限',async t=>{
  const {accounts:a,dir}=await fixture(t);
  for(const bad of [{name:'a'},{name:'../file'},{name:'a'.repeat(25)},{password:'tiny'},{password:' '.repeat(12)},{password:'x'.repeat(129)}]){
    await assert.rejects(a.register(req(),response(),{...auth,...bad},mailId),status(400));
  }
  const jobs=[auth,{...auth,name:'示例_a'},{...auth,name:'测试用户'}].map(body=>a.register(req(),response(),body,mailId));
  const results=await Promise.allSettled(jobs);
  assert.deepEqual(results.map(r=>r.reason?.status??200).sort(),[200,409,429]);
  await accountFile(dir);
  const failures=await Promise.allSettled([
    a.login(req(),response(),{...auth,password:'an incorrect input'}),
    a.login(req(),response(),{...auth,name:'未注册用户'})
  ]);
  assert.ok(failures.every(r=>status(401)(r.reason)));
  assert.equal(failures[0].reason.message,failures[1].reason.message);
});

test('每个账号只保留最近十次摘要，批量写入无覆盖，清除互不影响',async t=>{
  const {accounts:a,env,dir}=await fixture(t);
  const first=response(),second=response();
  await a.register(req(),first,auth,mailId);
  const me=req(first.cookie);
  const sample={source:'local',title:'private.csv',papers:1,priority:2,values:6,pairs:4,aiEnabled:true,
    key:'private-key',queryText:'private-query',files:['private-input'],summary:'private-original',
    items:[{title:'private-title',abstract:'private-text'}],findings:[{images:['private-image'],detail:'private-note'}]};
  assert.equal(await a.record(req(),sample),null);
  assert.equal(await a.record(me,{...sample,papers:0}),null);
  await assert.rejects(a.clear(req()),status(401));
  await Promise.all(Array.from({length:14},(_,hits)=>a.record(me,{...sample,hits})));
  const rows=await createAccounts(env).history(me);
  assert.deepEqual(rows.map(h=>h.hits),[13,12,11,10,9,8,7,6,5,4]);
  assert.equal(new Set(rows.map(h=>h.id)).size,10);
  assert.ok(rows.every(h=>h.title==='本地材料复核'&&h.aiEnabled&&Number.isFinite(Date.parse(h.when))));
  const remote=await a.record(me,{...sample,source:'doi',items:[{title:'Public title',abstract:'private-abstract'}]});
  assert.equal(remote.title,'Public title');
  const redacted=await a.record(me,{...sample,source:'selection',items:[{title:'sk-'+'private'.repeat(3)}]});
  assert.equal(redacted.title,'公开论文复核');
  const raw=await fs.readFile(await accountFile(dir),'utf8');
  assert.ok(!raw.includes('private')&&!raw.includes('findings')&&!raw.includes('abstract'));
  await a.register(req(),second,{...auth,name:'另一账号'},'b'.repeat(64));
  const other=req(second.cookie);
  assert.deepEqual(await a.history(other),[]);
  await a.record(other,sample);
  await a.clear(me);
  assert.deepEqual(await createAccounts(env).history(me),[]);
  assert.equal((await a.history(other)).length,1);
});

test('存储损坏时拒绝覆盖，异常消息不暴露路径或原始内容',async t=>{
  const {accounts:a,dir}=await fixture(t);
  const res=response();
  await a.register(req(),res,auth,mailId);
  const file=await accountFile(dir);
  await fs.writeFile(file,'broken local fixture');
  await assert.rejects(a.history(req(res.cookie)),e=>status(503)(e)&&!e.message.includes(dir)&&!e.message.includes('broken'));
  await assert.rejects(a.register(req(),response(),auth,mailId),status(503));
  assert.equal(await fs.readFile(file,'utf8'),'broken local fixture');
});
