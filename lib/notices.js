'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const delay=require('node:timers/promises').setTimeout;
const LIMIT=100;
class NoticeError extends Error{
  constructor(message,status=400){super(message);this.status=status;}
}
function validate(body){
  const {subject,text,names,audience}=body;
  if(typeof subject!=='string'||!subject.trim()||[...subject].length>70||/[\p{Cc}\u2028\u2029]/u.test(subject)||
    typeof text!=='string'||!text.trim()||[...text].length>2000||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(text))
    throw new NoticeError('请填写单行标题（最多 70 字）和正文（最多 2000 字）。');
  if(!Array.isArray(names)||!['all','selected'].includes(audience)||
    (audience==='all'?names.length!==0:!names.length||names.length>50)||
    names.some(n=>typeof n!=='string'||!/^[a-z0-9_\-\p{Script=Han}]{2,24}$/iu.test(n)))
    throw new NoticeError('请选择全部订阅用户，或填写 1–50 个有效用户名。');
  return {subject:subject.trim(),text:text.trim(),names:audience==='all'?null:names};
}
// This site's single admin listener owns one queue. A preview is a single-use
// capability tied to an authenticated admin session. Recheck opt-in per letter.
function createNotices({dir,accounts,email,sender,stopped,clock=()=>Math.floor(Date.now()/1000),pause=delay}){
  const file=dir&&path.join(dir,'notices-daily.json');
  const drafts=new Map();
  let current=null,stopping=false;
  const day=()=>Math.floor((clock()+28800)/86400);
  const status=()=>current&&{...current};
  async function allowance(){
    let row;
    try{row=JSON.parse(await fs.readFile(file,'utf8'));}
    catch(err){if(err.code==='ENOENT')return LIMIT;throw err;}
    if(!Number.isInteger(row.day)||!Number.isInteger(row.count)||row.count<0||row.count>LIMIT||row.day>day())
      throw new NoticeError('通知额度记录异常，发送已暂停。',503);
    return row.day===day()?LIMIT-row.count:LIMIT;
  }
  async function reserve(n,today){
    const remaining=await allowance();
    if(n>remaining||today!==day())throw new NoticeError('今日通知余量不足或日期已变，请重新预览。',409);
    const tmp=file+'.'+randomUUID()+'.tmp';
    try{
      await fs.writeFile(tmp,JSON.stringify({day:today,count:LIMIT-remaining+n}),{mode:0o600,flag:'wx',flush:true});
      await fs.rename(tmp,file);
    }catch(e){await fs.unlink(tmp).catch(()=>{});throw e;}
  }
  async function dispatch(draft,job,today){
    try{
      for(const id of draft.targets){
        if(stopping||stopped()||today!==day())break;
        try{
          const box=await accounts.noticeMailbox(id);
          if(!box){job.skipped++;continue;}
          const address=await email.unseal(box);
          if(stopping||stopped()||today!==day())break;
          await sender(address,draft.subject,draft.text);
          job.sent++;
        }catch{job.failed++;}
        if(job.sent+job.failed+job.skipped<job.total)await pause(1000);
      }
    }finally{
      job.skipped=job.total-job.sent-job.failed;
      job.active=false;
    }
  }
  function expire(session){drafts.delete(session);}
  function cancel(){stopping=true;drafts.clear();}
  async function action(route,session,body,check){
    if(route==='status')return status();
    if(!file||!sender||!email.enabled)throw new NoticeError('请先在服务器配置发信邮箱。',503);
    if(stopped())throw new NoticeError('主站已停止，暂不能发送邮件。',409);
    if(current?.active)throw new NoticeError('已有通知正在发送，请稍后再试。',409);
    if(route==='preview'){
      expire(session);
      const {subject,text,names}=validate(body);
      const {targets,skipped}=await accounts.noticeTargets(names);
      const remaining=await allowance(),previewId=targets.length&&targets.length<=remaining?randomUUID():'';
      check();
      if(previewId){
        const draft={previewId,targets,subject,text,expires:clock()+120};
        drafts.set(session,draft);
        setTimeout(()=>{if(drafts.get(session)===draft)expire(session);},120000).unref();
      }
      return {previewId,recipients:targets.length,skipped,subject,text,remaining,expiresIn:120};
    }
    const draft=drafts.get(session);
    if(route!=='send'||!draft||draft.previewId!==body.previewId||draft.expires<=clock())
      throw new NoticeError('预览不可用或已过期，请重新预览并确认。',409);
    check();
    expire(session);
    const today=day();
    const job=current={id:randomUUID(),total:draft.targets.length,sent:0,failed:0,skipped:0,active:true};
    stopping=false;
    try{await reserve(job.total,today);}
    catch(err){current=null;throw err;}
    // The reservation precedes submission. A restart cannot silently resend.
    dispatch(draft,job,today).catch(()=>{job.active=false;});
    return status();
  }
  return {action,cancel,expire};
}
module.exports={createNotices,NoticeError};
