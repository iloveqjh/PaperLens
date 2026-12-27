'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const source=filename=>fs.readFileSync(path.join(__dirname,'../admin',filename),'utf8');
const html=source('index.html'),script=source('admin.js');

function element(tag){
  const children=[];
  return {
    tagName:tag.toUpperCase(),children,attrs:{},dataset:{},events:{},textContent:'',value:'',
    classList:{toggle(){},add(){},remove(){}},
    focus(){},reset(){},scrollIntoView(){this.scrolled=true;},showModal(){this.open=true;},close(){this.open=false;},
    setAttribute(key,value){this.attrs[key]=value;},
    addEventListener(key,fn){this.events[key]=fn;},
    append(...items){children.push(...items);},
    replaceChildren(...items){children.splice(0,children.length,...items);}
  };
}
function text(node){
  return typeof node==='string'?node:node.textContent+node.children.map(text).join('');
}
const sample={name:'测试账号',createdAt:Date.UTC(2026,0,1),lastLoginAt:Date.UTC(2026,0,2,22,14),lastReviewAt:0,
  historyCount:4,today:{shared:3,personal:2,rules:5,web:1},lifetime:{shared:20,personal:5,rules:45,web:15}};
function setup(options={}){
  const el={},calls=[];
  for(const match of html.matchAll(/<([a-z0-9]+)\b[^>]*\bid="([^"]+)"[^>]*>/g)){
    const [,tag,id]=match;
    el[id]=element(tag);
    el[id].hidden=/\bhidden\b/.test(match[0]);
  }
  const summary={sharedConfigured:true,limit:10,interval:300,paused:false,stopped:false,accounts:22,...options.summary};
  const replies={
    login:()=>({token:'mock-a',expiresAt:Date.now()+900000,mustChange:!!options.change}),
    password:()=>({token:'mock-b',expiresAt:Date.now()+900000}),
    summary:()=>summary,
    accounts:({query,page})=>({page,pageSize:20,total:query==='无匹配'?0:22,items:query==='无匹配'?[]:[sample]}),
    limit:body=>{summary.limit=body.limit;return body;},
    pause:body=>{summary.paused=body.paused;return body;},
    logout:()=>({}),shutdown:({stopped})=>({stopped})
  };
  const document={...element('document'),body:element('body'),createElement:element,getElementById:id=>el[id],
    querySelectorAll:()=>Object.values(el).filter(e=>['INPUT','BUTTON'].includes(e.tagName))};
  const scope={document,window:element('window'),location:{protocol:'https:'},setInterval(){},setTimeout,clearTimeout,AbortController,
    async fetch(path,init){
      const body=JSON.parse(init.body),route=path.slice(5);
      calls.push({route,body,auth:init.headers.Authorization,method:init.method});
      const data=await replies[route](body);
      return {ok:true,status:200,json:async()=>({ok:true,data})};
    }
  };
  vm.runInNewContext(script,scope);
  const fire=async(id,type='click')=>{
    await el[id].events[type]({preventDefault(){}});
    await new Promise(resolve=>setImmediate(resolve));
  };
  const login=async()=>{el.password.value='模拟管理口令仅测试';await fire('access','submit');};
  const enterLimit=async value=>{
    el.dailyLimit.value=String(value);await fire('dailyLimit','input');await fire('quotaForm','submit');
  };
  return {el,calls,summary,replies,fire,login,enterLimit};
}

test('forced change blocks summary and usage, missing server configuration never prompts for a provider key',async()=>{
  const {el,calls,fire,login,enterLimit}=setup({change:true,summary:{sharedConfigured:false,limit:0}});
  await login();
  assert.deepEqual(calls.map(c=>c.route),['login']);
  assert.equal(el.dashboard.hidden,true);
  el.confirmPassword.value=el.newPassword.value='模拟新管理口令仅供离线测试';
  await fire('access','submit');
  assert.deepEqual(calls.map(c=>c.route),['login','password','summary','accounts']);
  assert.equal(el.pause.disabled,true);
  assert.match(el.sharedNote.textContent,/PaperLens - Set API Key/);
  assert.match(el.limitStatus.textContent,/配置已损坏/);
  assert.equal(el.dailyLimit.value,'');
  await enterLimit(10);
  assert.equal(el.dailyLimit.value,'10');
  assert.equal(el.pause.disabled,true);
  assert.equal(el.usageRows.children.length,1);
});

