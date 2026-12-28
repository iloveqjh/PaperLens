'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {Readable}=require('node:stream');
const https=require('node:https');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {randomBytes}=require('node:crypto');
const {createAdmin,setInitial}=require('../lib/admin');
const {MODEL}=require('../lib/model');
const random=(size=16)=>randomBytes(size).toString('hex');

async function fixture(t){
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pl-admin-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const initial=random(4);
  await setInitial(dir,initial);
  return {dir,initial,file:path.join(dir,'admin.json')};
}

// Run only the registered request handler. No listening sockets, certificates, or network.
function client(dir,callbacks={}){
  const server=createAdmin({dir,tls:{},summary:async()=>({}),setPaused:async()=>{},...callbacks});
  assert.ok(server instanceof https.Server&&!server.listening);
  const [route]=server.listeners('request');
  return async (url,body={},token,opts={})=>{
    const host='localhost:9443';
    const headers={host,origin:'https://'+host,'content-type':'application/json',
      ...(token?{authorization:'Bearer '+token}:{}),...opts.headers};
    const req=Object.assign(Readable.from([Buffer.from(opts.raw??JSON.stringify(body))]),{
      url,method:opts.method||'POST',headers,
      socket:{remoteAddress:opts.ip||'127.0.0.1',encrypted:opts.secure!==false}
    });
    const res={headers:{},setHeader(k,v){this.headers[k.toLowerCase()]=v;},
      writeHead(status,h){this.status=status;for(const [k,v] of Object.entries(h))this.setHeader(k,v);},
      end(data){this.text=data?.toString()||'';}};
    await route(req,res);
    assert.equal(res.headers['cache-control'],'no-store');
    assert.ok(!('set-cookie' in res.headers));
    if(res.headers['content-type'].startsWith('application/json'))res.body=JSON.parse(res.text);
    return res;
  };
}

test('管理初始化只执行一次，账号文件仅含带盐密码摘要与改密状态',async t=>{
  const {dir,initial,file}=await fixture(t);
  assert.deepEqual(await fs.readdir(dir),['admin.json']);
  const source=await fs.readFile(file,'utf8');
  const stored=JSON.parse(source);
  assert.deepEqual(Object.keys(stored).sort(),['hash','mustChange','salt','version']);
  assert.equal(stored.mustChange,true);
  assert.ok(!source.includes(initial));
  if(process.platform!=='win32'){
    assert.equal((await fs.stat(dir)).mode&0o777,0o700);
    assert.equal((await fs.stat(file)).mode&0o777,0o600);
  }
  await assert.rejects(setInitial(dir,random(3)),/8/);
  await assert.rejects(setInitial(dir,random()),/不会覆盖/);
  assert.ok(await fs.readFile(file,'utf8')===source);
  await assert.rejects(setInitial('relative',random()),/绝对路径/);
});

test('只公开固定静态路由和健康状态，拒绝跨站、主站 Cookie、不合规输入',async t=>{
  const {dir,initial}=await fixture(t);
  const call=client(dir);
  const get={method:'GET',headers:{origin:undefined}};
  const health=await call('/api/health',{},null,get);
  assert.deepEqual(health.body,{ok:true,version:require('../package.json').version+'-web'});
  const page=await call('/',{},null,get);
  assert.equal(page.status,200);
  assert.ok(page.headers['content-security-policy'].includes("frame-ancestors 'none'"));
  for(const path of ['/admin.json','/api/summary','/api/health?secret=','/api/me','/app.js']){
    assert.equal((await call(path,{},null,get)).status,404);
  }
  assert.equal((await call('/api/summary',{},null,{headers:{cookie:'pl_sid='+random()}})).status,401);
  for(const opts of [{secure:false},{headers:{origin:undefined}},{headers:{origin:'https://localhost:8443'}},
    {headers:{'sec-fetch-site':'cross-site'}},{headers:{origin:'null'}}]){
    assert.equal((await call('/api/login',{password:initial},null,opts)).status,403);
  }
  for(const opts of [{raw:'{'},{raw:'[]'},{headers:{'content-type':'text/plain'}}]){
    assert.equal((await call('/api/login',{},null,opts)).status,400);
  }
  assert.equal((await call('/api/login',{password:initial,extra:1})).status,400);
  assert.equal((await call('/api/login',{password:random(2400)})).status,413);
});

