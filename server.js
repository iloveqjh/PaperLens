'use strict';
const http = require('http');
const {randomUUID}=require('node:crypto');
const fs = require('fs');
const path = require('path');
const { runRelated } = require('./lib/online');
const model = require('./lib/model');
const vision = require('./lib/vision');
const {createRuntime} = require('./lib/vision-probe');
const {createCheck} = require('./lib/vision-check');
const {imageSender,personalConfig, createPersonalGateway} = require('./lib/personal');
const {personalTransport} = require('./lib/outbound');
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = path.join(__dirname, 'data');
const VERSION = require('./package.json').version+'-web';
const {createAccounts,AccountError}=require('./lib/accounts');
const {createEmailVerification}=require('./lib/verify-email');
const {createLimits}=require('./lib/limits');
const https=require('node:https');
const os=require('node:os');
const {normalize}=require('./lib/quota');
const authPaths=['/api/register/code','/api/register','/api/login','/api/logout','/api/history/clear','/api/guide/complete'];
authPaths.push('/api/notices/code','/api/notices/subscribe','/api/notices/unsubscribe');
const reviewPaths=['/api/test-model','/api/analyze','/api/search','/api/related','/api/report-pptx'];
const publicPosts=['/api/paper-code','/api/contact','/api/discover','/api/journals','/api/zh'];
function access(req,env){
  const host=(req.headers.host||'').toLowerCase();
  const remote=normalize(req.socket.remoteAddress);
  const loopback=['127.0.0.1','::1'].includes(remote);
  const local=loopback&&/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/.test(host);
  const secure=!!req.socket.encrypted||!!(loopback&&env.PL_HTTPS_PROXY==='1'&&req.headers['x-forwarded-proto']==='https');
  if(req.method==='POST'){
    const source=req.headers.origin;
    if((source&&source!==(secure?'https://':'http://')+host)||
      req.headers['sec-fetch-site']&&!['none','same-origin'].includes(req.headers['sec-fetch-site']))
      throw new InputError('请在本站操作。',403);
  }
  req.paperSecure=secure;
  return {secure,local};
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
};

// Cache static assets in memory: the deployment filesystem is immutable.
const staticCache = new Map();
function loadStatic() {
  if (!fs.existsSync(PUBLIC_DIR)) return;
  const walk = (dir, prefix) => {
    for (const name of fs.readdirSync(dir)) {
      const full = path.join(dir, name);
      const st = fs.statSync(full);
      if (st.isDirectory()) walk(full, prefix + name + '/');
      else if (st.isFile() && st.size < 8_000_000) {
        staticCache.set('/' + prefix + name, fs.readFileSync(full));
      }
    }
  };
  walk(PUBLIC_DIR, '');
}