test('live quota saves only valid integers and idle refresh preserves the pending edit',async()=>{
  const {el,calls,fire,login,enterLimit,summary}=setup();
  await login();
  assert.equal(el.dailyLimit.value,'10');
  assert.equal(el.limitSave.disabled,true);
  for(const n of ['0','1.5','-3','1e2','1001',''])await enterLimit(n);
  assert.equal(calls.filter(c=>c.route==='limit').length,0);
  assert.match(el.limitStatus.textContent,/整数/);
  el.dailyLimit.value='1000';await fire('dailyLimit','input');
  summary.limit=12;await fire('refresh');
  assert.equal(el.dailyLimit.value,'1000');
  assert.match(el.policy.textContent,/每天 12 篇/);
  await fire('quotaForm','submit');
  assert.deepEqual(calls.at(-1),{route:'limit',method:'POST',auth:'Bearer mock-a',body:{limit:1000}});
  assert.match(el.policy.textContent,/每 5 分钟一批，AI 每批最多 10 篇/);
  assert.equal(el.limitSave.disabled,true);
  await enterLimit(1);
  assert.equal(calls.at(-1).body.limit,1);
  assert.equal(el.pause.attrs['aria-checked'],'true');
  await fire('pause');
  assert.equal(el.pause.attrs['aria-checked'],'false');
  assert.deepEqual(calls.at(-1).body,{paused:true});
  await fire('pause');
  assert.deepEqual(calls.at(-1).body,{paused:false});
});

test('usage view supports search, paging, manual refresh and sign-out clearing, with Beijing dates and missing values',async()=>{
  const {el,calls,fire,login}=setup();
  await login();
  assert.deepEqual(calls.at(-1).body,{query:'',page:1});
  const row=el.usageRows.children[0];
  assert.equal(text(row.children[1]),'3 / 20');
  assert.equal(text(row.children[4]),'1 / 15');
  assert.equal(text(row.children[5]),'4');
  assert.equal(text(row.children[6]),'2026-01-03 06:14');
  assert.equal(text(row.children[7]),'—');
  assert.equal(el.usagePrev.disabled,true);
  assert.equal(el.usageNext.disabled,false);
  el.userQuery.value=' 测试 ';await fire('usageSearch','submit');
  assert.deepEqual(calls.at(-1).body,{query:'测试',page:1});
  await fire('usageNext');
  assert.equal(el.usagePanel.scrolled,true);
  assert.equal(el.usageNext.disabled,true);
  assert.equal(el.usagePrev.disabled,false);
  await fire('usageRefresh');
  assert.deepEqual(calls.at(-1).body,{query:'测试',page:2});
  await fire('usagePrev');
  assert.deepEqual(calls.at(-1).body,{query:'测试',page:1});
  el.userQuery.value='无匹配';await fire('usageSearch','submit');
  assert.equal(el.usageTable.hidden,true);
  assert.match(el.usageStatus.textContent,/没有匹配/);
  await fire('usageClear');
  assert.equal(el.usageTable.hidden,false);
  await fire('logout');
  assert.equal(el.usageRows.children.length,0);
  assert.equal(el.userQuery.value,'');
  assert.equal(el.dashboard.hidden,true);
});

test('a slow usage query cannot block emergency shutdown or repopulate account data after logout',async()=>{
  const {el,replies,fire,login,calls}=setup();
  let resolve;
  replies.accounts=()=>new Promise(done=>{resolve=done;});
  await login();
  assert.equal(el.usageNext.disabled,true);
  assert.equal(el.shutdown.disabled,false);
  await fire('shutdown');
  assert.equal(el.switchDialog.open,true);
  el.confirmText.value='STOP';
  await fire('switchForm','submit');
  assert.deepEqual(calls.at(-1).body,{stopped:true,confirm:'STOP'});
  await fire('logout');
  resolve({page:1,pageSize:20,total:1,items:[sample]});
  await new Promise(done=>setImmediate(done));
  assert.equal(el.usageRows.children.length,0);
});