test('通知预览允许两千字中文，发送仅接受预览编号，改密和登录限制不变',async t=>{
  const {dir,initial}=await fixture(t);
  const routes=[];
  const call=client(dir,{notices:{action:async(route,id,body,check)=>{
    check();assert.match(id,/^[a-f0-9]{64}$/);routes.push(route);
    return route==='preview'?{recipients:1,previewId:'example'}:null;
  },expire:()=>{}}});
  const draft={subject:'通知',audience:'all',names:[],text:'通知'.repeat(1000)};
  const first=(await call('/api/login',{password:initial})).body.data.token;
  assert.equal((await call('/api/notices/preview',draft,first)).status,403);
  assert.equal((await call('/api/notices/send',{previewId:'example'})).status,401);
  const token=(await call('/api/password',{password:initial,newPassword:random()},first)).body.data.token;
  assert.equal((await call('/api/notices/preview',draft,token)).body.data.recipients,1);
  assert.equal((await call('/api/notices/send',{previewId:'example',text:'new'},token)).status,400);
  assert.equal((await call('/api/notices/send',{previewId:'example'},token)).status,200);
  assert.equal((await call('/api/notices/status',{},token)).body.data,null);
  assert.deepEqual(routes,['preview','send','status']);
});

test('首次强制改密，失效旧令牌，汇总脱敏，仅允许布尔暂停，退出后失效',async t=>{
  const {dir,initial,file}=await fixture(t);
  const secret=random();
  let read=0,paused=false;
  const call=client(dir,{
    summary:async()=>{read++;return {accounts:7,freeMB:123,paused,model:MODEL,sharedConfigured:true,
      activeJobs:secret,usedToday:3,extra:secret,members:[secret]};},
    setPaused:async value=>{paused=value;}
  });
  const login=await call('/api/login',{password:initial});
  const first=login.body.data.token;
  assert.ok(first&&login.body.data.mustChange&&!login.text.includes(initial));
  for(const url of ['/api/summary','/api/pause']){
    const blocked=await call(url,url.endsWith('pause')?{paused:true}:{},first);
    assert.equal(blocked.status,403);assert.equal(blocked.body.code,'change_required');
  }
  assert.ok(!paused&&!read);
  const password=random(6);
  const short=await call('/api/password',{password:initial,newPassword:random(5)},first);
  assert.equal(short.status,400);
  const change=await call('/api/password',{password:initial,newPassword:password},first);
  const token=change.body.data.token;
  assert.ok(token&&token!==first&&!change.body.data.mustChange);
  assert.equal((await call('/api/summary',{},first)).status,401);
  const stat=await call('/api/summary',{},token);
  assert.equal(stat.body.data.accounts,7);
  assert.equal(stat.body.data.model,MODEL);
  assert.equal(stat.body.data.activeJobs,null);
  assert.ok(!stat.text.includes(secret)&&!stat.text.includes(token));
  assert.equal((await call('/api/pause',{paused:'true'},token)).status,400);
  assert.ok(!paused);
  assert.deepEqual((await call('/api/pause',{paused:true},token)).body.data,{paused:true});
  assert.ok(paused);
  assert.equal((await call('/api/password',{password,newPassword:password},token)).status,400);
  assert.equal((await call('/api/logout',{},token)).status,200);
  assert.equal((await call('/api/summary',{},token)).status,401);
  const saved=await fs.readFile(file,'utf8');
  assert.ok(!JSON.parse(saved).mustChange&&![token,password,initial,secret].some(s=>saved.includes(s)));
  const again=client(dir,{summary:async()=>{throw Error(secret);}});
  assert.equal((await again('/api/summary',{},token)).status,401);
  assert.equal((await again('/api/login',{password:initial})).status,401);
  const fresh=(await again('/api/login',{password})).body.data;
  assert.ok(!fresh.mustChange);
  const failed=await again('/api/summary',{},fresh.token);
  assert.ok(failed.status===503&&!failed.text.includes(secret));
  const future=Date.now()+16*60*1000;
  t.mock.method(Date,'now',()=>future);
  assert.equal((await again('/api/summary',{},fresh.token)).status,401);
});

