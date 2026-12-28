'use strict';
// Only the operator can select the sender. No external SMTP options from the web API.
const SMTP='smtp.qq.com';
function connect(env,makeTransport){
  const user=String(env.PL_QQ_MAIL_USER||'').trim().toLowerCase();
  const pass=String(env.PL_QQ_MAIL_AUTH||'').trim();
  if(!/^[a-z0-9_][a-z0-9_.-]{0,63}@(qq|foxmail)\.com$/.test(user)||
    user.includes('..')||user.includes('.@')||!/^[a-zA-Z0-9]{12,64}$/.test(pass))return null;
  const transport=(makeTransport||require('nodemailer').createTransport)({
    host:SMTP,port:465,secure:true,tls:{servername:SMTP,minVersion:'TLSv1.2',rejectUnauthorized:true},
    auth:{user,pass},connectionTimeout:6000,greetingTimeout:5000,socketTimeout:9000,
    dnsTimeout:5000,disableFileAccess:true,disableUrlAccess:true,debug:false,logger:false
  });
  return {user,transport};
}
function createMailer(env,makeTransport){
  const connection=connect(env,makeTransport);
  if(!connection)return null;
  const {user,transport}=connection;
  return async(email,code,signal,subscription=false)=>{
    if(typeof code!=='string'||!/^\d{6}$/.test(code)||typeof email!=='string'||
      !/^[a-z0-9_+.-]{1,64}@[a-z0-9.-]+\.[a-z]{2,63}$/i.test(email))throw Error('无效的验证码或邮箱。');
    const deadline=AbortSignal.timeout(15000);
    const stop=signal?AbortSignal.any([signal,deadline]):deadline;
    stop.throwIfAborted();
    try{
      const info=await transport.sendMail({
        from:{name:'PaperLens',address:user},to:{address:email},envelope:{from:user,to:[email]},
        subject:subscription?'PaperLens 邮件通知订阅验证码':'PaperLens 注册验证码',
        text:(subscription?'你正在订阅 PaperLens 站长邮件通知。':'你正在注册 PaperLens 账号。')+'\r\n\r\n验证码为 '+code+'，5 分钟内有效。\r\n请勿将验证码发给任何人。如果并非你本人操作，请忽略这封邮件。',
        html:'<div style="max-width:480px;margin:auto;padding:28px 20px;font:16px/1.65 sans-serif;color:#171717">'+
          '<div style="font-size:22px;font-weight:bold">PaperLens</div><hr style="margin:18px 0;border:0;border-top:1px solid #ddd">'+
          (subscription?'<p>你正在订阅 PaperLens 站长邮件通知，请在账号菜单输入以下验证码。</p>':'<p>你正在注册 PaperLens 账号，请在注册页输入以下验证码。</p>')+
          '<div style="font:700 32px monospace;letter-spacing:6px;padding:16px 20px;border-radius:10px;background:#f4f4f4">'+code+'</div>'+
          '<p>5 分钟内有效，请勿将验证码发给任何人。</p><p style="font-size:14px;color:#666">如果并非你本人操作，请忽略这封邮件。</p></div>',
        signal:stop
      });
      if(!info?.accepted?.length)throw Error('rejected');
    }catch{throw Error('验证邮件发送失败。');}
  };
}
function createNoticeSender(env,makeTransport){
  const connection=connect(env,makeTransport);
  if(!connection)return null;
  const {user,transport}=connection;
  return async(address,subject,text)=>{
    const info=await transport.sendMail({
      from:{name:'PaperLens',address:user},to:{address},envelope:{from:user,to:[address]},
      subject:'[PaperLens] '+subject,
      text:text+'\r\n\r\n——\r\n你已订阅 PaperLens 站长邮件通知。可登录主站，在账号菜单的「邮件通知」中取消订阅。',
      disableFileAccess:true,disableUrlAccess:true
    });
    if(!info?.accepted?.length)throw Error('投递未被邮件服务器接受。');
  };
}
module.exports={createMailer,createNoticeSender};
// Invoked only by the local Windows settings dialog. Authenticates without sending mail.
if(require.main===module){
  (async()=>{
    const connected=connect(process.env);
    if(!connected)return 2;
    try{return (await connected.transport.verify())?0:3;}
    catch(e){return e.code==='EAUTH'?4:3;}
    finally{connected.transport.close();}
  })().then(n=>process.exit(n),()=>process.exit(3));
}
