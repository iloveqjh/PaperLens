'use strict';
// The real dashboard script with an in-memory DOM, clock and HTTP responses.
// No SMTP, network requests, live credentials or installed browser required.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=name=>fs.readFileSync(path.join(__dirname,'../admin',name),'utf8');
const html=read('index.html'),script=read('admin.js');
const sample={id:'j1',sent:1,failed:0,skipped:0,total:2,active:true};
function element(tag){
  return {tagName:tag.toUpperCase(),children:[],events:{},dataset:{},value:'',textContent:'',hidden:false,
    classList:{add(){},remove(){},toggle(){}},setAttribute(){},reset(){},focus(){},scrollIntoView(){},
    showModal(){this.open=true;},close(){this.open=false;},
    addEventListener(type,fn){this.events[type]=fn;},append(...nodes){this.children.push(...nodes);},
    replaceChildren(...nodes){this.children=nodes;}};
}
const flush=()=>new Promise(resolve=>setImmediate(resolve));
function setup({change=false,stopped=false,paused=false}={}){
  const el={},calls=[],timers=new Map();
  for(const [raw,tag,id] of html.matchAll(/<([a-z0-9]+)\b[^>]*\bid="([^"]+)"[^>]*>/g)){
    el[id]={...element(tag),hidden:/\bhidden\b/.test(raw),checked:/\bchecked\b/.test(raw)};
  }
  const replies={
    login:()=>({token:'fake-session',expiresAt:Date.now()+900000,mustChange:change}),
    summary:()=>({sharedConfigured:true,limit:3,interval:300,paused,stopped}),
    accounts:()=>({items:[{name:'已订阅账号',notices:true},{name:'无订阅账号'}],pageSize:20,page:1,total:2}),
    'notices/status':()=>null,
    'notices/preview':({subject,text})=>({previewId:'local-preview',recipients:2,skipped:1,remaining:80,subject,text,expiresIn:120}),
    'notices/send':()=>sample,logout:()=>({}),shutdown:({stopped})=>({stopped})
  };
  const document={...element('document'),body:element('body'),getElementById:id=>el[id],createElement:element,
    querySelectorAll:()=>Object.values(el).filter(e=>['INPUT','BUTTON','TEXTAREA'].includes(e.tagName))};
  vm.runInNewContext(script,{window:element('window'),document,location:{protocol:'https:'},AbortController,
    setInterval(){},setTimeout(fn,ms){timers.set(fn,ms);return fn;},clearTimeout(fn){timers.delete(fn);},
    async fetch(url,opts){
      const route=url.slice(5),body=JSON.parse(opts.body);
      calls.push({route,body});
      if(route.startsWith('notices/')){
        assert.equal(opts.method,'POST');assert.equal(opts.headers.Authorization,'Bearer fake-session');
        assert.equal(opts.credentials,'omit');assert.equal(opts.redirect,'error');
      }
      const data=await replies[route](body);
      return {ok:true,status:200,json:async()=>({ok:true,data})};
    }
  });
  async function fire(id,type='click'){
    await (typeof id==='string'?el[id]:id).events[type]({preventDefault(){}});
    await flush();
  }
  async function login(){el.password.value='offline-test';await fire('access','submit');}
  async function fill(){
    el.mailNames.value='甲方，乙方、丙方\n甲方';
    el.mailSubject.value='测试标题';
    el.mailText.value='第一行\n<img src=x> 保留纯文本';
    await fire('mailText','input');
  }
  async function tick(max){
    const pair=[...timers].find(([,n])=>n<=max);
    assert.ok(pair,'missing timer');
    timers.delete(pair[0]);await pair[0]();await flush();
  }
  const count=route=>calls.filter(c=>c.route==='notices/'+route).length;
  return {el,calls,fire,login,fill,replies,tick,count,timers};
}

test('指定收件人去重，服务端预览作为纯文本展示，编辑或过期都撤销发送',async()=>{
  const {el,calls,fire,login,fill,tick,count,timers}=setup();
  await login();await fire('mailToggle');await fill();await fire('mailForm','submit');
  assert.deepEqual(calls.at(-1),{route:'notices/preview',body:{audience:'selected',names:['甲方','乙方','丙方'],
    subject:el.mailSubject.value,text:el.mailText.value}});
  assert.equal(el.mailReview.hidden,false);assert.equal(el.mailSend.disabled,false);
  assert.match(el.mailSummary.textContent,/实际收件 2 人，未订阅或不存在 1 人.*80/);
  assert.equal(el.mailTextView.textContent,el.mailText.value);
  assert.equal(el.mailSubjectView.textContent,'测试标题');
  el.mailSubject.value='另一个标题';await fire('mailSubject','input');await fire('mailSend');
  assert.equal(el.mailReview.hidden,true);assert.equal(el.mailSend.disabled,true);
  assert.equal(count('send'),0);assert.equal(timers.size,0);
  await fire('mailForm','submit');await tick(120000);
  await fire('mailSend');assert.equal(count('send'),0);
  assert.match(el.mailFeedback.textContent,/过期/);
});

