'use strict';
// One selected PDF stays in memory until a successful result or an account change.
const ReviewChat=(()=>{
  const notice='review-2026-12-v1';
  const empty=()=>({code:'',paper:null,file:null,focus:'',consent:false,auto:false,web:false,vision:true,save:true});
  function visualSettings(){
    if(!d.vision||!personalKey?.apiBase||!personalKey.protocol)return {};
    const {apiBase,model,protocol}=personalKey;
    return {personalVision:true,pageConsent:'personal-pages-v1',personalTarget:{apiBase,model,protocol}};
  }
  let d=empty(),timer,revision=0,preparing=false;
  function reset(){clearTimeout(timer);revision++;d=empty();preparing=false;}
  function open(p){
    if(p&&!p.code)return toast('这条旧收藏没有地址码，请在广场按题名重新检索。');
    if(p&&d.paper?.code!==p.code){reset();d.code=p.code;d.paper=p;}
    setPage('chat');
  }
  function guide(){
    return `<div class="pdf-intro">
      <div><b>先下载原文，再上传复核</b><span>在原文页获取 PDF，用本站地址码对应论文。</span></div>
      <button class="btn outline mini" data-action="open-tutorial">使用说明 ${icon('right',14)}</button>
    </div>`;
  }
  function downloadLink(p){
    const direct=p.oa&&p.pdfUrl&&/^https:\/\//i.test(p.pdfUrl);
    return `<a class="pdf-link" href="${safeUrl(direct?p.pdfUrl:p.url)}" target="_blank" rel="noopener noreferrer">${direct?'打开 PDF':'原文下载'} ${icon('arrow',13)}</a>`;
  }
  function emails(rows){
    return rows.map(x=>`<span>${esc(x.name)} <a href="mailto:${esc(x.email)}">${esc(x.email)}</a></span>`).join('　');
  }
  function facts(p,full=false){
    return `<div class="pub-facts${full?' expanded':''}">
      <div><span>作者</span><span class="pub-authors" title="${esc(p.authors||'')}">${esc(p.authors||'题录未提供')}</span></div>
      <div><span>联系方式</span><span class="pub-contacts">${p.contacts?.length?emails(p.contacts):(p.doi||p.source==='中国知网')&&p.code?`<button class="lookup" data-action="desk-contact" data-code="${esc(p.code)}">查公开邮箱</button> · `:'题录未提供 · '}<a target="_blank" rel="noopener noreferrer" href="${safeUrl(p.url)}">原文作者页 ${icon('arrow',12)}</a></span></div>
      ${p.code?`<div><span>地址码</span><button class="code-copy" data-action="desk-copy" data-code="${esc(p.code)}" title="复制本站地址码">${esc(p.code)} ${icon('copy',13)}</button></div>`:'<div>旧收藏请在广场重新搜索题名以获取地址码。</div>'}
    </div>`;
  }
  async function contact(button){
    const parent=button.parentElement;
    button.disabled=true;button.textContent='正在查询…';
    try{
      const rows=await api('contact',{code:button.dataset.code},AbortSignal.timeout(9800));
      if(!button.isConnected)return;
      const link=parent.querySelector('a');
      parent.innerHTML=rows.length?emails(rows)+' · ':'公开索引未提供 · ';
      if(link)parent.append(link);
    }catch{
      button.disabled=false;button.textContent='查询失败，重试';
    }
  }
  function title(){
    return d.paper?`<a target="_blank" rel="noopener noreferrer" href="${safeUrl(d.paper.url)}">${esc(d.paper.title)} ${icon('arrow',13)}</a>`:'';
  }
  function fileBox(){
    return d.file?`<div class="pdf-picked">${icon('doc',26)}<div><b>${esc(d.file.name)}</b><small>${(d.file.size/1048576).toFixed(2)} MB</small></div>
        <button data-action="desk-choose" class="flat-btn">替换</button><button data-action="desk-remove" class="icon-close" aria-label="移除文件">${icon('x',17)}</button></div>`:
        `<button id="choosePdf" data-action="desk-choose" type="button">${icon('paperclip',25)}
          <b>选择一份 PDF</b><span>或将文件拖到这里 · 最大 25 MB · 需有文字层</span></button>`;
  }
  function page(){
    const own=S.mode==='personal';
    const endpoint=personalKey?apiOrigin(personalKey.apiBase)+' · '+personalKey.model:'设置 API 与模型';
    return `<div class="page-scroll"><main class="pdf-work">
      <div class="pdf-heading"><h1>论文复核</h1><button class="flat-btn" data-action="open-tutorial">${icon('help',16)} 使用说明</button></div>
      <div class="pdf-form">
        <div id="composer" class="pdf-drop">${fileBox()}</div>
        <div class="pdf-head"><label for="paperCode">广场地址码</label><button data-action="plaza" class="flat-btn">去广场找论文 ${icon('right',14)}</button></div>
        <input id="paperCode" class="desk-input" value="${esc(d.code)}" placeholder="PL-XXXX-XXXX-XXXX" spellcheck="false" maxlength="26" autocomplete="off" aria-describedby="paperMatch">
        <div id="paperMatch" role="status">${title()}</div>
        <div class="pdf-head"><label for="reviewChatInput">查询要求 <span>选填</span></label><span id="focusLen">${Array.from(d.focus).length} / 20</span></div>
        <input id="reviewChatInput" class="desk-input" value="${esc(d.focus)}" maxlength="40" placeholder="例如，核对表 2 与结论是否一致" autocomplete="off" aria-describedby="focusLen">
        <div class="pdf-head"><b>复核方式</b><span>全文复算与跨页对照</span></div>
        <div class="desk-choice">
          <button aria-pressed="${!own}" data-action="desk-free">${icon('star',16)} 免费额度</button>
          <button aria-pressed="${own}" data-action="desk-own">${icon('cog',16)} 自带 API Key</button>
        </div>
        ${own?`<button class="desk-api" data-action="desk-own">${esc(endpoint)} ${icon('right',16)}</button><p class="desk-hint">全文和图表页会分批发送到你选择的接口，多次调用会分别计费。纯文本模型可在下方关闭读图。</p>`:
           `<div class="desk-quota"><span data-qdetail>${esc(quotaDetail())}</span><span data-ip-limit>${esc(ipQuotaLabel())}</span></div>`}
        <details class="desk-options"><summary>复核与导出选项</summary>
           <label><input type="checkbox" data-desk="vision" ${d.vision?'checked':''}>逐项读图表，按页分批核对（最多 24 批）</label>
           ${own?'':`
             <label><input type="checkbox" data-desk="web" ${d.web?'checked':''}>联网查方法与规范</label>`}
           <label><input type="checkbox" data-desk="auto" ${d.auto?'checked':''}>完成后自动下载 PPT</label>
           <label><input type="checkbox" data-desk="save" ${d.save?'checked':''}>在我的账号保留摘要（最近 10 条）</label>
        </details>
        <label class="desk-policy"><input type="checkbox" data-desk="consent" ${d.consent?'checked':''}>
          <span>我有权提交此文，同意本站将${'全文'+(d.vision?'及图表页（分批，最多 24 批）':'')}交给所选模型，并为排障和使用统计保存账号、IP、论文、提问及回复，限管理员查看，最多 30 天。本站不保存 PDF 原件和 Key。</span></label>
        <div id="deskError" role="alert" hidden></div>
        <button id="deskRun" data-action="desk-start" class="btn primary large">${Account.user()?'开始复核':'登录后复核'} ${icon('arrow',17)}</button>
      </div>
    </main></div>`;
  }
  function fail(text){
    const panel=$('#deskError');
    if(panel){panel.hidden=!text;panel.textContent=text||'';if(text)panel.scrollIntoView({block:'nearest'});}
    else if(text)toast(text);
  }
  function attach(files){
    if(files.length!==1)return toast('每次只接受一份 PDF，请重新选择。');
    const file=files[0].file;
    if(!file||!file.size||file.size>25*1024*1024||!/\.pdf$/i.test(file.name))return toast('请选择一份不超过 25 MB 的有效 PDF。');
    d.file=file;d.consent=false;
    if(S.page!=='chat')open();else render();
  }
  function matchState(message){
    const panel=$('#paperMatch');
    if(!panel)return;
    if(message)panel.textContent=message;else panel.innerHTML=title();
  }
  async function verify(){
    clearTimeout(timer);
    if(d.paper&&d.paper.code===d.code)return true;
    const id=++revision;
    const c=d.code.toUpperCase().replace(/[\s-]/g,'');
    if(!/^PL[A-F0-9]{12}$/.test(c)){
      matchState(d.code?'地址码格式应为 PL-XXXX-XXXX-XXXX':'');
      return false;
    }
    matchState('核对题名中…');
    try{
      const paper=await api('paper-code',{code:c},AbortSignal.timeout(8000));
      if(id!==revision)return false;
      d.paper=paper;d.code=paper.code;if($('#paperCode'))$('#paperCode').value=d.code;
      matchState();return true;
    }catch(error){if(id===revision)matchState(error.message);return false;}
  }
  function edit(t){
    if(t.id==='paperCode'){
      clearTimeout(timer);revision++;d.code=t.value.trim();d.paper=null;
      d.consent=false;const cb=$('[data-desk="consent"]');if(cb)cb.checked=false;
      matchState();timer=setTimeout(verify,320);
    }
    if(t.id==='reviewChatInput'){
      const chars=Array.from(t.value);d.focus=chars.slice(0,20).join('');
      if(t.value!==d.focus)t.value=d.focus;
      $('#focusLen').textContent=Array.from(d.focus).length+' / 20';
      if(chars.length>20)toast('查询要求最多 20 个字，已保留前 20 个字。');
    }
    if(t.dataset.desk&&Object.hasOwn(d,t.dataset.desk)&&t.type==='checkbox'){
      d[t.dataset.desk]=t.checked;
      if(t.dataset.desk==='vision'){d.consent=false;render();const more=$('.desk-options');if(more)more.open=true;}
    }
  }
  async function submit(){
    if(preparing||S.busy||!Account.requireReview(()=>open()))return;
    if(!d.file)return fail('请先选择一份 PDF。');
    if(!d.code)return fail('请输入论文广场或知网广场的地址码。');
    if(!d.consent)return fail('请阅读并勾选本次复核的数据使用说明。');
    if(S.mode==='personal'&&!personalKey)return action('desk-own');
    const current=d,button=$('#deskRun');
    preparing=true;button.disabled=true;fail('');
    try{
      if(!await verify())return fail('请核对地址码并确认对应题名。');
      const file=d.file,code=d.code;
      const data=await fileToBase64(file);
      if(current!==d||d.file!==file||d.code!==code||!d.consent||S.page!=='chat'||S.dialog||!button.isConnected)return;
      if(!/^JVBERi0/.test(data))return fail('文件头不是 PDF，请下载原文后再试。');
      const own=S.mode==='personal';
      if(own&&(!personalKey||d.focus.includes(personalKey.key)))return fail('请检查个人 API 设置。不要在提问中输入 Key。');
      if(!own&&(!S.quota?.available||(!S.quota.unlimited&&!S.quota.remaining)||S.quota.siteRemaining===0||waitLeft()))
        return fail(quotaDetail()+' 可改用自带 API Key。');
      S.returnPage='chat';S.context=null;S.pending=null;S.record=d.save;S.autoPpt=d.auto;
      S.runMode=own?'personal':'shared';
      return startTask('/api/analyze',{source:'local',mode:'rules',fullText:'preview',notice,paperCode:code,
        prepareVision:d.vision,...(own?visualSettings():{}),allowExcerpts:true,files:[{path:'paper.pdf',data}],reviewFocus:d.focus},'正在核对地址码和 PDF 全文');
    }catch(e){fail(e.message);}
    finally{preparing=false;button.disabled=false;}
  }
  function continueReview(msg){
    const own=S.runMode==='personal';
    if(!d.paper||!d.consent||msg.paperCode!==d.code||msg.format!=='PDF'||msg.papers?.length!==1||!msg.previewId||!msg.chars)
      throw Error('未能确认上传内容，未调用模型。');
    return startTask('/api/analyze',{mode:S.runMode,fullText:'confirm',previewId:msg.previewId,paperCode:d.code,
      notice,allowExcerpts:true,reviewFocus:d.focus,saveHistory:d.save,
      ...(own?{...personalKey,...visualSettings()}:{vision:d.vision&&!!msg.visionPages?.length,webSearch:d.web})},
      '复核全文 · '+msg.pageCount+' 页 · '+num(msg.chars)+' 字符');
  }
  function action(name,data={}){
    switch(name){
      case 'desk-start':return submit();
      case 'desk-copy':return copyText(data.code,'已复制广场地址码');
      case 'desk-contact':return contact(data.el);
      case 'desk-choose':return $('#fileInput').click();
      case 'desk-remove':d.file=null;d.consent=false;return render();
      case 'desk-free':d.consent=false;S.modeChosen=true;S.mode='shared';return render();
      case 'desk-own':
        if(!Account.requireReview(()=>action('desk-own')))return;
        d.consent=false;const consent=$('[data-desk="consent"]');if(consent)consent.checked=false;
        S.dialog={type:'settings',mode:'personal'};renderOverlay();return;
    }
  }
  return {revoke(){d.consent=false;},open,page,guide,downloadLink,facts,attach,reset,edit,continueReview,action,completed:reset};
})();
