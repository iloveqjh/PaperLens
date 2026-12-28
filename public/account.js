'use strict';

const Account=(()=>{
  let profile=null,identityError=false,historyError='',historyBusy=false,historyRequest=0;
  let nextCodeAt=0,codeTimer,sendingCode=false;
  const user=()=>profile?.user;
  const loaded=()=>!!profile;
  const storage=key=>user()?key+'.account.'+encodeURIComponent(user().name.toLowerCase()):key;
  const safe=()=>isLocal()||location.protocol==='https:'&&profile?.secure!==false;
  const channel=typeof BroadcastChannel==='function'?new BroadcastChannel('paperlens.account'):null;

  function requireReview(resume){
    if(user())return true;
    S.dialog={type:'account',forReview:true,resume,waiting:!profile&&!identityError};
    renderOverlay();
    return false;
  }
  function expired(){
    try{sessionStorage.setItem('paperlens.reauth','1');}catch{}
    reloadIdentity();
  }
  function reloadIdentity(notify=false){
    ReviewChat.reset();CNKI.reset();
    // A full reload disposes pending file reads, reports, private inputs and the translation worker.
    personalKey='';S.quota=null;S.abort?.abort();S.searchAbort?.abort();
    S.history=[];S.report=null;S.input='';S.files=[];S.pending=null;S.context=null;
    S.selection=[];S.saved=[];S.savedFilters=[];S.dialog=null;
    if(notify)channel?.postMessage('identity');
    try{if(S.page==='history')sessionStorage.setItem('paperlens.returnHistory','1');}catch{}
    $('#app').replaceChildren();$('#overlay').replaceChildren();
    location.reload();
  }
  if(channel)channel.onmessage=({data})=>{
    if(data==='identity')reloadIdentity();
    else if(data==='history'&&user())loadHistory();
  };
  window.addEventListener('pageshow',e=>{if(e.persisted)reloadIdentity();});

  // Avoid re-rendering text fields while the user is editing a filter or entering a Key.
  function paint(){
    const b=$('[data-action="account-open"]');
    if(b)b.outerHTML=button();
    const rail=$('.rail');
    if(rail)rail.outerHTML=renderRail();
    if(S.page==='history'&&!S.busy){
      const field=$('#historySearch'),focus=document.activeElement===field;
      const pos=field?.selectionStart;
      $('.body').innerHTML=renderHistory();
      if(focus){$('#historySearch').focus();$('#historySearch').setSelectionRange(pos,pos);}
    }else if(S.page==='saved'&&!S.busy&&!S.dialog)render();
  }

  async function init(){
    identityError=false;
    try{
      const me=await api('me',null,AbortSignal.timeout(10000));
      if(typeof me?.enabled!=='boolean')throw Error();
      profile=me;
      defaultMode();
      updateConfirmation();
      S.saved=storeLocal.array(storage(LS.favorites)).filter(p=>p?.ref);
      S.savedFilters=storeLocal.array(storage(LS.filters)).filter(f=>f?.data);
      if(!user())S.history=storeLocal.array(LS.history).filter(h=>h?.id&&h.result);
    }catch{identityError=true;}
    try{
      if(sessionStorage.getItem('paperlens.returnHistory')){
        sessionStorage.removeItem('paperlens.returnHistory');setPage('history');
      }
    }catch{}
    try{
      if(sessionStorage.getItem('paperlens.reauth')){
        sessionStorage.removeItem('paperlens.reauth');
        if(!user())S.dialog={type:'account',expired:true,waiting:true};
      }
    }catch{}
    if(S.dialog?.type==='account'&&S.dialog.waiting){
      const d=S.dialog;d.waiting=false;
      if(user()&&d.resume){S.dialog=null;renderOverlay();d.resume();}
      else renderOverlay();
    }
    if(user())await loadHistory();
    else paint();
    window.PaperGuide?.ready();
  }

  async function loadHistory(){
    if(!user())return;
    const n=++historyRequest;
    historyBusy=true;historyError='';paint();
    try{
      const rows=await api('history',null,AbortSignal.timeout(10000));
      if(n!==historyRequest)return;
      if(!Array.isArray(rows))throw Error();
      S.history=rows.slice(0,10).map(h=>({...h,when:fmtWhen(new Date(h.when))}));
    }catch(e){
      if(n!==historyRequest)return;
      if(e.status===401)return expired();
      S.history=[];historyError='暂时无法读取账号记录。';
    }finally{
      if(n===historyRequest){historyBusy=false;paint();}
    }
  }

  // Only an authenticated quota response grants the owner display.
  function quotaState(){
    const q=S.quota;
    if(!q)return 'loading';
    if(!q.available)return q.reason==='address'?'address':'off';
    if(q.unlimited===true)return 'unlimited';
    if(![q.remaining,q.limit,q.used,q.interval,q.wait,q.serverTime,q.resetAt].every(Number.isSafeInteger)||
      q.limit<=0||q.interval<=0||q.remaining<0||q.used<0||q.remaining!==Math.max(0,q.limit-q.used)||q.wait<0)return 'unknown';
    if(q.serverTime+Math.floor((Date.now()-S.quotaAt)/1000)>=q.resetAt)return 'loading';
    return 'ready';
  }
  const percentLeft=()=>Math.round(S.quota.remaining*100/S.quota.limit);
  function quotaIcon(state){
    if(state!=='ready')return icon('user',16);
    return `<i class="account-quota-icon" aria-hidden="true">${icon('user',14)}
      <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke-width="2">
        <circle cx="12" cy="12" r="11" stroke="var(--edge)"/>
        <circle cx="12" cy="12" r="11" stroke="currentColor" transform="rotate(-90 12 12)" pathLength="100" stroke-dasharray="${percentLeft()} 100"/>
      </svg></i>`;
  }
  function quotaTitle(state){
    const title='账号设置 · '+user().name;
    if(state==='unlimited')return title+' · 站长 · 不限篇数';
    if(state!=='ready')return title;
    return title+' · 此 IP 今日共享额度剩余 '+percentLeft()+'%'+(S.quota.siteRemaining===0?' · 全站今日额度已用完':'');
  }
  function cooldownLabel(wait){
    return wait?timerText(wait)+' 后可提交':'可提交';
  }
  function quotaCard(state){
    if(state==='unlimited')return '<strong>站长 · 不限篇数</strong><p>共享 AI 无需等待。每次 1 篇，全站暂停时不可用。</p>';
    if(state!=='ready'){
      const info={
        loading:'正在核对今日共享额度…',
        address:'无法确认当前 IP，共享 AI 暂不可用。',
        off:'共享 AI 未开启或暂不可用。',
        unknown:'暂时无法读取共享额度。'
      };
      return `<strong>共享 AI 额度</strong><p>${info[state]}${state==='loading'?'':'可改用个人 Key。'}</p>`;
    }
    const q=S.quota,wait=Math.min(waitLeft(),q.interval);
    const exhausted=!q.remaining?'此 IP 今日额度已用完':q.siteRemaining===0?'全站今日额度已用完':'';
    const siteLimit=Number.isSafeInteger(q.siteRemaining)&&q.siteRemaining>0&&q.siteRemaining<q.remaining;
    return `<div class="account-quota-row"><strong>此 IP 今日共享额度</strong><b>剩余 ${percentLeft()}%</b></div>
      <progress aria-label="此 IP 今日共享额度剩余" value="${q.remaining}" max="${q.limit}"></progress>
      <div class="account-quota-row"><span>已用 ${q.used} 篇 · 剩余 ${q.remaining} 篇</span><span>北京时间 00:00 重置</span></div>
      ${exhausted?`<p class="account-quota-warning">${exhausted}。可改用个人 Key。</p>`:`
        <div class="account-quota-row account-quota-next"><strong>每 ${q.interval/60} 分钟可提交一篇</strong><b id="accountQuotaWait">${cooldownLabel(wait)}</b></div>
        <progress aria-label="共享 AI 提交间隔进度" id="accountQuotaTimer" value="${q.interval-wait}" max="${q.interval}"></progress>
        ${siteLimit?`<p class="account-quota-warning">全站今日仅剩 ${q.siteRemaining} 篇。</p>`:''}`}
      <p>校园网内使用同一公网 IP 的用户共用额度和提交间隔。个人 Key 不占用共享额度。</p>`;
  }
  let lastQuota;
  function paintQuota(){
    if(!user())return;
    const state=quotaState(),badge=$('#accountQuotaBadge'),panel=$('#accountQuota');
    if(lastQuota!==S.quota||(badge&&badge.dataset.state!==state)||(panel&&panel.dataset.state!==state)){
      if(badge){
        badge.innerHTML=quotaIcon(state);badge.dataset.state=state;
        const btn=badge.closest('button');
        btn.title=quotaTitle(state);btn.setAttribute('aria-label',btn.title);
      }
      if(panel){panel.innerHTML=quotaCard(state);panel.dataset.state=state;}
      lastQuota=S.quota;
    }
    if(!panel||state!=='ready')return;
    const bar=$('#accountQuotaTimer');
    if(!bar)return;
    const wait=Math.min(waitLeft(),S.quota.interval);
    if(bar.value!==S.quota.interval-wait){
      bar.value=S.quota.interval-wait;
      $('#accountQuotaWait').textContent=cooldownLabel(wait);
    }
  }
  function button(){
    const name=user()?.name;
    const label=name||(!profile&&!identityError?'…':'登录');
    const state=name?quotaState():'';
    const title=name?quotaTitle(state):'登录或注册';
    const badge=name?`<i id="accountQuotaBadge" data-state="${state}">${quotaIcon(state)}</i>`:icon('user',16);
    return `<button class="account-btn ${name?'signed-in':''}" data-action="account-open" aria-label="${esc(title)}" title="${esc(title)}" ${!profile&&!identityError||S.busy?'disabled':''}>${badge}<span>${esc(label)}</span></button>`;
  }
  function emailFields(notices=false){
    queueMicrotask(syncCodeButton);
    return `<label>${notices?'原注册邮箱':'邮箱'}<input id="accountEmail" type="email" name="email" autocomplete="email" autocapitalize="none" spellcheck="false" maxlength="254" required></label>
      <label for="accountCode">邮箱验证码</label>
      <div class="account-code">
        <input id="accountCode" type="text" name="code" placeholder="6 位数字" autocomplete="one-time-code" inputmode="numeric" maxlength="6" aria-describedby="codeStatus" required>
        <button id="sendAccountCode" type="button" class="btn outline" data-action="account-code">发送验证码</button>
      </div>
      <p id="codeStatus" class="quiet" role="status">${notices?'只能验证原注册邮箱。':'验证码 5 分钟内有效。每个邮箱可注册一个账号。'}</p>`;
  }
  function noticeControls(d){
    const subscribed=user().notices===true;
    if(!subscribed&&user().canSubscribe!==true)return '';
    return `<details class="account-notices" ${d.noticeOpen?'open':''}>
      <summary>站长邮件通知<span>${subscribed?'已订阅':'未订阅'}</span></summary>
      ${subscribed?`<p class="quiet">退订后会停止接收站长邮件，并移除通知收件地址。</p>
        <button class="btn outline block" data-action="account-unsubscribe">退订并移除地址</button>`:
        `<form id="noticeForm" method="post" novalidate>
          ${emailFields(true)}
          <button type="submit" class="btn primary">验证并订阅</button>
        </form>`}
    </details>`;
  }
  function accountDialog(d){
    const head=title=>`<div class="dialog-head"><h2 class="dialog-title" id="accountTitle">${title}</h2>${cancelIcon()}</div>`;
    const error='<p id="accountError" class="inline-error" role="alert" hidden></p>';
    let body;
    if(user()){
      const state=quotaState();
      body=`${head(esc(user().name))}
        <section id="accountQuota" data-state="${state}" aria-label="共享 AI 额度">${quotaCard(state)}</section>
        <p class="desc">账号保留最近 10 条复核摘要。管理员可查最近 30 天的复核记录，包括 IP 和对话。</p>
        <button class="btn outline block" data-action="nav-history">${icon('history')}查看复核记录</button>
        ${noticeControls(d)}
        <p class="dialog-meta">退出将清除本页的个人 Key、待复核材料和当前报告，并恢复游客记录。</p>${error}
        <div class="dialog-actions"><button class="btn outline" data-action="account-logout">退出登录</button></div>`;
    }else if(d.waiting){
      body=head('登录 PaperLens')+'<p class="desc" role="status">正在确认登录状态…</p>';
    }else if(!profile||!profile.enabled||!safe()){
      const msg=!profile?'暂时无法确认登录状态。':!safe()?'请通过 HTTPS 或本机地址登录。':'此站点暂未开启账号功能。';
      body=`${head('登录 PaperLens')}<p class="desc">${msg}可继续浏览广场，登录后才能复核。</p>
        <div class="dialog-actions"><button class="btn outline" data-action="close-dialog">关闭</button>${!profile?'<button class="btn primary" data-action="account-retry">重试</button>':''}</div>`;
    }else{
      const available=profile.registrationEnabled===true;
      const register=d.register===true&&available;
      const verify=register?emailFields()+'<label class="notice-opt"><input type="checkbox" id="accountNotices" autocomplete="off">接收站长邮件通知（可选，随时退订）</label>':'';
      const warning=S.report||personalKey;
      body=`${head(register?'注册 PaperLens':'登录 PaperLens')}
        <p class="desc">${d.expired?'登录已过期，请重新登录。':d.forReview?'复核需要登录。首次使用请注册账号，登录后继续。':d.welcome?'首次登录有操作引导。也可以先关闭窗口，逛逛论文广场。':'账号可保存最近 10 条复核摘要。'}</p>
        <form id="accountForm" method="post" novalidate>
          <label>用户名<input id="accountName" name="username" autocomplete="username" spellcheck="false" autocapitalize="none" maxlength="48" required></label>
          ${register?'<p class="quiet">2–24 个汉字、英文字母、数字、下划线或短横线。英文不分大小写。</p>':''}
          <label>密码<input id="accountPassword" name="password" type="password" autocomplete="${register?'new-password':'current-password'}" maxlength="256" required></label>
          ${register?'<p class="quiet">10–128 个字符，不能全为空格。</p>':''}
          ${verify}
          ${warning?'<p class="dialog-meta">登录后将清除个人 Key 和当前报告。需要的报告请先导出。</p>':''}
          ${error}<button class="btn primary" type="submit">${register?'注册并登录':'登录'}</button>
        </form>
        <div class="account-switch">${available?`${register?'已有账号？':'没有账号？'}<button class="linkish" data-action="account-switch">${register?'去登录':'注册账号'}</button>`:'邮箱验证暂未开通，暂时无法注册。'}</div>`;
    }
    return `<section class="dialog narrow account-dialog" role="dialog" aria-modal="true" aria-labelledby="accountTitle">${body}</section>`;
  }
  function showError(msg){
    const el=$('#accountError');if(!el)return;
    el.textContent=msg;el.hidden=!msg;
  }
  function readEmail(){
    const input=$('#accountEmail');
    const value=input.value.trim().toLowerCase();
    const [local,domain]=value.split('@');
    if(!local||!input.validity.valid||!domain?.includes('.')||local.length>64){
      showError('请输入有效的邮箱地址。');input.focus();return '';
    }
    return value;
  }
  function syncCodeButton(){
    clearTimeout(codeTimer);
    const btn=$('#sendAccountCode');
    if(!btn)return;
    const left=Math.ceil((nextCodeAt-Date.now())/1000);
    btn.disabled=sendingCode||left>0||!!S.dialog?.submitting;
    const delay=left>3600?Math.ceil(left/3600)+' 小时':left>120?Math.ceil(left/60)+' 分钟':left+' 秒';
    btn.textContent=sendingCode?'发送中…':left>0?delay+'后重发':nextCodeAt?'重新发送':'发送验证码';
    $('#accountEmail').readOnly=sendingCode;
    const submit=$('#accountForm button[type="submit"]')||$('#noticeForm button[type="submit"]');
    if(submit)submit.disabled=sendingCode||!!S.dialog?.submitting;
    if(left>0)codeTimer=setTimeout(syncCodeButton,left>120?Math.min(left-120,30)*1000:1000);
  }
  async function sendCode(){
    if(!safe()||S.dialog?.type!=='account'||sendingCode||nextCodeAt>Date.now())return;
    const notices=!!user();
    if(notices?(user().canSubscribe!==true||user().notices===true):(!profile?.registrationEnabled||!S.dialog.register))return;
    const email=readEmail();if(!email)return;
    const field=$('#accountEmail'),status=$('#codeStatus');
    showError('');sendingCode=true;syncCodeButton();
    status.textContent='正在发送验证码…';
    try{
      const data=await api(notices?'notices/code':'register/code',{email},AbortSignal.timeout(20000));
      nextCodeAt=Date.now()+(Number(data?.retryAfter)||60)*1000;
      if(field!==$('#accountEmail'))return;
      status.textContent='验证码已发送，5 分钟内有效。没收到请检查垃圾邮件。';
      const code=$('#accountCode');code.value='';code.focus();
    }catch(e){
      if(notices&&e.status===401)return expired();
      if(e.status===429&&e.retryAfter>0)nextCodeAt=Date.now()+e.retryAfter*1000;
      if(field!==$('#accountEmail'))return;
      status.textContent='';
      showError(e.status?e.message:'无法确认是否发送成功，请检查收件箱或稍后重试。');
    }finally{sendingCode=false;syncCodeButton();}
  }
  document.addEventListener('input',e=>{
    if(e.target.id!=='accountEmail')return;
    $('#accountCode').value='';
    $('#codeStatus').textContent=user()?'只能验证原注册邮箱。':'验证码 5 分钟内有效。每个邮箱可注册一个账号。';
    showError('');
  });
  async function submit(path,body){
    const d=S.dialog;
    if(!d||d.submitting)return;
    d.submitting=true;showError('');
    const controls=$('#overlay').querySelectorAll('button,input');
    for(const el of controls)el.disabled=true;
    const btn=$('#accountForm button[type="submit"]')||$('#overlay [data-action="account-logout"]');
    const label=btn.textContent;btn.textContent='请稍候…';
    try{
      const signedIn=await api(path,body,AbortSignal.timeout(18000));
      if(path==='logout'||user()||!signedIn?.name)return reloadIdentity(true);
      // Preserve only the current draft when moving from a guest to a verified account.
      personalKey='';S.report=null;S.history=[];S.historyQuery='';S.context=null;S.pending=null;
      if(S.page==='result')S.page='home';
      channel?.postMessage('identity');
      // Finish reading the new account's quota before resuming a guest's draft.
      await Promise.all([init(),syncQuota(true)]);
      if(!user()||user().name!==signedIn.name)return reloadIdentity();
      if(S.dialog!==d)return reloadIdentity();
      S.dialog=null;render();
      if(window.PaperGuide?.ready(d.resume))return;
      if(d.resume)d.resume();
      else toast('已登录 '+user().name);
    }catch(e){
      d.submitting=false;
      if(S.dialog!==d)return;
      for(const el of controls)el.disabled=false;
      btn.textContent=label;
      showError(e.status?e.message:'账号服务连接中断，请检查网络后重试。');
      if(path==='register'){
        syncCodeButton();
        if(e.message?.includes('验证码'))$('#accountCode').select();
      }else{
        const input=$('#accountPassword');if(input){input.value='';input.focus();}
      }
    }
  }
  async function setNotices(subscribe){
    const d=S.dialog,member=user();
    if(!member||d?.type!=='account'||d.submitting||sendingCode||!safe()||
      (subscribe?(member.canSubscribe!==true||member.notices===true):member.notices!==true))return;
    const data={};
    if(subscribe){
      data.email=readEmail();if(!data.email)return;
      data.code=$('#accountCode').value.trim();
      if(!/^\d{6}$/.test(data.code)){
        showError('请输入邮件中的 6 位数字验证码。');$('#accountCode').focus();return;
      }
    }
    const controls=$('#overlay').querySelectorAll('button,input');
    const button=subscribe?$('#noticeForm button[type="submit"]'):$('[data-action="account-unsubscribe"]');
    const label=button.textContent;
    d.submitting=true;showError('');
    for(const el of controls)el.disabled=true;
    button.textContent='正在更新…';
    try{
      await api(subscribe?'notices/subscribe':'notices/unsubscribe',data,AbortSignal.timeout(18000));
      const current=await api('me',null,AbortSignal.timeout(10000));
      if(current?.user?.name!==member.name)return reloadIdentity();
      profile=current;
      if(S.dialog!==d)return;
      d.submitting=false;d.noticeOpen=true;renderOverlay();
      $('.account-notices summary')?.focus();
      if(current.user.notices!==subscribe)return showError('订阅状态已变更，请核对当前状态。');
      toast(subscribe?'已订阅站长邮件通知':'已退订并移除通知地址');
    }catch(e){
      if(e.status===401)return expired();
      if(S.dialog!==d)return;
      d.submitting=false;
      for(const el of controls)el.disabled=false;
      button.textContent=label;
      syncCodeButton();
      showError(e.status?e.message:'暂时无法确认订阅状态，请刷新后查看。');
    }
  }
  document.addEventListener('submit',e=>{
    if(e.target.id==='noticeForm'){e.preventDefault();return setNotices(true);}
    if(e.target.id!=='accountForm')return;
    e.preventDefault();
    if(S.dialog?.type!=='account'||S.dialog.submitting||user()||!profile?.enabled||!safe())return;
    const name=$('#accountName').value.normalize('NFKC').trim();
    const password=$('#accountPassword').value;
    if(!/^[a-zA-Z0-9_\-\p{Script=Han}]{2,24}$/u.test(name)||/^sk-[a-z0-9_-]{12,}$/i.test(name)){
      showError('用户名需为 2–24 个汉字、英文字母、数字、下划线或短横线。');
      return $('#accountName').focus();
    }
    if(!password.trim()||[...password].length<10||[...password].length>128){
      showError('密码需为 10–128 个字符，不能全为空格。');
      return $('#accountPassword').focus();
    }
    if(!S.dialog.register)return submit('login',{name,password});
    if(!profile.registrationEnabled||sendingCode)return;
    const email=readEmail();if(!email)return;
    const code=$('#accountCode').value.trim();
    if(!/^\d{6}$/.test(code)){
      showError('请输入邮件中的 6 位数字验证码。');
      return $('#accountCode').focus();
    }
    submit('register',{name,password,email,code,...($('#accountNotices')?.checked?{notices:true}:{})});
  });

  function historyNote(){
    if(!profile)return identityError?'暂时无法确认记录的归属。':'正在确认记录的归属…';
    if(user())return esc(user().name)+' · 账号内保留最近 10 条摘要，完整报告需单独导出。';
    return (S.history.length?'下方是此浏览器保留的旧版游客报告。':'')+(profile.enabled?'<button class="linkish" data-action="account-open">登录查看最近 10 条复核摘要</button>':'登录服务尚未启用。');
  }
  function historyState(){
    if(identityError||historyError)return `<div class="action-note">${esc(historyError||'登录状态暂不可用。')} <button class="linkish" data-action="account-retry">重试</button></div>`;
    if(!profile||historyBusy)return '<div class="fetching" role="status">正在读取记录…</div>';
    return '';
  }
  function summary(h){
    const source=({local:'上传材料',demo:'模拟样本',selection:'公开论文',doi:'论文编号'})[h.source]||'复核';
    const counts=[['纳入材料',h.papers],['复核线索',h.hits],['优先复核',h.priority],['数值',h.values],['图像对',h.pairs]];
    return `<section class="dialog medium" role="dialog" aria-modal="true" aria-label="复核摘要">
      <div class="dialog-head"><h2 class="dialog-title mid">${esc(h.title)}</h2>${cancelIcon()}</div>
      <p class="dialog-meta">${esc(h.when)} · ${esc(source)} · ${h.aiEnabled?'AI 辅助':'仅规则'}</p>
      <dl class="account-metrics">${counts.map(([label,value])=>`<div><dt>${label}</dt><dd>${num(value)}</dd></div>`).join('')}</dl>
      <p class="quiet">账号只保留摘要。完整内容请查看当时导出的报告。</p>
      <div class="dialog-actions"><button class="btn primary" data-action="close-dialog">关闭</button></div>
    </section>`;
  }
  async function clearHistory(){
    const d=S.dialog;
    if(!loaded()||d?.type!=='clear'||d.submitting)return;
    if(user()){
      d.submitting=true;
      const btn=$('#overlay [data-action="clear-now"]');
      btn.disabled=true;btn.textContent='正在清除…';
      try{
        await api('history/clear',{},AbortSignal.timeout(12000));
        historyRequest++;historyError='';historyBusy=false;channel?.postMessage('history');
      }catch(e){
        if(e.status===401)return expired();
        d.submitting=false;btn.disabled=false;btn.textContent='确认清除';
        return showError(e.status?e.message:'未能确认清除结果，请检查网络后重试。');
      }
    }else{
      storeLocal.remove(LS.history);S.report=null;
    }
    S.history=[];S.historyQuery='';S.dialog=null;render();toast('已清除复核记录');
  }
  function action(name){
    if(S.dialog?.submitting)return;
    switch(name){
      case 'account-open':S.dialog={type:'account'};renderOverlay();if(user())syncQuota();break;
      case 'account-switch':if(profile?.registrationEnabled){S.dialog.register=!S.dialog.register;renderOverlay();}break;
      case 'account-code':return sendCode();
      case 'account-unsubscribe':return setNotices(false);
      case 'account-logout':return submit('logout',{});
      case 'account-retry':
        if(S.dialog?.type==='account'){S.dialog.waiting=true;renderOverlay();return init();}
        closeDialog();return user()?loadHistory():init();
    }
  }
  function recorded(result){
    if(!user()||!S.record||!result.papers)return;
    if(result.historySaved===false)toast('账号摘要未保存，请及时导出报告');
    else channel?.postMessage('history');
    loadHistory();
  }
  return {init,loaded,user,requireReview,expired,storage,safe,button,paintQuota,action,accountDialog,historyNote,historyState,summary,clearHistory,recorded};
})();