test('仅订阅行可加入，全部时 names 为空。一次确认只发预览编号，仅在活跃投递时轮询',async()=>{
  const {el,calls,fire,login,fill,tick,count,timers,replies}=setup({paused:true});
  await login();
  const rows=el.usageRows.children;
  await fire(rows[0].children[0].children.find(e=>e.tagName==='BUTTON'));
  assert.equal(el.mailNames.value,'已订阅账号');assert.equal(el.mailEditor.hidden,false);
  assert.ok(!rows[1].children[0].children.some(e=>e.tagName==='BUTTON'));
  assert.equal(count('status'),1);assert.equal(timers.size,0);
  await fill();el.mailAll.checked=true;await fire('mailAll','input');
  assert.equal(el.mailRecipients.hidden,true);
  await fire('mailForm','submit');
  assert.equal(calls.at(-1).body.audience,'all');assert.deepEqual(calls.at(-1).body.names,[]);
  assert.equal(count('send'),0);
  await Promise.all([fire('mailSend'),fire('mailSend')]);
  assert.equal(count('send'),1);
  assert.deepEqual(calls.at(-1).body,{previewId:'local-preview'});
  assert.equal(el.mailText.value,'');assert.equal(el.mailAll.checked,false);
  assert.equal(el.mailPreview.disabled,true);assert.equal(el.mailProgress.value,1);
  replies['notices/status']=()=>({...sample,active:false,failed:1});
  await tick(3000);
  assert.deepEqual(calls.at(-1),{route:'notices/status',body:{}});
  assert.match(el.mailProgressText.textContent,/发送结束.*已发送 1，失败 1/);
  assert.equal(el.mailProgress.value,2);assert.equal(el.mailPreview.disabled,false);assert.equal(timers.size,0);
});

test('空预览、超额、零收件人和表单超限都不能提交',async()=>{
  const {el,fire,login,fill,count,replies}=setup();
  await login();await fire('mailToggle');await fill();
  for(const [id,value] of [['mailNames',''],['mailNames','test@example.invalid'],
    ['mailNames',Array.from({length:51},(_,i)=>'用户'+i).join(' ')],['mailSubject','字'.repeat(71)],['mailText','字'.repeat(2001)]]){
    await fill();el[id].value=value;await fire(id,'input');await fire('mailForm','submit');
    assert.equal(el.mailFeedback.hidden,false);assert.equal(count('preview'),0);
  }
  await fill();el.mailSubject.value='🗒'.repeat(70);el.mailText.value='文'.repeat(2000);
  const preview=replies['notices/preview'];
  for(const update of [{previewId:''},{recipients:0},{remaining:1}]){
    replies['notices/preview']=body=>({...preview(body),...update});
    await fire('mailForm','submit');
    assert.equal(el.mailReview.hidden,false);assert.equal(el.mailSend.disabled,true);
    await fire('mailSend');assert.equal(count('send'),0);
    await fire('mailEdit');
  }
});

test('需要改密时不加载通知，主站停止后不发新邮件，退出后清除预览和进度',async()=>{
  const forced=setup({change:true});
  await forced.login();await forced.fire('mailToggle');
  assert.deepEqual(forced.calls.map(c=>c.route),['login']);
  const {el,fire,login,fill,count,timers}=setup();
  await login();await fire('mailToggle');await fill();await fire('mailForm','submit');
  await fire('shutdown');el.confirmText.value='STOP';await fire('switchForm','submit');
  assert.ok(el.mailPreview.disabled&&el.mailSend.disabled);await fire('mailSend');
  assert.equal(count('send'),0);await fire('logout');
  assert.equal(el.mailText.value,'');assert.equal(el.mailSubject.value,'');assert.equal(el.mailNames.value,'');
  assert.equal(el.mailTextView.textContent,'');assert.equal(el.mailEditor.hidden,true);assert.equal(timers.size,0);
});

test('发送结果不明时不能重复提交，退出后迟到的状态不能继续轮询',async()=>{
  const {el,fire,login,fill,count,timers,replies}=setup();
  await login();await fire('mailToggle');await fill();await fire('mailForm','submit');
  replies['notices/send']=()=>{throw Error('offline');};
  await fire('mailSend');await fire('mailSend');
  assert.match(el.mailStatus.textContent,/避免重复发送/);assert.equal(count('send'),1);
  let finish;
  replies['notices/status']=()=>new Promise(resolve=>{finish=resolve;});
  const pending=fire('mailRefresh');
  await fire('logout');finish(sample);await pending;
  assert.equal(timers.size,0);assert.equal(el.mailJob.hidden,true);
});
