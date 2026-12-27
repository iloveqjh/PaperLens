'use strict';
// No raw address or credentials are written. Quota changes run in one critical section.
const net = require('node:net');
const fs = require('node:fs/promises');
const {readFileSync} = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const wait = require('node:timers/promises').setTimeout;
const DEFAULT_LIMIT = 10, WINDOW = 300, DAY = 86400, OFFSET = 28800;
const validLimit=value=>Number.isInteger(value)&&value>=1&&value<=1000;
function readLimit(file){
  if(!file)return DEFAULT_LIMIT;
  try{
    const value=JSON.parse(readFileSync(file,'utf8'))?.limit;
    return validLimit(value)?value:0;
  }catch(err){
    // Only a fresh installation has a default. Corrupt or unreadable settings close shared access.
    return err.code==='ENOENT'?DEFAULT_LIMIT:0;
  }
}
async function writeJson(file,data){
  const tmp=file+'.'+crypto.randomUUID()+'.tmp';
  const f=await fs.open(tmp,'wx',0o600);
  try{
    try{await f.writeFile(JSON.stringify(data));await f.sync();}finally{await f.close();}
    await fs.rename(tmp,file);
  }catch(err){
    await fs.unlink(tmp).catch(()=>{});
    throw err;
  }
}
const normalize = (raw) => {
  const v = String(raw || '').trim().replace(/^\[([0-9a-f:]+)\](?::\d+)?$/i, '$1');
  const ip = v.replace(/^(\d+\.\d+\.\d+\.\d+):\d+$/, '$1');
  if (net.isIPv4(ip)) return ip;
  if (!net.isIPv6(ip) || ip.includes('%')) return '';
  const norm = new URL('http://[' + ip + ']/').hostname.slice(1,-1);
  const m = norm.match(/^::ffff:([0-9a-f]+):([0-9a-f]+)$/i);
  if (!m) return norm;
  return m.slice(1).flatMap(n => [parseInt(n,16)>>8, parseInt(n,16)&255]).join('.');
};
function addressResolver(ranges = '') {
  const trust = new net.BlockList();
  for (const val of ranges.split(',').map(x => x.trim()).filter(Boolean)) {
    const [ip, bits, extra] = val.split('/');
    const v = net.isIP(ip);
    const n = bits === undefined ? (v===6 ? 128 : 32) : Number(bits);
    if (!v || extra !== undefined || !Number.isInteger(n) || n < 1 || n > (v===6 ? 128 : 32)) throw Error('代理网段设置有误');
    trust.addSubnet(ip,n,v===6?'ipv6':'ipv4');
  }
  const trusted = ip => !!ip && trust.check(ip, net.isIPv4(ip)?'ipv4':'ipv6');
  return req => {
    let ip = normalize(req.socket.remoteAddress);
    if (!trusted(ip)) return ip;
    const list = String(req.headers['x-forwarded-for'] || '').split(',');
    if (list.length>20) return '';
    while (list.length && trusted(ip)) {
      ip = normalize(list.pop());
      if (!ip) return '';
    }
    return ip;
  };
}
class LimitError extends Error {
  constructor(code, status, n = 0) {
    const msgs = {
      daily:'共享额度今天还剩 '+(status?.remaining||0)+' 篇，本批需要 '+n+' 篇。请减少篇数、改用自己的 Key 或明天再试。',
      cooldown:'同一 IP 每 5 分钟可提交一批共享 AI 复核。请等倒计时结束或使用个人 Key。',
      site:'全站今日共享额度已用完。请改用个人 Key 或明天再试。',
      unavailable:'共享服务未配置或额度服务暂不可用。可改用个人 Key 或仅做规则检查。',
      address:'当前网络地址无法确认，已停用共享调用。请使用个人 Key 或仅做规则检查。',
    };
    super(msgs[code]);
    this.code=code; this.quota=status;
    this.status=['daily','cooldown','site'].includes(code)?429:503;
  }
}
function snapshot(t, used=0, last=0, site=0, cap=0, limit=DEFAULT_LIMIT) {
  return {available:true, limit, used, remaining:Math.max(0,limit-used), interval:WINDOW,
    wait:Math.max(0, last+WINDOW-t), serverTime:t, resetAt:(Math.floor((t+OFFSET)/DAY)+1)*DAY-OFFSET,
    siteRemaining:cap>0?Math.max(0,cap-site):null};
}
function evaluate(before,id,n,cap,t,limit=DEFAULT_LIMIT) {
  const day = Math.floor((t+OFFSET)/DAY);
  const record=before.ips[id] || {day,used:0,last:0};
  const used=record.day===day?record.used:0;
  const site=before.day===day?before.count:0;
  if (n) {
    const now=snapshot(t,used,record.last,site,cap,limit);
    if (used+n>limit) throw new LimitError('daily',now,n);
    if (cap && site+n>cap) throw new LimitError('site',now,n);
    if (now.wait>0) throw new LimitError('cooldown',now,n);
    if (day!==before.day) {
      for (const key of Object.keys(before.ips)) {
        if (before.ips[key].day<day && before.ips[key].last + WINDOW<=t) delete before.ips[key];
      }
    }
    before.ips[id]={day, used:used+n,last:t};
    before.count=site+n; before.day=day;
  }
  return snapshot(t,used+n,n?t:record.last,site+n,cap,limit);
}
// Serialize requests in this process before acquiring the cross-process lock.
// A rejected debit must neither block the next reader nor skip the disk check.
const writesByFile = new Map();
function diskStore(folder,cap,clock,getLimit) {
  const file=path.join(folder,'usage-v1.json');
  const lock=file+'.lock';
  return (id,n)=>{
    const previous=writesByFile.get(file)||Promise.resolve();
    const operation=previous.then(()=>locked(id,n));
    const done=operation.then(release,release);
    writesByFile.set(file,done);
    function release(){if(writesByFile.get(file)===done)writesByFile.delete(file);}
    return operation;
  };
  async function locked(id,n){
    await fs.mkdir(folder,{recursive:true,mode:0o700});
    let held;
    for (let i=0;i<100;i++) {
      try { held=await fs.open(lock,'wx',0o600);break; }
      catch(err){
          // Windows may briefly deny a new open while the previous owner unlinks the lock.
          const deleting=process.platform==='win32'&&err.code==='EPERM'&&i<8;
          if(err.code!=='EEXIST'&&!deleting)throw err;
          await wait(10+Math.random()*15);
        }
    }
    if (!held) throw Error('存储正在使用');
    try {
      let state;
      try {state=JSON.parse(await fs.readFile(file,'utf8'));}
      catch(err){if(err.code!=='ENOENT')throw err; state={day:-1,count:0,ips:{}};}
      if (!Number.isInteger(state.day)||!Number.isInteger(state.count)||!state.ips||typeof state.ips!=='object' || Array.isArray(state.ips)) throw Error('额度数据异常');
      const row=state.ips[id];
      if(row && (![row.last,row.day,row.used].every(Number.isInteger)||row.used<0))throw Error('额度数据异常');
      const result=evaluate(state,id,n,cap,clock(),getLimit());
      if (n) await writeJson(file,state);
      return result;
    } finally {
      await held.close();await fs.unlink(lock);
    }
  }
}
// Both keys share a Redis Cluster hash slot. Day boundaries use server time, UTC+8.
const LUA=`
local t=tonumber(redis.call("TIME")[1])
local d=math.floor((t+28800)/86400)
local n=tonumber(ARGV[1])
local cap=tonumber(ARGV[2])
local limit=tonumber(ARGV[3])
local a=redis.call('HMGET',KEYS[1],'d','used','last')
local g=redis.call('HMGET',KEYS[2],'d','used')
local used=(tonumber(a[1])==d) and tonumber(a[2]) or 0
local total=(tonumber(g[1])==d) and tonumber(g[2]) or 0
local last=tonumber(a[3]) or 0
local code='ok'
if n>0 then
 if used+n>limit then code='daily'
 elseif cap>0 and total+n>cap then code='site'
 elseif t-last<300 then code='cooldown'
 else
  last=t; used=used+n; total=total+n
  redis.call('HSET',KEYS[1],'d',d,'used',used,'last',t)
  redis.call('EXPIRE',KEYS[1],90000)
  redis.call('HSET',KEYS[2],'d',d,'used',total)
  redis.call('EXPIRE',KEYS[2],90000)
 end
end
return {code,t,used,last,total}`;
function restStore(env,cap,transport,getLimit) {
  const url=new URL(env.UPSTASH_REDIS_REST_URL);
  const token=env.UPSTASH_REDIS_REST_TOKEN;
  if(url.protocol!=='https:'||url.username||url.password||url.pathname!=='/'||url.search||url.hash|| !token) throw Error('Redis REST 设置有误');
  return async (id,n)=>{
    const limit=getLimit();
    const command=['EVAL',LUA,2,'{paperlens}:ip:'+id,'{paperlens}:total',n,cap,limit];
    const res=await transport(url.origin,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
      body:JSON.stringify(command),signal:AbortSignal.timeout(5500),redirect:'error'});
    if(!res.ok) throw Error('Redis HTTP');
    const response=await res.json();
    const a=response.result;
    if(response.error||!Array.isArray(a)||a.length!==5||!a.slice(1).every(Number.isSafeInteger)||a[1]<1e9||a.slice(2).some(x=>x<0)) throw Error('Redis 格式异常');
    const [code,t,used,last,total]=a;
    const status=snapshot(t,used,last,total,cap,limit);
    if(['daily','cooldown','site'].includes(code))throw new LimitError(code,status,n);
    if(code!=='ok' || (n && (used>limit || used<n || last!==t)))throw Error('Redis 未确认');
    return status;
  };
}
function createQuota(env=process.env,{clock=()=>Math.floor(Date.now()/1000),transport=fetch}={}) {
  const client=addressResolver(env.PL_TRUSTED_PROXIES);
  const pepper=env.PL_QUOTA_SALT || env.QINIU_API_KEY || crypto.randomBytes(32);
  const cap=Number(env.PL_DAILY_SITE_LIMIT || 0);
  if(!Number.isSafeInteger(cap)||cap<0) throw Error('PL_DAILY_SITE_LIMIT 必须是非负整数');
  const folder=env.PL_FUNCTION_WEB!=='1'&&env.PL_QUOTA_DIR;
  if(folder&&!path.isAbsolute(folder))throw Error('PL_QUOTA_DIR 需为独立持久目录的绝对路径');
  const settings=folder&&path.join(folder,'ip-limit-v1.json');
  let limit=readLimit(settings),pending=Promise.resolve();
  const getLimit=()=>limit;
  async function setLimit(value){
    if(!validLimit(value))throw new RangeError('每个 IP 每日篇数上限应为 1–1000 的整数');
    if(!settings)throw Error('调整每日篇数上限需要持久化的 PL_QUOTA_DIR');
    // A single Windows service owns this setting. Publish only after the durable rename succeeds.
    const update=pending.then(async()=>{
      await fs.mkdir(folder,{recursive:true,mode:0o700});
      await writeJson(settings,{limit:value});
      limit=value;
      return value;
    });
    pending=update.catch(()=>{}); // A failed write must not block a later repair.
    return update;
  }
  let store;
  if(env.UPSTASH_REDIS_REST_URL||env.UPSTASH_REDIS_REST_TOKEN) store=restStore(env,cap,transport,getLimit);
  else if(folder) store=diskStore(folder,cap,clock,getLimit);
  const run=async(req,n)=>{
    const off={available:false,limit,interval:WINDOW,remaining:0,wait:0};
    const ip=client(req);
    if (!ip) throw new LimitError('address',off);
    if (!limit || !store || !env.QINIU_API_KEY || env.PL_SHARED_OFF==='1') throw new LimitError('unavailable',off);
    const id=crypto.createHmac('sha256',pepper).update('paperlens-ip-v1:'+ip).digest('hex');
    try {return await store(id,n);}
    catch(err){if(err instanceof LimitError) throw err;throw new LimitError('unavailable',off);}
  };
  return {
    client,getLimit,setLimit,
    async status(req){try{return await run(req,0);}catch(err){return {available:false,limit,interval:WINDOW,remaining:0,wait:0,reason:err.code||'unavailable'};}},
    async debit(req,n){if(!Number.isSafeInteger(n)||n<1) throw new RangeError('无效篇数');return run(req,n);},
  };
}
module.exports={createQuota,LimitError,normalize,addressResolver,evaluate,snapshot,LUA};
