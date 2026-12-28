'use strict';
// Separate TLS listener. No cookies, main-site sessions, credentials or logs are shared here.
const https=require('node:https');
const fs=require('node:fs/promises');
const path=require('node:path');
const {randomBytes,createHash,scrypt,timingSafeEqual}=require('node:crypto');
const derive=require('node:util').promisify(scrypt);
const {normalize}=require('./quota');
const {MODEL}=require('./model');
const {NoticeError}=require('./notices');
const VERSION=require('../package.json').version+'-web';
const KDF={N:32768,r:8,p:3,maxmem:48*1024*1024};
const TTL=15*60*1000, MAX_BODY=4096;
const routes=new Set(['/api/reviews','/api/login','/api/logout','/api/password','/api/summary','/api/pause','/api/shutdown','/api/limit','/api/accounts']);
for(const item of ['preview','send','status'])routes.add('/api/notices/'+item);
const pages={'/':'index.html','/index.html':'index.html','/admin.js':'admin.js','/admin.css':'admin.css'};
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css'};
const tokenId=token=>createHash('sha256').update(token).digest('hex');

class Failure extends Error{
  constructor(status,code,message){super(message);this.status=status;this.code=code;}
}
const invalid=()=>new Failure(400,'invalid','请核对提交内容。');
const unauthorized=()=>new Failure(401,'login_required','请重新登录管理端。');
const denied=()=>new Failure(403,'forbidden','请从管理端本页操作。');
const failed=()=>new Failure(503,'unavailable','管理服务暂不可用。');
const limited=()=>new Failure(429,'rate_limit','操作过于频繁，请稍后再试。');
const badPassword=()=>new Failure(401,'password_invalid','密码不正确。');

function safePassword(value,min){
  return typeof value==='string'&&value.length<=256&&value.trim()!==''&&
    !/[\uD800-\uDFFF]/u.test(value)&&[...value].length>=min&&[...value].length<=128;
}
function checkDir(dir){
  if(typeof dir!=='string'||!path.isAbsolute(dir)||path.resolve(dir)===path.parse(dir).root){
    throw new Error('请指定独立的管理目录绝对路径。');
  }
}
async function privateDir(dir){
  const st=await fs.lstat(dir);
  if(!st.isDirectory()||process.platform!=='win32'&&(st.mode&0o077)!==0)throw failed();
}
async function save(dir,password,initial){
  const salt=randomBytes(16);
  const hash=await derive(password,salt,32,KDF);
  const data=JSON.stringify({version:1,salt:salt.toString('hex'),hash:hash.toString('hex'),mustChange:initial});
  // Initial installation is offline and exclusive. Subsequent changes are atomic replacements.
  const dst=path.join(dir,'admin.json');
  const tmp=initial?dst:path.join(dir,randomBytes(16).toString('hex')+'.tmp');
  const handle=await fs.open(tmp,'wx',0o600);
  try{
    try{await handle.writeFile(data);await handle.sync();}finally{await handle.close();}
    if(!initial)await fs.rename(tmp,dst);
  }catch(e){await fs.unlink(tmp).catch(()=>{});throw e;}
}
async function setInitial(dir,password){
  checkDir(dir);
  if(!safePassword(password,8))throw new Error('初始密码需为 8–128 个字符。');
  try{
    await fs.mkdir(dir,{recursive:true,mode:0o700});
    if(!(await fs.lstat(dir)).isDirectory())throw failed();
    if(process.platform!=='win32')await fs.chmod(dir,0o700);
    await privateDir(dir);
    await save(dir,password,true);
  }catch(e){
    if(e.code==='EEXIST')throw new Error('管理账号已初始化，不会覆盖。');
    throw new Error('初始化失败，请检查管理目录权限。');
  }
}
async function verify(dir,password){
  if(!safePassword(password,8))throw badPassword();
  await privateDir(dir);
  const file=path.join(dir,'admin.json'),st=await fs.lstat(file);
  if(!st.isFile()||st.nlink!==1||st.size>512||process.platform!=='win32'&&(st.mode&0o077)!==0)throw failed();
  const user=JSON.parse(await fs.readFile(file,'utf8'));
  if(user.version!==1||typeof user.mustChange!=='boolean'||!/^[a-f0-9]{32}$/.test(user.salt)||
    !/^[a-f0-9]{64}$/.test(user.hash))throw failed();
  const candidate=await derive(password,Buffer.from(user.salt,'hex'),32,KDF);
  if(!timingSafeEqual(candidate,Buffer.from(user.hash,'hex')))throw badPassword();
  return user.mustChange;
}

