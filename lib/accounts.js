'use strict';
// One Node process owns this directory. Writes are serialized, readers see whole files.
const fs=require('node:fs/promises');
const {constants}=require('node:fs');
const path=require('node:path');
const {randomBytes,createHash,scrypt,timingSafeEqual}=require('node:crypto');
const derive=require('node:util').promisify(scrypt);
const KDF={N:32768,r:8,p:3,maxmem:48*1024*1024};
const WEEK=7*24*3600, MAX_USERS=5000, MAX_SESSIONS=5, MAX_BYTES=32768;
const ACTIVITY_PAGE=20;
const names=new Intl.Collator('zh-CN');
const beijingDay=ms=>Math.floor((ms+8*3600000)/86400000);
const nonnegative=n=>Number.isSafeInteger(n)&&n>=0?n:0;
const counters=v=>({shared:nonnegative(v?.shared),personal:nonnegative(v?.personal),
  rules:nonnegative(v?.rules),web:nonnegative(v?.web)});
const digest=s=>createHash('sha256').update(s).digest('hex');
const hex=(s,n)=>typeof s==='string'&&s.length===n&&/^[a-f0-9]+$/.test(s);
const badLogin=()=>new AccountError('用户名或密码不正确。',401);
const clientProfile=user=>({name:user.name,...(user.clientRole==='owner'?{unlimited:true}:{})});
const busy=()=>new AccountError('账号服务繁忙，请稍后再试。',429);
const unavailable=()=>new AccountError('账号存储暂不可用，请稍后再试。',503);
class AccountError extends Error{
  constructor(message,status=400){super(message);this.status=status;}
}

const validName=name=>/^[a-zA-Z0-9_\-\p{Script=Han}]{2,24}$/u.test(name)&&!/^sk-[a-z0-9_-]{12,}$/i.test(name);
function credentials(body){
  const name=typeof body?.name==='string'?body.name.normalize('NFKC').trim():'';
  if(!validName(name)){
    throw new AccountError('用户名需为 2–24 个汉字、英文字母、数字、下划线或短横线。');
  }
  const password=body.password;
  if(typeof password!=='string'||!password.trim()||password.length>256||
     [...password].length<10||[...password].length>128||/[\uD800-\uDFFF]/u.test(password)){
    throw new AccountError('密码需为 10–128 个字符，不能全为空格。');
  }
  return {name,password,id:digest(name.toLowerCase())};
}

// The admin index never retains whole accounts, reports or request data. Old
// accounts start at zero rather than inferring usage from optional history.
function activityEntry(user){
  const usage=user.activity;
  return {
    name:validName(user.name)?user.name:'（旧账号）',
    createdAt:nonnegative(user.createdAt),lastLoginAt:nonnegative(user.lastLoginAt),
    lastReviewAt:nonnegative(user.lastReviewAt),historyCount:user.history.length,
    day:nonnegative(usage?.day),today:counters(usage?.today),lifetime:counters(usage?.lifetime),
    ...(user.noticeAddress?{notices:true}:{})
  };
}
const lastActive=row=>Math.max(row.createdAt,row.lastLoginAt,row.lastReviewAt);

// Explicit allowlist. Never serialize the report, model response, query or uploaded filenames.
function summary(result){
  const source=['selection','doi','demo'].includes(result.source)?result.source:'local';
  let title=source==='demo'?'模拟样本复核':'本地材料复核';
  if(source==='selection'||source==='doi'||result.paperCode){
    const s=result.items?.[0]?.title;
    title=typeof s==='string'&&!/sk-[a-z0-9._-]{12,}/i.test(s)?
      [...s.replace(/[\p{Cc}\p{Cf}\s]+/gu,' ').trim()].slice(0,160).join(''):'';
    if(!title)title='公开论文复核';
  }
  const row={id:randomBytes(12).toString('hex'),when:new Date().toISOString(),title,source,aiEnabled:result.aiEnabled===true};
  for(const k of ['papers','hits','priority','values','pairs']){
    row[k]=Number.isSafeInteger(result[k])&&result[k]>=0?result[k]:0;
  }
  return row;
}