function parseCards(file) {
  if (!fs.existsSync(file)) return [];
  const text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
  const parts = text.split(/^### /m).slice(1);
  const cards = [];
  for (const rawPart of parts) {
    const part = rawPart.split(/\n## /)[0];
    const lines = part.split(/\r?\n/);
    const title = (lines[0] || '').trim();
    if (!title) continue;
    const card = { title, link: null, fields: [], paragraphs: [] };
    for (const rawLine of lines.slice(1)) {
      const line = rawLine.trim();
      if (!line) continue;
      const link = /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/.exec(line);
      if (link && line.startsWith('[')) {
        card.link = { label: link[1], url: link[2] };
        continue;
      }
      const field = /^-\s*\*\*(.+?)\*\*\s*(.*)$/.exec(line);
      if (field) { card.fields.push({ label: field[1], text: field[2] }); continue; }
      card.paragraphs.push(line.replace(/^-\s*/, ''));
    }
    cards.push(card);
  }
  return cards;
}

let bootstrapData = null;
function getBootstrap() {
  if (!bootstrapData) {
    const video = parseCards(path.join(DATA_DIR, 'video-cases.md'));
    const checklist = parseCards(path.join(DATA_DIR, 'checklist.md'));
    bootstrapData = { version: VERSION, video, checklist };
  }
  return bootstrapData;
}

function sendJson(res, status, obj) {
  const body = Buffer.from(JSON.stringify(obj), 'utf8');
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

const {gzipSync}=require('node:zlib');
const {createQuota,LimitError}=require('./lib/quota');
const {createDiscovery}=require('./lib/discover');
const {createPlaza}=require('./lib/plaza');
const {createDesk,policy,onlyPdf,reviewFocus:focusOf,matchesPaper}=require('./lib/paper-desk');
const {createFeed}=require('./lib/cnki-live');
const {createTranslations}=require('./lib/translation');
const {directory,clean}=require('./lib/catalog');
const {job}=require('./lib/job');
const directoryData=Buffer.from(JSON.stringify({ok:true,data:directory()}));
const directoryZip=gzipSync(directoryData);
const meg=1024*1024;
loadStatic();

// Language pack is optional. Stream its large shards instead of buffering them at startup.
const zhFiles=new Map();
const zhDir=path.join(__dirname,'zh');
if(fs.existsSync(zhDir)){
  for(const entry of fs.readdirSync(zhDir,{withFileTypes:true})){
    if(!entry.isFile()||!/^[\w.-]+\.(m?js|bin|txt)$/.test(entry.name))continue;
    const file=path.join(zhDir,entry.name);
    const mime=entry.name.endsWith('.bin')?'application/octet-stream':entry.name.endsWith('.txt')?'text/plain; charset=utf-8':'text/javascript; charset=utf-8';
    zhFiles.set('/zh/'+entry.name,{file,mime,size:fs.statSync(file).size});
  }
}
const webTranslation=zhFiles.has('/zh/worker.js')?Math.ceil([...zhFiles.values()].reduce((s,f)=>s+f.size,0)/1e6):0;
// One byte range per request, only for the public model shards.
function serveLanguageFile(req,res,shard,binary){
  const {size,file,mime}=shard;
  const headers={'Content-Type':mime,'Cache-Control':binary?'public, max-age=2592000':'no-cache',
    'Content-Security-Policy':"default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; worker-src 'self'"};
  if(binary)headers['Accept-Ranges']='bytes';
  let start=0,end=size-1,code=200;
  if(binary&&req.method==='GET'&&req.headers.range&&!req.headers['if-range']){
    const range=/^bytes=(\d{0,15})-(\d{0,15})$/i.exec(req.headers.range.trim());
    if(range){
      start=range[1]?Number(range[1]):Math.max(0,size-Number(range[2]));
      if(range[1]&&range[2])end=Math.min(size-1,Number(range[2]));
    }
    if(!range||start>end){
      res.writeHead(416,{'Content-Range':'bytes */'+size,'Content-Length':0,'Cache-Control':'no-store'});
      return res.end();
    }
    headers['Content-Range']='bytes '+start+'-'+end+'/'+size;
    code=206;
  }
  res.writeHead(code,{...headers,'Content-Length':end-start+1});
  if(req.method==='HEAD'||!size)return res.end();
  const stream=fs.createReadStream(file,{start,end});
  stream.on('error',()=>res.destroy());
  res.once('close',()=>stream.destroy());
  return stream.pipe(res);
}
class InputError extends Error {
  constructor(message,status=400){super(message);this.status=status;}
}
function safeText(value,env,key){
  const msg=String(value||'请求未完成，请重试。');
  for(const secret of [env.QINIU_API_KEY,env.UPSTASH_REDIS_REST_TOKEN,env.PL_QUOTA_SALT,env.OPENALEX_API_KEY,
    env.PL_QQ_MAIL_USER?.trim().toLowerCase(),env.PL_QQ_MAIL_AUTH?.trim(),key]){
    if(secret&&msg.includes(secret))return '请求未完成，请检查服务设置。';
  }
  if(!/[\u4e00-\u9fff]/.test(msg))return '服务未能完成此步骤，请重试或更换输入。';
  return msg.replace(/sk-[A-Za-z0-9_.-]+/ig,'[已隐藏]').slice(0,280);
}
function validateReport(report){
  if(!report||typeof report.title!=='string'||!Array.isArray(report.items)||!Array.isArray(report.findings)||
     report.items.length<1||report.items.length>100||report.findings.length>250)throw new InputError('请先完成至少一篇论文复核。');
  if(!report.items.every(i=>i&&typeof i.title==='string'&&typeof i.paper==='string')||
    !report.findings.every(f=>f&&typeof f.title==='string'&&typeof f.paper==='string'))throw new InputError('报告内容不完整，请重新复核。');
}
async function readBody(req,limit){
  if(!/^application\/json(\s*;|$)/i.test(req.headers['content-type']||''))throw new InputError('请使用 JSON 提交。',415);
  if(Number(req.headers['content-length'])>limit)throw new InputError('请求过大，请减少文件或篇数。',413);
  let size=0;const chunks=[];
  for await (const b of req){
    size+=b.length;
    if(size>limit)throw new InputError('请求过大，请减少文件或篇数。',413);
    chunks.push(b);
  }
  try{
    const o=JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if(!o||typeof o!=='object'||Array.isArray(o))throw Error();
    return o;
  }catch(_){throw new InputError('请求格式不正确。');}
}
function policyHeaders(res){
  res.setHeader('Cache-Control','no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('X-Frame-Options','DENY');
  res.setHeader('Referrer-Policy','same-origin');
  res.setHeader('Content-Security-Policy',"default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; worker-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; object-src 'none'");
}
function stream(res,signal){
  res.writeHead(200,{'Content-Type':'application/x-ndjson; charset=utf-8','Cache-Control':'no-cache, no-store, no-transform','X-Accel-Buffering':'no'});
  res.flushHeaders();
  const post=obj=>{if(!signal.aborted&&!res.destroyed&&!res.writableEnded)res.write(JSON.stringify(obj)+'\n');};
  const pulse=setInterval(()=>post({type:'heartbeat'}),8000);
  let progress=0;
  return {
    emit(percent,text){progress=Math.max(progress,Math.min(100,Math.round(percent)));post({type:'progress',percent:progress,text});},
    finish(v){clearInterval(pulse);post(v);if(!res.destroyed)res.end();}
  };
}
function preflight(status,n){
  if(!status.available)throw new LimitError(status.reason==='address'?'address':'unavailable',status);
  if(!status.unlimited&&status.remaining<n)throw new LimitError('daily',status,n);
  if(status.siteRemaining!==null&&status.siteRemaining<n)throw new LimitError('site',status,n);
  if(!status.unlimited&&status.wait>0)throw new LimitError('cooldown',status,n);
}
function credentials(body,env,demo=false){
  const mode=demo?'rules':(body.mode??'rules');
  if(!['rules','shared','personal'].includes(mode))throw new InputError('请选择复核方式。');
  const forbidden=['provider','base','baseURL','url','endpoint','apiKey','messages','headers'];
  if(mode!=='personal')forbidden.push('apiBase','model','protocol');
  if(forbidden.some(k=>Object.hasOwn(body,k)))throw new InputError('只有个人模式可以指定 API 地址和模型，请检查复核设置。');
  if(mode==='personal'){
    const config=personalConfig(body);
    const {key}=config;
    if(key===env.QINIU_API_KEY?.trim())throw new InputError('请输入独立的个人 Key。');
    if(body.webSearch===true)throw new InputError('个人接口不会调用共享搜索，请关闭联网查方法。');
    return {mode,key,config};
  }
  if(body.key)throw new InputError('个人 Key 只能用于个人模式。');
  return {mode,key:mode==='shared'?env.QINIU_API_KEY?.trim():''};
}
// Only the server's extractor supplies documents. Consume the private fields
// before a result can be serialized to a report, history, or the client.
function prepareBatch(result,preview,message){
  const {_fullPaper,_fullPapers}=result;
  delete result._fullPaper;
  delete result._fullPapers;
  delete result._reviewExcerpts;
  if(!preview)return;
  if(result.items.length>model.LIMIT)throw new InputError('每批 AI 复核最多 10 组材料，请分批提交。');
  const ready=[];
  const papers=result.items.map(item=>{
    const doc=result.items.length===1?_fullPaper:_fullPapers?.[item.paper];
    const info={paper:item.paper,title:item.title,origin:item.origin||doc?.format||'',
      format:doc?.format||'',pageCount:doc?.pageCount||0,chars:0,bytes:0,reason:''};
    let reason=doc?.reason;
    if(!reason&&!doc?.text?.trim())reason='未取得正文，请上传有文字层的 PDF 或完整文字稿。';
    if(!reason){
      try{
        model.payload({source:result.source,items:[item],fullText:true,allowExcerpts:true,_fullPaper:doc});
      }catch(e){
        if(!(e instanceof model.ModelError))throw e;
        reason=e.message;
      }
    }
    if(reason)item.aiSkipped=info.reason=message({message:reason});
    else{
      info.bytes=Buffer.byteLength(doc.text);
      info.chars=Array.from(doc.text).length;
      ready.push({item,doc,info});
    }
    return info;
  });
  const skipped=papers.length-ready.length;
  if(skipped)result.warning=(result.warning||'')+' '+skipped+' 组未取得完整可用的正文，仅保留规则检查，不扣额度。可上传带文字层的 PDF。';
  return {ready,papers};
}
function createApp({env=process.env,transport=fetch,personalRequest=personalTransport,clock,tls,engine={},discovery=createDiscovery({env,transport}),
  liveJournals=require.main===module,
  noticeSender=require('./lib/mail').createNoticeSender(env),
  mailer=require('./lib/mail').createMailer(env)}={}){
  const quota=createQuota(env,{clock,transport});
  const accounts=createAccounts(env);
  async function requireReviewLogin(req){
    const user=await accounts.current(req);
    if(!user)throw new AccountError('请先登录或注册，再进行复核。',401);
    return user;
  }
  // Keep one pending batch per account. Only selected raster pages are retained,
  // never API keys or original files. Limit the whole image cache on small hosts.
  // Only the same signed-in account and address may consume it, once.
  const previews=new Map();
  const visionRuntime=createRuntime(env,transport);
  const imageCheck=createCheck(env);
  function attachImages(owner,ready,mode){
    let room=20*meg;
    for(const [name,entry] of previews)if(name!==owner)room-=entry.imageBytes;
    let used=0;
    for(const row of ready){
      row.inventory=row.doc.visionPages?.inventory||[];
      const pages=mode?vision.validPages(row.doc):[];
      if(row.doc.visionPages)delete row.doc.visionPages;
      row.images=[];
      for(const img of pages){
        if(used+img.data.length>room)continue;
        row.images.push(img);used+=img.data.length;
      }
      if(row.images.length)row.info.visionPages=row.images.map(i=>i.page);
      else if(pages.length)row.imageBusy=true;
    }
    return used;
  }
  function rememberPreview(user,entry){
    const id=randomUUID();
    if(previews.size>=24&&!previews.has(user))throw new InputError('全文预览人数较多，请两分钟后再试。',429);
    previews.set(user,{...entry,id,until:Date.now()+120000});
    setTimeout(()=>{if(previews.get(user)?.id===id)previews.delete(user);},120000).unref();
    return id;
  }
  async function noteActivity(req,result,kind,count,web=false){
    if(!Number.isSafeInteger(count)||count<1)return;
    try{
      if(!await accounts.note(req,{kind,count,web}))throw new AccountError('请重新登录后复核。',401);
    }catch(error){
      if(error instanceof AccountError&&error.status===401)throw error;
      result.warning=(result.warning||'')+' 本次账号用量统计保存失败。';
      console.warn('PaperLens account usage write failed');
    }
  }
  const email=createEmailVerification({root:env.PL_ACCOUNT_DIR,mailer,clock});
  const limits=createLimits(env);
  const gateway=model.createGateway({transport});
  const ownGateway=createPersonalGateway({transport:personalRequest});
  const flag=env.PL_ADMIN_DIR?path.join(env.PL_ADMIN_DIR,'main-stopped.flag'):null;
  let stopped=!!(flag&&fs.existsSync(flag)),epoch=new AbortController();
  const notices=require('./lib/notices').createNotices({dir:env.PL_ADMIN_DIR,accounts,email,
    sender:noticeSender,stopped:()=>stopped,clock});
  const plaza=createPlaza(discovery,{stopSignal:()=>epoch.signal});
  const translations=createTranslations(env);
  const desk=createDesk({dir:env.PL_ADMIN_DIR,transport});
  const present=listing=>listing?{...translations.attach({...listing,items:desk.register(listing.items)}),webTranslation}:listing;
  const journals=createFeed({dir:env.PL_ADMIN_DIR,transport,enabled:liveJournals});
  let contactJobs=0;
  const shared=env.QINIU_API_KEY?.trim();
  if(shared)model.keyOf(shared);
  const active=new Map(),gates=new Map();
  let running=0,indexJobs=0;
  const maxIndex=Number(env.PL_DISCOVER_CONCURRENCY||10);
  if(!Number.isInteger(maxIndex)||maxIndex<1||maxIndex>64)throw Error('PL_DISCOVER_CONCURRENCY 超出范围。');
  const maxJobs=Number(env.PL_MAX_JOBS||4);
  if(!Number.isInteger(maxJobs)||maxJobs<1||maxJobs>32)throw Error('PL_MAX_JOBS 应为 1 到 32');
  // Best-effort protection for free interfaces. Paid usage is always enforced in the persistent store.
  function freeGate(ip,name,max){
    const now=Math.floor(Date.now()/60000);
    if(gates.size>5000)for(const [k,v]of gates)if(v.window!==now)gates.delete(k);
    const k=ip+'|'+name,old=gates.get(k);
    const state=old?.window===now?old:{count:0,window:now};
    if(++state.count>max)throw new InputError('操作过于频繁，请稍后重试。',429);
    if(gates.size<12000||old)gates.set(k,state);
  }
  const listen=tls?handler=>https.createServer({...tls,handshakeTimeout:9000},handler):handler=>http.createServer(handler);
  const server=listen(async(req,res)=>{
    policyHeaders(res);
    if(stopped){
      res.setHeader('Retry-After','90');
      res.setHeader('Connection','close');
      if(req.url.startsWith('/api/'))return sendJson(res,503,{ok:false,error:'主站维护中，请稍后再试。',code:'maintenance'});
      res.writeHead(503,{'Content-Type':'text/html; charset=utf-8'});
      return res.end(req.method==='HEAD'?'':'<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>PaperLens · 维护中</title><body style="background:#111;color:white;font:16px system-ui;max-width:460px;padding:20vh 8vw;margin:auto"><strong>PaperLens</strong><h1>主站维护中</h1><p>暂时无法浏览或提交复核，请稍后再试。</p><a href="/" style="color:#eee">重新加载</a></body></html>');
    }
    const ctrl=new AbortController(),signal=AbortSignal.any([epoch.signal,ctrl.signal]);
    res.on('close',()=>{if(!res.writableEnded)ctrl.abort();});
    let task,locked=false,ip,personal='',finishReview=null;
    const returnedSummaries=[];
    const message=e=>safeText(e?.message,env,personal);
    try{
      const url=new URL(req.url,'http://localhost');
      const route=url.pathname;
      const get=req.method==='GET';
      if(get&&route==='/api/health')return sendJson(res,200,{ok:true,version:VERSION,vision:visionRuntime.status(),imageCheck:imageCheck.status()});
      ip=quota.client(req)||'unknown';
      limits.enter(req,res,ip,route);
      const {secure,local:localVisit}=access(req,env);
      const supported=secure||localVisit;
      if(get&&route==='/api/me'){
        freeGate(ip,'me',45);
        return sendJson(res,200,{ok:true,data:{enabled:accounts.enabled,secure:supported,registrationEnabled:supported&&email.enabled,
          user:supported?await accounts.current(req,true):null}});
      }
      if(get&&route==='/api/history'){
        if(!supported)throw new InputError('请使用安全连接。',403);
        freeGate(ip,'history',30);
        return sendJson(res,200,{ok:true,data:await accounts.history(req)});
      }
      if(get&&route==='/api/bootstrap')return sendJson(res,200,{ok:true,data:{...getBootstrap(),target:model.TARGET,model:model.MODEL}});
      if(get&&route==='/api/plaza'){freeGate(ip,'plaza',32);return sendJson(res,200,{ok:true,data:present(plaza.peek())});}
      if(get&&route==='/api/cnki'){
        freeGate(ip,'cnki',28);
        journals.warm();
        const feed=journals.view();
        const items=desk.register(feed.items.map(p=>({...p,source:'中国知网',ref:p.url,oa:false})));
        return sendJson(res,200,{ok:true,data:{...feed,items}});
      }
      if(get&&route==='/api/directory'){
        const gz=/\bgzip\b/i.test(req.headers['accept-encoding']||'');
        const buf=gz?directoryZip:directoryData;
        res.writeHead(200,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'public,max-age=43200','Vary':'Accept-Encoding',
          ...(gz?{'Content-Encoding':'gzip'}:{}),'Content-Length':buf.length});return res.end(buf);
      }
      if(get&&route==='/api/quota'){
        freeGate(ip,'status',40);
        return sendJson(res,200,{ok:true,data:await quota.status(req,(await accounts.current(req))?.unlimited===true)});
      }
      if(get||req.method==='HEAD'){
        const rel=route==='/'?'/index.html':route;
        const shard=zhFiles.get(rel);
        if(shard)return serveLanguageFile(req,res,shard,rel.endsWith('.bin'));
        const data=staticCache.get(rel);
        if(!data)return sendJson(res,404,{ok:false,error:'页面或接口不存在。'});
        res.writeHead(200,{'Content-Type':MIME[path.extname(rel)]||'application/octet-stream','Content-Length':data.length});
        return res.end(get?data:undefined);
      }
      const needsLogin=reviewPaths.includes(route);
      if(req.method!=='POST'||!(needsLogin||authPaths.includes(route)||publicPosts.includes(route)))return sendJson(res,404,{ok:false,error:'接口不存在。'});
      if(req.headers['sec-fetch-site']==='cross-site')throw new InputError('请在本站提交。',403);
      freeGate(ip,'other',75);
      if(!supported&&(needsLogin||authPaths.includes(route)))throw new InputError('请使用安全连接。',403);
      // Gate before collecting the request body, then recheck after potentially slow uploads.
      if(needsLogin)await requireReviewLogin(req);
      const body=await readBody(req,route==='/api/analyze'?35*meg:route==='/api/report-pptx'?40*meg:authPaths.includes(route)?8192:65000);
      if(needsLogin)await requireReviewLogin(req);
      signal.throwIfAborted();
      if(authPaths.includes(route)){
        if(!accounts.enabled)throw new InputError('本站暂未开启账号服务。',503);
        let data=null;
        if(route==='/api/register/code')data=await email.send(body.email,ip,signal);
        else if(route==='/api/register')data=await email.verify(body.email,body.code,
          mailId=>accounts.register(req,res,body,mailId,body.notices===true?email.seal(body.email,mailId):null));
        else if(route==='/api/notices/code')data=await email.send(body.email,ip,signal,await accounts.registeredMailbox(req));
        else if(route==='/api/notices/subscribe'){
          await accounts.registeredMailbox(req);
          data=await email.verify(body.email,body.code,mailId=>accounts.changeSubscription(req,mailId,email.seal(body.email,mailId)),true);
        }else if(route==='/api/notices/unsubscribe')data=await accounts.changeSubscription(req);
        else if(route==='/api/login')data=await accounts.login(req,res,body);
        else if(route==='/api/logout'){
          const owner=await accounts.current(req);
          await accounts.logout(req,res);
          if(owner)previews.delete(owner.name);
        }
        else if(route==='/api/guide/complete')await accounts.completeGuide(req);
        else await accounts.clear(req);
        return sendJson(res,200,{ok:true,data});
      }
      if(route==='/api/paper-code'||route==='/api/contact'){
        const p=desk.lookup(body.code);
        if(!p)throw new InputError('没有找到这个地址码，请从论文广场或知网广场重新复制。');
        if(route==='/api/paper-code')return sendJson(res,200,{ok:true,data:p});
        freeGate(ip,'contacts',12);
        if(contactJobs>=3)throw new InputError('联系方式查询繁忙，请稍后再试。',429);
        contactJobs++;
        try{return sendJson(res,200,{ok:true,data:await desk.contacts(p,signal)});}
        catch{throw new InputError('公开索引暂时不可用，请查看原文的作者信息。',503);}
        finally{contactJobs--;}
      }
      if(route==='/api/zh'){
        if(Object.keys(body).some(k=>k!=='ids'&&k!=='part'))throw new InputError('只能提交公开题录编号。');
        freeGate(ip,'zh',36);
        return sendJson(res,200,{ok:true,data:await translations.translate(body.ids,body.part)});
      }
      if(['/api/discover','/api/journals','/api/related'].includes(route)){
        if(indexJobs>=maxIndex)throw new InputError('检索人数较多，请稍后再试。',429);
        indexJobs++;
        res.once('close',()=>{indexJobs--;});
      }
      if(route==='/api/discover'||route==='/api/journals'){
        if(body.key)throw new InputError('公开检索无需密钥。');
        let data;
        if(route==='/api/discover'){
          const listing=await plaza.search(body,signal);
          data=present(listing);
        }else data=await discovery.getSources(body.query,signal);
        return sendJson(res,200,{ok:true,data});
      }
      if(route==='/api/related'){
        const p=body.paper||{};
        if(!p.title)throw new InputError('请指定论文。');
        const paper={title:clean(p.title,450),journal:clean(p.journal,180),year:clean(p.year,6),abstract:clean(p.abstract,1200),
          doi:clean(p.doi,220),pmc:clean(p.pmc,22),pmid:/^\d{1,14}$/.test(p.pmid)?String(p.pmid):'',source:'MED'};
        return sendJson(res,200,{ok:true,data:await runRelated({paper},{signal,transport})});
      }
      if(route==='/api/search')throw new InputError('广场现在只提供论文链接和地址码。请刷新页面，上传单篇 PDF 复核。');
      if(running>=maxJobs||(active.get(ip)||0)>=2)throw new InputError('当前有较多任务，请稍后重试。',429);
      locked=true;running++;active.set(ip,(active.get(ip)||0)+1);
      if(route==='/api/report-pptx'){
        validateReport(body.result);
        const bytes=await job('slides',body.result,null,signal);
        res.writeHead(200,{'Content-Type':'application/vnd.openxmlformats-officedocument.presentationml.presentation',
          'Content-Length':bytes.length,'Content-Disposition':'attachment; filename="PaperLens-report.pptx"'});
        return res.end(bytes);
      }
      const local=route==='/api/analyze';
      const demo=local&&body.source==='demo';
      const {mode,key,config}=credentials(body,env,demo);
      if(mode==='personal')personal=key;
      if(route==='/api/test-model'){
        if(mode!=='personal')throw new InputError('仅可测试个人 Key。');
        freeGate(ip,'testing',4);
        await ownGateway.test(config,signal);return sendJson(res,200,{ok:true});
      }
      const reviewFocus=focusOf(body.reviewFocus);
      const paper=demo?null:desk.lookup(body.paperCode);
      if(demo&&(body.files||body.fullText||body.refs||body.text||body.reviewFocus))throw new InputError('演示仅使用内置样本。');
      if(!demo){
        if(!paper)throw new InputError('请填写本站广场提供的论文地址码。');
        if(body.notice!==policy)throw new InputError('请先阅读并同意本次复核的数据使用说明。');
        if(!['preview','confirm'].includes(body.fullText)||body.refs||body.text||body.fullText==='confirm'&&body.files)
          throw new InputError('请从新版复核窗口上传单篇 PDF。');
      }
      if(body.webSearch!==undefined&&typeof body.webSearch!=='boolean')throw new InputError('请选择是否联网查方法。');
      const webSearch=body.webSearch===true;
      if(webSearch&&mode==='rules')throw new InputError('联网查方法需要选择 AI 复核。');
      const preview=body.fullText==='preview',confirm=body.fullText==='confirm';
      let destination;
      if(body.personalVision===true){
        const t=body.personalTarget;
        if(!t||typeof t!=='object'||Object.keys(t).some(k=>!['apiBase','model','protocol'].includes(k)))throw new InputError('请重新核对个人图像接口。');
        const {apiBase,model:name,protocol}=personalConfig({...t,key:'preview-only-placeholder-261'});
        destination=JSON.stringify([apiBase,name,protocol]);
        if(config&&destination!==JSON.stringify([config.apiBase,config.model,config.protocol]))throw new InputError('个人图像接口与预览不一致。');
      }
      const ownVisual=body.personalVision===true&&body.pageConsent==='personal-pages-v1';
      if(body.personalVision===true&&!ownVisual)throw new InputError('请先同意将图页发送给个人模型。');
      if(body.vision!==undefined&&typeof body.vision!=='boolean'||body.vision===true&&(!confirm||mode!=='shared')||ownVisual&&confirm&&mode!=='personal')
        throw new InputError('图像助手仅可随共享全文复核一起确认。');
      if(['visionModel','visionPages','visionObservations','images','unlimited','role'].some(k=>Object.hasOwn(body,k)))
        throw new InputError('只能提交本站实际读取的文稿，请重新预览。');
      if(body.fullText!==undefined&&!preview&&!confirm)throw new InputError('请刷新页面，先读取全文再确认发送。');
      if(body.allowExcerpts!==undefined&&typeof body.allowExcerpts!=='boolean')throw new InputError('请确认是否允许发送原文。');
      if((preview||confirm)&&(demo||body.allowExcerpts!==true||(preview?mode!=='rules':mode==='rules')))
        throw new InputError('请先读取论文，核对可读范围后再确认发送全文。');
      const payload=confirm?{}:demo?{source:'demo'}:{
        source:'local',files:onlyPdf(body),fullText:true,allowExcerpts:true,prepareVision:body.prepareVision!==false&&(ownVisual||!!visionRuntime.mode())
      };
      const account=confirm?await requireReviewLogin(req):null;
      const unlimited=account?.unlimited===true;
      const status=confirm&&mode==='shared'?await quota.status(req,unlimited):null;
      const user=account?.name;
      const cached=confirm&&previews.get(user);
      const valid=cached&&cached.id===body.previewId&&cached.ip===ip&&cached.local===local&&cached.code===paper.code&&cached.until>Date.now();
      if(valid&&cached.ready[0]?.doc?.imageOnly?.length&&!ownVisual&&!body.vision)
        throw new InputError('存在只有图像的页面，请启用读图或上传含文字层的文件。');
      if(status&&valid)preflight(status,cached.ready.length);
      signal.throwIfAborted();
      task=stream(res,signal);
      const progress=(n,t)=>task.emit(3+n*0.92,t);
      task.emit(2,'连接成功，准备核对材料');
      let result;
      if(confirm){
        if(valid&&((cached.imageMode==='personal')!==ownVisual||cached.destination!==destination))throw new InputError('图页接收方已变化，请重新上传。');
        if(!valid)throw new InputError('全文预览已过期或已经使用，请重新读取论文。');
        // No await between looking up the preview and taking ownership of it.
        previews.delete(user);
        result=cached.result;
      }else{
        result=await (engine.local||((p,fn)=>job('local',p,fn,signal)))(payload,progress,{signal});
        signal.throwIfAborted();
        const batch=prepareBatch(result,preview,message);
        if(preview){
          if(!batch||batch.ready.length!==1||batch.papers.length!==1||batch.ready[0].doc.format!=='PDF')
            throw new InputError((batch?.papers?.[0]?.reason||'没有读到一篇完整的 PDF。')+' 未调用模型，不扣额度。');
          const {item,doc,info}=batch.ready[0];
          if(result.warning?.includes('正文复核未完成'))throw new InputError('本次逐项复算未完成，未提交模型，请检查文件。');
          if(!matchesPaper(doc,paper))throw new InputError('PDF 首页题名或 DOI 与地址码不匹配。请核对文件与广场题名，未扣额度。');
          result.title=info.title=item.title=paper.title;
          result.paperCode=paper.code;
          item.doi=paper.doi;item.authors=paper.authors;item.journal=paper.journal;
          item.links=[{label:'广场原文',url:paper.url}];
          const owner=(await requireReviewLogin(req)).name;
          signal.throwIfAborted();
          if(Buffer.byteLength(JSON.stringify(result))>900000)
            throw new InputError('报告过大，请检查 PDF 是否包含重复页或导出异常。未调用模型，不扣额度。');
          const imageMode=payload.prepareVision?(ownVisual?'personal':visionRuntime.mode()):'';
          const imageBytes=attachImages(owner,batch.ready,imageMode);
          if(doc.imageOnly?.length){
            if(doc.imageOnly.some(n=>!info.visionPages?.includes(n)))throw new InputError('纯图页未能进入图像助手，未调用模型，请上传 OCR 版。');
            info.imageOnly=doc.imageOnly;
            result.warning+=' 第 '+doc.imageOnly.join('、')+' 页无文字层，只能参考图像转录。';
          }
          const previewId=rememberPreview(owner,{local,ip,destination,code:paper.code,result,ready:batch.ready,imageBytes,imageMode});
          task.emit(100,'正文已就绪，等待确认');
          return task.finish({type:'full-preview',previewId,paperCode:paper.code,...batch.ready[0].info,papers:batch.papers,
            ...(imageMode?{visionModel:imageMode==='personal'?'个人模型':vision.label(imageMode)}:{})});
        }
      }
      result.mode=confirm?mode:'rules';result.aiEnabled=false;result.debited=0;
      if(confirm){
        finishReview=desk.start({account:user,ip,mode,code:paper.code,focus:reviewFocus,keys:[key,env.QINIU_API_KEY]});
        const {ready}=cached;
        const selected=mode==='personal'?ownGateway:gateway;
        const debit=mode==='shared'?quota.batch(req,ready.length,unlimited):null;
        const batchSearch=webSearch?{}:undefined;
        const summaries=[];
        for(const [index,{item,doc,info,images,imageBusy,inventory}] of ready.entries()){
          const step='第 '+(index+1)+' / '+ready.length+' 篇';
          const emit=(fraction,text)=>task.emit(5+90*(index+fraction)/ready.length,step+' · '+text);
          const reviewView={source:result.source,items:[item],findings:result.findings,
            reviewFocus,webSearch,batchSearch,fullText:true,_fullPaper:doc,allowExcerpts:true};
          const withImages=(ownVisual||mode==='shared'&&body.vision===true)&&cached.imageMode&&images.length>0;
          if((mode==='shared'||ownVisual)&&!withImages){
            const enabled=!!cached.imageMode;
            item.vision={status:images.length?'off':'unavailable',pages:[],observations:[],coverage:vision.coverage(inventory||[],[]),
              message:!enabled?'本站图像助手暂不可用，保留文字和程序检查。':
                images.length?'未向图像助手发送截图。':imageBusy?'图像预览空间不足，本篇只分析文字。':
                info.format==='PDF'?'当前 PDF 未选出可用图页。':'当前版本没有 PDF 图页，可上传带文字层的 PDF。'};
          }
          async function checkActive(){
            const current=await requireReviewLogin(req);
            if(unlimited&&current.unlimited!==true)throw new AccountError('账号权限已变更，请重新预览。',403);
            if(mode==='shared'&&env.PL_SHARED_OFF==='1')throw new LimitError('unavailable',await quota.status(req),1);
            signal.throwIfAborted();
          }
          const readImages=withImages?async()=>{
            await checkActive();
            emit(.38,'图像助手正在核对第 '+images.map(i=>i.page).join('、')+' 页');
            item.vision=await vision.observe({mode:cached.imageMode,key,images,inventory,transport,focus:reviewFocus,signal,
              verifySession:checkActive,progress:(done,total)=>emit(.38+.36*done/Math.max(1,total),'图表核对 · 已完成 '+done+' / '+total+' 批'),
              ...(ownVisual?{model:config.model,sendBatch:imageSender(config,personalRequest)}:{}),
              profile:cached.imageMode==='native'?imageCheck.profile():'normal'});
            require("./lib/cross-review").visionLedger(item);
            return item.vision;
          }:undefined;
          let submitted=false;
          try{
            emit(0,'正在准备全文');
            const review=await selected.call(config||key,reviewView,async n=>{
              if(n!==1)throw new InputError('全文复核每次只发送一篇。');
              await checkActive();
              if(debit){result.quota=await debit();result.debited++;}
              submitted=true;
              emit(0.2,webSearch&&!index?'正在检索方法和报告规范':withImages?'正在准备图像助手':(config?'个人模型':'DeepSeek 1214')+' 正在阅读全文');
            },signal,async()=>{
              await checkActive();
              if(!withImages||item.vision)emit(0.76,(config?'个人模型':'DeepSeek 1214')+' 正在对照全文、数值与图表记录');
            },readImages);
            if(review.knowledge)result.knowledge=review.knowledge;
            item.aiFullText={chars:info.chars,format:info.format,pageCount:info.pageCount};
            item.aiReview=review.byId.get(item.paper);
            require('./lib/skill-engine').apply(item,item.aiReview.checks);
            delete item.aiReview.checks;
            require('./lib/proof').add(item,item.aiReview.calculations);
            delete item.aiReview.calculations;
            if(item.verification)item.verification.cross.pairs.push(...(item.aiReview.comparisons||[]));
            delete item.aiReview.comparisons;
            item.aiReason=item.aiReview.question;
            returnedSummaries.push(review.summary);
            summaries.push((ready.length>1?item.paper+' · ':'')+require('./lib/skill-engine').overview(item,review.summary));
            result.aiEnabled=true;
          }catch(e){
            if(e instanceof AccountError)throw e;
            signal.throwIfAborted();
            if(webSearch&&!result.knowledge)result.knowledge={sources:[],message:'AI 未完成，本次没有可用的检索建议。'};
            if(e.quota)result.quota=e.quota;
            const why=(e instanceof LimitError||e instanceof model.ModelError)?message(e):'AI 服务未完成，已保留规则结果。';
            item.aiSkipped=why;
            item.aiSubmitted=submitted;
            for(const next of ready.slice(index+1))next.item.aiSkipped='上一项未完成，本篇未发送，不扣额度。';
            result.aiError=step+' · '+why;
            result.aiCode=e instanceof model.ModelError?'model':e instanceof LimitError?e.code:'unavailable';
            if(mode==='shared')result.aiError+=unlimited?' 本次未占用普通 IP 额度。':
              result.debited?' 本次已计入 '+result.debited+' 篇额度。':' 未扣共享额度。';
            break;
          }finally{
            images.length=0;
            if(submitted)await noteActivity(req,result,mode,1,webSearch&&index===0);
          }
        }
        if(summaries.length){
          result.aiSummary=summaries.join('\n');
          result.model='规则复核 + '+(config?config.model:model.TARGET)+' · '+summaries.length+' 篇';
        }
      }
      signal.throwIfAborted();
      task.emit(98,'汇总证据、来源与未覆盖范围');
      if(mode==='shared')result.quota=await quota.status(req,unlimited);
      signal.throwIfAborted();
      await requireReviewLogin(req);
      if(finishReview){
        // Retain the model's returned wording for the consented review record.
        // The public overview is derived independently from coverage and checks.
        finishReview(returnedSummaries.length?{...result,aiSummary:returnedSummaries.join('\n')}:result,result.aiEnabled?'complete':'failed');
        finishReview=null;
      }
      if(body.saveHistory===true&&!demo&&!result.fullTextUnavailable){
        try{result.historySaved=!!(await accounts.record(req,result));}
        catch{result.historySaved=false;}
      }
      task.emit(100,result.fullTextUnavailable?'未取得可供 AI 复核的全文，未扣额度':'报告已生成');
      return task.finish({type:'result',result});
    }catch(e){
      if(signal.aborted){if(task)task.finish({type:'cancelled'});return;}
      const code=e instanceof LimitError?e.code:e instanceof model.ModelError?'model':
        e instanceof AccountError&&e.status===401?'login_required':'request';
      if(task)return task.finish({type:'error',message:message(e),quota:e.quota,code});
      if(res.headersSent)return res.end();
      if(!req.complete)res.shouldKeepAlive=false;
      if(e instanceof AccountError&&e.retryAfter)res.setHeader('Retry-After',String(e.retryAfter));
      if(e instanceof LimitError&&e.status===429){
        const q=e.quota;res.setHeader('Retry-After',String(e.code==='cooldown'?q.wait:Math.max(1,q.resetAt-q.serverTime)));
      }
      return sendJson(res,e instanceof LimitError||e instanceof InputError||e instanceof AccountError||e instanceof model.ModelError||[400,403,413,429,503].includes(e.status)?e.status:400,{ok:false,error:message(e),code,quota:e.quota});
    }finally{
      if(finishReview){
        try{finishReview(null,signal.aborted?'cancelled':'failed');}catch{console.warn('Review status could not be recorded');}
      }
      if(locked){
        running--;const count=active.get(ip)-1;
        if(count)active.set(ip,count);else active.delete(ip);
      }
    }
  });
  server.activeJobs=()=>running;
  server.startVision=()=>visionRuntime.start(stopped?AbortSignal.abort():epoch.signal);
  server.notices=notices;
  server.on('close',notices.cancel);
  server.on('close',journals.stop);
  server.on('close',desk.close);
  server.reviewRecords=desk.records;
  server.getLimit=()=>quota.getLimit();
  server.setLimit=value=>quota.setLimit(value);
  server.accountActivity=options=>accounts.activity(options);
  server.stopped=()=>stopped;
  server.setStopped=value=>{
    if(!flag||typeof value!=='boolean')throw Error('维护控制尚未配置。');
    if(value===stopped)return;
    if(value){
      // Persist before acknowledging. The separate management listener is never closed.
      fs.writeFileSync(flag,'maintenance',{mode:0o600,flush:true});
      stopped=true;
      notices.cancel();journals.stop();
      previews.clear();
      epoch.abort();
      translations.stop();
      server.closeAllConnections();
    }else{
      try{fs.unlinkSync(flag);}catch(e){if(e.code!=='ENOENT')throw e;}
      epoch=new AbortController();
      stopped=false;journals.resume();
    }
  };
  limits.configure(server);
  server.on('close',translations.stop);
  server.on('close',()=>previews.clear());
  return server;
}
function tlsOptions(dir){
  if(!dir||!path.isAbsolute(dir))throw Error('必须提供证书目录的绝对路径。');
  return {key:fs.readFileSync(path.join(dir,'key.pem')),cert:fs.readFileSync(path.join(dir,'cert.pem')),
    minVersion:'TLSv1.2',handshakeTimeout:9000};
}
function adminSettings(env,server,tls){
  const dir=env.PL_ADMIN_DIR;
  const pauseFile=path.join(dir,'shared-paused.flag');
  const off=env.PL_SHARED_OFF==='1';
  if(fs.existsSync(pauseFile))env.PL_SHARED_OFF='1';
  async function optional(file,def){
    try{return await file();}catch(e){if(e.code==='ENOENT')return def;throw e;}
  }
  return {dir,tls,notices:server.notices,records:server.reviewRecords,setStopped:async value=>server.setStopped(value),
    setLimit:value=>server.setLimit(value),activity:options=>server.accountActivity(options),
    async summary(){
      const rows=await optional(()=>fs.promises.readdir(path.join(env.PL_ACCOUNT_DIR,'accounts-v1')),[]);
      const day=Math.floor((Date.now()/1000+28800)/86400);
      const usage=JSON.parse(await optional(()=>fs.promises.readFile(path.join(env.PL_QUOTA_DIR,'usage-v1.json'),'utf8'),'{}'));
      return {version:VERSION,stopped:server.stopped(),uptime:Math.floor(process.uptime()),rssMB:Math.round(process.memoryUsage.rss()/meg),
        freeMB:Math.round(os.freemem()/meg),accounts:rows.filter(n=>/^[a-f0-9]{64}\.json$/.test(n)).length,
        usedToday:usage.day===day?usage.count:0,activeIps:Object.values(usage.ips||{}).filter(row=>row.day===day).length,
        sharedConfigured:!!env.QINIU_API_KEY,paused:env.PL_SHARED_OFF==='1',model:model.MODEL,limit:server.getLimit(),interval:300,activeJobs:server.activeJobs()};
    },
    async setPaused(value){
      if(value){
        env.PL_SHARED_OFF='1';
        fs.writeFileSync(pauseFile,'paused',{mode:0o600});
      }else{
        if(off)throw Error('主机已停用共享服务。');
        try{fs.unlinkSync(pauseFile);}catch(e){if(e.code!=='ENOENT')throw e;}
        env.PL_SHARED_OFF='0';
      }
    }};
}
if(require.main===module){
  const env=process.env;
  const port=Number(env.PORT||8787);
  const host=env.PL_HOST||'127.0.0.1';
  const tls=env.PL_TLS_DIR?tlsOptions(env.PL_TLS_DIR):undefined;
  if(!tls&&!['127.0.0.1','::1','localhost'].includes(host)&&env.PL_HTTPS_PROXY!=='1')throw Error('公网需要 HTTPS。请配置 PL_TLS_DIR。');
  const server=createApp({tls,env});
  if(env.PL_ADMIN_DIR){
    if(!tls||!env.PL_ACCOUNT_DIR||!env.PL_QUOTA_DIR)throw Error('管理端需要独立存储和 HTTPS。');
    const {createAdmin}=require('./lib/admin');
    const admin=createAdmin(adminSettings(env,server,tls));
    admin.maxConnections=24;admin.timeout=25000;admin.headersTimeout=10000;admin.requestTimeout=20000;
    admin.listen(Number(env.PL_ADMIN_PORT||8964),host);
  }
  server.listen(port,host,()=>{
    console.log('PaperLens '+VERSION+' listening on '+host+' port '+port);
    server.startVision().catch(()=>console.warn('Image input check unavailable'));
  });
}
module.exports={createApp,parseCards,getBootstrap,preflight,credentials,adminSettings,tlsOptions};
