'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path'),os=require('node:os'),fs=require('node:fs/promises');
const {createApp}=require('../server');
const http=require('node:http');
test('注册登录、同源限制、历史上限、换账号相同 IP 只用一份额度',async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pl-account-'));
  const env={PL_ACCOUNT_DIR:dir,PL_QUOTA_DIR:dir,QINIU_API_KEY:'sk-'+'synthetic'.repeat(4)};
  let paid=0,time=1797100000;
  const messages=[];
  const server=createApp({env,clock:()=>time,mailer:async(email,code)=>messages.push({email,code}),
    transport:async(url,o)=>{
      assert.equal(url,require('../lib/model').ENDPOINT);paid++;
      const rows=JSON.parse(JSON.parse(o.body).messages[1].content).papers;
      return new Response(JSON.stringify({model:require('../lib/model').MODEL,choices:[{message:{content:JSON.stringify({summary:'模拟',papers:rows.map(r=>({id:r.id,scope:'检查',alternative:'其他解释',question:'核对原文'}))})}}]}));
    }});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  t.after(async()=>{server.closeAllConnections();server.close();await fs.rm(dir,{recursive:true,force:true});});
  let cookie;
  async function call(route,body){
    const headers={Host:'localhost',Origin:'http://localhost'};
    if(cookie)headers.Cookie=cookie;
    if(body)headers['Content-Type']='application/json';
    return new Promise((resolve,reject)=>{
      const req=http.request({host:'127.0.0.1',port:server.address().port,path:'/api/'+route,method:body?'POST':'GET',headers},async res=>{
        const c=res.headers['set-cookie']?.[0];if(c){cookie=c.split(';')[0];assert.ok(c.includes('HttpOnly'));}
        res.setEncoding('utf8');let buf='';for await(const b of res)buf+=b;
        assert.ok(!buf.includes(env.QINIU_API_KEY));
        const data=JSON.parse(buf.trim().split('\n').at(-1));resolve({status:res.statusCode,...data});
      });
      req.on('error',reject);req.end(body?JSON.stringify(body):undefined);
    });
  }
  async function sign(route,name){
    const fields={name,password:'temporary test pass'};
    if(route==='register'){
      fields.email='demo'+messages.length+'@example.com';
      const sent=await call('register/code',{email:fields.email});
      assert.deepEqual(sent.data,{expiresIn:300,retryAfter:60});
      assert.equal(messages.at(-1).email,fields.email);
      fields.code=messages.at(-1).code;
    }
    const result=await call(route,fields);
    assert.equal(result.status,200,result.error);assert.equal(result.data.name,name);
  }
  assert.equal((await call('me')).data.enabled,true);
  assert.equal((await call('me')).data.registrationEnabled,true);
  assert.equal((await call('register',{name:'小张',password:'bad'})).status,400);
  assert.equal((await call('register',{name:'小张',password:'valid but missing email'})).status,400);
  await sign('register','小张');
  const {preview:material,confirm}=require('./single-pdf.test');
  await call('plaza');
  async function review(){
    const preview=await call('analyze',material);
    assert.equal(preview.type,'full-preview');
    return call('analyze',{...confirm,previewId:preview.previewId,saveHistory:true});
  }
  for(let i=0;i<10;i++){
    const r=await review();assert.equal(r.result.debited,1);assert.equal(r.result.historySaved,true);time+=301;
  }
  assert.equal((await call('history')).data.length,10);
  await call('logout',{});assert.equal((await call('history')).status,401);
  time+=60;await sign('register','小李');time+=300;
  assert.equal((await call('history')).data.length,0);
  assert.equal((await review()).status,429);
  assert.equal(paid,10);
  await call('logout',{});await sign('login','小张');
  assert.equal((await call('history')).data.length,10);
  await call('history/clear',{});assert.equal((await call('history')).data.length,0);
});
