'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {snapshot}=require('../lib/quota');

const source=fs.readFileSync(path.join(__dirname,'../public/account.js'),'utf8');
const now=Date.parse('2026-12-26T10:00:00+08:00')/1000;
async function setup(quota,signedIn=true){
  const S={quota,quotaAt:now*1000,mode:'personal'};
  const elements={};
  let elapsed=0,refresh=0;
  const context={
    S,AbortSignal,window:{addEventListener(){}},document:{addEventListener(){}},
    Date:{now:()=>S.quotaAt+elapsed*1000},
    waitLeft:()=>Math.max(0,S.quota.wait-elapsed),
    timerText:t=>Math.floor(t/60)+':'+String(t%60).padStart(2,'0'),
    $:selector=>elements[selector],esc:String,icon:()=>'',cancelIcon:()=>'',
    isLocal:()=>true,personalKey:'',defaultMode(){},updateConfirmation(){},renderOverlay(){},
    storeLocal:{array:()=>[]},LS:{},sessionStorage:{getItem:()=>null},
    api:async route=>route==='me'?{enabled:true,user:signedIn?{name:'测试用户'}:null}:[],
    syncQuota(){refresh++;}
  };
  const account=vm.runInNewContext(source+'\nAccount',context);
  await account.init();
  return {account,S,elements,dialog:()=>account.accountDialog({}),refreshes:()=>refresh,
    tick:seconds=>{elapsed=seconds;account.paintQuota();}};
}

test('账号额度只对已登录用户显示，打开时刷新共享状态',async()=>{
  const q=snapshot(now,3);
  const guest=await setup(q,false);
  guest.account.action('account-open');
  assert.equal(guest.refreshes(),0);
  assert.doesNotMatch(guest.account.button()+guest.dialog(),/accountQuota|70%/);
  const signed=await setup(q);
  signed.account.action('account-open');
  assert.equal(signed.refreshes(),1);
  assert.match(signed.account.button(),/stroke-dasharray="70 100"/);
  const html=signed.dialog();
  assert.match(html,/剩余 70%/);
  assert.match(html,/已用 3 篇 · 剩余 7 篇/);
  assert.match(html,/北京时间 00:00 重置/);
  assert.match(html,/校园网.*公网 IP/);
  assert.match(html,/个人 Key.*不占用共享额度/);
  assert.match(html,/value="7" max="10"/);
  assert.match(html,/value="300" max="300"/);
});

test('每秒使用现有倒计时，仅更新间隔进度和文案，不动每日篇数',async()=>{
  const q=Object.freeze(snapshot(now,2,now));
  const {elements,dialog,tick}=await setup(q);
  assert.match(dialog(),/5:00 后可提交/);
  const panel=elements['#accountQuota']={dataset:{state:'ready'}};
  const label=elements['#accountQuotaWait']={};
  const bar=elements['#accountQuotaTimer']={value:0};
  tick(0);
  assert.match(panel.innerHTML,/每 5 分钟可提交一篇/);
  tick(91);
  assert.equal(bar.value,91);
  assert.equal(label.textContent,'3:29 后可提交');
  tick(300);
  assert.equal(bar.value,300);
  assert.equal(label.textContent,'可提交');
  assert.match(dialog(),/已用 2 篇 · 剩余 8 篇/);
});

test('加载、未配置、服务异常和无效响应都不显示虚构额度',async()=>{
  for(const [quota,message] of [
    [null,/正在核对/],
    [{available:false,remaining:0,reason:'unavailable'},/共享 AI 未开启或暂不可用/],
    [{available:false,reason:'address'},/无法确认当前 IP/],
    [{available:true,remaining:10},/暂时无法读取/]
  ]){
    const {account,dialog}=await setup(quota);
    assert.match(dialog(),message);
    assert.doesNotMatch(account.button()+dialog(),/<progress|stroke-dasharray|剩余 \d+%|可提交/);
  }
});

test('共享状态切换时，打开的账号弹窗和右上角圆环同步刷新',async()=>{
  const {S,elements,tick}=await setup(null);
  const button={setAttribute(name,value){this[name]=value;}};
  const badge=elements['#accountQuotaBadge']={dataset:{},closest:()=>button};
  const panel=elements['#accountQuota']={dataset:{}};
  tick(0);
  S.quota=snapshot(now,6);
  tick(0);
  assert.match(panel.innerHTML,/剩余 40%/);
  assert.match(badge.innerHTML,/stroke-dasharray="40 100"/);
  assert.match(button['aria-label'],/40%/);
  S.quota={available:false,remaining:0};
  tick(0);
  assert.doesNotMatch(panel.innerHTML+badge.innerHTML+button.title,/stroke-dasharray|%|<progress/);
  assert.match(panel.innerHTML,/未开启或暂不可用/);
});

test('区分此 IP 与全站余额，全站或 IP 见底均不再显示可提交',async()=>{
  const {S,dialog}=await setup(snapshot(now,10));
  assert.match(dialog(),/此 IP 今日额度已用完/);
  assert.doesNotMatch(dialog(),/可提交/);
  S.quota=snapshot(now,2,0,100,100);
  assert.match(dialog(),/全站今日额度已用完/);
  assert.doesNotMatch(dialog(),/可提交/);
  S.quota=snapshot(now,2,0,97,100);
  assert.match(dialog(),/全站今日仅剩 3 篇/);
});

test('跨过北京时间零点时等待新快照，不在浏览器自行恢复额度或清除冷却',async()=>{
  const midnight=snapshot(now).resetAt;
  const {account,dialog,S,tick}=await setup(snapshot(midnight-10,9,midnight-10));
  tick(10);
  assert.match(dialog(),/正在核对/);
  assert.doesNotMatch(account.button()+dialog(),/stroke-dasharray|<progress/);
  S.quota=snapshot(midnight,0,midnight-10);
  tick(0);
  assert.match(dialog(),/剩余 100%/);
  assert.match(dialog(),/4:50 后可提交/);
});