function sameOrigin(req){
  const {host,origin,'sec-fetch-site':site}=req.headers;
  if(!req.socket.encrypted||!host||!/^[a-zA-Z0-9.\-:[\]]+$/.test(host))throw denied();
  let base;
  try{base=new URL('https://'+host).origin;}catch{throw denied();}
  if(req.method==='POST'&&!origin||origin!==undefined&&origin!==base||
    site&&site!=='same-origin'&&!(site==='none'&&req.method!=='POST'))throw denied();
}
async function bodyOf(req){
  if(!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers['content-type']||''))throw invalid();
  const over=()=>new Failure(413,'too_large','管理请求过大。');
  const max=req.url==='/api/notices/preview'?20480:MAX_BODY;
  if(Number(req.headers['content-length'])>max)throw over();
  const chunks=[];
  let n=0;
  for await(const chunk of req){
    n+=chunk.length;
    if(n>max)throw over();
    chunks.push(chunk);
  }
  let data;
  try{data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));}
  catch{throw invalid();}
  if(!data||typeof data!=='object'||Array.isArray(data))throw invalid();
  const fields=req.url==='/api/login'?['password']:req.url==='/api/password'?['password','newPassword']:
    req.url==='/api/reviews'?(data.action==='list'?['action','query','group','page']:['action','id']):
    req.url==='/api/limit'?['limit']:req.url==='/api/accounts'?['query','page']:
    req.url==='/api/notices/preview'?['audience','names','subject','text']:
    req.url==='/api/notices/send'?['previewId']:
    req.url==='/api/pause'?['paused']:req.url==='/api/shutdown'?['stopped','confirm']:[];
  if(Object.keys(data).length!==fields.length||fields.some(k=>!Object.hasOwn(data,k)))throw invalid();
  return data;
}
function stats(raw){
  // Never forward arbitrary strings, objects or arrays supplied by the main service.
  const result={version:VERSION,model:raw.model===MODEL?MODEL:'',sharedConfigured:raw.sharedConfigured===true,
    paused:raw.paused===true,stopped:raw.stopped===true};
  for(const k of ['uptime','rssMB','freeMB','accounts','usedToday','activeIps','limit','interval','activeJobs']){
    const v=raw[k];
    result[k]=Number.isFinite(v)&&v>=0&&v<=Number.MAX_SAFE_INTEGER?v:null;
  }
  return result;
}
function send(res,status,payload){
  const data=Buffer.from(JSON.stringify(payload));
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Content-Length':data.length});
  res.end(data);
}
function publicActivity(raw){
  const number=v=>Number.isSafeInteger(v)&&v>=0?v:0;
  const counts=c=>({shared:number(c?.shared),personal:number(c?.personal),rules:number(c?.rules),web:number(c?.web)});
  if(!Array.isArray(raw?.items))throw failed();
  const items=raw.items.slice(0,20).map(item=>{
    const name=item?.name;
    if(typeof name!=='string'||!/^[a-zA-Z0-9_\-\p{Script=Han}]{2,24}$/u.test(name)||/^sk-[a-z0-9_-]{12,}$/i.test(name))throw failed();
    return {name,createdAt:number(item.createdAt),lastLoginAt:number(item.lastLoginAt),lastReviewAt:number(item.lastReviewAt),
      historyCount:number(item.historyCount),today:counts(item.today),lifetime:counts(item.lifetime),
      ...(item.notices===true?{notices:true}:{})};
  });
  return {total:number(raw.total),page:number(raw.page)||1,pageSize:20,items};
}
function createAdmin({tls,dir,summary,setPaused,setStopped,setLimit,activity,notices,records}){
  checkDir(dir);
  if(!tls||typeof summary!=='function'||typeof setPaused!=='function')throw new Error('管理服务配置不完整。');
  const sessions=new Map();
  const attempts=[];
  let authenticating=false;
  function issue(mustChange){
    const token=randomBytes(32).toString('base64url'),expiresAt=Date.now()+TTL;
    if(sessions.size>=6)sessions.delete(sessions.keys().next().value);
    sessions.set(tokenId(token),{mustChange,expiresAt});
    return {token,mustChange,expiresAt};
  }
  function session(req){
    const token=/^Bearer ([a-zA-Z0-9_-]{43})$/.exec(req.headers.authorization||'')?.[1];
    if(!token)throw unauthorized();
    const id=tokenId(token),s=sessions.get(id);
    if(!s||s.expiresAt<=Date.now()){sessions.delete(id);throw unauthorized();}
    if(s.mustChange&&!['/api/password','/api/logout'].includes(req.url)){
      throw new Failure(403,'change_required','请先修改初始密码。');
    }
    return id;
  }
  async function authenticate(req,body){
    const ip=normalize(req.socket.remoteAddress),now=Date.now();
    while(attempts.length&&attempts[0].at<=now-60000)attempts.shift();
    if(!ip||authenticating||attempts.length>=24||attempts.filter(a=>a.ip===ip).length>=6)throw limited();
    attempts.push({ip,at:now});
    authenticating=true;
    try{
      const mustChange=await verify(dir,body.password);
      if(req.url==='/api/login')return issue(mustChange);
      if(!safePassword(body.newPassword,12)||body.newPassword===body.password){
        throw new Failure(400,'new_password','请设置 12–128 个字符且与当前密码不同的新密码。');
      }
      session(req);
      await save(dir,body.newPassword,false);
      sessions.clear();
      return issue(false);
    }finally{authenticating=false;}
  }
  const server=https.createServer({...tls,minVersion:'TLSv1.2',maxHeaderSize:8192,requestTimeout:15000,
    headersTimeout:10000,keepAliveTimeout:5000},async(req,res)=>{
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('X-Frame-Options','DENY');
    res.setHeader('Cross-Origin-Resource-Policy','same-origin');
    res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'");
    try{
      sameOrigin(req);
      if(req.method==='GET'&&req.url==='/api/health')return send(res,200,{ok:true,version:VERSION});
      if(['GET','HEAD'].includes(req.method)&&Object.hasOwn(pages,req.url)){
        const name=pages[req.url];
        const data=await fs.readFile(path.join(__dirname,'..','admin',name));
        res.writeHead(200,{'Content-Type':mime[path.extname(name)]+'; charset=utf-8','Content-Length':data.length});
        return res.end(req.method==='GET'?data:undefined);
      }
      if(req.method!=='POST'||!routes.has(req.url))throw new Failure(404,'not_found','接口不存在。');
      if(req.url!=='/api/login')session(req);
      const body=await bodyOf(req);
      const id=req.url==='/api/login'?null:session(req);
      let data={};
      switch(req.url){
        case '/api/login':case '/api/password':data=await authenticate(req,body);break;
        case '/api/logout':notices?.expire(id);sessions.delete(id);break;
        case '/api/notices/preview':case '/api/notices/send':case '/api/notices/status':
          if(!notices)throw failed();
          data=await notices.action(req.url.split('/').at(-1),id,body,()=>session(req));
          session(req);break;
        case '/api/summary':data=stats(await summary());session(req);break;
        case '/api/limit':
          if(!Number.isInteger(body.limit)||body.limit<1||body.limit>1000)throw invalid();
          if(typeof setLimit!=='function')throw failed();
          await setLimit(body.limit);data={limit:body.limit};break;
        case '/api/reviews':
          if(typeof records!=='function')throw failed();
          try{data=records(body);}catch(e){if(e.status===400)throw invalid();throw e;}
          session(req);break;
        case '/api/accounts':
          if(typeof body.query!=='string'||[...body.query].length>64||!Number.isSafeInteger(body.page)||body.page<1||body.page>1000000)throw invalid();
          if(typeof activity!=='function')throw failed();
          data=publicActivity(await activity({query:body.query.trim(),page:body.page}));session(req);break;
        case '/api/pause':
          if(typeof body.paused!=='boolean')throw invalid();
          await setPaused(body.paused);data={paused:body.paused};break;
        case '/api/shutdown':
          if(typeof body.stopped!=='boolean'||body.confirm!==(body.stopped?'STOP':'RESTORE'))throw invalid();
          if(typeof setStopped!=='function')throw failed();
          await setStopped(body.stopped);data={stopped:body.stopped};break;
      }
      send(res,200,{ok:true,data});
    }catch(err){
      if(res.headersSent||res.destroyed)return;
      const error=err instanceof Failure?err:err instanceof NoticeError?new Failure(err.status,'notice',err.message):failed();
      if(error.status===429)res.setHeader('Retry-After','60');
      send(res,error.status,{ok:false,code:error.code,error:error.message});
    }
  });
  server.maxConnections=32;
  server.on('close',()=>sessions.clear());
  return server;
}
module.exports={createAdmin,setInitial};