test('全站开关仅接受已改密的管理会话，停用和恢复分别严格匹配确认词',async t=>{
  const {dir,initial}=await fixture(t);
  const calls=[];
  const call=client(dir,{
    summary:async()=>({stopped:calls.at(-1)??false}),
    setStopped:async value=>{calls.push(value);}
  });
  const route='/api/shutdown',stop={stopped:true,confirm:'STOP'},restore={stopped:false,confirm:'RESTORE'};
  assert.equal((await call(route,stop)).status,401);
  const first=(await call('/api/login',{password:initial})).body.data.token;
  for(const body of [stop,restore]){
    const denied=await call(route,body,first);
    assert.equal(denied.status,403);
    assert.equal(denied.body.code,'change_required');
  }
  const token=(await call('/api/password',{password:initial,newPassword:random()},first)).body.data.token;
  assert.equal((await call(route,stop,first)).status,401);
  for(const body of [{stopped:true},{confirm:'STOP'},{...stop,stopped:'true'},{...stop,confirm:'RESTORE'},
    {...restore,confirm:'STOP'},{...stop,confirm:'stop'},{...restore,confirm:'RESTORE '},{...stop,extra:true}]){
    assert.equal((await call(route,body,token)).status,400);
  }
  assert.deepEqual(calls,[]);
  for(const body of [stop,restore]){
    const response=await call(route,body,token);
    assert.deepEqual(response.body,{ok:true,data:{stopped:body.stopped}});
    assert.equal((await call('/api/summary',{},token)).body.data.stopped,body.stopped);
  }
  await call('/api/logout',{},token);
  assert.equal((await call(route,stop,token)).status,401);
  assert.deepEqual(calls,[true,false]);
});

test('同一地址和全局登录频率受限，窗口过后恢复',async t=>{
  const {dir,initial}=await fixture(t);
  const call=client(dir);
  for(let i=0;i<24;i++){
    const r=await call('/api/login',{password:random(2)},null,{ip:'192.0.2.'+(1+Math.floor(i/6))});
    assert.equal(r.status,401);
    if(i===5){
      const limit=await call('/api/login',{password:initial},null,{ip:'192.0.2.1',headers:{'x-forwarded-for':'192.0.2.2'}});
      assert.equal(limit.status,429);assert.equal(limit.headers['retry-after'],'60');
    }
  }
  assert.equal((await call('/api/login',{password:initial})).status,429);
  const future=Date.now()+61000;
  t.mock.method(Date,'now',()=>future);
  assert.equal((await call('/api/login',{password:initial})).status,200);
});

test('管理端改限额和查看账号活动必须通过改密，响应采用字段白名单',async t=>{
  const {dir,initial}=await fixture(t);
  let limit=10,request;
  const call=client(dir,{setLimit:async n=>{limit=n;},activity:async options=>{
    request=options;
    return {total:1,page:1,items:[{name:'测试用户',historyCount:3,today:{shared:1,personal:2,rules:3,web:4,token:'test-only'},
      email:'not-public@example.org',history:['不含正文'],passwordHash:'do not echo',ip:'192.0.2.5'}]};
  }});
  const inputs=[['/api/accounts',{query:'用户',page:1}],['/api/limit',{limit:43}]];
  const initialToken=(await call('/api/login',{password:initial})).body.data.token;
  for(const [url,body] of inputs){
    assert.equal((await call(url,body)).status,401);
    assert.equal((await call(url,body,initialToken)).status,403);
  }
  const token=(await call('/api/password',{password:initial,newPassword:random(14)},initialToken)).body.data.token;
  for(const n of [0,1001,-2,1.25,'5',false,null]){
    assert.equal((await call('/api/limit',{limit:n},token)).status,400);
  }
  assert.equal(limit,10);
  assert.equal((await call('/api/limit',{limit:43},token)).body.data.limit,43);assert.equal(limit,43);
  assert.equal((await call('/api/accounts',{page:1,query:'',extra:true},token)).status,400);
  assert.equal((await call('/api/accounts',{page:0,query:''},token)).status,400);
  assert.equal((await call('/api/accounts',{page:1,query:'a'.repeat(65)},token)).status,400);
  const r=await call('/api/accounts',{query:' 用户 ',page:1},token);
  assert.equal(r.status,200);assert.deepEqual(request,{query:'用户',page:1});
  assert.deepEqual(r.body.data.items[0].today,{shared:1,personal:2,rules:3,web:4});
  assert.doesNotMatch(r.text,/test-only|not-public|不含正文|passwordHash|192\.0/);
  assert.equal((await call('/api/logout',{},token)).status,200);
  assert.equal((await call('/api/accounts',{query:'',page:1},token)).status,401);
});
