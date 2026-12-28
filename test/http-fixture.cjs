'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs/promises');
const os=require('node:os');
const {createApp}=require('../server');
const {MODEL}=require('../lib/model');
const shared='sk-'+'sharedtest'.repeat(3);
const personal='sk-'+'usertest'.repeat(4);
const custom={mode:'personal',key:personal,apiBase:'https://model.example.org/v1',model:'vendor/lite',protocol:'chat'};
const reply=v=>new Response(JSON.stringify(v),{headers:{'Content-Type':'application/json'}});
const studies=n=>Array.from({length:n},(_,i)=>({path:'local/set'+i+'/my-private-name.txt',
  data:Buffer.from('Introduction\nSample '+i+'\nResults\nChecked '+(i+3)+' of 8 cases.\nReferences\nThe end '+i).toString('base64')}));
const doc=(text='1| Intro\n2| Mean value 20\n3| References')=>({text,format:'TXT',pageCount:1,reason:''});
async function service(t,extra={}){
  const folder=await fs.mkdtemp(path.join(os.tmpdir(),'plweb-'));
  const env={QINIU_API_KEY:shared,PL_QUOTA_DIR:folder,PL_ACCOUNT_DIR:folder,...extra.env};
  if(extra.noticeSender)env.PL_ADMIN_DIR=folder;
  const calls=[];
  let time=1797100000;
  const transport=async(uri,opts)=>{
    calls.push({uri,opts});
    if(extra.handle)return extra.handle(uri,opts);
    const payload=JSON.parse(opts.body);
    const ids=JSON.parse(payload.messages[1].content).papers.map(x=>x.id);
    const rows=ids.map(id=>({id,scope:'样本',alternative:'单位可能不同',question:'请回看原表列名'}));
    return reply({model:MODEL,choices:[{message:{content:JSON.stringify({summary:'先读原文',papers:rows})}}]});
  };
  let code,cookie;
  const mailer=async(email,otp)=>{code=otp;};
  const app=createApp({env,transport,personalRequest:transport,clock:()=>time,engine:extra.engine,mailer,noticeSender:extra.noticeSender,
    enableShelf:extra.enableShelf===true,discovery:extra.discovery});
  await new Promise(r=>app.listen(0,'127.0.0.1',r));
  t.after(async()=>{app.closeAllConnections();await new Promise(r=>app.close(r));await fs.rm(folder,{recursive:true,force:true});});
  const base='http://127.0.0.1:'+app.address().port;
  await (await fetch(base+'/api/plaza')).json();
  async function post(url,body,session=cookie){
    const headers={'Content-Type':'application/json',Origin:base};
    if(session)headers.Cookie=session;
    const response=await fetch(base+'/api/'+url,{method:'POST',headers,body:JSON.stringify(body)});
    if(response.headers.get('content-type').includes('presentationml'))return Buffer.from(await response.arrayBuffer());
    const text=await response.text();assert.ok(!text.includes(shared)&&!text.includes(personal));
    const lines=text.trim().split('\n').map(row=>JSON.parse(row));
    const end=lines.at(-1);
    const progress=lines.filter(m=>m.type==='progress').map(x=>x.percent);
    assert.deepEqual(progress,[...progress].sort((a,b)=>a-b));
    if(end.type==='result')assert.equal(progress.at(-1),100);
    return {status:response.status,headers:response.headers,...end};
  }
  if(env.PL_ACCOUNT_DIR){
    const email='student@example.org';
    assert.equal((await post('register/code',{email})).status,200);
    const signed=await post('register',{name:'测试学生',password:'Test only 123',email,code});
    assert.equal(signed.status,200);
    cookie=signed.headers.get('set-cookie').split(';')[0];
  }
  async function review(url,body){
    const {binding}=require('./single-pdf.test');
    const {files,refs,text,source='local',...options}=body;
    const preview=await post(url,{...binding,files,refs,text,source,mode:'rules',fullText:'preview',allowExcerpts:true});
    if(preview.type!=='full-preview')return preview;
    return post(url,{...binding,...options,previewId:preview.previewId,fullText:'confirm',allowExcerpts:true});
  }
  return {post,review,base,calls,advance:n=>time+=n,cookie,folder,app,env,lastCode:()=>code};
}
module.exports={shared,personal,custom,reply,studies,doc,service};
