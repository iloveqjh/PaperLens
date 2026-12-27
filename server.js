'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { runSearch, runRelated } = require('./lib/online');
const model = require('./lib/model');
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = path.join(__dirname, 'data');
const VERSION = require('./package.json').version+'-web';
const {createAccounts,AccountError}=require('./lib/accounts');
const {createEmailVerification}=require('./lib/verify-email');
const {createLimits}=require('./lib/limits');
const https=require('node:https');
const os=require('node:os');
const {normalize}=require('./lib/quota');
const authPaths=['/api/register/code','/api/register','/api/login','/api/logout','/api/history/clear'];
const reviewPaths=['/api/test-model','/api/analyze','/api/search','/api/related','/api/report-pptx'];
const publicPosts=['/api/discover','/api/journals','/api/zh'];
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
const {createCovers}=require('./lib/covers');
const {createTranslations}=require('./lib/translation');
const {directory,clean}=require('./lib/catalog');
const {parseRefs}=require('./lib/online');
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
  if(status.remaining<n)throw new LimitError('daily',status,n);
  if(status.siteRemaining!==null&&status.siteRemaining<n)throw new LimitError('site',status,n);
  if(status.wait>0)throw new LimitError('cooldown',status,n);
}
function credentials(body,env,demo=false){
  if(['provider','base','baseURL','url','endpoint','model','apiKey','messages'].some(k=>Object.hasOwn(body,k)))throw new InputError('只支持固定的七牛云 DeepSeek 1214 接口，请刷新页面。');
  const mode=demo?'rules':(body.mode??'rules');
  if(!['rules','shared','personal'].includes(mode))throw new InputError('请选择复核方式。');
  if(mode==='personal'){
    const key=model.keyOf(body.key);
    if(key===env.QINIU_API_KEY?.trim())throw new InputError('请输入独立的个人 Key。');
    return {mode,key};
  }
  if(body.key)throw new InputError('个人 Key 只能用于个人模式。');
  return {mode,key:mode==='shared'?env.QINIU_API_KEY?.trim():''};
}
function reviewFocusOf(body){
  if(!Object.hasOwn(body,'reviewFocus'))return undefined;
  const focus=typeof body.reviewFocus==='string'?body.reviewFocus.trim():'';
  if(!focus||[...focus].length>500||/[\uD800-\uDFFF]/u.test(focus))
    throw new InputError('复核重点需为 1–500 个字符。');
  return focus;
}
function createApp({env=process.env,transport=fetch,clock,tls,engine={},discovery=createDiscovery({env,transport}),
  mailer=require('./lib/mail').createMailer(env)}={}){
  const quota=createQuota(env,{clock,transport});
  const accounts=createAccounts(env);
  async function requireReviewLogin(req){
    if(!await accounts.current(req))throw new AccountError('请先登录或注册，再进行复核。',401);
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
  const flag=env.PL_ADMIN_DIR?path.join(env.PL_ADMIN_DIR,'main-stopped.flag'):null;
  let stopped=!!(flag&&fs.existsSync(flag)),epoch=new AbortController();
  const plaza=createPlaza(discovery,{stopSignal:()=>epoch.signal});
  const covers=createCovers({env,transport});
  const translations=createTranslations(env);
  const present=d=>d?{...translations.attach(covers.attach(d)),webTranslation}:d;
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
    let task,locked=false,ip,personal='';
    const message=e=>safeText(e?.message,env,personal);
    try{
      const url=new URL(req.url,'http://localhost');
      const route=url.pathname;
      const get=req.method==='GET';
      if(get&&route==='/api/health')return sendJson(res,200,{ok:true,version:VERSION});
      ip=quota.client(req)||'unknown';
      limits.enter(req,res,ip,route);
      const {secure,local:localVisit}=access(req,env);
      const supported=secure||localVisit;
      if(get&&route==='/api/me'){
        freeGate(ip,'me',45);
        return sendJson(res,200,{ok:true,data:{enabled:accounts.enabled,secure:supported,registrationEnabled:supported&&email.enabled,
          user:supported?await accounts.current(req):null}});
      }
      if(get&&route==='/api/history'){
        if(!supported)throw new InputError('请使用安全连接。',403);
        freeGate(ip,'history',30);
        return sendJson(res,200,{ok:true,data:await accounts.history(req)});
      }
      if(get&&route==='/api/bootstrap')return sendJson(res,200,{ok:true,data:{...getBootstrap(),target:model.TARGET,model:model.MODEL}});
      if(get&&route==='/api/plaza')return sendJson(res,200,{ok:true,data:present(plaza.peek())});
      if(get&&route==='/api/directory'){
        const gz=/\bgzip\b/i.test(req.headers['accept-encoding']||'');
        const buf=gz?directoryZip:directoryData;
        res.writeHead(200,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'public,max-age=43200','Vary':'Accept-Encoding',
          ...(gz?{'Content-Encoding':'gzip'}:{}),'Content-Length':buf.length});return res.end(buf);
      }
      const coverId=get&&/^\/api\/cover\/(W\d{1,16})\.png$/.exec(route)?.[1];
      if(coverId){
        freeGate(ip,'covers',120);
        const file=await covers.load(coverId);
        if(!file){res.writeHead(204,{'Cache-Control':'private, max-age=120'});return res.end();}
        res.writeHead(200,{'Content-Type':'image/png','Content-Length':file.length,'Cache-Control':'public,max-age=43200'});
        return res.end(file);
      }
      if(get&&route==='/api/quota'){
        freeGate(ip,'status',40);
        return sendJson(res,200,{ok:true,data:await quota.status(req)});
      }
      if(get||req.method==='HEAD'){
        const rel=route==='/'?'/index.html':route;
        const shard=zhFiles.get(rel);
        if(shard){
          res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; worker-src 'self'");
          res.writeHead(200,{'Content-Type':shard.mime,'Content-Length':shard.size,
            'Cache-Control':rel.endsWith('.bin')?'public, max-age=2592000':'no-cache'});
          if(!get)return res.end();
          const stream=fs.createReadStream(shard.file);
          stream.on('error',()=>res.destroy());
          res.once('close',()=>stream.destroy());
          return stream.pipe(res);
        }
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
          mailId=>accounts.register(req,res,body,mailId));
        else if(route==='/api/login')data=await accounts.login(req,res,body);
        else if(route==='/api/logout')await accounts.logout(req,res);
        else await accounts.clear(req);
        return sendJson(res,200,{ok:true,data});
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
        const data=route==='/api/discover'?present(await plaza.search(body,signal)):await discovery.getSources(body.query,signal);
        return sendJson(res,200,{ok:true,data});
      }
      if(route==='/api/related'){
        const p=body.paper||{};
        if(!p.title)throw new InputError('请指定论文。');
        const paper={title:clean(p.title,450),journal:clean(p.journal,180),year:clean(p.year,6),abstract:clean(p.abstract,1200),
          doi:clean(p.doi,220),pmc:clean(p.pmc,22),pmid:/^\d{1,14}$/.test(p.pmid)?String(p.pmid):'',source:'MED'};
        return sendJson(res,200,{ok:true,data:await runRelated({paper},{signal,transport})});
      }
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
      const {mode,key}=credentials(body,env,demo);
      if(mode==='personal')personal=key;
      if(route==='/api/test-model'){
        if(mode!=='personal')throw new InputError('仅可测试个人 Key。');
        freeGate(ip,'testing',4);
        await gateway.test(key,signal);return sendJson(res,200,{ok:true});
      }
      const reviewFocus=reviewFocusOf(body);
      if(body.webSearch!==undefined&&typeof body.webSearch!=='boolean')throw new InputError('请选择是否联网查方法。');
      const webSearch=body.webSearch===true;
      if(webSearch&&mode==='rules')throw new InputError('联网查方法需要选择 AI 复核。');
      const payload=local?{source:demo?'demo':'local',files:demo?[]:body.files}:{refs:parseRefs(body)};
      const estimate=local?1:payload.refs.length;
      if(mode!=='rules'&&estimate>model.LIMIT)throw new InputError('每批 AI 复核最多 10 篇。请选择更少论文，或切换规则复核。');
      if(mode==='shared')preflight(await quota.status(req),estimate);
      signal.throwIfAborted();
      task=stream(res,signal);
      const progress=(n,t)=>task.emit(3+n*(mode==='rules'?0.92:0.76),t);
      task.emit(2,'连接成功，准备核对材料');
      const result=local?await (engine.local||((p,fn)=>job('local',p,fn,signal)))(payload,progress):
        await (engine.online||runSearch)(payload,progress,{signal,transport,discovery});
      signal.throwIfAborted();
      if(!local&&!body.refs)result.source='doi';
      result.mode=mode;result.aiEnabled=false;result.debited=0;
      if(mode==='rules'&&!demo)await noteActivity(req,result,'rules',result.items.length);
      if(mode!=='rules'&&result.items.length){
        const eligible=result.items.filter(p=>p.abstract||p.coverage?.textChars||p.coverage?.values||p.coverage?.pairs||p.coverage?.formulae);
        if(eligible.length<result.items.length)result.warning+=' '+(result.items.length-eligible.length)+' 组缺少可读内容，未交给模型，不扣篇数。';
        if(eligible.length){
          try{
            task.emit(81,'准备 '+eligible.length+' 篇复核摘要');
            const review=await gateway.call(key,{...result,items:eligible,reviewFocus,webSearch},async n=>{
              await requireReviewLogin(req);
              signal.throwIfAborted();
              if(mode==='shared'){result.quota=await quota.debit(req,n);result.debited=n;}
              await noteActivity(req,result,mode,n,webSearch);
              signal.throwIfAborted();
              task.emit(87,webSearch?'正在检索方法和报告规范':'DeepSeek 1214 正在逐篇整理复核建议');
            },signal,async()=>{
              await requireReviewLogin(req);
              task.emit(91,'DeepSeek 1214 正在逐篇整理复核建议');
            });
            if(review.knowledge)result.knowledge=review.knowledge;
            for(const item of eligible){
              item.aiReview=review.byId.get(item.paper);
              item.aiReason=item.aiReview.question;
            }
            result.aiSummary=review.summary;
            result.model='规则复核 + '+model.TARGET+' · '+eligible.length+' 篇';
            result.aiEnabled=true;
          }catch(e){
            if(webSearch)result.knowledge={sources:[],message:'AI 未完成，本次没有可用的检索建议。'};
            if(e instanceof AccountError)throw e;
            if(e.quota)result.quota=e.quota;
            result.aiError=(e instanceof LimitError||e instanceof model.ModelError)?message(e):'AI 服务未完成，已保留规则结果。';
            result.aiCode=e.code==='model'?'model':e instanceof LimitError?e.code:'unavailable';
            if(mode==='shared')result.aiError+=result.debited?' 本批已计入 '+result.debited+' 篇额度。':' 未扣共享额度。';
          }
        }
      }
      signal.throwIfAborted();
      task.emit(98,'汇总证据、来源与未覆盖范围');
      if(mode==='shared')result.quota=await quota.status(req);
      signal.throwIfAborted();
      await requireReviewLogin(req);
      if(body.saveHistory===true&&!demo){
        try{result.historySaved=!!(await accounts.record(req,result));}
        catch{result.historySaved=false;}
      }
      task.emit(100,'报告已生成');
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
      if(locked){
        running--;const count=active.get(ip)-1;
        if(count)active.set(ip,count);else active.delete(ip);
      }
    }
  });
  server.activeJobs=()=>running;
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
      epoch.abort();
      translations.stop();
      server.closeAllConnections();
    }else{
      try{fs.unlinkSync(flag);}catch(e){if(e.code!=='ENOENT')throw e;}
      epoch=new AbortController();
      stopped=false;
    }
  };
  limits.configure(server);
  server.on('close',translations.stop);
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
  return {dir,tls,setStopped:async value=>server.setStopped(value),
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
  server.listen(port,host,()=>console.log('PaperLens '+VERSION+' listening on '+host+' port '+port));
}
module.exports={createApp,parseCards,getBootstrap,preflight,credentials,adminSettings,tlsOptions};
