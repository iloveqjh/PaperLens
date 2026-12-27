'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createMailer}=require('../lib/mail');
const synthetic={PL_QQ_MAIL_USER:'example@qq.com',PL_QQ_MAIL_AUTH:'placeholderonlyxx'};
test('mail requires configuration, always uses the QQ TLS endpoint and keeps credentials out of messages',async()=>{
  assert.equal(createMailer({}),null);
  assert.equal(createMailer({...synthetic,PL_QQ_MAIL_USER:'student@example.org'}),null);
  const send=createMailer(synthetic,options=>{
    assert.equal(options.host,'smtp.qq.com');
    assert.ok(options.secure&&options.tls.rejectUnauthorized);
    assert.equal(options.port,465);
    assert.ok(options.disableUrlAccess&&options.disableFileAccess);
    assert.equal(options.auth.pass,synthetic.PL_QQ_MAIL_AUTH);
    return {sendMail:async value=>{
      assert.deepEqual(value.envelope.to,['to@example.org']);
      assert.ok(!JSON.stringify(value).includes(synthetic.PL_QQ_MAIL_AUTH));
      assert.match(value.text,/012340/);assert.match(value.html,/012340/);
      return {accepted:value.envelope.to};
    }};
  });
  await send('to@example.org','012340');
  await assert.rejects(send('to@example.org\r\ncc:x@example.org','012340'));
  await assert.rejects(send('to@example.org','12345'));
});
test('Nodemailer real MIME rendering uses only one recipient and supports cancellation',async()=>{
  const nodemailer=require('nodemailer');
  const actual=nodemailer.createTransport({streamTransport:true,buffer:true});
  const send=createMailer(synthetic,()=>({async sendMail(payload){
    const info=await actual.sendMail(payload);
    assert.ok(info.message.includes('To: to@example.org'));
    assert.ok(!info.message.includes(synthetic.PL_QQ_MAIL_AUTH));
    assert.deepEqual(info.envelope.to,['to@example.org']);
    return {accepted:info.envelope.to};
  }}));
  await send('to@example.org','121234');
  await assert.rejects(send('to@example.org','121234',AbortSignal.abort()),{name:'AbortError'});
});
test('transport rejection is sanitized, no credentials or provider messages returned',async()=>{
  for(const fn of [async()=>{throw Error(synthetic.PL_QQ_MAIL_AUTH);},async()=>({accepted:[]})]){
    const send=createMailer(synthetic,()=>({sendMail:fn}));
    await assert.rejects(send('to@example.org','121234'),{message:'验证邮件发送失败。'});
  }
});
