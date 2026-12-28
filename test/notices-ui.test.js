'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const script=fs.readFileSync(path.join(__dirname,'../public/account.js'),'utf8');

// Only browser-local values. No HTTP requests, real addresses or mail delivery.
async function fixture(member=null){
  let me={enabled:true,registrationEnabled:true,secure:true,user:member},rejectCode=false;
  const calls=[],events={},els={},S={page:'home'},code='340812';
  const field=(value='')=>({value,textContent:'',validity:{valid:true},focus(){this.focused=true;}});
  Object.assign(els,{
    '#overlay':{querySelectorAll:()=>[]},'#accountError':field(),'#codeStatus':field(),
    '#accountName':field('模拟用户'),'#accountPassword':field('fixture-not-real-42'),
    '#accountCode':field(code),'#accountEmail':field('student@example.org'),
    '#sendAccountCode':field(),'#accountNotices':{checked:false},
    '[data-action="account-unsubscribe"]':field(),
    [member?'#noticeForm button[type="submit"]':'#accountForm button[type="submit"]']:field()
  });
  async function api(name,body){
    calls.push({name,body});
    if(name==='me')return structuredClone(me);
    if(name==='history')return [];
    if(name==='notices/code'){
      if(rejectCode)throw Object.assign(Error('请使用原注册邮箱。'),{status:400});
      return {retryAfter:60};
    }
    if(name==='notices/subscribe'||name==='notices/unsubscribe'){
      me.user.notices=name==='notices/subscribe';
      return {};
    }
    if(name==='register')return null;
    throw Error('unexpected route');
  }
  const scope={api,S,AbortSignal,window:{addEventListener(){}},document:{addEventListener(type,fn){events[type]=fn;}},
    $:selector=>els[selector],safe:true,isLocal:()=>true,defaultMode(){},updateConfirmation(){},renderOverlay(){},
    icon:()=>'',esc:String,personalKey:'',cancelIcon:()=>'',queueMicrotask(){},clearTimeout(){},setTimeout(){},
    toast(){},storeLocal:{array:()=>[]},sessionStorage:{getItem:()=>null},LS:{}};
  const account=vm.runInNewContext(script+'\nAccount',scope);
  await account.init();
  S.dialog={type:'account',register:!member};
  const submit=id=>events.submit({target:{id},preventDefault(){}});
  return {account,els,calls,code,submit,html:()=>account.accountDialog(S.dialog),reject:()=>{rejectCode=true;}};
}

test('注册可选站长邮件通知，默认不勾且不传订阅字段',async()=>{
  for(const checked of [false,true]){
    const {html,els,submit,calls}=await fixture();
    const text=html();assert.match(text,/接收站长邮件通知/);
    assert.doesNotMatch(text,/id="accountNotices"[^>]*checked/);
    els['#accountNotices'].checked=checked;
    // The synthetic registration is stopped just after recording its request.
    await submit('accountForm');
    const request=calls.find(c=>c.name==='register').body;
    assert.equal(Object.hasOwn(request,'notices'),checked);
    if(checked)assert.equal(request.notices,true);
  }
});

test('账号内订阅需原邮箱和六位验证码，成功与退订后读取最新状态，退订不提交地址',async()=>{
  const {account,els,calls,html,submit,code}=await fixture({name:'测试用户',notices:false,canSubscribe:true});
  assert.match(html(),/原注册邮箱/);assert.doesNotMatch(html(),/class="account-notices" open/);
  await account.action('account-code');
  const send=calls.at(-1);assert.equal(send.name,'notices/code');assert.equal(send.body.email,'student@example.org');
  els['#accountCode'].value='123';
  await submit('noticeForm');assert.equal(calls.at(-1),send);
  els['#accountCode'].value=code;await submit('noticeForm');
  assert.equal(calls.at(-2).name,'notices/subscribe');
  assert.equal(calls.at(-2).body.code,code);assert.equal(calls.at(-2).body.email,send.body.email);
  assert.equal(calls.at(-1).name,'me');assert.match(html(),/退订并移除地址/);
  assert.doesNotMatch(html(),/student@example\.org|id="noticeForm"/);
  await account.action('account-unsubscribe');
  assert.equal(calls.at(-2).name,'notices/unsubscribe');assert.deepEqual(Object.keys(calls.at(-2).body),[]);
  assert.equal(calls.at(-1).name,'me');assert.match(html(),/未订阅/);
});

test('无注册邮箱的账号不提供邮件入口，服务端拒绝错误的原邮箱时保留未订阅状态',async()=>{
  const owner=await fixture({name:'演示账号',unlimited:true,canSubscribe:false,notices:false});
  assert.doesNotMatch(owner.html(),/站长邮件通知|id="accountEmail"/);
  await owner.account.action('account-code');await owner.submit('noticeForm');
  assert.ok(!owner.calls.some(x=>x.name.startsWith('notices/')));
  const member=await fixture({name:'演示用户',notices:false,canSubscribe:true});
  member.reject();await member.account.action('account-code');
  assert.match(member.els['#accountError'].textContent,/原注册邮箱/);
  assert.match(member.html(),/未订阅/);
});
