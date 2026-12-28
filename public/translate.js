'use strict';
// Display only. Never replace the original records used for citations and review.
const PaperZH=(()=>{
  const choices={zh:'中文',dual:'双语',original:'原文'};
  const pref='pl.language',enabled='pl.local-zh.v1';
  const pair={sourceLanguage:'en',targetLanguage:'zh'};
  const memory=new Map(),pending=new Map(),calls=new Map();
  const available=Promise.resolve().then(()=>globalThis.Translator?.availability?.(pair)).catch(()=>null);
  let browserState,local=false,packSize=0,progress='',worker,requestId=0,native,ready,loading=false;
  let percent=null,downloading=false;
  let run=false,queued=false;
  const mode=()=>{const val=storeLocal.get(pref);return Object.hasOwn(choices,val)?val:'zh';};
  const usePack=()=>storeLocal.get(enabled)==='1';
  const allowed=t=>typeof t==='string'&&/[A-Za-z]{3}/.test(t)&&!/[\u4e00-\u9fff]{4}/.test(t);
  const {safe,split,join}=PaperReading;
  const current=node=>node.closest('.preview-layout')&&S.dialog?.original?'original':mode();
  available.then(value=>{browserState=value;if(value==='available'&&document.querySelector('[data-paper]'))refresh();else status();});

  function status(){
    const note=document.querySelector('[data-translation-info]');
    const start=document.querySelector('[data-action="enable-zh"]');
    const bar=document.querySelector('[data-zh-progress]');
    if(bar){
      bar.hidden=percent===null;
      bar.value=percent??0;
    }
    const canDownload=!packSize&&(browserState==='downloadable'||browserState==='downloading');
    const automatic=local||!!ready||browserState==='available'||!!(packSize&&usePack());
    if(note)note.textContent=progress||(local?'本站用离线引擎翻译公开题名和摘要。':ready||browserState==='available'?'此设备可离线翻译英文题名和摘要。':'已有中文题名会直接显示。其他英文内容可用本机语言包翻译。');
    if(start){
      start.hidden=!downloading&&((!loading&&automatic)||(!packSize&&!canDownload));
      start.disabled=loading&&!downloading;
      start.textContent=downloading?'暂停下载':loading?'正在启用…':canDownload?'启用浏览器内置翻译':progress?'重试离线翻译':'启用离线翻译 · 约 '+packSize+' MB';
      if(!automatic&&!progress&&!packSize&&!canDownload&&note)note.textContent='已显示内置中文题名。此设备暂时无法自动翻译其他内容。';
    }
    for(const b of document.querySelectorAll('[data-action="language"]')){
      const prompt=!automatic&&!usePack()&&(canDownload||packSize)&&mode()!=='original';
      b.querySelector('span').textContent=percent!==null?'翻译 '+percent+'%':prompt?'启用翻译':choices[mode()];
      b.title=progress||'阅读语言';
    }
    const preview=document.querySelector('[data-zh-status]');
    if(preview){
      const layout=preview.closest('.preview-content');
      const wait=layout.querySelector('[aria-busy="true"]');
      preview.textContent=S.dialog?.original||mode()==='original'?'原文':wait?progress||'正在翻译…':
        layout.querySelector('[lang="zh"]')?'译文仅供参考，术语和数值请核对原文':
        automatic?'保留原文，未取得可用译文':'可在广场上方启用翻译';
    }
  }
  function resetWorker(reason='离线翻译暂不可用，请重试。'){
    worker?.terminate();worker=null;ready=null;
    for(const c of calls.values()){clearTimeout(c.timer);c.reject(Error(reason));}
    calls.clear();
  }
  function send(args){
    if(!worker){
      worker=new Worker('/zh/worker.js',{type:'module'});
      worker.onmessageerror=worker.onerror=()=>resetWorker('翻译组件无法启动，请用新版浏览器重试。');
      worker.onmessage=({data:m})=>{
        const job=calls.get(m.id);if(!job)return;
        if(m.type==='progress'){
          job.arm();
          percent=Math.round(m.progress);
          downloading=!!m.total&&m.loaded<m.total;
          const mb=n=>(n/1e6).toFixed(1);
          progress=m.total?(m.retry?'连接中断，正在重试 '+m.retry+'/2 · ':'下载翻译包 · ')+mb(m.loaded)+' / '+mb(m.total)+' MB'
            :percent>=95?'正在启动翻译引擎…':percent>=90?'正在校验翻译包…':'正在连接翻译包…';
          status();return;
        }
        calls.delete(m.id);clearTimeout(job.timer);
        if(m.type==='error')job.reject(Error(m.error));else job.resolve(m.text);
      };
    }
    return new Promise((resolve,reject)=>{
      const id=++requestId;
      // A slow connection can take many minutes. Only time out a stalled job.
      const job={resolve,reject,arm(){
        clearTimeout(job.timer);
        job.timer=setTimeout(()=>resetWorker(args.type?'翻译包长时间无进展，请检查网络后重试。':'翻译超时，已保留原文。'),args.type?100000:35000);
      }};
      calls.set(id,job);job.arm();
      worker.postMessage({id,...args});
    });
  }
  async function useNative(){
    let timer;
    const ctrl=new AbortController();
    const arm=()=>{clearTimeout(timer);timer=setTimeout(()=>ctrl.abort(),100000);};
    try{
      arm();
      native=await Translator.create({...pair,signal:ctrl.signal,monitor:m=>m.addEventListener('downloadprogress',e=>{
        arm();percent=Math.round(e.loaded*100);progress='下载浏览器语言包 '+percent+'%';status();
      })});
    }catch{
      browserState=null;
      throw Error('浏览器翻译未能启动，请重试。');
    }finally{clearTimeout(timer);}
  }
  async function initialize(explicit=false){
    if(ready){await ready;return true;}
    try{
      if(browserState==='available'||explicit&&!packSize&&['downloadable','downloading'].includes(browserState)){
        ready=useNative();
      }else if(packSize&&(usePack()||explicit)){
        ready=send({type:'warmup'});
      }else return false;
      await ready;progress='';return true;
    }catch(e){
      resetWorker();storeLocal.remove(enabled);
      progress=/^(翻译|浏览器|请用新版|离线|本地翻译|已暂停)/.test(e.message)?e.message:'翻译组件无法启动，请用新版浏览器重试。';
      return false;
    }finally{percent=null;downloading=false;status();}
  }
  async function enable(){
    if(downloading){
      resetWorker('已暂停下载。重试时会复用已缓存的分片。');
      return;
    }
    if(loading)return;
    loading=true;progress='准备离线翻译…';status();
    try{
      if(await initialize(true)){
        storeLocal.put(enabled,'1');
        if(mode()==='original')storeLocal.put(pref,'zh');
        if(S.dialog?.type==='language')closeDialog();
        toast('已启用本机翻译');refresh();
      }else toast(progress||'本机翻译不可用');
    }catch{toast('语言包未能加载，已保留原文');}
    finally{loading=false;status();}
  }
  function write(node,record,translated){
    const view=current(node),src=record[node.dataset.part];
    node.nextElementSibling?.classList.contains('zh-source')&&node.nextElementSibling.remove();
    node.removeAttribute('aria-busy');
    node.textContent=view==='original'||!translated?src:translated;
    if(!translated||view==='original'){node.removeAttribute('lang');return;}
    node.lang='zh';node.title=src;
    if(view==='dual'){
      const copy=document.createElement('span');copy.className='zh-source';copy.lang='en';copy.textContent=src;
      node.after(copy);
    }
  }
  async function inBrowser(src){
    const units=split(src),out=[];
    for(const {text} of units){
      const parts=text.match(/.{1,450}(?:\s|$)|\S{1,450}/gs)||[text];
      const translated=[];
      for(const part of parts){
        if(!part.trim())continue;
        const zh=native?await native.translate(part):await send({text:part});
        translated.push(safe(part,zh)?zh:part);
      }
      out.push(translated.join(' ').trim());
    }
    const result=join(units,out);
    return safe(src,result)?result:'';
  }
  function updateTargets(item,zh){
    if(zh){
      if(memory.size>=1500)memory.delete(memory.keys().next().value);
      memory.set(item.src,zh);
    }
    for(const el of item.nodes)if(el.isConnected)write(el,item.record,zh);
  }
  async function processQueue(){
    if(run)return;
    run=true;
    try{
      while(pending.size){
        const active=[...pending.values()].filter(job=>[...job.nodes].some(n=>n.isConnected&&current(n)!=='original'));
        if(!active.length){pending.clear();break;}
        const job=active.find(j=>j.part==='abstract')||active[0];
        const server=local&&/^W\d+$/.test(job.record.ref);
        const list=server&&job.part==='title'?active.filter(j=>j.part==='title'&&/^W\d+$/.test(j.record.ref)).slice(0,8):[job];
        let results={};
        try{
          if(server)results=(await api('zh',{ids:list.map(j=>j.record.ref),part:job.part},AbortSignal.timeout(30000))).result;
          else if(await initialize()!==false)results[job.record.ref]=await inBrowser(job.src);
        }catch{if(!progress)progress='翻译暂不可用，已保留原文';}
        for(const item of list){
          pending.delete(item.src);
          const zh=results[item.record.ref];
          updateTargets(item,safe(item.src,zh)?zh:null);
        }
        status();
      }
    }finally{run=false;}
  }
  function inspect(node){
    if(!node.isConnected||node.closest('[hidden]'))return;
    const record=node.closest('.preview-layout')?S.dialog?.paper:listRows()[Number(node.dataset.paper)];
    if(!record)return;
    const part=node.dataset.part,src=record[part];
    if(!allowed(src))return;
    const translated=(part==='title'&&record.titleZh)||memory.get(src);
    write(node,record,translated);
    if(translated||current(node)==='original')return;
    if(!local&&!usePack()&&!ready&&browserState!=='available')return;
    node.setAttribute('aria-busy','true');
    if(!pending.has(src))pending.set(src,{part,record,src,nodes:new Set()});
    pending.get(src).nodes.add(node);
    if(!queued){queued=true;queueMicrotask(()=>{queued=false;processQueue();});}
  }
  const watch=typeof IntersectionObserver==='function'?new IntersectionObserver(entries=>{
    for(const e of entries)if(e.isIntersecting){watch.unobserve(e.target);inspect(e.target);}
    status();
  },{rootMargin:'750px'}):null;
  function refresh(container=document){
    if(S.listing){
      local=!!S.listing.localTranslation;packSize=Number(S.listing.webTranslation)||0;
    }
    if(container===document)watch?.disconnect();
    for(const node of container.querySelectorAll('[data-part][data-paper]')){
      if(node.closest('.preview-layout')||!watch||mode()==='original'||node.lang==='zh'||node.getBoundingClientRect().top<window.innerHeight+100)inspect(node);
      else watch.observe(node);
    }
    status();
  }
  function settings(head){
    return `<section class="dialog language-panel" role="dialog" aria-modal="true" aria-label="阅读语言">
      ${head('阅读语言')}
      <div class="zh-options">${Object.entries(choices).map(([key,label])=>`<button data-action="set-language" data-value="${key}" aria-pressed="${mode()===key}">${label}</button>`).join('')}</div>
      <p data-translation-info aria-live="polite"></p>
      <progress hidden data-zh-progress aria-label="离线翻译加载进度" max="100" value="0" style="width:100%;height:8px;accent-color:var(--ink)"></progress>
      <button hidden data-action="enable-zh" class="btn primary"></button>
      <p>英译中不使用 API Key，也不扣复核额度。复核和导出始终使用原文。</p>
    </section>`;
  }
  function select(key){
    if(!Object.hasOwn(choices,key))return;
    storeLocal.put(pref,key);
    if(key!=='original'&&!local&&!ready&&!usePack()&&browserState!=='available'&&(packSize||browserState==='downloadable'))renderOverlay();
    else closeDialog();
    refresh();
  }
  return {mode,choices,refresh,status,settings,select,enable};
})();