// Host-only cookies. Shorten the window on explicit HTTP deployments.
const lifetime=req=>req.paperSecure===true?WEEK:3600;
const cookieName=req=>req.paperSecure===true?'__Host-pl_sid':'pl_sid';
function setCookie(req,res,value){
  res.setHeader('Set-Cookie',cookieName(req)+'='+value+'; Path=/; HttpOnly; SameSite=Lax; Max-Age='+
    (value?lifetime(req):0)+(req.paperSecure===true?'; Secure':''));
}
function sessionKey(req){
  const prefix=cookieName(req)+'=';
  const matches=(req.headers?.cookie||'').split(';').map(s=>s.trim()).filter(s=>s.startsWith(prefix));
  if(matches.length!==1)return null;
  const match=/^([a-f0-9]{64})\.([a-f0-9]{64})$/.exec(matches[0].slice(prefix.length));
  return match?{id:match[1],hash:digest(match[2])}:null;
}

function createAccounts(env=process.env){
  const root=env.PL_ACCOUNT_DIR;
  if(root&&!path.isAbsolute(root))throw new AccountError('PL_ACCOUNT_DIR 必须为绝对路径。',503);
  const dir=root&&path.join(root,'accounts-v1');
  const addresses=root&&path.join(root,'verified-v1');
  const file=id=>path.join(dir,id+'.json');
  let ready,hashes=0,pending=0,tail=Promise.resolve();
  let activityIndex,indexReady;
  const dummy=randomBytes(16);
  async function init(){
    await fs.mkdir(root,{recursive:true,mode:0o700});
    if(!(await fs.lstat(root)).isDirectory())throw unavailable();
    await fs.mkdir(dir,{recursive:true,mode:0o700});
    const stat=await fs.lstat(dir);
    if(!stat.isDirectory())throw unavailable();
    if(process.platform!=='win32'&&(stat.mode&0o077))await fs.chmod(dir,0o700);
  }
  async function guard(fn){
    if(!root)throw new AccountError('本站未开启账号服务。',503);
    try{
      ready??=init().catch(err=>{ready=null;throw err;});
      await ready;
      return await fn();
    }catch(e){throw e instanceof AccountError?e:unavailable();}
  }
  async function change(fn){
    if(pending>=64)throw busy();
    pending++;
    const next=tail.then(fn);
    tail=next.catch(()=>{});
    try{return await next;}finally{pending--;}
  }
  async function load(id){
    let fh;
    try{fh=await fs.open(file(id),constants.O_RDONLY|(constants.O_NOFOLLOW||0));}
    catch(e){if(e.code==='ENOENT')return null;throw e;}
    try{
      const st=await fh.stat();
      if(!st.isFile()||st.nlink!==1||st.size>MAX_BYTES)throw unavailable();
      const user=JSON.parse(await fh.readFile('utf8'));
      if(user.version!==1||typeof user.name!=='string'||digest(user.name.toLowerCase())!==id||
         (user.mailId!==undefined&&!hex(user.mailId,64))||
         !hex(user.salt,32)||!hex(user.hash,64)||!Array.isArray(user.sessions)||user.sessions.length>MAX_SESSIONS||
         !user.sessions.every(s=>hex(s.hash,64)&&Number.isSafeInteger(s.expires))||
         !Array.isArray(user.history)||user.history.length>10)throw unavailable();
      return user;
    }finally{await fh.close();}
  }
  async function writeAtomic(dest,data,exclusive=false){
    if(Buffer.byteLength(data)>MAX_BYTES)throw unavailable();
    const tmp=path.join(path.dirname(dest),randomBytes(16).toString('hex')+'.tmp');
    const fh=await fs.open(tmp,'wx',0o600);
    try{
      try{await fh.writeFile(data);await fh.sync();}finally{await fh.close();}
      if(exclusive){
        // Publish a complete record without overwriting a concurrent signup.
        try{await fs.link(tmp,dest);}
        catch(e){if(e.code==='EEXIST')throw new AccountError('该用户名已被使用。',409);throw e;}
        await fs.unlink(tmp);
      }else await fs.rename(tmp,dest);
    }catch(e){await fs.unlink(tmp).catch(()=>{});throw e;}
  }
  async function save(id,user,exclusive=false){
    await writeAtomic(file(id),JSON.stringify(user),exclusive);
    activityIndex?.set(id,activityEntry(user));
  }
  async function indexAccounts(){
    const index=activityIndex=new Map();
    const files=(await fs.readdir(dir)).filter(n=>/^[a-f0-9]{64}\.json$/.test(n));
    // Bound open files on small servers. Saves during the scan take precedence.
    for(let i=0;i<files.length;i+=6){
      await Promise.all(files.slice(i,i+6).map(async filename=>{
        const id=filename.slice(0,-5);
        const user=await load(id);
        if(user&&!index.has(id))index.set(id,activityEntry(user));
      }));
    }
    return index;
  }
  async function activity({query='',page=1}={}){
    const q=typeof query==='string'?query.normalize('NFKC').trim().toLowerCase():'';
    indexReady??=indexAccounts().catch(err=>{activityIndex=indexReady=null;throw err;});
    const index=await indexReady;
    const matches=Array.from(index.values()).filter(r=>r.name.toLowerCase().includes(q));
    matches.sort((a,b)=>lastActive(b)-lastActive(a)||names.compare(a.name,b.name));
    const total=matches.length,pageSize=ACTIVITY_PAGE;
    const requested=Number(page);
    page=Math.min(nonnegative(requested)||1,Math.ceil(total/pageSize)||1);
    const day=beijingDay(Date.now());
    const items=matches.slice((page-1)*pageSize,page*pageSize).map(r=>({
      name:r.name,createdAt:r.createdAt,lastLoginAt:r.lastLoginAt,lastReviewAt:r.lastReviewAt,
      historyCount:r.historyCount,today:counters(r.day===day?r.today:null),lifetime:counters(r.lifetime),
      ...(r.notices?{notices:true}:{})
    }));
    return {total,page,pageSize,items};
  }
  // Called inside change(). Publish the private lookup first. A crash before the
  // account write leaves a reservation that can be reclaimed on the next try.
  async function claimEmail(mailId,id){
    await fs.mkdir(addresses,{recursive:true,mode:0o700});
    if(!(await fs.lstat(addresses)).isDirectory())throw unavailable();
    const entry=path.join(addresses,mailId);
    let owner;
    try{owner=await fs.readFile(entry,'utf8');}
    catch(e){if(e.code!=='ENOENT')throw e;}
    if(owner!==undefined){
      if(!hex(owner,64))throw unavailable();
      if((await load(owner))?.mailId===mailId)throw new AccountError('该邮箱已注册，请直接登录。',409);
    }
    await writeAtomic(entry,id);
  }
  async function authenticate(req,res,body,register,mailId,noticeAddress){
    // Only the server-side verifier supplies mailId. Never use a field from body.
    if(register&&!hex(mailId,64))throw new AccountError('请先完成邮箱验证。');
    const {name,id,password}=credentials(body);
    if(hashes>=2)throw busy();
    hashes++;
    let salt,hash;
    try{
      const user=register?null:await load(id);
      salt=register?randomBytes(16):user?Buffer.from(user.salt,'hex'):dummy;
      const candidate=await derive(password,salt,32,KDF);
      if(!register&&(!user||!timingSafeEqual(candidate,Buffer.from(user.hash,'hex'))))throw badLogin();
      hash=candidate.toString('hex');
    }finally{hashes--;}
    return change(async()=>{
      let user=await load(id);
      if(register){
        if(user)throw new AccountError('该用户名已被使用。',409);
        if((await fs.readdir(dir)).filter(n=>n.endsWith('.json')).length>=MAX_USERS){
          throw new AccountError('当前账号容量已满。',503);
        }
        await claimEmail(mailId,id);
        user={version:1,name,mailId,salt:salt.toString('hex'),hash,history:[],sessions:[]};
        if(noticeAddress)user.noticeAddress=noticeAddress;
      }else if(!user||user.hash!==hash)throw badLogin();
      const old=sessionKey(req),secret=randomBytes(32).toString('hex'),now=Date.now();
      if(register)user.createdAt=now;
      user.lastLoginAt=now;
      user.sessions=user.sessions.filter(s=>s.expires>now&&s.hash!==old?.hash).slice(1-MAX_SESSIONS);
      user.sessions.push({hash:digest(secret),expires:now+lifetime(req)*1000});
      await save(id,user,register);
      setCookie(req,res,id+'.'+secret);
      return clientProfile(user);
    });
  }
  async function session(req){
    const key=sessionKey(req);
    if(!key)return null;
    const user=await load(key.id);
    if(!user?.sessions.some(s=>s.expires>Date.now()&&s.hash===key.hash))return null;
    return {...key,user};
  }
  async function required(req){
    const s=await session(req);
    if(!s)throw new AccountError('请先登录。',401);
    return s;
  }
  return {
    enabled:!!root,
    // Available to the private server-side provisioning command only. No
    // registration field, display name or HTTP route controls clientRole.
    provisionOwner:body=>guard(()=>change(async()=>{
      const {name,id,password}=credentials(body);
      if(await load(id))throw new AccountError('该用户名已被使用。',409);
      const salt=randomBytes(16),hash=await derive(password,salt,32,KDF);
      const user={version:1,name,clientRole:'owner',salt:salt.toString('hex'),
        hash:hash.toString('hex'),history:[],sessions:[],createdAt:Date.now()};
      await save(id,user,true);
      return clientProfile(user);
    })),
    activity:options=>guard(()=>activity(options)),
    async note(req,{kind,count,web=false}={}){
      if(!root||!sessionKey(req))return null;
      if(!['shared','personal','rules'].includes(kind)||!Number.isSafeInteger(count)||count<=0||
         typeof web!=='boolean'||(web&&kind==='rules'))throw new AccountError('复核用量格式错误。');
      return guard(()=>change(async()=>{
        const s=await session(req);
        if(!s)return null;
        const now=Date.now(),day=beijingDay(now),usage=s.user.activity;
        const today=counters(usage?.day===day?usage.today:null),lifetime=counters(usage?.lifetime);
        for(const values of [today,lifetime]){
          values[kind]+=count;
          if(web)values.web++;
          if(!Number.isSafeInteger(values[kind])||!Number.isSafeInteger(values.web))throw unavailable();
        }
        s.user.activity={day,today,lifetime};
        s.user.lastReviewAt=now;
        await save(s.id,s.user);
        return true;
      }));
    },
    async current(req,includeGuide=false){
      if(!root||!sessionKey(req))return null;
      return guard(async()=>{
        const s=await session(req);
        if(!s)return null;
        return {...clientProfile(s.user),...(includeGuide?{guideDone:s.user.guideDone===true,
          notices:!!s.user.noticeAddress,canSubscribe:!!s.user.mailId}:{})};
      });
    },
    completeGuide:req=>guard(()=>change(async()=>{
      const {id,user}=await required(req);
      if(user.guideDone!==true){user.guideDone=true;await save(id,user);}
    })),
    register:(req,res,body,mailId,noticeAddress)=>guard(()=>authenticate(req,res,body,true,mailId,noticeAddress)),
    registeredMailbox:req=>guard(async()=>{
      const mail=(await required(req)).user.mailId;
      if(!mail)throw new AccountError('此账号没有已验证的注册邮箱。');
      return mail;
    }),
    changeSubscription:(req,mailId,encrypted)=>guard(()=>change(async()=>{
      const {id,user}=await required(req);
      if(encrypted){
        if(!user.mailId||user.mailId!==mailId)throw new AccountError('请使用此账号注册时的邮箱。');
        user.noticeAddress=encrypted;
      }else delete user.noticeAddress;
      await save(id,user);
      return {notices:!!user.noticeAddress};
    })),
    noticeTargets:names=>guard(async()=>{
      indexReady??=indexAccounts().catch(err=>{activityIndex=indexReady=null;throw err;});
      const index=await indexReady;
      const ids=names?new Set(names.map(name=>digest(name.toLowerCase()))):new Set(index.keys());
      const targets=[...ids].filter(id=>index.get(id)?.notices===true);
      return {targets,skipped:ids.size-targets.length};
    }),
    noticeMailbox:id=>guard(async()=>{
      if(!hex(id,64))throw unavailable();
      const user=await load(id);
      return user?.mailId&&user?.noticeAddress?{mailId:user.mailId,encrypted:user.noticeAddress}:null;
    }),
    login:(req,res,body)=>guard(()=>authenticate(req,res,body,false)),
    async logout(req,res){
      if(root&&sessionKey(req))await guard(()=>change(async()=>{
        const s=await session(req);
        if(!s)return;
        s.user.sessions=s.user.sessions.filter(v=>v.hash!==s.hash);
        await save(s.id,s.user);
      }));
      setCookie(req,res,'');
    },
    history:req=>guard(async()=>(await required(req)).user.history),
    clear:req=>guard(()=>change(async()=>{
      const {id,user}=await required(req);
      user.history=[];
      await save(id,user);
    })),
    async record(req,result){
      if(!root||!sessionKey(req)||!Number.isSafeInteger(result?.papers)||result.papers<=0)return null;
      return guard(()=>change(async()=>{
        const s=await session(req);
        if(!s)return null;
        const entry=summary(result);
        s.user.history=[entry,...s.user.history.slice(0,9)];
        await save(s.id,s.user);
        return entry;
      }));
    }
  };
}
module.exports={createAccounts,AccountError};
