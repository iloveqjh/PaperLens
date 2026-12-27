'use strict';

(()=>{
  const $=id=>document.getElementById(id);
  const allowed=location.protocol==='https:';
  const count=value=>Number.isFinite(value)?value.toLocaleString('zh-CN',{maximumFractionDigits:1}):'—';
  const two=v=>String(v).padStart(2,'0');
  const controllers=new Set();
  let token='',deadline=0,required=false,busy=false,lastUpdate=0,paused=false;
  let stopped=null,configured=false,limit=0,interval='',editingLimit=false;
  let usage=null,loadingUsers=false;
  const switchDialog=$('switchDialog');

  function message(text='',error=false){
    for(const id of ['alert','notice']){
      const active=!!text&&(id==='alert')===error;
      $(id).hidden=!active;
      $(id).textContent=active?text:'';
    }
  }
  function lock(value){
    busy=value;
    for(const control of document.querySelectorAll('input, button'))control.disabled=value||!allowed;
    $('access').setAttribute('aria-busy',String(value));
    $('dashboard').setAttribute('aria-busy',String(value));
    syncControls();
  }
  function syncControls(){
    const blocked=busy||!allowed||!token||required;
    $('pause').disabled=blocked||!configured;
    $('limitSave').disabled=blocked||(!editingLimit&&limit>0);
    const waiting=loadingUsers||blocked;
    for(const id of ['userQuery','usageFind','usageClear','usageRefresh'])$(id).disabled=waiting;
    $('usagePrev').disabled=waiting||!usage||usage.page<=1;
    $('usageNext').disabled=waiting||!usage||usage.page*usage.pageSize>=usage.total;
    $('usagePanel').setAttribute('aria-busy',String(loadingUsers));
    $('usageRefresh').textContent=loadingUsers?'加载中…':'刷新用量';
  }
  function inlineStatus(id,text='',error=false){
    const el=$(id);
    el.textContent=text;
    el.hidden=!text;
    el.classList.toggle('problem',error);
  }
  function credentialForm(must=false){
    if(switchDialog.open)switchDialog.close();
    const changing=!!token;
    required=must;
    $('access').reset();
    $('auth').hidden=false;
    $('dashboard').hidden=true;
    $('session').hidden=!changing;
    $('edit').hidden=true;
    $('replacement').hidden=!changing;
    $('cancel').hidden=!changing||must;
    $('authHeading').textContent=must?'首次登录，请修改密码':changing?'修改管理密码':'管理员登录';
    $('hint').textContent=must?'设置新密码后才能查看站点信息。':changing?'修改后，其他管理登录将同时失效。':'登录后可查看站点运行情况，调整共享 AI 服务。';
    $('currentLabel').textContent=changing?'当前密码':'管理密码';
    $('submit').textContent=changing?'更新密码':'登录';
    $('password').focus();
  }
  function signOut(reason='',error=false){
    token='';deadline=0;lastUpdate=0;paused=false;stopped=null;
    configured=false;limit=0;editingLimit=false;usage=null;loadingUsers=false;
    $('dailyLimit').value='';$('userQuery').value='';
    $('usageRows').replaceChildren();$('usageTable').hidden=true;
    $('usageCount').textContent='';$('usageClear').hidden=true;
    inlineStatus('usageStatus');inlineStatus('limitStatus');
    for(const ctrl of controllers)ctrl.abort();
    document.body.classList.remove('signed');
    $('data').hidden=true;
    $('remaining').textContent='';$('updated').textContent='';
    credentialForm();
    message(reason,error);
  }
  function checkTime(){
    if(!token)return false;
    const seconds=Math.ceil((deadline-Date.now())/1000);
    if(seconds<=0){signOut('登录已过期，请重新登录。',true);return false;}
    $('remaining').textContent=two(Math.floor(seconds/60))+':'+two(seconds%60);
    return true;
  }
  function accept(data){
    if(!data?.token||!Number.isFinite(data.expiresAt)||data.expiresAt<=Date.now())throw Error('登录已失效，请重新登录。');
    token=data.token;deadline=data.expiresAt;required=!!data.mustChange;
    loadingUsers=false;
    document.body.classList.add('signed');
    $('session').hidden=false;
    $('access').reset();
    checkTime();
    if(required)credentialForm(true);
  }
  async function request(path,body={}){
    const login=path==='login',session=token;
    if(!allowed||(!login&&!checkTime()))return null;
    const ctrl=new AbortController();
    const timer=setTimeout(()=>ctrl.abort(),15000);
    controllers.add(ctrl);
    let res,reply;
    try{
      res=await fetch('/api/'+path,{
        method:'POST',cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'same-origin',
        headers:{'Content-Type':'application/json',...(!login&&{Authorization:'Bearer '+token})},
        body:JSON.stringify(body),signal:ctrl.signal
      });
      reply=await res.json().catch(()=>null);
    }catch{
      if(!login&&session!==token)return null;
      throw Error('管理服务连接中断，请重试。');
    }finally{
      controllers.delete(ctrl);clearTimeout(timer);
    }
    if(!login&&(session!==token||!checkTime()))return null;
    if(res.status===401){signOut(reply?.error||'登录已失效，请重新登录。',true);return null;}
    if(res.status===403&&reply?.code==='change_required'&&token){
      credentialForm(true);message(reply.error||'请先修改管理密码。',true);return null;
    }
    if(!res.ok||!reply?.ok)throw Error(reply?.error||'操作未完成，请稍后重试。');
    return reply.data;
  }
  function availability(){
    $('pause').setAttribute('aria-checked',String(configured&&!paused));
    $('pause').title=!configured?'未配置共享 AI':paused?'恢复共享 AI':'暂停共享 AI';
    $('availability').textContent=!configured?'未配置':paused?'已暂停':!limit?'额度待修复':stopped===null?'状态待确认':stopped?'随主站停用':'已启用';
    $('sharedNote').textContent=!configured?'请在远程服务器上运行 PaperLens - Set API Key，在本地窗口录入密钥，再刷新此页。':
      stopped===null?'此开关不改变主站运行状态。':stopped?'此开关只调整主站恢复后的共享 AI，不会恢复主站。':'暂停后，规则复核和个人 Key 仍可使用。';
    syncControls();
  }
  function showLimit(value,saved=false){
    limit=Number.isInteger(value)&&value>=1&&value<=1000?value:0;
    $('policy').textContent=(limit?'每个 IP 每天 '+count(limit)+' 篇':'额度配置异常')+'，每 '+interval+'一批，AI 每批最多 10 篇';
    if(!editingLimit||saved){
      $('dailyLimit').value=limit?String(limit):'';
      editingLimit=false;
      inlineStatus('limitStatus',!limit?'额度配置已损坏，请重新填写并保存。':saved?'已保存，每个 IP 每天最多免费复核 '+count(limit)+' 篇。':'',!limit);
    }
  }
  function siteStatus(value){
    stopped=typeof value==='boolean'?value:null;
    $('sitePanel').classList.toggle('stopped',stopped===true);
    $('siteTitle').textContent=stopped===null?'主站状态待确认':stopped?'主站已拉闸 · HTTP 503':'主站运行中';
    $('siteNote').textContent=stopped===null?'请刷新以确认主站状态。':stopped?
      '主站全部功能已停止，管理端仍在线。重启后仍保持停站，恢复主站不会更改共享 AI 设置。':
      '拉闸将停止整个主站，管理端仍可使用。停站状态在重启后保留。';
    $('shutdown').hidden=stopped===null;
    $('shutdown').className=stopped?'solid':'danger';
    $('shutdown').textContent=stopped?'恢复主站':'全站拉闸';
    availability();
  }
  function showSummary(data){
    for(const id of ['usedToday','activeIps','activeJobs','accounts'])$(id).textContent=count(data[id]);
    for(const id of ['rssMB','freeMB'])$(id).textContent=count(data[id])+' MB';
    $('version').textContent=data.version||'—';
    $('model').textContent=data.model||'未配置';
    interval=Number.isFinite(data.interval)&&data.interval%60===0?count(data.interval/60)+' 分钟':count(data.interval)+' 秒';
    showLimit(data.limit);
    const seconds=Math.floor(data.uptime);
    const days=Math.floor(seconds/86400);
    $('uptime').textContent=Number.isFinite(data.uptime)?
      (days?days+' 天 ':'')+two(Math.floor(seconds/3600)%24)+':'+two(Math.floor(seconds/60)%60)+':'+two(seconds%60):'—';
    configured=!!data.sharedConfigured;
    paused=!!data.paused;
    siteStatus(data.stopped);
    $('data').hidden=false;
    lastUpdate=Date.now();
    $('updated').textContent='更新于 '+new Date(lastUpdate).toLocaleTimeString('zh-CN',{hour12:false});
  }
  const beijing=new Intl.DateTimeFormat('zh-CN',{
    timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'
  });
  function element(tag,text){
    const el=document.createElement(tag);
    if(text!==undefined)el.textContent=text;
    return el;
  }
  function timestamp(value,dateOnly=false){
    if(!Number.isFinite(value)||value<=0)return element('span','—');
    const el=element('time'),date=new Date(value);
    const parts=Object.fromEntries(beijing.formatToParts(date).map(({type,value})=>[type,value]));
    el.dateTime=date.toISOString();
    el.append(element('span',parts.year+'-'+parts.month+'-'+parts.day));
    if(!dateOnly)el.append(element('span',' '+parts.hour+':'+parts.minute));
    return el;
  }
  function userRow(user){
    const row=element('tr');
    const name=element('th',user.name);
    name.scope='row';
    const registered=element('small','注册 ');
    registered.append(timestamp(user.createdAt,true));
    name.append(registered);
    row.append(name);
    function cell(label,...contents){
      const td=element('td');
      td.dataset.label=label;
      td.append(...contents);
      row.append(td);
    }
    for(const [key,label] of [['shared','共享 AI · 篇'],['personal','个人 AI · 篇'],['rules','仅规则 · 篇'],['web','联网 · 次']]){
      cell(label,element('strong',count(user.today?.[key])),element('span',' / '+count(user.lifetime?.[key])));
    }
    cell('历史 · 条',count(user.historyCount));
    cell('最近登录',timestamp(user.lastLoginAt));
    cell('最近复核',timestamp(user.lastReviewAt));
    return row;
  }
  async function loadUsage(query='',page=1,fromPager=false){
    if(loadingUsers||required||$('dashboard').hidden||!checkTime())return;
    const session=token;
    loadingUsers=true;
    syncControls();
    inlineStatus('usageStatus');
    try{
      const result=await request('accounts',{query,page});
      if(!result||token!==session)return;
      const {total,pageSize,items}=result;
      $('usageRows').replaceChildren(...items.map(userRow));
      usage={query,total,page:result.page,pageSize};
      $('usageTable').hidden=!items.length;
      $('userQuery').value=query;
      $('usageClear').hidden=!query;
      $('usageCount').textContent='共 '+count(total)+' 个账号'+(total?' · '+result.page+' / '+Math.ceil(total/pageSize)+' 页':'');
      if(!items.length)inlineStatus('usageStatus',query?'没有匹配的账号，请更换用户名或清除筛选。':'还没有注册账号。');
      if(fromPager)$('usagePanel').scrollIntoView({block:'start'});
    }catch(e){
      if(token===session)inlineStatus('usageStatus',e.message+(usage?' 仍显示上次查询结果。':''),true);
    }finally{
      if(token===session){loadingUsers=false;syncControls();}
    }
  }
  async function dashboard(){
    if(required||!checkTime())return;
    $('auth').hidden=true;
    $('dashboard').hidden=false;
    $('edit').hidden=false;
    $('refresh').textContent='刷新中…';
    try{
      const data=await request('summary');
      if(data){
        showSummary(data);
        if(!usage&&!loadingUsers&&$('usageStatus').hidden)loadUsage();
      }
    }finally{$('refresh').textContent='刷新';}
  }
  async function run(fn){
    if(busy||!allowed)return;
    lock(true);message();
    try{await fn();}
    catch(e){message(e.message,true);}
    finally{lock(false);if(!$('auth').hidden)$('password').focus();}
  }
  function valid(value,min){
    const len=[...value].length;
    return !!value.trim()&&len>=min&&len<=128;
  }
  $('access').addEventListener('submit',event=>{
    event.preventDefault();
    run(async()=>{
      const changing=!!token;
      const password=$('password').value;
      if(!valid(password,8))throw Error('当前管理密码需为 8–128 个字符。');
      const body={password};
      if(changing){
        const next=$('newPassword').value;
        if(!valid(next,12))throw Error('新密码需为 12–128 个字符。');
        if(next===password)throw Error('请设置与当前密码不同的新密码。');
        if(next!==$('confirmPassword').value)throw Error('两次输入的新密码不一致。');
        body.newPassword=next;
      }
      $('access').reset();
      const data=await request(changing?'password':'login',body);
      if(!data)return;
      accept(data);
      if(!required){
        if(changing)message('管理密码已更新。');
        await dashboard();
      }
    });
  });
  $('edit').addEventListener('click',()=>{if(checkTime()&&!required){message();credentialForm();}});
  $('cancel').addEventListener('click',()=>{if(!required){$('access').reset();run(dashboard);}});
  $('refresh').addEventListener('click',()=>run(dashboard));
  $('usageSearch').addEventListener('submit',event=>{
    event.preventDefault();
    loadUsage($('userQuery').value.trim());
  });
  $('usageClear').addEventListener('click',()=>loadUsage());
  $('usageRefresh').addEventListener('click',()=>loadUsage(usage?.query,usage?.page));
  $('usagePrev').addEventListener('click',()=>{if(usage?.page>1)loadUsage(usage.query,usage.page-1,true);});
  $('usageNext').addEventListener('click',()=>{if(usage&&usage.page*usage.pageSize<usage.total)loadUsage(usage.query,usage.page+1,true);});
  $('dailyLimit').addEventListener('input',()=>{
    editingLimit=$('dailyLimit').value!==String(limit);
    inlineStatus('limitStatus');
    syncControls();
  });
  $('quotaForm').addEventListener('submit',event=>{
    event.preventDefault();
    if(required||busy||$('data').hidden||!checkTime())return;
    const raw=$('dailyLimit').value,next=Number(raw);
    if(!/^\d{1,4}$/.test(raw)||next<1||next>1000){
      inlineStatus('limitStatus','请输入 1–1000 之间的整数。',true);
      $('dailyLimit').focus();
      return;
    }
    run(async()=>{
      inlineStatus('limitStatus','正在保存…');
      try{
        const result=await request('limit',{limit:next});
        if(!result)return;
        if(result.limit!==next)throw Error('服务端返回的额度与设置不一致。');
        showLimit(result.limit,true);
        availability();
      }catch(e){inlineStatus('limitStatus',e.message+' 请刷新核对当前限制。',true);}
    });
  });
  $('shutdown').addEventListener('click',()=>{
    if(busy||required||stopped===null||$('dashboard').hidden||!checkTime())return;
    $('switchTitle').textContent=stopped?'确认恢复主站？':'确认全站拉闸？';
    $('switchNote').textContent=stopped?
      '主站将重新接受访问和复核请求。共享 AI 保留原来的开关设置。':
      '主站将返回 503，账号、提交、下载、规则复核、共享 AI 和个人 Key 都将停用。系统会尝试终止进行中的任务，已发给上游的请求仍可能计费。管理端保持在线，重启不会自动恢复主站。';
    $('confirmWord').textContent=stopped?'RESTORE':'STOP';
    $('confirmText').value='';
    $('switchApply').disabled=true;
    $('switchApply').className=stopped?'solid':'danger';
    $('switchApply').textContent=stopped?'确认恢复':'确认拉闸';
    switchDialog.classList.toggle('stopping',!stopped);
    switchDialog.showModal();
    $('confirmText').focus();
  });
  $('switchCancel').addEventListener('click',()=>switchDialog.close());
  $('confirmText').addEventListener('input',()=>{
    $('switchApply').disabled=$('confirmText').value!==$('confirmWord').textContent;
  });
  $('switchForm').addEventListener('submit',event=>{
    event.preventDefault();
    if(busy||required||!switchDialog.open||stopped===null||!checkTime())return;
    const target=!stopped,confirm=target?'STOP':'RESTORE';
    if($('confirmText').value!==confirm)return;
    switchDialog.close();
    run(async()=>{
      try{
        const result=await request('shutdown',{stopped:target,confirm});
        if(!result)return;
        if(result.stopped!==target)throw Error('主站状态与请求不一致。');
        siteStatus(result.stopped);
        message(target?'主站已拉闸，管理端仍在线。':'主站已恢复，共享 AI 设置未变。');
      }catch(e){
        siteStatus(null);
        throw Error(e.message+' 请刷新核对主站状态。');
      }
    });
  });
  $('pause').addEventListener('click',()=>run(async()=>{
    if(required||!configured||$('data').hidden)return;
    const result=await request('pause',{paused:!paused});
    if(!result)return;
    paused=result.paused;
    availability();
    message(paused?'共享 AI 已暂停。':'已解除共享 AI 暂停。');
  }));
  $('logout').addEventListener('click',()=>run(async()=>{
    try{
      const result=await request('logout');
      if(result)signOut('已退出登录。');
    }catch{signOut('本页已退出，未能确认服务端注销。',true);}
  }));
  setInterval(()=>{
    if(!checkTime()||document.hidden||$('dashboard').hidden||switchDialog.open||busy||!lastUpdate||!$('alert').hidden)return;
    if(document.activeElement?.tagName==='INPUT')return;
    if(Date.now()-lastUpdate>=30000)run(dashboard);
  },1000);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)checkTime();});
  window.addEventListener('pagehide',()=>signOut());
  if(!allowed){$('auth').hidden=true;lock(true);message('请使用 HTTPS 打开站点管理。',true);}
  else credentialForm();
})();
