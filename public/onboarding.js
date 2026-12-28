'use strict';
// This layer only points to existing controls. The optional example is the
// same rules-only demonstration available from Help.
window.PaperGuide=(()=>{
  const steps=[
    ['.campus-panel, .global-query','找到论文','选择高校，或搜索作者、学校、关键词。中文期刊也可在知网广场查找。'],
    ['.pdf-link, #plazaStream','从原文下载 PDF','点原文或打开 PDF，下载有权使用的全文。需要学校权限时，请通过图书馆访问。'],
    ['.code-copy, #plazaStream','带上广场地址码','点“上传复核”自动带入地址码，也可复制卡片上的 PL 地址码。'],
    ['#composer, #paperCode','上传一篇论文','选择一份有文字层的 PDF，核对地址码对应的题名。可以填 20 字以内的要求。'],
    ['.desk-choice','选择免费或个人 API','查看额度及数据保存说明，再开始复核。默认复算全文、分批读图表、跨页查矛盾。'],
    ['[data-action="export-pptx"]','保存这份报告','展开清单核对差异和未读图表，再下载可编辑 PPT。账号只保存最近 10 条摘要。']
  ];
  let root,box,light,step=0,frame=0,observer,shown=false,prompted=false,restore,scrolled;
  const canUseDemo=()=>!!Account.user()&&!S.report&&!S.pending&&!S.selection.length&&!restore.resume;
  const visible=el=>el&&el.getClientRects().length&&getComputedStyle(el).visibility!=='hidden';
  function findTarget(){
    for(const selector of steps[step][0].split(', ')){
      const el=[...document.querySelectorAll('#app '+selector)].find(visible);
      if(el)return el;
    }
    return null;
  }
  const within=(v,min,max)=>Math.max(min,Math.min(max,v));
  function position(){
    frame=0;
    if(!root)return;
    const w=document.documentElement.clientWidth,h=innerHeight;
    const el=findTarget(),gap=16,margin=12;
    if(el&&scrolled!==el){
      scrolled=el;
      const scroll=el.closest('.page-scroll');
      if(scroll){
        const r=el.getBoundingClientRect(),p=scroll.getBoundingClientRect();
        const top=step===0?Math.min(120,p.height*.17):Math.min(65,p.height*.12);
        scroll.scrollTop+=r.top-p.top-top;
      }
    }
    const r=el?.getBoundingClientRect();
    const bw=box.offsetWidth,bh=box.offsetHeight;
    let x=(w-bw)/2,y=(h-bh)/2;
    light.hidden=true;
    if(r&&r.bottom>0&&r.top<h&&r.right>0&&r.left<w){
      const left=Math.max(6,r.left-5),right=Math.min(w-6,r.right+5);
      let top=Math.max(6,r.top-5),bottom=Math.min(h-6,r.bottom+5);
      const below=h-bottom>=top;
      if(below)bottom=Math.min(bottom,h-bh-gap-margin);
      else top=Math.max(top,bh+gap+margin);
      if(bottom-top>12){
        Object.assign(light.style,{left:left+'px',top:top+'px',width:(right-left)+'px',height:(bottom-top)+'px'});
        light.hidden=false;
        x=within((left+right-bw)/2,margin,w-bw-margin);
        y=below?bottom+gap:top-bh-gap;
      }
    }
    root.classList.toggle('pg-center',light.hidden);
    box.style.left=Math.round(x)+'px';box.style.top=Math.round(within(y,margin,h-bh-margin))+'px';
    root.classList.add('pg-ready');
  }
  function schedule(){
    if(!frame&&root)frame=requestAnimationFrame(position);
  }
  function show(){
    if(step<5&&S.page!==(step<3?'home':'chat'))setPage(step<3?'home':'chat');
    scrolled=null;
    const [,title,copy]=steps[step];
    const last=step===steps.length-1,canDemo=canUseDemo();
    const action=last?'回到广场':step===4?(canDemo?'打开免费示例':restore.resume?'继续刚才的操作':'完成'):'下一步';
    const n=canDemo||last?6:5;
    const detail=step===4&&canDemo?copy+' 接下来打开一份模拟报告，不扣额度。':copy;
    box.innerHTML=`<div class="pg-top"><span>PaperLens &nbsp; / &nbsp; ${step+1} / ${n}</span><button data-tour="skip">${last?'留在报告':'跳过'}</button></div>
      <div class="pg-meter" aria-hidden="true"><i style="width:${(step+1)*100/n}%"></i></div>
      <div class="pg-copy" aria-live="polite"><h2 id="pgTitle">${title}</h2><p>${detail}</p></div>
      <div class="pg-controls">${step&&!last?'<button data-tour="prev" class="btn outline">上一步</button>':''}
      <button data-tour="next" class="btn primary">${action} ${icon('right',16)}</button></div>`;
    position();
    box.querySelector('[data-tour=next]').focus({preventScroll:true});
  }
  function dismiss(){
    observer?.disconnect();cancelAnimationFrame(frame);frame=0;
    window.removeEventListener('resize',schedule);
    window.visualViewport?.removeEventListener('resize',schedule);
    document.removeEventListener('keydown',keys,true);
    document.querySelector('#app').inert=false;
    root.remove();root=null;box=null;light=null;scrolled=null;
  }
  function remember(){
    finishTour();
    const user=Account.user();
    if(!user||user.guideDone)return;
    user.guideDone=true;
    api('guide/complete',{},AbortSignal.timeout(8000)).catch(()=>{
      user.guideDone=false;
      toast('未能保存引导进度，下次登录可能再次显示。');
    });
  }
  function close(stay=false){
    dismiss();remember();
    if(!stay){
      S.advanced=restore.advanced;
      setPage(restore.page);
      const sc=document.querySelector('.page-scroll');
      if(sc)sc.scrollTop=restore.scroll;
      if(restore.resume){const resume=restore.resume;restore.resume=null;resume();return;}
    }
    const focus=stay?'[data-action="export-pptx"]':'[data-action="open-tutorial"]';
    [...document.querySelectorAll(focus)].find(visible)?.focus({preventScroll:true});
  }
  async function move(action){
    if(!root)return;
    if(action==='skip')return close(step===5);
    if(action==='prev'){if(step>0&&step<5){--step;show();}return;}
    if(action!=='next')return;
    if(step===5)return close();
    if(step===4){
      if(!canUseDemo())return close();
      dismiss();
      await runDemo();
      if(S.page!=='result'||S.report?.source!=='demo'||S.dialog||S.busy)return;
      step=5;mount();return;
    }
    ++step;show();
  }
  function keys(e){
    if(e.key==='Escape'||e.key==='ArrowRight'||e.key==='ArrowLeft'){
      e.stopImmediatePropagation();e.preventDefault();
      if(!e.repeat)move(e.key==='Escape'?'skip':e.key==='ArrowLeft'?'prev':'next');
    }else if(e.key==='Tab'){
      e.stopImmediatePropagation();e.preventDefault();
      const buttons=[...box.querySelectorAll('button')],i=buttons.indexOf(document.activeElement);
      buttons[(i+(e.shiftKey?-1:1)+buttons.length)%buttons.length].focus();
    }else e.stopPropagation();
  }
  function mount(){
    root=document.createElement('section');root.id='paperGuide';
    root.innerHTML='<div class="pg-light" aria-hidden="true"></div><div class="pg-card" role="dialog" aria-modal="true" aria-labelledby="pgTitle"></div>';
    document.body.append(root);
    box=root.querySelector('.pg-card');light=root.querySelector('.pg-light');
    root.addEventListener('click',e=>{e.stopPropagation();move(e.target.closest('[data-tour]')?.dataset.tour);});
    document.querySelector('#app').inert=true;
    document.addEventListener('keydown',keys,true);
    window.addEventListener('resize',schedule);
    window.visualViewport?.addEventListener('resize',schedule);
    observer=new MutationObserver(schedule);
    observer.observe(document.querySelector('#app'),{subtree:true,childList:true});
    show();
  }
  function start(resume){
    if(root||S.busy)return false;
    shown=true;step=0;
    restore={page:S.page,advanced:S.advanced,scroll:document.querySelector('.page-scroll')?.scrollTop||0,resume};
    S.advanced=false;
    setPage('home');mount();
    return true;
  }
  function ready(resume){
    if(S.busy||S.dialog||root||!Account.loaded())return false;
    if(!Account.user()){
      if(prompted)return false;
      prompted=true;
      S.dialog={type:'account',welcome:true};renderOverlay();
      return true;
    }
    if(Account.user().guideDone||shown)return false;
    return start(resume);
  }
  document.addEventListener('click',e=>{
    if(e.target.closest?.('#replayGuide')){e.stopImmediatePropagation();start();}
  },true);
  if(Account.loaded())ready();
  return {ready};
})();
