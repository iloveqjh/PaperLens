'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const {createHmac,randomBytes,randomInt,timingSafeEqual,createCipheriv,createDecipheriv}=require('node:crypto');
const {AccountError}=require('./accounts');

const TTL=300,COOLDOWN=60,ATTEMPTS=5,DAY=86400;
const MAX_SITE=100,MAX_IP=20,MAX_ADDRESS=5;
const unavailable=()=>new AccountError('邮箱验证暂不可用，请稍后重试。',503);
const invalid=()=>new AccountError('验证码不正确或已失效，请检查验证码或重新获取。');
const limited=(message,retryAfter)=>Object.assign(new AccountError(message,429),{retryAfter});
const hex=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);

function normalizeEmail(input){
  const email=typeof input==='string'?input.trim().toLowerCase():'';
  const [local,domain]=email.split('@');
  if(!/^[a-z0-9_+.-]{1,64}@[a-z0-9.-]+$/.test(email)||email.length>254||
     local.startsWith('.')||local.endsWith('.')||email.includes('..')||
     !/\.[a-z]{2,63}$/.test(domain)||
     !domain.split('.').every(label=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))){
    throw new AccountError('请填写有效的邮箱地址。');
  }
  return email;
}

// One owner process, like accounts.js. Persist only keyed address digests and
// short-lived delivery counters. The six-digit challenges never go to disk.
function createEmailVerification({root,mailer,clock=()=>Math.floor(Date.now()/1000)}){
  const enabled=!!root&&typeof mailer==='function';
  const usage=root&&path.join(root,'mail-usage-v1.json');
  const challenges=new Map(),pending=new Set(),sessionKey=randomBytes(32);
  let key,ready,events=[],tail=Promise.resolve();
  const id=(type,value)=>createHmac('sha256',key).update(type+':'+value).digest('hex');
  const signature=(mailId,code)=>createHmac('sha256',sessionKey).update(mailId+':'+code).digest();
  function requireEnabled(){
    if(!enabled)throw new AccountError('本站暂未配置验证邮件，请稍后注册。已有账号可直接登录。',503);
  }
  async function readState(){
    await fs.mkdir(root,{recursive:true,mode:0o700});
    if(!(await fs.lstat(root)).isDirectory())throw unavailable();
    const keyFile=path.join(root,'mail-key-v1');
    try{key=await fs.readFile(keyFile);}
    catch(e){
      if(e.code!=='ENOENT')throw e;
      // Never silently rotate an existing deployment's address identity key.
      const files=await fs.readdir(root);
      if(files.includes('verified-v1')||files.includes(path.basename(usage)))throw unavailable();
      key=randomBytes(32);
      await fs.writeFile(keyFile,key,{mode:0o600,flag:'wx',flush:true});
    }
    if(key.length!==32)throw unavailable();
    let rows;
    try{rows=JSON.parse(await fs.readFile(usage,'utf8'));}
    catch(e){if(e.code==='ENOENT')return;throw e;}
    if(!Array.isArray(rows)||rows.length>2*MAX_SITE||
       !rows.every(r=>Number.isSafeInteger(r?.time)&&hex(r.ip)&&hex(r.mail)))throw unavailable();
    events=rows;
  }
  async function debit(mail,ip){
    const time=clock(),midnight=Math.floor((time+28800)/DAY)*DAY-28800;
    const today=events.filter(r=>r.time>=midnight);
    if(today.length>=MAX_SITE||today.filter(r=>r.ip===ip).length>=MAX_IP||
       today.filter(r=>r.mail===mail).length>=MAX_ADDRESS){
      throw limited('今日验证码发送次数已达上限，请明天再试。',midnight+DAY-time);
    }
    const recent=events.filter(r=>r.ip===ip||r.mail===mail);
    const wait=Math.max(0,...recent.map(r=>r.time+COOLDOWN-time));
    if(wait)throw limited('发送过于频繁，请稍后再试。',wait);
    // Keep the cooldown across midnight. Count attempts even if SMTP later fails.
    const next=events.filter(r=>r.time>=midnight||r.time+COOLDOWN>time);
    next.push({mail,ip,time});
    const tmp=usage+'.'+randomBytes(12).toString('hex')+'.tmp';
    try{
      await fs.writeFile(tmp,JSON.stringify(next),{mode:0o600,flag:'wx',flush:true});
      await fs.rename(tmp,usage);
    }catch(e){await fs.unlink(tmp).catch(()=>{});throw e;}
    events=next;
  }
  // Domain-separate subscription encryption from address lookup. Only opt-in
  // addresses are reversible. Never store a code or a raw address on disk.
  const encryptionKey=()=>createHmac('sha256',key).update('paperlens-notices-v1').digest();
  function seal(address,mailId){
    const normalized=normalizeEmail(address);
    if(id('email',normalized)!==mailId)throw invalid();
    const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',encryptionKey(),iv);
    cipher.setAAD(Buffer.from(mailId));
    const message=Buffer.concat([cipher.update(normalized,'utf8'),cipher.final()]);
    return Buffer.concat([iv,cipher.getAuthTag(),message]).toString('base64');
  }
  async function unseal({mailId,encrypted}){
    requireEnabled();
    ready??=readState().catch(()=>{ready=null;throw unavailable();});
    await ready;
    const data=Buffer.from(encrypted,'base64');
    if(data.length<31||data.length>282)throw invalid();
    const cipher=createDecipheriv('aes-256-gcm',encryptionKey(),data.subarray(0,12));
    cipher.setAuthTag(data.subarray(12,28));cipher.setAAD(Buffer.from(mailId));
    const address=normalizeEmail(Buffer.concat([cipher.update(data.subarray(28)),cipher.final()]).toString('utf8'));
    if(id('email',address)!==mailId)throw invalid();
    return address;
  }
  async function send(address,ip,signal,subscriptionId=null){
    requireEnabled();
    const email=normalizeEmail(address);
    if(!ip||ip==='unknown')throw unavailable();
    ready??=readState().catch(()=>{ready=null;throw unavailable();});
    await ready;
    const mail=id('email',email),source=id('ip',ip);
    if(subscriptionId!==null&&subscriptionId!==mail)throw new AccountError('请使用此账号注册时的邮箱。');
    for(const [k,c] of challenges)if(c.expires<=clock()&&!c.busy)challenges.delete(k);
    if(pending.has(mail)||challenges.get(mail)?.busy)throw limited('正在处理该邮箱，请稍后再试。',COOLDOWN);
    if(pending.size>=2)throw limited('验证码发送繁忙，请稍后再试。',5);
    pending.add(mail);
    try{
      const reservation=tail.then(()=>debit(mail,source));
      tail=reservation.catch(()=>{});
      await reservation;
      signal?.throwIfAborted();
      const prior=challenges.get(mail);
      let code,sig;
      do{
        code=String(randomInt(1000000)).padStart(6,'0');
        sig=signature(mail,code);
      }while(prior&&timingSafeEqual(prior.sig,sig));
      try{await mailer(email,code,signal,subscriptionId!==null);}
      catch{throw new AccountError('验证邮件未能送达，请稍后再试。',503);}
      signal?.throwIfAborted();
      challenges.set(mail,{sig,expires:clock()+TTL,attempts:0,busy:false,subscription:subscriptionId!==null});
      return {expiresIn:TTL,retryAfter:COOLDOWN};
    }catch(e){throw e instanceof AccountError?e:unavailable();}
    finally{pending.delete(mail);}
  }
  async function verify(address,code,register,subscription=false){
    requireEnabled();
    const email=normalizeEmail(address);
    if(!key)throw invalid();
    const mail=id('email',email),c=challenges.get(mail);
    if(!c||pending.has(mail)||c.busy||c.expires<=clock()||c.subscription!==subscription)throw invalid();
    if(typeof code!=='string'||!/^\d{6}$/.test(code)||!timingSafeEqual(c.sig,signature(mail,code))){
      if(++c.attempts>=ATTEMPTS)challenges.delete(mail);
      throw invalid();
    }
    // Reserve before any async account work, consume only on a successful write.
    c.busy=true;
    try{
      const result=await register(mail);
      challenges.delete(mail);
      return result;
    }finally{c.busy=false;}
  }
  return {enabled,send,verify,seal,unseal};
}
module.exports={createEmailVerification};
