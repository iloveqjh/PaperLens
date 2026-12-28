'use strict';
/* ------------------------------------------------------------------ icons */
const PATHS = {
  user:'M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1',
  refresh:'M20 10a8 8 0 1 0-1 6M20 4v6h-6',
  multi:'M4 6l2 2 4-5 M4 16l2 2 4-5 M13 7h8 M13 17h8',
  sort:'M4 5h11M4 10h8M4 15h5M18 6v14m-4-4 4 4 4-4',
  school:'M2 8l10-5 10 5-10 5zM6 11v5c3 3 9 3 12 0v-5M22 8v8',
  computer:'M4 3h16q1 0 1 1v11q0 1-1 1H4q-1 0-1-1V4q0-1 1-1M12 16v5m-5 0h10',
  pulse:'M2 12h5l3-8 4 16 3-8h5',
  dna:'M5 2c-1 6 3 8 7 10s8 4 7 10M19 2c1 6-3 8-7 10s-8 4-7 10M6 5h12M8 8h8M6 19h12M8 16h8',
  atom:'M4 4C0 8 16 24 20 20S8 0 4 4ZM20 4C16 0 0 16 4 20S24 8 20 4ZM12 11v2',
  flask:'M9 3h6m-5 0v7l-6 9q-1 2 1 2h14q2 0 1-2l-6-9V3M8 14h8',
  people:'M15 19v-1a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v1m6-15a4 4 0 1 0 .01 8A4 4 0 0 0 9 4m7 0a4 4 0 0 1 0 8m1 2q4 0 4 5',
  layers:'M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
  sigma:'M18 7V4H6l7 8-7 8h12v-3',
  leaf:'M4 16C0 6 13 7 20 3c3 18-11 19-16 13zm-1 5 12-11',
  gear:'M8 8l-6 6 6 6M16 8l6 6-6 6M14 3l-4 18',
  grid:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  bookmark:'M6 3h12v18l-6-4-6 4z',
  filter:'M3 6h8 M15 6h6 M3 18h5 M12 18h9 M3 12h13 M20 12h1 M11 4v4 M16 10v4 M8 16v4',
  plus: 'M12,4 V20 M4,12 H20',
  new: 'M14,4 H6 Q3,4 3,7 V18 Q3,21 6,21 H17 Q20,21 20,18 V11 M10,14 L11,10 19,2 22,5 14,13 Z',
  side: 'M4,4 H20 Q22,4 22,6 V18 Q22,20 20,20 H4 Q2,20 2,18 V6 Q2,4 4,4 Z M9,4 V20',
  link: 'M10,13 A4,4 0 0 0 16,13 L20,9 A4.5,4.5 0 0 0 14,3 L11,6 M14,11 A4,4 0 0 0 8,11 L4,15 A4.5,4.5 0 0 0 10,21 L13,18',
  history: 'M3,10 A9,9 0 1 1 4,17 M3,4 V10 H9 M12,7 V12 L16,14',
  book: 'M3,5 Q7,3 12,6 Q17,3 21,5 V20 Q17,18 12,21 Q7,18 3,20 Z M12,6 V21',
  help: 'M3,12 A9,9 0 1 1 21,12 A9,9 0 1 1 3,12 M9,9 C9,5 16,6 15,10 Q15,11 12,13 L12,14 M12,17 L12,17.15',
  cog: 'M3,7 H7 M11,7 H21 M3,17 H13 M17,17 H21 M7,7 A2.4,2.4 0 1 1 11.8,7 A2.4,2.4 0 1 1 7,7 M12.2,17 A2.4,2.4 0 1 1 17,17 A2.4,2.4 0 1 1 12.2,17',
  key: 'M12,14 A6,6 0 1 1 16,16 L10,22 H3 V17 Z M16.5,7.5 L16.5,7.7 M7,18 V21',
  up: 'M12,20 V4 M5,11 L12,4 19,11',
  right: 'M4,12 H20 M13,5 L20,12 13,19',
  down: 'M6,9 L12,15 L18,9',
  check: 'M4,12 L9,17 20,6',
  x: 'M5,5 L19,19 M19,5 L5,19',
  sun: 'M7,12 A5,5 0 1 1 17,12 A5,5 0 1 1 7,12 M12,1 V3 M12,21 V23 M1,12 H3 M21,12 H23 M4,4 L5.5,5.5 M18.5,18.5 L20,20 M4,20 L5.5,18.5 M18.5,5.5 L20,4',
  moon: 'M20,16 A9,9 0 1 1 8,4 A9,9 0 0 0 20,16 Z',
  globe: 'M2.5,12 A9.5,9.5 0 1 1 21.5,12 A9.5,9.5 0 1 1 2.5,12 M2.5,12 H21.5 M12,2.5 C6,6 6,18 12,21.5 C18,18 18,6 12,2.5',
  doc: 'M5,3 H14 L19,8 V21 H5 Z M14,3 V8 H19 M9,12 H15 M9,16 H14',
  folder: 'M2,6 Q2,4 4,4 H9 L12,7 H20 Q22,7 22,9 V18 Q22,20 20,20 H4 Q2,20 2,18 Z M2,10 H22',
  pic: 'M5,3 H19 Q21,3 21,5 V19 Q21,21 19,21 H5 Q3,21 3,19 V5 Q3,3 5,3 M3,18 L9,12 13,16 16,13 21,18 M15,8 A1.3,1.3 0 1 1 17.6,8 A1.3,1.3 0 1 1 15,8',
  box: 'M3,5 H21 V19 H3 Z M3,10 H21 M10,5 V19',
  play: 'M6,4 L20,12 6,20 Z',
  save: 'M12,3 V15 M7,10 L12,15 17,10 M4,16 V21 H20 V16',
  search: 'M3,10 A7.5,7.5 0 1 1 18,10 A7.5,7.5 0 1 1 3,10 M16,16 L21,21',
  arrow: 'M7,17 L18,6 M7,6 H18 V17',
  back: 'M20,12 H4 M11,5 L4,12 11,19',
  copy: 'M9,9 H20 V21 H9 Z M6,16 H3 V3 H15 V6',
  star: 'M11,3 Q10,11 3,12 Q10,13 11,21 Q12,13 19,12 Q12,11 11,3 Z M19,2 V8 M16,5 H22',
  paperclip: 'M17,6 L8,15 A2,2 0 0 0 11,18 L20,9 A4,4 0 0 0 14,3 L4,13 A6,6 0 0 0 13,21 L21,13',
};
const MARK = 'M7,48 C7,25 25,7 48,7 H91 L78,20 H48 A28,28 0 0 0 20,48 V70 L7,83 Z M93,52 C93,75 75,93 52,93 H9 L22,80 H52 A28,28 0 0 0 80,52 V30 L93,17 Z M30,63 V48 A18,18 0 0 1 48,30 H63 Z M37,70 L70,37 V52 A18,18 0 0 1 52,70 Z';
function icon(name, size = 18, sw = 1.75) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${PATHS[name] || ''}"/></svg>`;
}
function mark(size = 30) {
  return `<svg class="mark" width="${size}" height="${size}" viewBox="0 0 100 100" fill="currentColor" aria-hidden="true"><path d="${MARK}"/></svg>`;
}
function esc(v) {
  return String(v === undefined || v === null ? '' : v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
/* ------------------------------------------------------------- constants */
const LS={theme:'paperlens.theme',tour:'paperlens.tour.v2.2',history:'paperlens.history.v1',favorites:'paperlens.saved.v2',filters:'paperlens.filters.v2'};
const storeLocal={
  get(k,d=''){try{return localStorage.getItem(k)??d;}catch(_){return d;}},
  array(k){try{const a=JSON.parse(this.get(k,'[]'));return Array.isArray(a)?a:[];}catch(_){return [];}},
  put(k,v){try{localStorage.setItem(k,v);return true;}catch(_){toast('浏览器没有足够空间，此次更改只在当前页面有效');return false;}},
  remove(k){try{localStorage.removeItem(k);}catch(_){}}
};
// Clear credentials persisted by early releases. No new credentials are ever persisted.
storeLocal.remove('paperlens.settings.v1');
const emptyFilters=()=>({query:'',kind:'',field:'',campusGroup:'',schoolId:'',organization:'',country:'',department:'',author:'',journal:'',from:'',to:'',sort:'new',via:'auto',oa:false});
const S={
  page:'home',layout:storeLocal.get('paperlens.layout')==='list'?'list':'tiles',collapsed:false,input:'',files:[],busy:false,jobTitle:'',progress:{percent:0,text:''},abort:null,
  report:null,reportId:'',reportWhen:'',viewFilter:'优先',showCount:24,history:[],
  methods:null,methodsError:false,methodsTab:'video',methodsQuery:'',historyQuery:'',dialog:null,menu:null,
  theme:storeLocal.get(LS.theme)==='light'?'light':'dark',doneTour:storeLocal.get(LS.tour)==='1',scrollReset:false,_lastPage:'',
  mode:'shared',modeChosen:false,quota:null,quotaAt:Date.now(),dir:null,dirError:false,filters:emptyFilters(),lastFilters:null,
  selection:[],saved:[],savedFilters:[],
  listing:null,searching:false,searchError:'',searchAbort:null,cursors:['*'],advanced:false,batch:false,sample:null,fresh:null,expanded:new Set(),autoPpt:false,saveResult:true,
  readable:null,readableError:'',pending:null,runMode:'',context:null,returnPage:'home',quickStep:0,fromSaved:false
};
// Keep the private key bound to its chosen endpoint, outside history and UI state.
let personalKey='';
const apiPresets=[
  {id:'deepseek',label:'DeepSeek',protocol:'chat',apiBase:'https://api.deepseek.com/v1',model:'deepseek-flash'},
  {id:'openai',label:'OpenAI',protocol:'responses',apiBase:'https://api.openai.com/v1',model:''},
  {id:'anthropic',label:'Anthropic',protocol:'anthropic',apiBase:'https://api.anthropic.com/v1',model:''},
  {id:'gemini',label:'Google Gemini',protocol:'gemini',apiBase:'https://generativelanguage.googleapis.com/v1beta',model:''},
  {id:'custom',label:'自定义接口',protocol:'chat',apiBase:'',model:''}
];
const apiProtocols=[['chat','OpenAI 兼容 · Chat'],['responses','OpenAI Responses'],['anthropic','Anthropic Messages'],['gemini','Gemini generateContent']];
const $=s=>document.querySelector(s);
const options=(pairs,value)=>pairs.map(([id,label])=>`<option value="${esc(id)}" ${id===value?'selected':''}>${esc(label)}</option>`).join('');
const simple=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/[\s·.\-‐,()]/g,'');
const showDate=()=>new Date(Date.now()+8*3600000).toISOString().slice(0,10);
const safeUrl=v=>/^https?:\/\//i.test(v||'')?esc(v):'#';
const num=n=>Number(n||0).toLocaleString('zh-CN');
const cancelIcon=()=>`<button class="icon-close" data-action="close-dialog" aria-label="关闭">${icon('x')}</button>`;
const modes={shared:'共享 AI',personal:'个人 Key',rules:'仅规则'};
const timerText=n=>Math.floor(n/60)+':'+String(n%60).padStart(2,'0');
const waitLeft=()=>S.quota?.unlimited===true?0:Math.max(0,(S.quota?.wait||0)-Math.floor((Date.now()-S.quotaAt)/1000));
const isLocal=()=>['localhost','127.0.0.1','[::1]'].includes(location.hostname);
const canSendKey=()=>Account.safe();
async function api(path,body,signal){
  const r=await fetch('/api/'+path,body?{method:'POST',referrerPolicy:'same-origin',redirect:'error',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal}:{signal});
  const json=await r.json().catch(()=>null);
  if(!r.ok||!json?.ok)throw Object.assign(Error(json?.error||'连接暂时中断，请再试一次。'),{
    status:r.status,retryAfter:Number(r.headers.get('Retry-After'))||0
  });
  return json.data;
}
function defaultMode(){
  if(!S.modeChosen)S.mode='shared';
}
function setQuota(q){
  if(!q)return;S.quota=q;S.quotaAt=Date.now();
  defaultMode();
  paintQuota();
}
let statusRequest;
function syncQuota(identityChanged=false){
  if(statusRequest&&!identityChanged)return statusRequest;
  if(identityChanged)S.quota=null;
  // A guest request may finish after login. Do not replace the new quota with it.
  const pending=api('quota',null,AbortSignal.timeout(9500))
    .catch(()=>({available:false,remaining:0}))
    .then(q=>{if(statusRequest===pending)setQuota(q);})
    .finally(()=>{if(statusRequest===pending)statusRequest=null;});
  statusRequest=pending;
  return pending;
}
function quotaLabel(){
  if(S.mode==='personal')return '个人 Key · 设置';
  const q=S.quota;
  if(!q)return '查看额度';
  if(!q.available)return '共享暂停 · 设置';
  if(q.unlimited===true)return '站长 · 不限篇数';
  return '共享剩 '+q.remaining+'/'+q.limit+' 篇'+(waitLeft()?' · '+timerText(waitLeft()):'');
}
function quotaDetail(){
  const q=S.quota;
  if(!q)return '正在核对共享额度…';
  if(!q.available)return '共享服务暂不可用。可用个人 API Key。';
  if(q.unlimited===true)return '站长 · 不限篇数';
  if(!q.remaining)return '今日共享额度已用完，北京时间零点重置。';
  if(q.siteRemaining===0)return '今日全站额度已用完，明天再试或用个人 Key。';
  if(waitLeft())return timerText(waitLeft())+' 后可用共享 AI，今天还剩 '+q.remaining+' 篇。';
  return '此 IP 今天还可复核 '+q.remaining+' 篇。'+(q.siteRemaining!==null&&q.siteRemaining<q.remaining?'全站还剩 '+q.siteRemaining+' 篇。':'');
}
function quotaBar(){return S.quota?.limit&&S.quota.unlimited!==true?100*S.quota.remaining/S.quota.limit:0;}
function ipQuotaLabel(){
  if(S.quota?.unlimited===true)return S.quota.available?'站长无需等待，每次 1 篇。全站暂停时不可用。':'共享服务暂不可用。';
  return S.quota?.limit?'站长预算有限，每个 IP 每天最多 '+S.quota.limit+' 篇，每 5 分钟可提交一篇，北京时间零点重置。':'每日额度以服务端为准。';
}
function paintQuota(){
  Account.paintQuota();
  document.querySelectorAll('[data-quota]').forEach(el=>{el.textContent=quotaLabel();});
  document.querySelectorAll('[data-qdetail]').forEach(el=>{el.textContent=quotaDetail();});
  document.querySelectorAll('[data-qbar]').forEach(el=>{el.style.width=quotaBar()+'%';el.parentElement.hidden=S.quota?.unlimited===true;});
  document.querySelectorAll('[data-ip-limit]').forEach(el=>{el.textContent=ipQuotaLabel();});
  updateConfirmation();
}
setInterval(()=>{
  if(S.busy){
    const t=$('#elapsed');if(t)t.textContent=timerText(Math.max(0,Math.floor((Date.now()-S.started)/1000)));
  }
  if(!document.hidden&&!S.busy&&Date.now()-S.quotaAt>60000)syncQuota();
  if(S.quota?.available&&S.quota.serverTime+Math.floor((Date.now()-S.quotaAt)/1000)>=S.quota.resetAt)syncQuota();
  paintQuota();
},1000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&Date.now()-S.quotaAt>45000)syncQuota();});
async function loadDirectory(){
  try{
    S.dir=await api('directory?v=22-cn-147');
    S.dirError=false;
    S.crests=new Map((S.dir.campuses||[]).map(x=>[x.id,x]));
    for(const row of S.dir.schools)row.text=simple([row.name,row.en,row.alias,row.py,row.id].join(' '));
    S.schoolsById=new Map(S.dir.schools.map(r=>[r.id,r]));
    S.schoolsRanked=[...S.dir.schools].sort((a,b)=>(b.weight||0)-(a.weight||0));
  }catch(_){S.dirError=true;}
  if(S.page==='home'&&!S.busy&&!S.dialog){
    const focused=document.activeElement?.id,pos=document.activeElement?.selectionStart;
    render();
    if(focused&&document.getElementById(focused)){
      const t=document.getElementById(focused);t.focus();
      if(pos!=null&&t.setSelectionRange)t.setSelectionRange(pos,pos);
    }
  }
}
function searchSchools(q,province=''){
  const s=simple(q),cc=S.filters.country;
  if(!S.dir)return [];
  const all=S.schoolsRanked.filter(x=>(!cc||cc==='CN'||x.cc===cc)&&(!province||province===x.province)&&x.text.includes(s));
  if(s)all.sort((a,b)=>schoolRank(a,s)-schoolRank(b,s));
  return all;
}
function schoolRank(x,s){
  if(simple(x.name)===s||x.id===s||simple(x.en)===s)return -2;
  if((x.alias||'').toLowerCase().split(' ').includes(s))return -1;
  if(x.name.startsWith(s)||x.py?.startsWith(s))return 0;
  return 1;
}
function chooseSchool(id){
  const x=S.schoolsById?.get(id);
  S.filters.schoolId=x?.id||'';S.filters.organization='';
  if(x&&S.filters.country&&S.filters.country!=='CN'&&S.filters.country!==x.cc)S.filters.country='';
}
function schoolName(f=S.filters){return S.schoolsById?.get(f.schoolId)?.name||f.organization||'';}
function searchLabel(f=S.filters){
  return [f.campusGroup,nameFor('fields',f.field),nameFor('kinds',f.kind),schoolName(f),f.department,f.author,f.query,f.journal,S.dir?.countries.find(r=>r.id===f.country)?.name,
    f.from||f.to?(f.from||'不限')+' 至 '+(f.to||'至今'):'',f.oa?'开放获取':''].filter(Boolean).join(' · ')||'全部论文';
}
function resetSearch(){
  S.searchAbort?.abort();S.searchAbort=null;S.searching=false;S.searchError='';S.filters=emptyFilters();S.listing=null;S.lastFilters=null;S.fresh=null;S.advanced=false;S.cursors=['*'];
}
function parseIntent(){
  const f=S.filters;
  let q=f.query.trim();
  if(!q||looksLikeId(q))return;
  if(S.dir&&!f.schoolId&&!f.organization){
    const candidates=S.dir.schools.filter(s=>q.includes(s.name)||(s.alias||'').split(' ').some(v=>v&&v.length>=2&&simple(v)===simple(q)));
    const hit=candidates.sort((a,b)=>b.name.length-a.name.length)[0];
    if(hit){chooseSchool(hit.id);q=q.includes(hit.name)?q.replace(hit.name,' '):'';}
  }
  if(!f.from&&!f.to){
    const d=/(20\d{2})年(?:\s*(\d{1,2})月)?/.exec(q)||/(?:^|\s)(20\d{2})(?:\s|$)/.exec(q);
    if(d){
      const y=Number(d[1]),m=Number(d[2]||0);
      if(m<=12){f.from=String(y)+'-'+String(m||1).padStart(2,'0')+'-01';f.to=new Date(Date.UTC(y,m||12,0)).toISOString().slice(0,10);q=q.replace(d[0],' ');}
    }
  }
  if(!f.department){
    const d=q.match(/(?:^|\s)([\u4e00-\u9fff]{1,14}(?:学院|学部|研究院|系))(?=\s|$)/);
    if(d){f.department=d[1];q=q.replace(d[1],' ');}
  }
  if(!f.author){
    const a=q.match(/(?:导师|作者|教授)[：:\s]*([\u4e00-\u9fff]{2,4})(?=\s|$)/)||q.match(/(?:^|\s)([\u4e00-\u9fff]{2,4})(?:教授|老师)(?=\s|$)/);
    if(a){f.author=a[1];q=q.replace(a[0],' ');}
    else if(/^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/i.test(q.trim())){f.author=q.trim();q='';}
  }
  if(!f.journal&&S.dir?.journals.includes(q.trim())){f.journal=q.trim();q='';}
  f.query=q.replace(/\s+/g,' ').trim();
}
function isBrowse(f){return ![f.query,f.organization,f.department,f.author,f.journal,f.country,f.from,f.to].some(Boolean);}
function initialView(f){return isBrowse(f)&&!f.campusGroup&&!f.schoolId&&!f.kind&&!f.field&&!f.oa&&f.sort==='new';}
function filteredSample(f){
  if(!S.sample||!isBrowse(f)||f.sort!=='new')return null;
  const items=[];
  for(const p of S.sample.items){
    if(f.field&&p.fieldId!==f.field||f.kind&&p.kindId!==f.kind||f.oa&&!p.oa)continue;
    const campuses=p.campuses?.filter(c=>(!f.schoolId||f.schoolId===c.id)&&(!f.campusGroup||crest(c.id)?.flags.includes(f.campusGroup)));
    if(campuses?.length)items.push({...p,campusId:campuses[0].id,campusName:campuses[0].name,campuses});
  }
  return items.length?{...S.sample,items,scanned:items.length,count:items.length}:null;
}
function feedTouched(){
  return S.page!=='home'||!!S.dialog||S.busy||!!S.selection.length||S.expanded.size>0||($('.plaza-scroll')?.scrollTop||0)>24;
}
function updateStream(){
  if(S.page!=='home'||S.busy)return;
  // Never tear down an in-progress filter, the user's key dialog or a text selection while loading.
  const body=$('#plazaStream');
  if(body){body.setAttribute('aria-busy',String(S.searching));body.innerHTML=renderListing();observeCovers();}
}
function installFeedScroll(){
  const view=$('.plaza-scroll');
  if(!view)return;
  // Two more pages can load as the reader scrolls. The explicit button is always available.
  view.addEventListener('scroll',()=>{
    const d=S.listing;
    if(S.dialog||S.advanced||S.busy||S.searching||S.searchError||!isBrowse(currentFilter())||!d?.more||d.sample||d.page%3===0)return;
    if(view.scrollTop>50&&view.scrollHeight-view.clientHeight-view.scrollTop<210)doSearch('next');
  },{passive:true});
}
function useUpdate(){
  if(!S.fresh)return;
  S.listing=S.fresh;S.fresh=null;S.expanded.clear();S.scrollReset=true;render();
}
function mergePages(previous,next){
  const items=previous.items.slice(),seen=new Set(items.map(p=>p.doi||p.ref));
  for(const p of next.items){
    const id=p.doi||p.ref;
    if(!seen.has(id)){items.push(p);seen.add(id);}
  }
  return {...next,items,scanned:previous.scanned+next.scanned};
}
async function doSearch(direction='start',custom=null){
  if(S.busy)return toast('当前正在复核，稍后可再次检索');
  if(custom){resetSearch();Object.assign(S.filters,custom);S.page='home';}
  const first=direction==='start',old=S.listing;
  if(!first&&(!old||S.searching||old.sample))return;
  if(first){
    const exact=searchSchools(S.filters.organization)[0];const v=simple(S.filters.organization);
    if(v&&exact&&schoolRank(exact,v)<0)chooseSchool(exact.id);
    parseIntent();
    if(S.filters.from&&S.filters.to&&S.filters.from>S.filters.to)return openWarn('请核对日期','起始日期应早于或等于结束日期。');
    S.filters.via='auto';
    if(!['CN','MO','HK','TW'].includes(S.filters.country))S.filters.country='';
    if(S.filters.schoolId&&S.filters.campusGroup&&!crest(S.filters.schoolId)?.flags.includes(S.filters.campusGroup))S.filters.campusGroup='';
    S.lastFilters={...S.filters};S.cursors=['*'];S.expanded.clear();
  }
  const f={...S.lastFilters},browse=isBrowse(f),page=first?1:Math.max(1,old.page+(direction==='next'?1:-1));
  const append=!first&&browse;
  if(!first&&!browse)f.via=old.via;
  $('#toast').classList.remove('show');S.searchAbort?.abort();const op=new AbortController();S.searchAbort=op;
  S.searching=true;S.searchError='';S.fresh=null;S.advanced=false;
  if(!append)S.batch=!!S.selection.length;
  S.scrollReset=!append;S.page='home';
  if(first)S.listing=filteredSample(f);
  if(!append){S.feedOffset=0;render();}else{const next=$('#plazaStream [data-action=next-page]');if(next){next.disabled=true;next.textContent='正在加载…';}}
  if(first&&initialView(f)&&!S.listing){
    api('plaza',null,op.signal).then(d=>{
      if(d?.sample)S.sample=d;
      if(d?.items?.length&&S.searchAbort===op&&!S.listing){S.listing=d;updateStream();}
    }).catch(()=>{ /* The live feed is requested independently. */ });
  }
  try{
    const data=await api('discover',{...f,browse:true,via:'openalex',page,cursor:S.cursors[page-1]||'*'},AbortSignal.any([op.signal,AbortSignal.timeout(54000)]));
    if(op!==S.searchAbort)return;
    if(append){
      S.listing=mergePages(old,data);
      if(f.sort==='new')S.listing.items.sort((a,b)=>b.date.localeCompare(a.date));
    }
    else if(first&&S.listing?.sample&&feedTouched()&&data.items.length)S.fresh=data;
    else S.listing=data;
    S.cursors[page]=data.next||'*';
  }catch(e){
    if(op!==S.searchAbort)return;
    if(first&&initialView(f)&&!S.listing&&!op.signal.aborted){
      try{const d=await api('plaza',null,op.signal);if(op!==S.searchAbort)return;if(d?.sample)S.sample=d;S.listing=d;}catch(_){}
    }
    if(op!==S.searchAbort)return;
    S.searchError=op.signal.aborted?'已停止检索。':e.name==='TimeoutError'?'公开索引响应较慢，请稍后重试或切换索引。':e.message;
  }finally{
    if(op===S.searchAbort){S.searchAbort=null;S.searching=false;updateStream();}
  }
}
function toggleFavorite(p){
  if(!Account.loaded())return toast('正在确认账号状态，请稍后重试');
  const at=S.saved.findIndex(x=>x.ref===p.ref);
  if(at>=0)S.saved.splice(at,1);
  else{
    if(S.saved.length>=150)return toast('收藏夹已满，请先导出并移除部分题录');
    // Verification expires with the server cache, not with the bookmark.
    const {fullStatus,fullChars,fullFormat,...bookmark}=p;
    S.saved.unshift(bookmark);
  }
  storeLocal.put(Account.storage(LS.favorites),JSON.stringify(S.saved));render();
}
function selected(p){return S.selection.some(x=>x.ref===p.ref||p.doi&&p.doi===x.doi);}
function selectPaper(p){
  if(!p)return;
  if(selected(p))S.selection=S.selection.filter(x=>x.ref!==p.ref&&(!p.doi||p.doi!==x.doi));
  else if(S.selection.length>=50)return toast('一次最多选 50 篇，AI 每次 1 篇');
  else S.selection.push(p);
  render();
}
function persistFilter(){
  if(!Account.loaded())return toast('正在确认账号状态，请稍后重试');
  const data={...S.filters},label=searchLabel(data);
  const uid=JSON.stringify(data);
  S.savedFilters=[{label,data},...S.savedFilters.filter(v=>JSON.stringify(v.data)!==uid)].slice(0,16);
  storeLocal.put(Account.storage(LS.filters),JSON.stringify(S.savedFilters));toast('筛选条件已保存在当前浏览器');render();
}
function listRows(){return S.page==='saved'?S.saved:S.listing?.items||[];}
function download(filename,content,mime='text/plain'){
  const url=URL.createObjectURL(new Blob([content],{type:mime+';charset=utf-8'})),a=document.createElement('a');
  a.href=url;a.download=filename;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);
}
function csvCell(v){
  let s=String(v??'').replace(/[\n\r\t]+/g,' ').replace(/"/g,'""');
  if(/^\s*[=+\-@]/.test(s))s="'"+s;
  return '"'+s+'"';
}
function listExport(type,records){
  const papers=records|| (S.selection.length?S.selection:listRows());
  if(!papers.length)return toast('先选择要导出的论文');
  if(type==='ris'){
    const line=(k,v)=>v?k+'  - '+String(v).replace(/[\r\n]+/g,' ')+'\r\n':'';
    const content=papers.map(p=>line('TY',({book:'BOOK','book-chapter':'CHAP',dissertation:'THES','conference-paper':'CPAPER',report:'RPRT',dataset:'DATA',preprint:'UNPB'}[p.kindId]||'JOUR'))+line('TI',p.title)+line('JO',p.journal)+line('PY',p.year)+line('DA',p.date)+line('DO',p.doi)+line('UR',p.url||p.links?.[0]?.url)+line('AB',p.abstract)+line('N1',p.authors?'作者（索引节选） '+p.authors:'')+'ER  - \r\n').join('\r\n');
    download('PaperLens-'+showDate()+'.ris',content,'application/x-research-info-systems');return;
  }
  const grid=[['题名','期刊','发表日期','文献类型','学科','作者（节选）','匹配作者与单位','DOI','PMID','OpenAlex','索引','开放获取','被引','原文链接','覆盖范围','AI 建议'],
    ...papers.map(p=>[p.title,p.journal,p.date||p.year,p.kind,p.field,p.authors,p.match,p.doi,p.pmid,p.openalex,p.source,p.oa?'是':'未标注',p.citedBy,p.url||p.links?.[0]?.url,p.note,p.aiReview?.question])];
  if(papers.some(p=>p.vision)){
    grid[0].push('图像助手（待核实）');
    papers.forEach((p,i)=>grid[i+1].push(PaperReading.visionSummary(p.vision)?.lines.join(' ')||''));
  }
  download('PaperLens-'+showDate()+'.csv','\ufeff'+grid.map(row=>row.map(csvCell).join(',')).join('\r\n'),'text/csv');
}
function looksLikeId(text) {
  return /(?:https?:\/\/|(?:^|\s|:)10\.\d{4,9}\/|^www\.|^\s*PMC\d+|^\s*PMID\s*[:：]|^\s*W\d{3,14}\b)/i.test(text || '');
}
function fmtWhen(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}   ${p(d.getHours())}:${p(d.getMinutes())}`;
}
function newId() { return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8); }
/* ---------------------------------------------------------------- toast */
let toastTimer = null;
function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 3800);
}
/* --------------------------------------------------------------- dialogs */
function closeDialog() {
  if(S.dialog?.submitting)return;
  if (S.dialog && S.dialog.type === 'tutorial') {
    finishTour();
  }
  if (S.dialog && S.dialog.type === 'settings') S.tutorialOnboarding = false;
  S.dialog = null;
  renderOverlay();
}
function openWarn(title, message, actionLabel) {
  S.dialog = { type: 'warn', title, message, actionLabel: actionLabel || '知道了' };
  renderOverlay();
}
function openTutorial() {
  if (S.busy) { toast('这次复核结束后就能打开引导'); return; }
  S.dialog = { type: 'tutorial' };
  renderOverlay();
}
function finishTour() {
  $('.first-hint')?.remove();
  S.doneTour = true;
  try { localStorage.setItem(LS.tour, '1'); } catch (_) { /* ignore */ }
}
function closeMenu(){S.menu=null;$('#menuLayer').innerHTML='';}
function renderMenu(){closeMenu();}
function openSettings(){
  if(S.busy)return toast('请先等本次复核结束');
  if(!Account.requireReview(openSettings))return;
  S.dialog={type:'settings',mode:S.mode==='personal'?'personal':'shared'};renderOverlay();syncQuota();
}
function updateConfirmation(){
  const d=S.dialog;
  if(d?.type!=='settings')return;
  const button=$('#confirmMode'),msg=$('#modeWarning');
  if(button)button.disabled=!!d.testing;
  if(msg){msg.textContent=d.error||'';msg.hidden=!msg.textContent;}
}
function apiTarget(){
  return {protocol:$('#apiProtocol').value,apiBase:$('#apiBase').value.trim(),model:$('#apiModel').value.trim()};
}
function apiOrigin(base){
  if(!/^https:\/\/[^/]/i.test(base)||/[\s\\?#]/.test(base)||/^https:\/\/[^/]*@/i.test(base)||base.length>2048)return '';
  try{
    const url=new URL(base);
    return url.port&&Number(url.port)<1024?'':url.origin;
  }catch{return '';}
}
function presetFor(target){
  return apiPresets.find(p=>p.apiBase===target.apiBase&&p.protocol===target.protocol)?.id||'custom';
}
function sameEndpoint(a,b){
  return a?.apiBase===b.apiBase&&a?.protocol===b.protocol;
}
function readPersonal(d){
  if(!canSendKey()||!Account.user())throw Error('请通过 HTTPS 或本机地址登录。');
  const target=apiTarget();
  if(!apiOrigin(target.apiBase))throw Error('请填写公网 HTTPS 接口地址，不要包含账号、查询参数或片段。');
  if(!target.model||target.model.length>200||!/^[-a-zA-Z0-9_.:+@~/]+$/.test(target.model))throw Error('请填写服务商提供的模型 ID，不要包含空格。');
  const key=$('#ownKey').value.trim()||(!d.endpointChanged&&sameEndpoint(target,personalKey)?personalKey.key:'');
  if(!/^[!-~]{8,2048}$/.test(key))throw Error('请填入当前接口的个人 Key，至少 8 个字符且不含空格。');
  if(target.apiBase.includes(key)||target.model.includes(key))throw Error('密钥只能填入个人 Key 栏。');
  return {...target,key};
}
function updateApiTarget(field){
  const d=S.dialog;
  if(d?.mode!=='personal'||!$('#ownKey'))return;
  if(field?.id==='apiPreset'){
    const preset=apiPresets.find(p=>p.id===field.value);
    $('#apiProtocol').value=preset.protocol;
    $('#apiBase').value=preset.apiBase;
    $('#apiModel').value=preset.model;
  }
  const target=apiTarget(),origin=apiOrigin(target.apiBase),input=$('#ownKey');
  if(d.target&&!sameEndpoint(target,d.target)){
    input.value='';
    d.endpointChanged=true;
  }
  d.target=target;
  $('#apiPreset').value=presetFor(target);
  const canReuse=!d.endpointChanged&&sameEndpoint(target,personalKey);
  input.placeholder=canReuse?'本页已填写，留空继续使用':d.endpointChanged?'请填写此接口对应的 Key':'粘贴个人 API Key';
  const label=$('#apiDestination');
  const model=/^[-a-zA-Z0-9_.:+@~/]+$/.test(target.model)?target.model:'请填写模型 ID';
  label.textContent=origin?'接收方  '+origin+'  ·  '+model:'请填写可信的公网 HTTPS 接口地址';
  if(field){
    d.error='';
    $('#testStatus').textContent='';
    updateConfirmation();
  }
}
async function testSettings(){
  const d=S.dialog;
  const el=$('#testKey');
  if(d?.mode!=='personal'||d.testing||!el||!Account.requireReview(openSettings))return;
  const inputs=document.querySelectorAll('.api-fields input,.api-fields select,.mode-dialog .choice,.api-fields button');
  const status=$('#testStatus');
  try{
    const config=readPersonal(d);
    d.testing=true;d.error='';status.textContent='';el.textContent='测试中…';
    inputs.forEach(input=>input.disabled=true);updateConfirmation();
    await api('test-model',{mode:'personal',...config},AbortSignal.timeout(90000));
    if(S.dialog===d)status.textContent='测试通过，可用此模型复核。';
  }catch(e){
    if(e.status===401)return Account.expired();
    if(S.dialog===d)status.textContent=e.name==='TimeoutError'?'连接超时，未自动重试。':e.message;
  }finally{
    d.testing=false;inputs.forEach(input=>input.disabled=false);el.textContent='测试连接';updateConfirmation();
  }
}
function confirmMode(){
  const d=S.dialog;
  if(!d||d.testing||!Account.user())return;
  try{
    personalKey=d.mode==='personal'?readPersonal(d):'';
    S.mode=d.mode;S.modeChosen=true;ReviewChat.revoke();closeDialog();render();
    toast(S.mode==='personal'?'已选用个人接口':'已选用免费额度');
  }catch(e){d.error=e.message;updateConfirmation();}
}
function runDemo(){
  if(S.busy)return;
  if(!Account.requireReview(runDemo))return;
  finishTour();S.dialog=null;S.pending=null;S.record=false;S.runMode='rules';S.returnPage=S.page;S.context=null;
  return startTask('/api/analyze',{source:'demo',mode:'rules',saveHistory:false},'体验一次完整复核');
}
function updateProgressDom(){
  const n=S.progress.percent;
  const bar=$('#progressBar');if(bar){bar.style.width=n+'%';bar.parentElement.setAttribute('aria-valuenow',n);}
  if($('#progressPct'))$('#progressPct').textContent=n+'%';
  if($('#progressText'))$('#progressText').textContent=S.progress.text;
  if($('#stepInfo'))$('#stepInfo').innerHTML=phaseHtml();
}
function stopTask(){S.abort?.abort();}
function phaseHtml(){
  const names=S.runMode==='rules'?['读取材料','规则检查','生成报告']:['读取材料','规则检查','AI 复核','生成报告'];
  const current=S.progress.percent;
  const steps=S.runMode==='rules'?[0,30,97]:[0,25,80,97];
  return names.map((n,i)=>`<span class="${steps[i]<=current?'on':''}">${steps[i+1]<=current||current===100?icon('check',14):String(i+1).padStart(2,'0')} ${n}</span>`).join('');
}
function renderProgress(){
  const usage=S.jobTitle.startsWith('正在读取全文')?'现在可以随时停止。':S.runMode==='shared'?(S.quota?.unlimited===true?'已发送的请求可能产生费用。':'发出搜索或模型请求后停止，已用额度不会退回。'):S.runMode==='personal'?'已发送的模型请求可能由个人账户计费。':'';
  return `<div class="progress-wrap"><section class="progress-inner">
    <div class="mark-row">${mark(53)}</div>
    <h1 class="progress-title">${esc(S.jobTitle)}</h1>
    <div class="phase" id="stepInfo">${phaseHtml()}</div>
    <div class="progress-line"><span class="progress-text" id="progressText" role="status">${esc(S.progress.text)}</span><b id="progressPct">${S.progress.percent}%</b></div>
    <div class="progress-track" role="progressbar" aria-label="复核进度" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${S.progress.percent}"><div class="progress-bar" id="progressBar" style="width:${S.progress.percent}%"></div></div>
    <p class="progress-help">已用 <b id="elapsed">0:00</b>　进度按完成的步骤更新。等全文或模型返回时会停留。${usage}</p>
    <div class="progress-stop"><button class="btn outline" data-action="stop-task">${icon('x',16)}停止复核</button></div>
  </section></div>`;
}
function finishTask(result){
  S.busy=false;S.abort=null;S.report=result;S.reportId=newId();S.reportWhen=fmtWhen(new Date());
  setQuota(result.quota);
  if(S.context){
    for(const p of result.items){
      const m=S.context.find(r=>r.ref===p.openalex||r.doi&&r.doi===p.doi||r.pmc&&r.pmc===p.pmc||r.pmid&&r.pmid===p.pmid);
      if(m){p.match=m.match||'';p.authorMatch=m.authorMatch||'';p.orcid=m.orcid||'';p.url=m.url;}
    }
  }
  S.viewFilter=result.priority>0?'优先':result.hits>0?'全部线索':'论文';
  S.showCount=24;
  if(result.paperCode&&!result.aiError)ReviewChat.completed();
  S.page='result';S.scrollReset=true;S.dialog=null;
  if(!result.aiError)S.pending=null;render();
  if(!result.fullTextUnavailable)Account.recorded(result);
  if(S.autoPpt&&!result.fullTextUnavailable&&result.source!=='demo'&&result.items.length)exportPptx();
}
function tutorialHtml(){
  return '<section class="dialog tour22" role="dialog" aria-modal="true" aria-label="使用说明"><div class="dialog-head"><h2>如何复核一篇论文</h2>'+cancelIcon()+'</div>'+
    '<ol class="desk-help"><li><b>到论文广场或知网广场选文。</b>核对作者和发表时间。点原文链接或“打开 PDF”，从出版方或学校图书馆下载获授权的全文。</li>'+
    '<li><b>点“上传复核”。</b>系统带入本站地址码。也可复制卡片的 PL 地址码，再到“论文复核”粘贴。DOI 不能代替地址码。</li>'+
    '<li><b>上传一份 PDF。</b>文件需有文字层、未加密且不超过 25 MB。请保留原文首页，系统需核对题名或 DOI。扫描件请先在本地识别文字。</li>'+
    '<li><b>可选填 20 字以内的问题。</b>留空也会复核统计、图表与文字逻辑。选择免费额度或自己的 API，核对数据使用说明后点“开始复核”。</li>'+
    '<li><b>核对原文，再导出 PPT。</b>展开逐项复算、图表清单和跨页对照，先看差异与未核实项。线索不能直接证明造假。</li></ol>'+
    '<div class="dialog-actions"><button class="btn outline" id="replayGuide">跟随引导</button><button class="btn primary" data-action="tour-search">去论文广场</button></div></section>';
}
function personalFields(d){
  const target=d.target||personalKey||apiPresets[0];
  return `<div class="api-fields">
    <div class="api-row">
      <label>服务商预设<select id="apiPreset">${options(apiPresets.map(p=>[p.id,p.label]),presetFor(target))}</select></label>
      <label>接口协议<select id="apiProtocol">${options(apiProtocols,target.protocol)}</select></label>
    </div>
    <label>接口地址<input id="apiBase" type="url" inputmode="url" value="${esc(target.apiBase)}" placeholder="https://api.example.com/v1" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="2048" aria-describedby="baseHint"></label>
    <p id="baseHint" class="quiet">可填 HTTPS 基址或完整端点。更换地址或协议后，请重新填入 Key。</p>
    <label>模型 ID<input id="apiModel" value="${esc(target.model)}" placeholder="按服务商提供的模型名称填写" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="200"></label>
    <div class="api-key-title"><label for="ownKey">个人 API Key</label>${personalKey?'<button class="linkish" data-action="forget-key">清除已保存的 Key</button>':''}</div>
    <input type="password" id="ownKey" autocomplete="new-password" spellcheck="false" autocapitalize="none" maxlength="2048" aria-describedby="apiDestination apiPrivacy">
    <p class="api-destination" id="apiDestination" dir="ltr"></p>
    <p class="quiet" id="apiPrivacy">本站临时转发 Key，刷新或退出即清除。测试会调用一次模型，可能收费。</p>
    <div class="api-tools"><button class="btn outline" id="testKey" data-action="settings-test" aria-describedby="apiDestination apiPrivacy">测试连接</button>
      <a href="https://platform.deepseek.com/top_up" target="_blank" rel="noopener noreferrer">DeepSeek 官方充值 ${icon('arrow',13)}</a></div>
    <p id="testStatus" role="status"></p>
  </div>`;
}
function settingsHtml(d){
  return `<section class="dialog mode-dialog" role="dialog" aria-modal="true" aria-label="复核方式">
    <div class="dialog-head"><h2 class="dialog-title">复核方式</h2>${cancelIcon()}</div>
    <div class="desk-choice"><button data-action="set-mode" data-value="shared" aria-pressed="${d.mode==='shared'}">免费额度</button><button data-action="set-mode" data-value="personal" aria-pressed="${d.mode==='personal'}">自带 API Key</button></div>
    ${d.mode==='personal'?personalFields(d):`<p class="desc" data-qdetail>${esc(quotaDetail())}</p><p class="quiet" data-ip-limit>${esc(ipQuotaLabel())}</p>`}
    <div id="modeWarning" role="status" class="inline-error" hidden></div>
    <div class="dialog-actions"><button class="btn" data-action="close-dialog">取消</button><button id="confirmMode" class="btn primary" data-action="confirm-mode">保存设置</button></div>
  </section>`;
}
function setPage(page) {
  if(S.busy)return; S.dialog=null;
  S.page = page;
  S.menu = null;
  S.scrollReset = true;
  render();
  if (page === 'methods') loadBootstrap();
}
function loadBootstrap() {
  if (S.methods || S._loadingMethods) return;
  S._loadingMethods = true;
  fetch('/api/bootstrap').then((r) => r.json()).then((j) => {
    if (j && j.ok) S.methods = j.data;
    else S.methodsError = true;
  }).catch(() => { S.methodsError = true; }).finally(() => {
    S._loadingMethods = false;
    if (S.page === 'methods') render();
  });
}
/* --------------------------------------------------------------- history */
function openHistoryEntry(id) {
  const entry = S.history.find((e) => e.id === id);
  if (!entry) { toast('无法打开记录'); return; }
  if(Account.user()){S.dialog={type:'account-summary',entry};renderOverlay();return;}
  S.pending=null; S.returnPage=S.page; S.report = entry.result;
  S.reportId = entry.id;
  S.reportWhen = entry.when;
  S.viewFilter = S.report.priority > 0 ? '优先' : S.report.hits > 0 ? '全部线索' : '论文';
  S.showCount = 24;
  S.page = 'result';
  S.menu = null;
  S.scrollReset = true;
  render();
}
/* --------------------------------------------------------------- tasks */
async function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const s = String(reader.result || '');
      const i = s.indexOf(',');
      resolve(i >= 0 ? s.slice(i + 1) : '');
    };
    reader.onerror = () => reject(new Error('文件读取失败'));
    reader.readAsDataURL(file);
  });
}
async function startTask(url, payload, title) {
  S.started=Date.now();S.busy = true;
  S.jobTitle = title;
  S.progress = { percent: 2, text: '正在准备材料' };
  S.page = 'home';
  S.menu = null;
  S.dialog = null;
  S.abort = new AbortController();
  S.scrollReset = true;
  render();
  try {
    const res = await fetch(url, {
      method: 'POST', referrerPolicy:'same-origin', redirect:'error', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload), signal: S.abort.signal,
    });
    if (res.status===401)return Account.expired();
    if (!res.ok) {
      let msg = '请求失败（HTTP ' + res.status + '）';
      try { const j = await res.json(); if(j?.quota)setQuota(j.quota); if (j && j.error) msg = j.error; } catch (_) { /* ignore */ }
      throw new Error(msg);
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    let gotResult = false;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let idx;
      while ((idx = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, idx).trim();
        buf = buf.slice(idx + 1);
        if (!line) continue;
        let msg;
        try { msg = JSON.parse(line); } catch (_) { continue; }
        if (msg.type === 'progress') {
          S.progress = { percent: Math.max(0, Math.min(100, Number(msg.percent) || 0)), text: msg.text || '' };
          updateProgressDom();
        } else if(msg.type==='full-preview'){
          return ReviewChat.continueReview(msg);
        } else if (msg.type === 'result') {
          gotResult = true;
          finishTask(msg.result);
          return;
        } else if (msg.type === 'error') {
          if(msg.code==='login_required')return Account.expired();
          throw new Error(msg.message || '操作未完成，请稍后重试。');
        }
      }
    }
    if (!gotResult) throw new Error('服务未返回结果，请稍后重试。');
  } catch (err) {
    const aborted = err && err.name === 'AbortError';
    S.busy = false;
    S.abort = null;
    S.dialog = null;
    S.page = S.returnPage||'home';
    render();syncQuota();
    if (aborted) { toast('已停止任务'); return; }
    openWarn('未能完成复核', String((err && err.message) || err || '操作未完成，请稍后重试。'));
  }
}
function attachFiles(files){if(files.length&&!S.busy)ReviewChat.attach(files);}
function detailText(h) {
  const loc = String(h.location || '').startsWith(h.paper + ' · ') ? h.location : h.paper + '  ' + h.location;
  return [h.id + '  ' + h.title, loc, h.detail, h.review].filter((x) => x && String(x).trim()).join('\n');
}
function briefReport(report) {
  const lines = [];
  lines.push('# ' + (report.title || '论文复核'), '');
  lines.push(report.summary || '');
  if(report.aiSummary)lines.push('AI 建议（需复核） '+report.aiSummary);
  if(report.knowledge){
    const k=report.knowledge;
    lines.push('联网方法资料 '+(k.query||''),k.message,...k.sources.map(r=>'['+r.id+'] '+r.title+' '+r.url));
  }
  if(report.aiError)lines.push(report.aiError);
  if (report.warning) lines.push(report.warning);
  if (report.model) lines.push(report.model);
  lines.push('', '## 材料与覆盖范围', '');
  for (const p of report.items || []) lines.push(`- ${p.paper}  ${p.title}  ${p.doi || ''}  ${p.note || ''}`);
  for(const p of report.items||[]){
    for(const [title,note,rows] of verificationRows(p)){
      lines.push('', '### '+title, note, '');
      for(const [head,body] of rows)lines.push('- '+head+'　'+body);
    }
    if(p.aiReview)lines.push('- '+p.paper+' · AI 建议 '+[p.aiReview.scope,p.aiReview.alternative,p.aiReview.question].join(' '));
    const vision=PaperReading.visionSummary(p.vision);
    if(vision)lines.push('- '+p.paper+' · '+vision.lines.join('\n  '));
  }
  lines.push('', '## 复核线索', '');
  for (const h of report.findings || []) {
    lines.push('### ' + detailText(h).replace(/\n/g, '\n\n'));
    for(const p of h.evidence||[])lines.push('- '+p.label+' '+p.value);
    lines.push('');
  }
  lines.push('本报告记录可复查的差异，尚需回到原文、图注和原始材料判断原因。');
  return lines.join('\n');
}
function exportReport(kind) {
  if (!S.report) return;
  closeMenu();
  const ext = kind === 'txt' ? 'txt' : 'md';
  const body = briefReport(S.report);
  const stamp = (S.reportWhen || fmtWhen(new Date())).replace(/[:\s]+/g, '-');
  const blob = new Blob(['\ufeff' + body + '\n'], { type: ext === 'md' ? 'text/markdown;charset=utf-8' : 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `PaperLens-${stamp}.${ext}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast('报告已导出');
}
async function exportPptx() {
  if (!S.report||!Account.requireReview()) return;
  closeMenu();
  toast('正在生成PPT 报告…');
  try {
    const res = await fetch('/api/report-pptx', {
      method: 'POST', referrerPolicy:'same-origin', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ result: S.report }),
    });
    if (res.status===401)return Account.expired();
    if (!res.ok) {
      let msg = 'PPT 报告生成失败（HTTP ' + res.status + '）';
      try { const j = await res.json(); if (j && j.error) msg = j.error; } catch (_) { /* ignore */ }
      throw new Error(msg);
    }
    const blob = await res.blob();
    const stamp = (S.reportWhen || fmtWhen(new Date())).replace(/[:\s]+/g, '-');
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `PaperLens-${stamp}.pptx`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast('PPT 报告已导出');
  } catch (e) {
    openWarn('PPT 导出失败', String((e && e.message) || e || '请稍后重试。'));
  }
}
function paperPayload(paper) {
  const p = (S.report && S.report.items || []).find((x) => x.paper === paper) || {};
  return {
    title: p.title || '', doi: p.doi || '', pmc: p.pmc || '', pmid: p.pmid || '',
    source: p.source || '', journal: p.journal || '', year: p.year || '',
    abstract: p.abstract || '',
  };
}
async function openRelated(paper) {
  if(!Account.requireReview())return;
  const payloadPaper = paperPayload(paper);
  if (!payloadPaper.title) { toast('找不到目标论文'); return; }
  const payload={paper:payloadPaper};
  S.dialog = { type: 'related', paper, paperTitle: payloadPaper.title, loading: true, data: null, error: '', aiUsed:false };
  renderOverlay();
  try {
    const res = await fetch('/api/related', {
      method: 'POST', referrerPolicy:'same-origin', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const json = await res.json().catch(() => ({ ok: false, error: '服务返回格式异常' }));
    if(res.status===401)return Account.expired();
    if (!S.dialog || S.dialog.type !== 'related') return;
    if (json.ok) {
      S.dialog.loading = false;
      S.dialog.data = json.data;
      S.dialog.error = '';
    } else {
      S.dialog.loading = false;
      S.dialog.error = json.error || '查找相关论文未完成，请稍后重试。';
    }
  } catch (e) {
    if (!S.dialog || S.dialog.type !== 'related') return;
    S.dialog.loading = false;
    S.dialog.error = '网络或服务暂时不可用，请稍后重试。';
  }
  renderOverlay();
}
async function copyText(text, okMsg) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    toast(okMsg || '已复制');
  } catch (_) { toast('复制失败，请手动选择文本'); }
}
/* --------------------------------------------------------------- render */
function render() {
  document.documentElement.dataset.theme = S.theme;
  const prevScroll = S.scrollReset ? 0 : (document.querySelector('.page-scroll') ? document.querySelector('.page-scroll').scrollTop : 0);
  const samePage = S._lastPage === S.page;
  const chatField=samePage&&!S.dialog&&!S.busy&&document.activeElement?.id==='reviewChatInput'?document.activeElement:null;
  const caret=chatField&&[chatField.selectionStart,chatField.selectionEnd];
  if(S._lastPage==='home'&&(S.page!=='home'||S.busy)&&$('.plaza-scroll'))S.feedOffset=$('.plaza-scroll').scrollTop;
  S.scrollReset = false;
  const app = document.getElementById('app');
  app.innerHTML = `<div class="shell ${S.collapsed ? 'collapsed' : ''}">${renderRail()}<div class="main">${renderTopbar()}<div class="body">${renderBody()}</div></div></div>`;
  renderMenu();
  renderOverlay();paintQuota();
  if (samePage && prevScroll) {
    const sc = document.querySelector('.page-scroll');
    if (sc) sc.scrollTop = prevScroll;
  }
  if((!samePage||S._wasBusy)&&S.page==='home'&&S.feedOffset&&$('.plaza-scroll'))$('.plaza-scroll').scrollTop=S.feedOffset;
  S._wasBusy=S.busy;
  S._lastPage = S.page;
  const activeKind=$('.kind-strip .kind-tab[aria-pressed=true]');
  if(activeKind){const strip=activeKind.parentElement;if(activeKind.offsetLeft+activeKind.offsetWidth>strip.clientWidth)strip.scrollLeft=activeKind.offsetLeft-20;}
  const activeField=$('.subjects-phone button[aria-pressed=true]');
  if(activeField)activeField.parentElement.scrollLeft=Math.max(0,activeField.offsetLeft-16);
  installFeedScroll();observeCovers();
  if(caret&&$('#reviewChatInput')){
    const input=$('#reviewChatInput');input.focus({preventScroll:true});input.setSelectionRange(...caret);
  }
  if (S.page === 'home' && !S.busy) {
    const ta = document.getElementById('queryInput');
    if (ta && S._focusInput) { ta.focus(); S._focusInput = false; }
  }
}
function renderTopbar(){
  const small=S.page==='chat'?'论文复核':S.page==='cnki'?'知网广场':S.page==='saved'?'收藏夹':S.page==='upload'?'导入复核':S.page==='result'?'复核报告':S.page==='methods'?'方法库':S.page==='history'?'复核记录':'论文广场';
  return `<div class="topbar"><button class="mobile-logo" data-action="plaza" aria-label="论文广场">${mark(24)} PaperLens</button>
    <span class="crumb">${S.page==='home'?'':small}</span><span class="flex-spacer"></span>
    ${S.page==='home'&&!S.doneTour&&!S.busy?`<div class="first-hint"><button class="flat-btn" data-action="open-tutorial">${icon('help',15)} 初次使用</button><button data-action="dismiss-hint" aria-label="不再提示">${icon('x',13)}</button></div>`:''}
    ${['home','saved'].includes(S.page)?`<button class="reader-btn" data-action="language" aria-label="阅读语言与自动翻译"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 5h12M8 2v3m3.5 0C10 12 6 15 2 17M5 9q1.5 3 5.5 6M12 21l5-12 5 12m-8-4h6"/></svg><span>${PaperZH.choices[PaperZH.mode()]}</span>${icon('down',12)}</button>`:''}
    <button class="balance" data-action="open-settings" title="复核方式与今日共享额度">${icon('star',15)} <span data-quota>${esc(quotaLabel())}</span></button>
    <button class="top-btn" data-action="toggle-theme" title="切换明暗主题" aria-label="切换主题">${icon(S.theme==='light'?'moon':'sun',18)}</button>
    <button class="top-btn mobile-help" data-action="open-tutorial" aria-label="帮助">${icon('help',19)}</button>${Account.button()}</div>`;
}
function renderRail(){
  const short={home:'广场',cnki:'知网',chat:'复核',upload:'导入',saved:'收藏',history:'记录',methods:'方法'};
  const nav=(name,i,action,page)=>`<button class="nav-item ${S.page===page?'active':''}" data-action="${action}" aria-label="${name}" title="${name}" ${S.page===page?'aria-current="page"':''}>${icon(i,19)}<span class="label" data-short="${short[page]||name}">${name}</span></button>`;
  return `<aside class="rail"><div class="rail-head">
    ${S.collapsed?'':`<button class="brand" data-action="plaza">${mark(28)}<span>PaperLens</span></button>`}
    <button class="rail-toggle" data-action="toggle-rail" aria-label="切换侧栏">${icon('side',18)}</button></div>
    <nav class="rail-nav">${nav('论文广场','globe','plaza','home')}${nav('知网广场','doc','nav-cnki','cnki')}${nav('论文复核','star','nav-chat','chat')}${nav('收藏夹','bookmark','saved','saved')}${nav('复核记录','history','nav-history','history')}${nav('方法库','book','nav-methods','methods')}</nav>
    <div class="rail-recent">
      ${S.report?`<button class="recent-item ${S.page==='result'?'active':''}" data-action="current-report">${icon('doc',15)} 当前报告</button>`:''}
      ${S.history.length?'<div class="rail-label">最近复核</div>':''}
      ${S.history.slice(0,6).map(h=>`<button class="recent-item" data-action="open-history" data-id="${esc(h.id)}" title="${esc(h.title)}">${esc(h.title)}</button>`).join('')}
    </div><div class="rail-bottom">${nav('使用引导','help','open-tutorial','guide')}${nav('复核设置','cog','open-settings','settings')}</div>
  </aside>`;
}
function renderBody(){
  if(S.busy)return renderProgress();
  if(S.page==='chat')return ReviewChat.page();
  if(S.page==='cnki')return CNKI.page();
  if(S.page==='history')return renderHistory();
  if(S.page==='methods')return renderMethods();
  if(S.page==='saved')return renderSaved();
  if(S.page==='result'&&S.report)return renderResults();
  return renderHome();
}
function schoolOptions(q='',province='',full=false){
  if(!S.dir)return `<div class="suggest-empty">${S.dirError?'未能载入目录，可直接输入单位英文名':'正在载入学校目录…'}</div>`;
  const rows=searchSchools(q,province);
  const shown=full?rows:rows.slice(0,8);
  return shown.map(x=>`<button class="school-option" role="option" aria-selected="${x.id===S.filters.schoolId}" data-action="pick-school" data-id="${esc(x.id)}"><span>${esc(x.name)}<small>${esc(x.en||x.id)}</small></span><em>${esc(x.city||x.province)}</em></button>`).join('')||
    '<div class="suggest-empty">没有匹配学校。可直接输入论文中的英文单位名。</div>';
}
function schoolsHtml(){
  const provinces=[...new Set(S.dir?.schools.map(r=>r.province))];
  return `<section class="dialog schools-dialog" role="dialog" aria-modal="true" aria-label="高校目录">
    <div class="dialog-head"><h2 class="dialog-title">高校目录</h2>${cancelIcon()}</div>
    <div class="school-grid"><input id="schoolFilter" type="search" placeholder="校名、拼音、简称或标识码" aria-label="查找学校" value="${esc(S.filters.organization)}" autocomplete="off">
      <select id="province" aria-label="按地区选择高校">${options([['','全部地区'],...provinces.map(n=>[n,n])],'')}</select></div>
    <div class="catalog-count" id="schoolTotal"></div><div id="schoolResults" role="listbox" aria-label="学校"></div>
    <p class="quiet">教育部截至 2026 年 6 月的普通和成人高校名单，另补充港澳台院校。索引未覆盖的学校可尝试英文署名或旧校名。</p>
  </section>`;
}
function updateSchools(){
  const q=$('#schoolFilter')?.value||'',p=$('#province')?.value||'';
  if(!$('#schoolResults'))return;
  const count=searchSchools(q,p).length;
  $('#schoolTotal').textContent=num(count)+' 所匹配';
  $('#schoolResults').innerHTML=schoolOptions(q,p,true);
  $('#schoolResults').scrollTop=0;
}
const journalExamples=()=>S.dir?.journals||['Nature','Science','Cell'];
function searchFields(){
  const f=S.filters;
  const countriesList=[['','全部中国高校'],['HK','中国香港'],['MO','中国澳门'],['TW','中国台湾']];
  const visibleSchool=schoolName();
  const total=[f.schoolId||f.organization,f.department,f.author,f.journal,f.country,f.from||f.to,f.oa,f.campusGroup].filter(Boolean).length;
  return `<section class="filters-box plaza-search ${S.advanced?'is-open':''}" id="composer" aria-label="查找论文">
    <div class="feed-heading">
      <h1>论文广场</h1>
      <div class="global-query">${icon('search',18)}
        <input type="search" id="globalQuery" data-filter="query" placeholder="搜索题名、主题、学校或 DOI" aria-label="关键词和论文链接" value="${esc(f.query)}" autocomplete="off" maxlength="260">
        <button class="btn primary search-go" aria-label="查论文" title="查论文" data-action="search">${icon('right',17,2)}</button>
      </div>
      <button class="filter-trigger" data-action="refine" aria-expanded="${!!S.advanced}" aria-controls="filterDrawer">${icon('filter',17)} ${S.advanced?'收起':'筛选'}${total?`<span>${total}</span>`:''}</button>
    </div>
    <div id="filterDrawer" ${S.advanced?'':'hidden'}>
    <div class="field-grid">
      <div class="fslot school-slot"><div class="fhead"><label for="org">学校或机构</label><button class="light-action" data-action="catalog" title="按地区浏览中国高校名录">高校目录 ${icon('right',12)}</button></div>
        <div class="combobox"><input id="org" role="combobox" autocomplete="off" aria-autocomplete="list" aria-controls="schoolSuggest" aria-expanded="false" value="${esc(visibleSchool)}" maxlength="140" placeholder="校名、拼音或简称"><div class="suggest" role="listbox" id="schoolSuggest" hidden></div></div>
      </div>
      <div class="fslot"><label for="dept">学院或院系</label><input id="dept" value="${esc(f.department)}" placeholder="如 计算机学院" data-filter="department" list="depts" autocomplete="off" maxlength="100"><datalist id="depts">${(S.dir?.departments||[]).slice(0,45).map(x=>`<option value="${esc(x+(x.endsWith('医院')?'':'学院'))}"></option>`).join('')}</datalist></div>
      <div class="fslot"><label for="author">导师或作者</label><input id="author" value="${esc(f.author)}" data-filter="author" placeholder="姓名或 ORCID" autocomplete="off" maxlength="80"></div>
      <div class="fslot"><label for="journal">期刊</label><div class="combobox"><input id="journal" data-filter="journal" placeholder="全部期刊或输入 ISSN" maxlength="150" value="${esc(f.journal)}" aria-controls="journalSuggest" role="combobox" aria-expanded="false" autocomplete="off"><div id="journalSuggest" class="suggest" role="listbox" hidden></div></div></div>
      <div class="fslot"><label for="country">高校范围</label><select id="country" data-filter="country">${options(countriesList,f.country)}</select></div>
      <div class="fslot"><label for="campusGroup">高校类别</label><select id="campusGroup" data-filter="campusGroup">${options(campusGroups,f.campusGroup)}</select></div>
      <div class="fslot date-slot"><div class="fhead"><label for="from">发表日期</label>${f.from||f.to?'<button class="light-action" data-action="date" data-years="0">不限日期</button>':''}</div>
      <div class="date-pair"><input id="from" type="date" aria-label="发表起始日" data-filter="from" value="${esc(f.from)}"><span>至</span><input id="to" type="date" aria-label="发表截止日" data-filter="to" value="${esc(f.to)}"></div></div>
      <div class="fslot speed-slot"><span class="flabel">快捷时间</span><div class="date-jumps">${['1','3','5'].map(years=>`<button class="date-btn" data-action="date" data-years="${years}">近 ${years} 年</button>`).join('')}</div></div>
    </div>
    <div class="filter-options"><label class="checkline"><input type="checkbox" data-filter="oa" ${f.oa?'checked':''}>仅开放获取</label>
      <span class="flex-spacer"></span><button class="flat-btn" data-action="reset">重置</button><button class="flat-btn" data-action="pin">${icon('bookmark',15)}保存筛选</button>
      <button class="btn primary" data-action="search">应用筛选</button>
    </div>
    </div>
  </section>`;
}
function journalOptions(list){
  return list.map(x=>{
    const title=typeof x==='string'?x:x.name;
    return `<button class="school-option" role="option" data-action="pick-journal" data-title="${esc(title)}" data-value="${esc(x.issn||title)}"><span>${esc(title)}${x.issn?`<small>ISSN ${esc(x.issn)}</small>`:''}</span></button>`;
  }).join('')||'<div class="suggest-empty">可直接输入期刊全名或 ISSN。</div>';
}
function selectionDock(){return '';}
const mainKinds=['article','review','preprint','conference-paper','dissertation'];
const shortFields={'13':'生化与分子生物学','20':'经济与金融','30':'药理与药剂学'};
const nameFor=(type,id)=>S.dir?.[type]?.find(x=>x.id===id)?.name||'';
const currentFilter=()=>S.lastFilters||emptyFilters();
function moreChoice(type,value,label){
  const collection=type==='kind'?'kinds':'fields';
  return `<label class="list-choice" title="${esc(label)}">${esc(label)} ${icon('down',14)}
    <select aria-label="${type==='kind'?'所有文献类型':'所有学科'}" data-switch="${type}">${options([['',type==='kind'?'全部类型':'全部学科'],...(S.dir?.[collection]||[]).map(row=>[row.id,row.name])],value)}</select></label>`;
}
const schoolOrder=['清华大学','北京大学','浙江大学','上海交通大学','复旦大学','中国科学技术大学','南京大学','武汉大学','华中科技大学','中山大学','西安交通大学','哈尔滨工业大学','四川大学','北京航空航天大学','同济大学','华南理工大学','中国人民大学','南开大学','厦门大学','山东大学'];
const campusGroups=[['','全部高校'],['985','985'],['211','211'],['双一流','双一流']];
const crest=id=>S.crests?.get(id);
function badge(id,lazy=true){
  const school=crest(id);
  if(school?.mark&&!school.logo)return `<span class="school-mark" aria-hidden="true">${esc(school.mark)}</span>`;
  if(!school?.logo)return `<span class="no-crest" aria-hidden="true">${icon('school',17)}</span>`;
  return `<img class="university-logo" loading="${lazy?'lazy':'eager'}" decoding="async" src="${esc(school.logo)}" alt="" width="48" height="48">`;
}
function catalogButtons(group,action){
  return `<div class="campus-groups">${campusGroups.map(([id,name])=>`<button data-action="${action}" data-value="${id}" aria-pressed="${id===group}">${name}</button>`).join('')}</div>`;
}
function badgesFor(group){
  return (S.dir?.campuses||[]).filter(x=>!group||x.flags.includes(group)).sort((a,b)=>{
    const rank=x=>{const i=schoolOrder.indexOf(x.name);return i<0?10000:i;};return rank(a)-rank(b);
  });
}
function campusStrip(){
  const f=currentFilter(),group=f.campusGroup||'',schools=badgesFor(group);
  let tiles=schools.slice(0,22);
  if(f.schoolId&&!tiles.some(r=>r.id===f.schoolId)){
    const school=S.schoolsById?.get(f.schoolId);if(school)tiles.unshift(school);
  }
  if(f.schoolId)tiles.sort((a,b)=>Number(f.schoolId===b.id)-Number(f.schoolId===a.id));
  return `<section class="campus-panel" aria-label="中国高校">
    <div class="campus-header">${catalogButtons(group,'group')}<span class="flex-spacer"></span>
    <button class="open-wall" data-action="wall">${icon('grid',15)} <span>${group?'查看 '+schools.length+' 所':'更多高校'}</span>${icon('right',14)}</button></div>
    <div class="crest-line">
      <button class="crest-step prev" data-action="crest-prev" aria-label="向前浏览高校">${icon('back',16)}</button>
      <div class="crest-track" tabindex="0" aria-label="选择学校">
        ${tiles.map((s,i)=>`<button type="button" class="crest-btn" data-action="pick-campus" data-id="${esc(s.id)}" aria-pressed="${f.schoolId===s.id}" title="${esc(s.name)}">
          <span class="crest-frame">${badge(s.id,i>=12)}</span><span class="crest-title">${esc(s.name)}</span></button>`).join('')||'<span class="quiet">正在载入高校…</span>'}
        <button class="crest-btn" data-action="wall"><span class="crest-extra">${icon('grid',22)}</span><span class="crest-title">更多高校</span></button>
      </div>
      <button class="crest-step" data-action="crest-next" aria-label="向后浏览高校">${icon('right',16)}</button>
    </div>
  </section>`;
}
function campusWall(d){
  return `<section class="dialog wall-dialog" role="dialog" aria-modal="true" aria-label="选择高校">
    <div class="dialog-head"><h2 class="dialog-title">选择高校</h2>${cancelIcon()}</div>
    <div class="wall-tools">${catalogButtons(d.group,'wall-group')}
    <input id="wallSearch" type="search" autocomplete="off" aria-label="搜索学校" placeholder="校名、简称、拼音" value="${esc(d.term||'')}"></div>
    <div class="wall-count"><span id="wallCount"></span><button data-action="catalog" class="linkish">查找其他高校 ${icon('right',14)}</button></div>
    <div class="wall-cells" id="wallCells"></div>
    <p class="quiet">985、211 沿用历史项目名单。两地独立办学的高校分列。双一流依据第二轮建设名单。</p>
  </section>`;
}
function drawWall(){
  const d=S.dialog,el=$('#wallCells');if(!el||d?.type!=='wall')return;
  const q=simple(d.term);
  const rows=badgesFor(d.group).filter(r=>!q||S.schoolsById.get(r.id)?.text.includes(q));
  $('#wallCount').textContent=rows.length+' 所高校';
  el.innerHTML=rows.map(r=>`<button class="wall-cell" data-action="pick-campus" data-id="${esc(r.id)}" aria-pressed="${currentFilter().schoolId===r.id}">
    <span class="crest-frame">${badge(r.id)}</span><span>${esc(r.name)}</span><small>${esc(S.schoolsById?.get(r.id)?.province)}</small></button>`).join('')||
    '<span class="no-crest-result">未找到匹配学校，可从高校目录按校名查找。</span>';
  el.scrollTop=0;
}
function pickCampus(id){
  const f=currentFilter(),group=S.dialog?.type==='wall'?S.dialog.group:f.campusGroup;
  S.dialog=null;
  const schoolId=f.schoolId===id?'':id;
  doSearch('start',{...f,campusGroup:schoolId&&group&&!crest(id)?.flags.includes(group)?'':group,
    schoolId,organization:'',country:'',department:'',author:''});
}
function filterGroup(value){
  const f=currentFilter();
  doSearch('start',{...f,campusGroup:value,schoolId:'',organization:'',country:'',department:'',author:''});
}
function compactFields(){
  const f=currentFilter();
  return `<div class="field-pick">${moreChoice('field',f.field,shortFields[f.field]||nameFor('fields',f.field)||'全部学科')}</div>`;
}
function observeCovers(){PaperZH.refresh();}
function paperSheet(p){
  const pic='',known=false;
  const hue=['azure','oxide','pine','cobalt','berry','indigo'][Number((p.ref||'').replace(/\D/g,'').slice(-3)||1)%6];
  return `<span class="paper-sheet ${hue} ${known?'is-original':''}">
    <span class="title-cover" aria-label="按题录排版的封面">
      <span class="cover-journal">${esc(p.journal)}</span>
      <span class="cover-name">${esc(p.title)}</span>
      <span class="cover-watermark">${badge(p.campusId)}</span>
      <span class="cover-origin">${esc(p.date||p.year)} · 题名封面</span>
    </span>${pic}</span>`;
}
function fullBadge(p){
  return p.oa?'<span class="unverified-paper">开放获取</span>':'';
}
function reviewButton(p,i,large=false){
  return ReviewChat.downloadLink(p)+'<button class="btn primary '+(large?'':'mini')+'" data-action="single" data-index="'+i+'" '+(p.code?'':'disabled')+'>上传复核 '+icon('arrow',14)+'</button>';
}
function campusCard(p,i){
  const active=selected(p),starred=S.saved.some(v=>v.ref===p.ref);
  const type=p.kind||'论文',more=(p.campuses?.length||1)-1;
  const sub=shortFields[p.fieldId]||p.field;
  const matched=!!(currentFilter().author||currentFilter().department);
  return `<article class="result-row cn-card ${active?'chosen':''}" data-ref="${esc(p.ref)}">
    <button class="open-cover" data-action="preview-paper" data-index="${i}" title="放大预览" aria-label="查看封面和摘要 ${esc(p.title)}">${paperSheet(p)}</button>
    <div class="card-copy">
      <div class="campus-byline">
        ${S.batch?`<button class="pick-box" data-action="toggle-paper" aria-pressed="${active}" data-index="${i}" aria-label="选择 ${esc(p.title)}">${active?icon('check',14,2.5):''}</button>`:''}
        <button class="by-school" data-action="pick-campus" data-id="${esc(p.campusId)}" title="${esc((p.campuses||[]).map(x=>x.name).join(' · '))}">${crest(p.campusId)?badge(p.campusId):''}<span>${esc(p.campusName)}</span></button>
        ${more>0?`<button class="joint" data-action="preview-paper" data-index="${i}" title="查看合著学校">+${more}</button>`:''}
        <span class="flex-spacer"></span>
        <button class="bookmark-btn ${starred?'kept':''}" data-action="keep" aria-label="${starred?'移出收藏':'收藏此文'}" title="${starred?'移出收藏':'收藏此文'}" aria-pressed="${starred}" data-index="${i}">${icon('bookmark',17)}</button>
      </div>
      <a class="entry-title card-title" data-paper="${i}" data-part="title" href="${safeUrl(p.url)}" rel="noopener noreferrer" target="_blank" title="${esc(p.title)}">${esc(p.title)}</a>
      <div class="card-journal" title="${esc(p.journal)}">${esc(p.journal)}</div>
      ${ReviewChat.facts(p)}
      <div class="card-tags">
        ${currentFilter().sort==='new'?'':`<span>${esc(p.date||p.year)}</span>`}
        <button class="kind-chip" data-action="type" data-value="${esc(p.kindId)}">${esc(type)}</button>
        ${p.fieldId?`<button class="topic-chip" data-action="field" data-value="${esc(p.fieldId)}">${esc(sub)}</button>`:''}
        ${p.retracted?'<span>索引标记撤稿</span>':''}${fullBadge(p)}
        ${p.citedBy?`<span>被引 ${num(p.citedBy)}</span>`:''}
      </div>
      ${matched&&p.match?`<div class="matched-author" title="${esc(p.match)}">${esc(p.match)}</div>`:''}
      <div class="mini-tools">
        <button class="flat-btn" data-action="preview-paper" data-index="${i}">${p.abstract?'看摘要':'详情'} ${icon('right',13)}</button>
        <button class="flat-btn copy-link" data-action="copy-paper-link" data-index="${i}" title="复制链接">${icon('copy',13)} 复制链接</button>
        <span class="flex-spacer"></span>${reviewButton(p,i)}
      </div>
    </div>
  </article>`;
}
function paperPreview(d){
  const p=d.paper;
  if(!p)return '';
  const tag=false;
  return `<section class="dialog preview-dialog" role="dialog" aria-modal="true" aria-label="论文详情">
    <div class="dialog-head"><h2 class="dialog-title">论文详情</h2>${cancelIcon()}</div>
    <div class="preview-layout">
      <div class="preview-page">${paperSheet(p,true)}<div class="preview-credit">${tag?'开放版本 · PDF 首页':p.cover&&tag!==false?'正在核对公开首页…':'根据公开题录排版'}</div></div>
      <div class="preview-content">
       ${PaperZH.mode()!=='original'?`<div class="read-note"><span data-zh-status></span><button class="flat-btn" data-action="switch-original">${d.original?'看译文':'看原文'}</button></div>`:''}
       <div class="preview-meta">${esc([p.kind,p.date,p.fieldId?p.field:''].filter(Boolean).join(' · '))} ${fullBadge(p)}</div>
       <h3 data-paper="${d.index}" data-part="title">${esc(p.title)}</h3>
       <b>${esc(p.journal)}</b>${ReviewChat.facts(p,true)}
       <div class="preview-campuses">${(p.campuses||[]).map(x=>`<button data-action="pick-campus" data-id="${esc(x.id)}">${badge(x.id)}${esc(x.name)}</button>`).join('')}</div>
       ${p.match?`<p class="quiet">匹配署名　${esc(p.match)}</p>`:''}
       ${p.retracted?'<p>索引标记了撤稿，请核实出版方的声明。</p>':''}
       ${p.abstract?`<h4>摘要节选</h4><p class="preview-abstract" data-paper="${d.index}" data-part="abstract">${esc(p.abstract)}</p>`:'<p class="quiet">公开索引未提供摘要，请打开原文查看。</p>'}
       ${p.doi?`<button class="flat-btn preview-doi" data-action="copy-doi" data-doi="${esc(p.doi)}">${icon('copy',14)} ${esc(p.doi)}</button>`:''}
      </div>
    </div>
    <div class="dialog-actions">
      <a class="btn outline" href="${safeUrl(p.url)}" target="_blank" rel="noreferrer">原文 ${icon('arrow',14)}</a>

      <button class="btn outline" data-action="copy-paper-link" data-index="${d.index}">${icon('copy',14)} 复制链接</button>
      ${reviewButton(p,d.index,true)}
    </div>
  </section>`;
}
function typeNavigation(){
  const f=currentFilter(),kind=f.kind;
  const kinds=[{id:'',name:'全部'},...(S.dir?.kinds||[]).filter(x=>mainKinds.includes(x.id))];
  return `<nav class="kind-nav" aria-label="文献类型"><div class="kind-strip">
    ${kinds.map(x=>`<button type="button" class="kind-tab" data-action="type" data-value="${esc(x.id)}" aria-pressed="${kind===x.id}">${esc(x.name)}</button>`).join('')}
    </div><span class="kind-tab more-kind" data-selected="${!!kind&&!mainKinds.includes(kind)}">${moreChoice('kind',kind,kind&&!mainKinds.includes(kind)?nameFor('kinds',kind):'更多')}</span>
    ${compactFields()}<label class="sort-choice">${icon('sort',16)} <select id="sortFeed" aria-label="排序方式" data-switch="sort">${options([['new','最新发表'],['cited','被引次数'],['relevance','相关程度']],f.sort)}</select></label></nav>`;
}
function appliedFilters(){
  const f=currentFilter();
  const list=[['schoolId',schoolName(f)],['department',f.department],['author',f.author],['journal',f.journal],['country',nameFor('countries',f.country)],
    ['date',f.from||f.to?(f.from||'不限')+' 至 '+(f.to||'今天'):''],['query',f.query],['oa',f.oa?'仅开放获取':''],['via',f.via==='epmc'?'Europe PMC':f.via==='openalex'?'OpenAlex':'']].filter(v=>v[1]);
  if(!list.length)return '';
  return `<div class="applied">${list.map(([key,val])=>`<button data-action="remove-filter" data-value="${key}" aria-label="取消筛选 ${esc(val)}"><span>${esc(val)}</span> ${icon('x',13)}</button>`).join('')}
    <button class="flat-btn" data-action="reset">清空筛选</button><button class="flat-btn" data-action="pin">${icon('bookmark',14)}保存</button></div>`;
}
function dayLabel(date){
  if(!date||!/^\d{4}-\d{2}-\d{2}$/.test(date))return esc(date||'日期未标注');
  const [y,m,d]=date.split('-').map(Number),delta=(Date.parse(showDate())-Date.parse(date))/86400000;
  const diff={0:'今天',1:'昨天'}[delta]||'';
  return `<time datetime="${date}">${diff?`<strong>${diff}</strong>`:''}${y} 年 ${m} 月 ${d} 日</time>`;
}
function feedEntries(d){
  const f=currentFilter();
  let previous=null;
  return d.items.map((p,i)=>{
    const day=p.date||p.year||'';
    const header=f.sort==='new'&&day!==previous?`<h2 class="date-group">${dayLabel(day)}</h2>`:'';
    previous=day;
    return header+campusCard(p,i);
  }).join('');
}
function renderListing(){
  const d=S.listing,f=currentFilter(),browse=isBrowse(f);
  if(S.searching&&!d)return `<div class="fetching" role="status"><span class="spinner"></span>正在读取论文<button class="flat-btn" data-action="cancel-search">停止</button></div>
    ${Array.from({length:3},()=>'<div class="feed-loader"><i></i><i></i><i></i></div>').join('')}`;
  const failed=S.searchError?`<div class="action-note" role="alert">${esc(S.searchError)} <button class="linkish" data-action="${d&&!d.sample&&browse?'next-page':'search'}">重试</button></div>`:'';
  if(!d)return failed;
  const stamp=d.captured?new Date(d.captured).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}):'';
  const pending=S.searching?`<span class="refreshing">${icon('refresh',13)} 读取中</span>`:'';
  const scope=d.sample?'公开快照 · '+stamp:browse?d.label+(stamp?' · '+stamp+' 更新':''):d.label+' · 本页 '+d.items.length+' 篇 · 索引候选 '+num(d.count)+' 篇';
  const note=S.fresh?`<button class="new-feed" data-action="new-feed">${icon('up',15)} 最新列表已就绪，点击查看</button>`:
    d.sample&&S.searchError?`<div class="sample-alert">实时索引暂不可用，当前仅展示快照中的 ${d.items.length} 篇。<button class="linkish" data-action="search">重新加载</button></div>`:failed;
  const empty=`<div class="no-results"><b>${d.more?'本页没有符合全部条件的论文':'没有匹配到论文'}</b>
    <p>${d.more?'可以继续翻页，或减少一项条件。':'试试作者发表时使用的署名，或扩大时间和学科范围。'}</p>
    <div><button class="btn outline" data-action="refine">修改筛选</button> <button class="btn outline" data-action="reset">看全部论文</button></div></div>`;
  return `${note}
    <div class="feed-tools">
      <span class="feed-origin" title="${esc(scope)}">${esc(scope)}</span>
      ${pending}<span class="flex-spacer"></span>
      <button class="flat-btn layout-button" data-action="layout" title="${S.layout==='list'?'切换双列':'切换单列'}" aria-label="${S.layout==='list'?'切换双列':'切换单列'}">${icon(S.layout==='list'?'grid':'multi',15)}</button>
      <button class="flat-btn" data-action="refresh-feed" title="更新列表" aria-label="更新列表" ${S.searching?'disabled':''}>${icon('refresh',15)}</button>
    </div>
    ${d.notice?`<p class="quiet">${esc(d.notice)}</p>`:''}
    ${(f.author||f.department)&&d.reviewed?`<div class="query-hint">已核对本页 ${d.scanned} 条候选的署名。姓名可能相同，请结合单位与 ORCID 确认。</div>`:''}
    ${!browse&&d.hints?.length?`<div class="query-hint">${esc(d.hints.join(' · '))}</div>`:''}
    <div class="feed-papers cn-shelf ${S.layout}">${d.items.length?feedEntries(d):empty}</div>
    ${browse?`<div class="paging">${d.more?`<button class="btn outline" data-action="next-page" ${S.searching?'disabled':''}>${S.searching?'正在加载…':'加载更多论文'} ${icon('down',15)}</button>`:d.sample||!d.items.length?'':d.page>=100?'已到浏览上限，可按日期继续检索':'已看完符合条件的论文'}<button class="flat-btn" data-action="to-top">回到顶部 ${icon('up',15)}</button></div>`:
      d.more||d.page>1?`<div class="paging"><button class="btn outline" data-action="prev-page" ${S.searching||d.page<=1?'disabled':''}>上一页</button>第 ${d.page} 页<button class="btn outline" data-action="next-page" ${S.searching||!d.more?'disabled':''}>下一页</button></div>`:''}`;
}
// Keep the verified collection independent of the reader's search, filters
// and page cursor. Pause polling while a dialog owns the current selection.
function renderHome(){
  return `<div class="plaza-wrap"><div class="page-scroll plaza-scroll">
    <main class="plaza plaza-live">
      ${S.dirError?'<div class="action-note">目录未加载，可直接输入英文单位。<button class="linkish" data-action="retry-dir">重新加载</button></div>':''}
      ${searchFields()}
      ${ReviewChat.guide()}
      ${S.advanced?'':campusStrip()}
      <section class="stream-col" aria-label="论文列表">
        ${typeNavigation()}${S.advanced?'':appliedFilters()}
        <section id="plazaStream" aria-label="按条件浏览中国高校论文" aria-busy="${S.searching}">${renderListing()}</section>
      </section>
    </main></div>${selectionDock()}</div>`;
}
function renderSaved(){
  return `<div class="plaza-wrap"><div class="page-scroll"><main class="plaza saved-page">
    <h1>收藏夹</h1><p class="sub22">收藏只保存在这台设备的浏览器中。</p>
    ${S.savedFilters.length?`<h3>常用筛选</h3><div class="pin-list">${S.savedFilters.map((f,i)=>`<div><button class="flat-btn" data-action="run-pin" data-index="${i}">${icon('search',16)}${esc(f.label)}</button><button class="icon-close" data-action="unpin" data-index="${i}" aria-label="删除筛选">${icon('x',16)}</button></div>`).join('')}</div>`:''}
    <h3>收藏的论文 · ${S.saved.length}</h3>
    <div class="cn-shelf">${S.saved.map(campusCard).join('')||'<div class="no-results">打开论文广场，点题名右侧的书签保存论文。<p><button class="btn primary" data-action="plaza">去找论文</button></p></div>'}</div>
  </main></div>${selectionDock()}</div>`;
}
function extraDialog(d){
  const head=t=>`<div class="dialog-head"><h2 class="dialog-title">${t}</h2>${cancelIcon()}</div>`;
  if(d.type==='language')return PaperZH.settings(head);
  if(d.type==='schools')return schoolsHtml();
  if(d.type==='wall')return campusWall(d);
  if(d.type==='paper')return paperPreview(d);
  if(d.type==='export'||d.type==='citations'){
    const paper=d.type==='citations',n=paper?(S.selection.length||listRows().length):S.report.items.length;
    return `<section class="dialog medium" role="dialog" aria-modal="true">${head(paper?'导出题录 · '+n+' 篇':'导出报告')}<div class="export-options">
      ${paper?'':`<button class="btn block" data-action="export-pptx">${icon('play')}PowerPoint 汇报</button>
        <button class="btn block" data-action="export-md">${icon('doc')}Markdown 复核记录</button><button class="btn block" data-action="export-txt">${icon('doc')}纯文本报告</button>
        <button class="btn block" data-action="export-json">${icon('box')}JSON 数据与线索</button>`}
      <button class="btn block" data-action="export-csv" data-report="${paper?'0':'1'}">${icon('save')}Excel 可读的 CSV</button>
      ${paper?`<button class="btn block" data-action="export-ris">${icon('book')}RIS · Zotero / EndNote</button>`:''}
    </div><p class="quiet">${paper?(S.selection.length?'包含跨页勾选的全部题录。':'没有勾选时导出本页题录。'):'导出使用这次报告里的数据，不会重复调用 AI。'}</p></section>`;
  }
  if(d.type==='clear')return `<section class="dialog narrow" role="dialog" aria-modal="true">${head('清除复核记录？')}<p>${Account.user()?'将永久删除此账号的全部复核摘要，其他设备也无法再查看。游客记录不受影响。':'将删除此浏览器保存的游客报告和预览。已下载的报告和收藏不受影响。'}</p><p id="accountError" class="inline-error" role="alert" hidden></p><div class="dialog-actions"><button class="btn" data-action="close-dialog">取消</button><button class="btn primary" data-action="clear-now">确认清除</button></div></section>`;
  return '';
}
function auditCoverage(p){
  const a=p.audit;if(!a)return '';
  const v=a.visual;
  const counts=[a.numeric?num(a.numeric)+' 项数值复算':'',p.coverage?.tests?num(p.coverage.tests)+' 项 t 检验':'',v?num(v.pairs)+' 对 PDF 图块':''].filter(Boolean);
  return `<details class="audit-trace"><summary>程序核对范围${counts.length?' · '+counts.join(' · '):''}</summary>
    <p>${esc(a.format)} · ${num(p.coverage?.textChars||0)} 个提取字符。按同一图表编号对照正文与图注，核对能识别的统计式、比例与显著性标记。未识别的项目仍需查看原件。</p>
    <p>${v?'筛选 '+num(v.checked)+' 块位图，比较 '+num(v.pairs)+' 对。'+esc(v.limits.join(' ')):'没有取得可筛查的 PDF 位图，可上传期刊 PDF。'}</p>
    ${a.sha256?'<p>本次材料 SHA-256 <code>'+esc(a.sha256)+'</code></p>':''}</details>`;
}
function reportVision(p){
  const v=PaperReading.visionSummary(p.vision);
  if(!v)return '';
  if(!v.rows.length)return `<p class="vision-status">${esc(v.title)} · ${esc(v.message)}</p>`;
  return `<details class="audit-trace vision-report" open>
    <summary>${esc(v.title)}${v.model?' · '+esc(v.model):''}</summary>
    ${v.rows.map(row=>`<section><b>${esc(row.location)}</b><div>${esc(row.observation)}</div>
    ${row.uncertainty?'<p>待核实　'+esc(row.uncertainty)+'</p>':''}</section>`).join('')}
    <p>${esc(v.message||v.note)}</p></details>`;
}
function reportReview(p){
  const vision=reportVision(p);
  if(p.aiSkipped)return `<div class="paper-feedback"><b>${p.aiSubmitted?'已提交 · AI 未完成':'已跳过 AI · 不扣额度'}</b><p>${esc(p.aiSkipped)}</p></div>`+vision;
  if(!p.aiReview)return vision;
  const a=p.aiReview,anchors=a.anchors||[];
  const trace=!p.aiFullText?'':anchors.length?`<details class="audit-trace" open><summary>在原文中定位到 ${anchors.length} 处引用</summary>
    ${anchors.map(x=>`<blockquote><b>${esc(x.location)}</b> ${esc(x.quote)}</blockquote>`).join('')}
    <p>逐行匹配了引文。引文含义和数据口径需另行核实。${a.requested>anchors.length?'未能定位的引用未展示。':''}</p></details>`:
    '<p class="quiet">没有可逐字定位的模型引文，以下意见需对照原件。</p>';
  return `<div class="paper-feedback"><b>AI 复核建议</b>${p.aiFullText?'<span> · 全文精读，已发送 '+num(p.aiFullText.chars)+' 字符</span>':p.aiExcerptCount?'<span> · 已向模型发送 '+num(p.aiExcerptCount)+' 段节选</span>':''}<div><span>核对结果</span>${esc(a.scope)}</div>${trace}<div><span>其他解释</span>${esc(a.alternative)}</div><div><span>下一步</span>${esc(a.question)}</div></div>`+vision;
}
function itemExtras(p){
  const figures=p.figures||[];
  const origin=p.origin||'';
  return `${p.match?`<div class="aff-note">${esc(p.match)}</div>`:''}
   ${p.authors?`<p class="quiet">${esc(p.authors)}</p>`:''}
   ${p.coverage?`<div class="read-status">${[origin,p.coverage.textChars?num(p.coverage.textChars)+' 字符':'',p.coverage.dois?p.coverage.dois+' 个引文 DOI':'',p.coverage.tables?p.coverage.tables+' 张表':'',p.coverage.images?p.coverage.images+' 张图':''].filter(Boolean).map(x=>`<span>${esc(x)}</span>`).join('')}</div>`:''}
   ${figures.length?`<details class="tips22"><summary>原图索引 · ${figures.length} 张</summary>${figures.map(x=>`<p><a class="linkish" href="${safeUrl(x.url)}" rel="noreferrer" target="_blank">${esc(x.label)}</a>　${esc(x.caption)}</p>`).join('')}</details>`:''}
   ${p.limits?.length?`<details class="tips22"><summary>未覆盖的部分</summary>${p.limits.map(x=>`<p>${esc(x)}</p>`).join('')}</details>`:''}`;
}
function refreshHeaderTour(){finishTour();S.dialog=null;renderOverlay();}
function setPeriod(n){
  if(!n){S.filters.from='';S.filters.to='';return;}
  const end=showDate(),start=new Date(end+'T00:00:00Z');
  start.setUTCFullYear(start.getUTCFullYear()-n);
  S.filters.from=start.toISOString().slice(0,10);S.filters.to=end;
}
function reviewBack(){
  setPage(S.returnPage==='result'?'home':S.returnPage||'home');
}
function changeFeed(key,value){
  const filters={...S.filters,[key]:value};
  if((filters.kind||filters.field)&&filters.via==='epmc'){
    filters.via='openalex';
    setTimeout(()=>toast('学科与文献类型筛选已改用 OpenAlex'),50);
  }
  doSearch('start',filters);
}
function clearFilter(key){
  const filters={...currentFilter()};
  if(key==='schoolId')filters.organization=filters.schoolId='';
  else if(key==='date')filters.from=filters.to='';
  else if(Object.hasOwn(filters,key))filters[key]=emptyFilters()[key];
  doSearch('start',filters);
}
function paperLink(p){
  if(p.doi)return 'https://doi.org/'+p.doi;
  if(p.pmc)return 'https://pmc.ncbi.nlm.nih.gov/articles/'+p.pmc+'/';
  if(p.pmid)return 'https://pubmed.ncbi.nlm.nih.gov/'+p.pmid+'/';
  if(/^W\d+$/i.test(p.ref))return 'https://openalex.org/'+p.ref;
  return p.url;
}
function extraActions(action,data){
  const i=Number(data.index),sourceRows=listRows();
  switch(action){
    case 'language':S.dialog={type:'language'};renderOverlay();break;
    case 'set-language':PaperZH.select(data.value);break;
    case 'enable-zh':PaperZH.enable();break;
    case 'switch-original':S.dialog.original=!S.dialog.original;PaperZH.refresh($('#overlay'));$('#overlay [data-action="switch-original"]').textContent=S.dialog.original?'看译文':'看原文';break;
    case 'plaza':if(S.page==='home')doSearch('start',{});else setPage('home');break;
    case 'pick-campus':pickCampus(data.id);break;
    case 'group':filterGroup(data.value);break;
    case 'wall':if(!S.dir)return toast('正在读取高校目录');S.dialog={type:'wall',group:currentFilter().campusGroup,term:''};renderOverlay();break;
    case 'wall-group':S.dialog.group=data.value;renderOverlay();break;
    case 'crest-next':case 'crest-prev':{
      const track=$('.crest-track');
      track?.scrollBy({left:(action==='crest-next'?1:-1)*track.clientWidth*.8,behavior:'smooth'});break;
    }
    case 'preview-paper':S.dialog={type:'paper',paper:sourceRows[i],index:i};renderOverlay();break;
    case 'dismiss-hint':finishTour();break;
    case 'layout':S.layout=S.layout==='list'?'tiles':'list';storeLocal.put('paperlens.layout',S.layout);updateStream();break;
    case 'new-feed':useUpdate();break;
    case 'refresh-feed':doSearch('start',currentFilter());break;
    case 'remove-filter':clearFilter(data.value);break;
    case 'to-top':$('.plaza-scroll')?.scrollTo({top:0,behavior:'smooth'});break;
    case 'type':changeFeed('kind',data.value);break;
    case 'field':changeFeed('field',data.value);break;
    case 'journal-feed':changeFeed('journal',currentFilter().journal===data.value?'':data.value);break;
    case 'batch':S.batch=!S.batch;render();break;
    case 'tour-search':refreshHeaderTour();setPage('home');break;
    case 'tour-upload':refreshHeaderTour();ReviewChat.open();break;
    case 'upload':ReviewChat.open();break;
    case 'saved':setPage('saved');break;
    case 'current-report':setPage('result');break;
    case 'review-back':reviewBack();break;
    case 'retry-dir':loadDirectory();break;
    case 'search':doSearch();break;
    case 'refine':S.advanced=!S.advanced;S.scrollReset=true;render();break;
    case 'reset':doSearch('start',{});break;
    case 'date':setPeriod(Number(data.years));render();break;
    case 'prev-page':doSearch('prev');break;
    case 'next-page':doSearch('next');break;
    case 'cancel-search':S.searchAbort?.abort();break;
    case 'swap-index':S.filters.via=S.listing?.via==='epmc'?'openalex':'epmc';doSearch();break;
    case 'catalog':
      if(!S.dir){if(S.dirError)loadDirectory();return toast('正在加载高校目录');}
      if(S.filters.country&&!['CN','HK','MO','TW'].includes(S.filters.country)){S.filters.country='';render();}
      S.dialog={type:'schools'};renderOverlay();break;
    case 'pick-school':S.advanced=true;chooseSchool(data.id);S.dialog=null;render();$('#dept')?.focus();break;
    case 'pick-journal':S.filters.journal=data.value;$('#journal').value=data.value;hideSuggestions();break;
    case 'preset':
      resetSearch();
      if(data.name==='ml')S.filters.query='机器学习';else S.filters.journal=data.name==='science'?'Science':'Nature';
      setPeriod(1);doSearch();break;
    case 'pin':persistFilter();break;
    case 'unpin':S.savedFilters.splice(i,1);storeLocal.put(Account.storage(LS.filters),JSON.stringify(S.savedFilters));render();break;
    case 'run-pin':if(S.savedFilters[i])doSearch('start',S.savedFilters[i].data);break;
    case 'select-page':case 'choose-top':{
      if(action==='select-page'&&sourceRows.every(selected))S.selection=S.selection.filter(p=>!sourceRows.some(r=>r.ref===p.ref||r.doi&&r.doi===p.doi));
      else for(const p of sourceRows.slice(0,action==='choose-top'?5:50)){
        if(!selected(p)&&S.selection.length<50)S.selection.push(p);
      }
      render();break;
    }
    case 'show-abstract':{
      const el=$('#abstract-'+i);el.hidden=!el.hidden;
      if(el.hidden)S.expanded.delete(sourceRows[i].ref);else S.expanded.add(sourceRows[i].ref);
      if(!el.hidden)PaperZH.refresh(el);
      const b=$('[data-action="show-abstract"][data-index="'+i+'"]');
      b.setAttribute('aria-expanded',String(!el.hidden));b.innerHTML=el.hidden?'看摘要 '+icon('down',13):'收起 '+icon('up',13);break;
    }
    case 'trace-author':doSearch('start',{author:sourceRows[i].orcid});break;
    case 'toggle-paper':selectPaper(sourceRows[i]);break;
    case 'keep':toggleFavorite(sourceRows[i]);break;
    case 'clear-selection':S.selection=[];render();break;
    case 'drop-selected':S.selection.splice(i,1);if(!S.selection.length)S.dialog=null;render();break;
    case 'single':case 'copy-paper-link':{
      const p=S.dialog?.type==='paper'?S.dialog.paper:sourceRows[i];
      if(!p)return toast('列表已更新，请重新选择');
      if(action==='single')return ReviewChat.open(p);
      return copyText(paperLink(p),'已复制原文链接');
    }

    case 'basket':case 'citations':case 'export':case 'clear':S.dialog={type:action};renderOverlay();break;
    case 'clear-now':Account.clearHistory();break;
    case 'export-json':closeDialog();download('PaperLens-'+showDate()+'.json',JSON.stringify(S.report,null,2),'application/json');break;
    case 'export-csv':case 'export-ris':closeDialog();listExport(action.slice(7),data.report==='1'?S.report.items:null);break;

    case 'remove-file':S.files.splice(i,1);render();break;
    case 'set-mode':
      if(S.dialog.mode!==data.value&&!S.dialog.testing){
        S.dialog.mode=data.value;S.dialog.error='';S.dialog.webSearch=false;renderOverlay();
      }
      break;
    case 'confirm-mode':confirmMode();break;
    case 'forget-key':personalKey='';S.mode='shared';S.modeChosen=false;ReviewChat.revoke();S.dialog.error='';renderOverlay();paintQuota();toast('已清除本页的个人 Key');break;
    case 'retry-ai':ReviewChat.open();break;
  }
}
function rateChip(r) {
  if (!r) return '';
  const lv = esc(r.level || r.tone || 'info');
  const label = r.label || '';
  return `<span class="rate-chip tone-${lv}">${esc(label)}</span>`;
}
function linkButtons(links, limit = 18) {
  if (!Array.isArray(links)) return '';
  return links.filter((l) => l && /^https?:\/\//.test(l.url || '')).slice(0, limit).map((l) =>
    `<a class="btn outline mini" href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">${icon('arrow', 14)}<span>${esc(l.label || '打开链接')}</span></a>`).join('');
}
function findingHtml(h) {
  return `<button class="finding" data-action="open-finding" data-id="${esc(h.id)}" title="查看证据、原图和复核详情">
    <div class="finding-top"><div class="finding-title-wrap">${rateChip(h.rating)}<span class="finding-title">${esc(h.title)}</span></div><span class="arrow">${icon('arrow', 18)}</span></div>
    <div class="finding-detail">${esc(String(h.detail || '').replace(/\r?\n/g, ' '))}</div>
    <div class="finding-loc">${esc(h.location || '')}</div>
  </button>`;
}
function verificationRows(p) {
  const a=p?.verification;
  if(!a)return [];
  const c=a.counts, g=p.vision?.coverage, x=a.cross, tags={conflict:'有差异',unknown:'未核实',pass:'按所列数据相符'};
  const order={conflict:0,unknown:1,pass:2};
  const entries=[...a.ledger].sort((u,v)=>order[u.status]-order[v.status]);
  const status={read:'已读',partial:'部分可读',missed:'未读到',skipped:'已跳过'};
  const feedback=a.checks.filter(t=>t.status!=='未反馈').length;
  const index=x.links.map(l=>[l.label,l.locations.map(([p,ls])=>'第 '+p+' 页第 '+ls.join('、')+' 行').join(' / ')]);
  return [
    [`逐项复算 · ${c.evaluated} 项已算，${c.conflicts} 项有差异，${c.unknown} 项未核实`,
      '按文中信息可重算的关系列项。未核实包含缺分母、口径不清的数字行及编号。图中数字来自转录，请对照原图。'+(c.suggested?'其中 '+c.suggested+' 项为模型配对建议，仅列待核实，不算程序差异。':'')+(c.omitted?'另有 '+c.omitted+' 项未展开。':'')+(c.clipped?'材料超过处理范围，清单不完整。':''),
      entries.map(l=>[`第 ${l.page} 页${l.region?' · '+l.region:'第 '+l.line+' 行'} · ${l.label} · ${tags[l.status]}`,[l.observed,l.computed?(l.proposal?'候选算式 ':'复算 ')+l.computed:'',l.refs?.length?'依据 '+l.refs.map(r=>'第 '+r.page+' 页第 '+r.line+' 行').join('、'):'',l.detail].filter(Boolean).join('　'),l.status])],
    [g?`图表清单 · 已读 ${g.covered}/${g.total} 项，${g.missing} 项未完整读取`:'图表清单 · 未取得覆盖记录',
      '按已识别的标题、图块和表格区域统计。未识别的图表不在分母中，收到观察也需回查原件。',
      (g?.items||[]).map(t=>[`第 ${t.page} 页 · ${t.region} · ${status[t.status]||'未确认'}`,t.reason||'',t.status==='read'?'pass':'unknown'])],
    [`跨页对照 · ${x.pairs.length} 组原句，${x.links.length} 条索引`,
      '对照项保留两端原文。索引只标注可关联的页行，同一术语或不同数字本身不能证明矛盾。'+(x.more?'另有 '+x.more+' 条索引未展开。':''),
      [...x.pairs.map(t=>[`${t.source} · 第 ${t.pages[0]} 页第 ${t.lines[0]} 行 ↔ 第 ${t.pages[1]} 页第 ${t.lines[1]} 行`,`“${t.left}” ↔ “${t.right}”　${t.result}`]),...index]],
    [`复核方向 · 模型反馈 ${feedback}/${a.checks.length} 项`,
      `${a.skill.name} v${a.skill.version} · ${a.skill.methods} 条方法。反馈含不适用与缺少材料，未反馈项不算通过。`,
      a.checks.map(t=>[t.id+' '+t.title+' · '+t.status,t.reason,t.status==='未反馈'?'unknown':''])]
  ];
}
function verificationPanel(p) {
  return verificationRows(p).map(([title,note,rows])=>`<details class="audit-trace audit-list"><summary>${esc(title)}</summary><p>${esc(note)}</p><div>${rows.map(([a,b,k])=>`<section class="${k==='conflict'?'diff':''}"><b>${esc(a)}</b>${b?'<div>'+esc(b)+'</div>':''}</section>`).join('')}</div></details>`).join('');
}
function renderResults() {
  const r = S.report;
  const counts = { '优先': r.priority || 0, '全部线索': r.hits || 0, '论文': r.papers || 0 };
  const tabs = ['优先', '全部线索', '论文'].map((name) =>
    `<button class="tab ${S.viewFilter === name ? 'active' : ''}" data-action="set-filter" data-filter="${name}">${name} ${counts[name]}</button>`).join('');
  let entries = '';
  if (S.viewFilter === '论文') {
    const items = r.items || [];
    entries = items.map((p) => {
      const doi = p.doi || '';
      let links = '';
      if (doi) links += `<button class="btn outline mini" data-action="copy-doi" data-doi="${esc(doi)}" title="复制 DOI">${icon('copy', 14)}<span>${esc(doi)}</span></button>`;
      links += linkButtons(p.links);
      const gallery = Array.isArray(p.gallery) && p.gallery.length
        ? `<div class="gallery-row">${p.gallery.map((g, i) => `<button class="gallery-thumb" data-action="view-gallery" data-paper="${esc(p.paper)}" data-index="${i}" title="${esc(g.name)}"><img src="${esc(g.dataUrl)}" alt="${esc(g.name)}"></button>`).join('')}</div>`
        : '';
      const ai=items.length===1?'':auditCoverage(p)+reportReview(p);
      const abs = p.abstract ? `<div class="paper-abstract">${esc(p.abstract.slice(0, 320))}${p.abstract.length > 320 ? '…' : ''}</div>` : '';
      return `<div class="paper-item">
        <div class="paper-title-row">${rateChip(p.rating)}<div class="paper-title">${esc(p.paper)}&nbsp;&nbsp;&nbsp;&nbsp;${esc(p.title)}</div></div>
        <div class="paper-note">${esc(p.note || '')}</div>
        ${itemExtras(p)}${ai}${abs}${gallery}
        <div class="paper-links">
          ${p.doi||p.pmid||p.openalex?'<button class="btn outline mini" data-action="find-related" data-paper="'+esc(p.paper)+'">相关论文</button>':''}
          ${links}
        </div>
      </div><div class="rule"></div>`;
    }).join('');
    if (!items.length) entries = `<div class="empty-note">没有查到可用材料。可以缩短检索词，或直接导入原始文件。</div>`;
  } else {
    const all = r.findings || [];
    const filtered = S.viewFilter === '优先' ? all.filter((h) => h.priority) : all;
    const shown = filtered.slice(0, S.showCount);
    entries = shown.map((h) => findingHtml(h) + '<div class="rule"></div>').join('');
    if (!shown.length) entries = `<div class="empty-note">当前范围没有可显示的线索。请在「论文」中查看实际读取的材料。</div>`;
    if (filtered.length > S.showCount) {
      entries += `<div class="center-row"><button class="btn outline" data-action="more-findings">${icon('down', 16)}<span>再看 24 条</span></button></div>`;
    }
  }
  const isDemo = (r.items || []).some((i) => i.journal === '模拟样本');
  const warning = r.warning ? `<div class="result-meta">${esc(r.warning)}</div>` : '';
  const model = r.model ? `<div class="result-meta">${esc(r.model)}</div>` : '';
  const rt = r.rating;
  const ratingCard = rt ? `<div class="rating-card tone-${esc(rt.tone || 'info')}">
      <div class="rating-main">
        <div><div class="rating-label">${esc(rt.label || '')}</div><div class="rating-sub">复核顺序</div></div>
      </div>
      <div class="rating-side">
        <div class="rating-chips">${(rt.reasons || []).map((x) => `<span class="reason-chip">${esc(x)}</span>`).join('')}</div>
        <div class="rating-note">${esc(rt.note || '')}</div>
      </div>
    </div>` : '';
  let aiCards = '';
  if (r.aiPlan) {
    const plan = r.aiPlan;
    const kws = (plan.keywords || []).map((k) => `<span class="kw-chip">${esc(k)}</span>`).join('');
    const rq = (plan.related_queries || []).map((q) => `<button class="kw-chip link" data-action="search-related-query" data-query="${esc(q)}" title="用这个问题重新检索">${esc(q)}</button>`).join('');
    aiCards += `<div class="ai-card"><div class="ai-card-head">${icon('star', 16)}<span>${plan.source === 'ai' ? 'AI 检索策略' : '本地检索策略'}</span>${plan.mode === 'doi' ? '<span class="ai-tag">按论文标识</span>' : ''}</div>
      ${plan.rationale ? `<div class="ai-rationale">${esc(plan.rationale)}</div>` : ''}
      ${kws ? `<div class="chip-row">${kws}</div>` : ''}
      ${rq ? `<div class="ai-sub">延伸问题（点击重新检索）</div><div class="chip-row">${rq}</div>` : ''}
    </div>`;
  }
  const single=r.items?.length===1?r.items[0]:null;
  if (r.aiSummary) aiCards += `<div class="ai-card summary"><div class="ai-card-head">${icon('star', 16)}<span>${single&&single.verification?'复核概览':single?'AI 复核摘要':'AI 复核建议 · 逐篇详情在「论文」中'}</span></div><div class="ai-rationale">${esc(r.aiSummary)}</div></div>`;
  if(single)aiCards+=auditCoverage(single)+reportReview(single);
  if(r.knowledge){
    const k=r.knowledge;
    aiCards+=`<section class="ai-card web-results">
      <div class="ai-card-head">${icon('globe',16)} 联网方法资料</div>
      <div class="ai-rationale">${esc(k.query||'')}</div>
      ${k.sources.map(ref=>`<a href="${safeUrl(ref.url)}" target="_blank" rel="noreferrer noopener">[${esc(ref.id)}] ${esc(ref.title)} · ${esc(ref.host)} ${icon('arrow',12)}</a>`).join('')}
      <p class="quiet">${esc(k.message)}</p></section>`;
  }
  if (r.aiError) aiCards += `<div class="ai-card warn"><div class="ai-rationale">${esc(r.aiError)}</div>${r.paperCode&&r.mode==='shared'?'<button class="linkish" data-action="retry-ai">返回复核窗口</button>':''}</div>`;
  const primaryPaper = (r.items && r.items[0] && r.items[0].paper) || (r.findings && r.findings[0] && r.findings[0].paper) || 'P001';
  return `<div class="page-wrap">
    <div class="result-head">
      <button class="back22" data-action="review-back" title="返回" aria-label="返回">${icon('back',18)}</button><h1 class="result-title" title="${esc(r.title || '')}">${esc(r.title || '论文复核')}</h1>
      <div class="result-actions">
        <button class="btn outline" data-action="export-pptx" ${r.items?.length?'':'disabled'}>${icon('play',15)}PPT 汇报</button>
        <button class="btn primary" data-action="export" title="导出报告">${icon('save', 17)}<span>导出报告</span></button>
      </div>
    </div>
    <div class="page-scroll">
      <div class="stats-card">
        ${r.items?.some(p=>p.coverage?.textChars||p.abstract)?`<div><div class="stat-num">${r.items.filter(p=>p.coverage?.textChars>0).length}/${r.papers || 0}</div><div class="stat-label">读到正文</div></div>`:`<div><div class="stat-num">${r.papers || 0}</div><div class="stat-label">纳入记录</div></div>`}
        <div><div class="stat-num">${single?.verification?.counts?.evaluated??r.values??0}</div><div class="stat-label">${single?.verification?"已复算":"表格数值"}</div></div>
        <div><div class="stat-num">${(r.pairs||0)+(single?.coverage?.pdfImagePairs||0)}</div><div class="stat-label">图像对</div></div>
        <div><div class="stat-num">${r.priority || 0}</div><div class="stat-label">优先复核</div></div>
      </div>
      ${single?.coverage?.textChars?`<div class="read-status"><span>${esc(single.origin||'文件文字层')}</span><span>读取 ${num(single.coverage.textChars)} 字符</span>${!single.verification&&/PDF/i.test(single.origin||single.title||'')?'<span>PDF 表格按文本读取，不计入独立表格数值</span>':''}</div>`:''}
      ${ratingCard}
      ${r.summary ? `<div class="result-summary">${esc(r.summary)}</div>` : ''}
      ${warning}${model}
      ${r.debited?'<div class="result-meta">'+(r.quota?.unlimited===true?'站长已提交 ':'本次已使用共享额度 ')+Number(r.debited)+' 篇</div>':''}
      ${verificationPanel(single)}
      ${aiCards}
      <div class="tabs">${tabs}</div>
      <div class="rule"></div>
      ${entries}
      ${isDemo ? `<div class="center-row"><button class="btn outline" data-action="new-review">${icon('right', 16)}<span>换一篇论文试试</span></button></div>` : ''}
    </div>
  </div>`;
}
function renderHistory() {
  return `<div class="page-wrap">
    <div class="page-head"><h1 class="page-title">复核记录</h1><button class="btn outline" data-action="clear" ${S.history.length?'':'disabled'}>清除记录</button></div>
    <p class="history-scope">${Account.historyNote()}</p>
    <div class="search-field">
      <input id="historySearch" type="text" value="${esc(S.historyQuery)}" placeholder="按标题或日期搜索" aria-label="按标题或日期搜索" autocomplete="off">
      <span class="search-hint ${S.historyQuery ? 'hidden' : ''}" id="historyHint">按标题或日期搜索</span>
    </div>
    <div class="page-scroll" id="historyList">${historyListHtml()}</div>
  </div>`;
}
function historyListHtml() {
  const message=Account.historyState();if(message)return message;
  const q = S.historyQuery.trim().toLowerCase();
  const rows = S.history.filter((h) => (String(h.title) + h.when).toLowerCase().includes(q));
  if (!rows.length) {
    return `<div class="empty-block">${icon('history', 38)}<div class="empty-text">${S.history.length ? '没有匹配的记录' : '还没有复核记录'}</div><button class="btn outline" data-action="new-review">${icon('new', 16)}<span>新建复核</span></button></div>`;
  }
  return rows.map((h) =>
    `<button class="list-row history-row" data-action="open-history" data-id="${esc(h.id)}">
      <div><div class="row-title">${esc(h.title)}</div><div class="history-meta">${esc(h.when)} · ${num(h.papers)} 组 · ${num(h.priority)} 条优先复核${Account.user()?' · 查看摘要':''}</div></div>
      <span class="arrow">${icon('arrow', 18)}</span>
    </button><div class="rule"></div>`).join('');
}
function renderMethods() {
  const tab = S.methodsTab;
  const cards = S.methods ? (S.methods[tab] || []) : [];
  let desc = '';
  if (tab === 'video') desc = `${cards.length} 张方法卡，取材于耿同学讲故事的公开投稿与访谈。点击查看复核步骤、限制和原片。`;
  else desc = `${cards.length} 项复核指南。按材料查依据、看反证，缺少原件时保留问题。`;
  if(S.methodsError&&!S.methods)desc="在线方法库暂不可用，重新打开本页即可重试。";
  return `<div class="page-wrap">
    <div class="page-head">
      <h1 class="page-title">方法库</h1>
      <div class="segmented">
        <button class="btn ${tab === 'video' ? 'tile' : 'ghost-soft'}" style="height:36px;border-radius:18px" data-action="methods-tab" data-tab="video">原片方法</button>
        <button class="btn ${tab === 'checklist' ? 'tile' : 'ghost-soft'}" style="height:36px;border-radius:18px" data-action="methods-tab" data-tab="checklist">综合清单</button>
      </div>
    </div>
    <div class="method-desc">${esc(desc)}</div>
    <div class="search-field">
      <input id="methodSearch" type="text" value="${esc(S.methodsQuery)}" placeholder="搜索方法" aria-label="搜索方法" autocomplete="off">
      <span class="search-hint ${S.methodsQuery ? 'hidden' : ''}" id="methodHint">${tab === 'checklist' ? '搜索引文、伦理、代码……' : '搜索公式、图像、对照……'}</span>
    </div>
    <div class="page-scroll" id="methodList">${methodListHtml()}</div>
  </div>`;
}
function methodListHtml() {
  if (S.methodsError) return `<div class="empty-note">方法卡读取失败，请刷新页面重试。</div>`;
  if (!S.methods) return `<div class="empty-note">正在读取方法库……</div>`;
  const cards = S.methods[S.methodsTab] || [];
  const q = S.methodsQuery.trim().toLowerCase();
  const matched = cards.map((c, i) => ({ c, i })).filter(({ c }) => !q || c.title.toLowerCase().includes(q) ||
    c.fields.some((f) => (f.label + ' ' + f.text).toLowerCase().includes(q)) ||
    c.paragraphs.join(' ').toLowerCase().includes(q));
  if (!matched.length) return `<div class="empty-note">没有找到相关方法，换个关键词试试。</div>`;
  return matched.map(({ c, i }) =>
    `<button class="list-row" data-action="open-method" data-index="${i}">
      <span class="row-title">${esc(c.title)}</span><span class="arrow">${icon('arrow', 16)}</span>
    </button><div class="rule"></div>`).join('');
}
function updateMethodList() {
  const list = document.getElementById('methodList');
  if (list) list.innerHTML = methodListHtml();
  const hint = document.getElementById('methodHint');
  if (hint) hint.classList.toggle('hidden', !!S.methodsQuery);
}
function updateHistoryList() {
  const list = document.getElementById('historyList');
  if (list) list.innerHTML = historyListHtml();
  const hint = document.getElementById('historyHint');
  if (hint) hint.classList.toggle('hidden', !!S.historyQuery);
}
/* ------------------------------------------------------------- overlays */
function renderOverlay() {
  const layer = document.getElementById('overlay');
  const d = S.dialog;
  if (!d) { layer.classList.remove('open'); layer.innerHTML = ''; return; }
  let html = '';
  if (d.type === 'tutorial') html = tutorialHtml();
  else if (d.type === 'account') html=Account.accountDialog(d);
  else if (d.type === 'account-summary') html=Account.summary(d.entry);
  else if (d.type === 'settings'||d.type==='confirm') html = settingsHtml(d);
  else if (d.type === 'detail') html = detailHtml(d);
  else if (d.type === 'image') html = imageHtml(d);
  else if (d.type === 'gallery') html = galleryHtml(d);
  else if (d.type === 'related') html = relatedHtml(d);
  else if (d.type === 'method') html = methodHtml(d);
  else if (d.type === 'warn') html = warnHtml(d);
  else html=extraDialog(d);
  layer.innerHTML = html;
  layer.classList.add('open');
  if(d.type==='account'&&!(d.welcome&&matchMedia('(pointer:coarse)').matches))$('#accountName')?.focus({preventScroll:true});
  if(d.type==='paper')PaperZH.refresh(layer);
  if(d.type==='language')PaperZH.status();
  if(d.type==='wall'){drawWall();$('#wallSearch')?.focus({preventScroll:true});}
  if(d.type==='schools'){updateSchools();$('#schoolFilter')?.focus();}
  if(['settings','confirm'].includes(d.type)){updateApiTarget();updateConfirmation();}
  if(!layer.contains(document.activeElement))layer.querySelector('button')?.focus({preventScroll:true});
}
function allImages(h) {
  const list = [];
  (h.images || []).forEach((u, i) => {
    if (typeof u === 'string' && u.startsWith('data:image/')) list.push({ url: u, label: '匹配区域 ' + (i + 1), kind: 'match' });
  });
  (h.originals || []).forEach((o, i) => {
    if (o && typeof o.dataUrl === 'string' && o.dataUrl.startsWith('data:image/')) list.push({ url: o.dataUrl, label: o.label || ('原图 ' + (i + 1)), kind: 'original' });
  });
  return list;
}
function detailHtml(d) {
  const h = d.finding;
  const source = (S.report.items || []).find((i) => i.paper === h.paper);
  let sample = '';
  if (h.sample) {
    const names = [h.sample.from, h.sample.to + ' 预期', h.sample.to + ' 实际', '差值'];
    const keys = ['value', 'expected', 'actual', 'difference'];
    sample = `<div class="sample-row">${keys.map((k, i) => `<div class="sample-cell ${i === 3 ? 'accent' : ''}" title="${esc(h.sample[k])}"><div class="sample-name">${esc(names[i])}</div><div class="sample-value">${esc(h.sample[k])}</div></div>`).join('')}</div>`;
  }
  const ev = h.evidence || [];
  const evidence = ev.length ? `<div class="review-label">证据与坐标</div><div class="evidence-list">${ev.map((e) => `<div class="evidence-row"><div class="evidence-key">${esc(e.label)}</div><div class="evidence-val">${esc(e.value)}</div></div>`).join('')}</div>` : '';
  const list = allImages(h);
  const matches = list.map((img, idx) => ({ ...img, idx })).filter((x) => x.kind === 'match');
  const originals = list.map((img, idx) => ({ ...img, idx })).filter((x) => x.kind === 'original');
  const grid = (arr, cls) => arr.length ? `<div class="img-grid">${arr.map((x) => `<button class="img-card ${cls}" data-action="view-image" data-index="${x.idx}" title="查看大图：${esc(x.label)}"><img src="${esc(x.url)}" alt="${esc(x.label)}"><span class="img-cap">${esc(x.label)}</span></button>`).join('')}</div>` : '';
  const imgSection = (matches.length || originals.length)
    ? `${matches.length ? `<div class="review-label">匹配区域</div>${grid(matches, '')}` : ''}${originals.length ? `<div class="review-label">原图</div>${grid(originals, 'orig')}` : ''}`
    : '';
  const links = source ? linkButtons(source.links, 8) : '';
  const review = h.review ? `<div class="review-label">复核建议</div><div class="review-text">${esc(h.review)}</div>` : '';
  return `<div class="dialog" role="dialog" aria-modal="true" aria-label="${esc(h.title)}">
    <div class="dialog-head"><div class="dialog-title-row">${rateChip(h.rating)}<h2 class="dialog-title">${esc(h.title)}</h2></div><button class="icon-close" data-action="close-dialog" aria-label="关闭">${icon('x', 18)}</button></div>
    <div class="dialog-meta">${esc(h.paper)}&nbsp;&nbsp;&nbsp;&nbsp;${esc(h.id)}${source ? '&nbsp;&nbsp;&nbsp;&nbsp;' + esc(source.title) : ''}</div>
    <div class="loc-box">${esc(h.location || '')}</div>
    <div class="detail-text">${esc(h.detail || '')}</div>
    ${sample}${evidence}${imgSection}${links ? `<div class="paper-links" style="margin-top:12px">${links}</div>` : ''}${review}
    <div class="dialog-actions detail-actions">
      <button class="btn outline" data-action="copy-finding">${icon('copy', 16)}<span>复制这一条</span></button>
      <button class="btn primary" data-action="close-dialog">关闭</button>
    </div>
  </div>`;
}
function imageHtml(d) {
  const h = d.finding;
  const list = allImages(h);
  const img = list[d.index] || list[0] || { url: '', label: '图像对照' };
  return `<div class="dialog wide image-viewer" role="dialog" aria-modal="true" aria-label="图像对照">
    <div class="dialog-head"><h2 class="dialog-title mid">图像对照 · ${esc(img.label)}</h2><button class="icon-close" data-action="back-detail" title="返回" aria-label="返回">${icon('x', 18)}</button></div>
    <img src="${esc(img.url)}" alt="${esc(img.label)}">
    <div class="dialog-actions"><button class="btn outline" data-action="back-detail">${icon('back', 16)}<span>返回</span></button></div>
  </div>`;
}
function galleryHtml(d) {
  const img = (d.images || [])[d.index] || (d.images || [])[0] || { name: '', dataUrl: '' };
  return `<div class="dialog wide image-viewer" role="dialog" aria-modal="true" aria-label="原图">
    <div class="dialog-head"><h2 class="dialog-title mid">原图 · ${esc(img.name || d.title || '')}</h2><button class="icon-close" data-action="close-dialog" aria-label="关闭">${icon('x', 18)}</button></div>
    <img src="${esc(img.dataUrl)}" alt="${esc(img.name || '原图')}">
    <div class="dialog-actions"><button class="btn primary" data-action="close-dialog">关闭</button></div>
  </div>`;
}
function relatedHtml(d) {
  if (d.loading) {
    return `<div class="dialog" role="dialog" aria-modal="true" aria-label="查找相关论文">
      <div class="dialog-head"><h2 class="dialog-title mid">相关论文</h2><button class="icon-close" data-action="close-dialog" aria-label="关闭">${icon('x', 18)}</button></div>
      <div class="dialog-meta">${esc(d.paperTitle || '')}</div>
      <div class="related-loading"><span class="spinner"></span><span>${d.aiUsed ? '正在让 AI 扩展关键词，并查询被引、参考文献与相似主题…' : '正在查询被引、参考文献与相似主题…'}</span></div>
    </div>`;
  }
  if (d.error) {
    return `<div class="dialog" role="dialog" aria-modal="true" aria-label="查找相关论文">
      <div class="dialog-head"><h2 class="dialog-title mid">相关论文</h2><button class="icon-close" data-action="close-dialog" aria-label="关闭">${icon('x', 18)}</button></div>
      <div class="dialog-meta">${esc(d.paperTitle || '')}</div>
      <div class="warn-text">${esc(d.error)}</div>
      <div class="dialog-actions">
        <button class="btn outline" data-action="find-related" data-paper="${esc(d.paper)}">重试</button>
        <button class="btn primary" data-action="close-dialog">关闭</button>
      </div>
    </div>`;
  }
  const data = d.data || {};
  const plan = data.aiPlan || null;
  const items = data.items || [];
  const kws = plan && plan.keywords && plan.keywords.length
    ? `<div class="chip-row">${plan.keywords.map((k) => `<span class="kw-chip">${esc(k)}</span>`).join('')}</div>` : '';
  return `<div class="dialog" role="dialog" aria-modal="true" aria-label="相关论文">
    <div class="dialog-head"><div class="dialog-title-row">${icon('star', 19)}<h2 class="dialog-title mid">${plan && plan.source === 'ai' ? '相关论文' : '相关论文'}</h2></div><button class="icon-close" data-action="close-dialog" aria-label="关闭">${icon('x', 18)}</button></div>
    <div class="dialog-meta">目标论文：${esc(d.paperTitle || '')}</div>
    ${plan ? `<div class="ai-card" style="margin-top:12px"><div class="ai-card-head">${icon('star', 15)}<span>${plan.source === 'ai' ? 'AI 检索思路' : '引用与关键词'}</span></div>${plan.rationale ? `<div class="ai-rationale">${esc(plan.rationale)}</div>` : ''}${kws}</div>` : ''}
    ${data.aiError ? `<div class="ai-card warn" style="margin-top:10px"><div class="ai-rationale">${esc(data.aiError)}</div></div>` : ''}
    ${data.aiSummary ? `<div class="ai-card summary" style="margin-top:10px"><div class="ai-card-head">${icon('star', 15)}<span>AI 相关性总结</span></div><div class="ai-rationale">${esc(data.aiSummary)}</div></div>` : ''}
    <div class="related-list">
      ${items.length ? items.map((it) => `<div class="related-item">
        <div class="related-top"><span class="rel-chip">${esc(it.relation || '相关')}</span>${it.aiRelation ? `<span class="rel-chip ai">${esc(it.aiRelation)}</span>` : ''}<span class="related-year">${esc(it.journal || '')}${it.year ? ' · ' + esc(it.year) : ''}</span></div>
        <div class="related-title">${esc(it.title)}</div>
        ${it.aiReason ? `<div class="paper-ai">${icon('star', 14)}<span>AI 推荐：${esc(it.aiReason)}</span></div>` : ''}
        ${it.abstract ? `<div class="paper-abstract">${esc(it.abstract.slice(0, 240))}${it.abstract.length > 240 ? '…' : ''}</div>` : ''}
        <div class="paper-links">${linkButtons(it.links, 6)}${it.doi ? `<button class="btn outline mini" data-action="copy-doi" data-doi="${esc(it.doi)}">${icon('copy', 14)}<span>${esc(it.doi)}</span></button>` : ''}</div>
      </div>`).join('') : `<div class="empty-note">暂未找到相关论文。可以换用更具体的题名，或检查网络后重试。</div>`}
    </div>
    <div class="dialog-actions"><button class="btn primary" data-action="close-dialog">关闭</button></div>
  </div>`;
}
function methodHtml(d) {
  const c = d.card;
  const safeLink = c.link && /^https:\/\/www\.bilibili\.com\/video\//.test(c.link.url) ? c.link : null;
  return `<div class="dialog small" role="dialog" aria-modal="true" aria-label="${esc(c.title)}">
    <div class="dialog-head"><h2 class="dialog-title mid">${esc(c.title)}</h2><button class="icon-close" data-action="close-dialog" aria-label="关闭">${icon('x', 18)}</button></div>
    ${c.fields.map((f) => `<div class="method-field-label">${esc(f.label)}</div><p class="method-field-text">${esc(f.text)}</p>`).join('')}
    ${c.paragraphs.map((p) => `<p class="method-para">${esc(p)}</p>`).join('')}
    ${safeLink ? `<div class="method-link-label">${esc(safeLink.label)}</div><a class="btn outline" href="${esc(safeLink.url)}" target="_blank" rel="noopener noreferrer">${icon('arrow', 16)}<span>打开原片</span></a>` : ''}
  </div>`;
}
function warnHtml(d) {
  return `<div class="dialog narrow" role="dialog" aria-modal="true" aria-label="${esc(d.title)}">
    <h2 class="dialog-title">${esc(d.title)}</h2>
    <div class="warn-text">${esc(d.message)}</div>
    <div class="dialog-actions"><button class="btn primary large" data-action="close-dialog">${esc(d.actionLabel || '知道了')}</button></div>
  </div>`;
}
/* --------------------------------------------------------------- actions */
function handleAction(action, data) {
  if(S.busy&&!['stop-task','toggle-theme','toggle-rail'].includes(action))return;
  if(action.startsWith('cnki-'))return CNKI.action(action,data);
  if(action.startsWith('account-'))return Account.action(action,data);
  switch (action) {
    case 'toggle-theme':
      S.theme = S.theme === 'light' ? 'dark' : 'light';
      try { localStorage.setItem(LS.theme, S.theme); } catch (_) { /* ignore */ }
      render();
      break;
    case 'toggle-rail':
      if (window.innerWidth < 990) { toast('拉宽窗口可展开侧栏'); return; }
      S.collapsed = !S.collapsed;
      render();
      break;
    case 'new-review':
      S.menu = null;
      if (S.busy) { S.page = 'home'; render(); return; }
      S.input = ''; S.files = [];
      S.page = 'home';
      S._focusInput = true;
      S.scrollReset = true;
      render();
      break;
    case 'nav-cnki': setPage('cnki');CNKI.load();break;
    case 'nav-chat': ReviewChat.open(); break;
    case 'nav-history': setPage('history'); break;
    case 'nav-methods': setPage('methods'); break;
    case 'open-tutorial': S.menu = null; openTutorial(); break;
    case 'open-settings': S.menu = null; openSettings({ onboarding: false }); break;
    case 'export-md': closeDialog();exportReport('md'); break;
    case 'export-txt': closeDialog();exportReport('txt'); break;
    case 'export-pptx': closeDialog();exportPptx(); break;
    case 'find-related':
      if (data.paper) openRelated(data.paper);
      break;
    case 'search-related-query':closeDialog();doSearch('start',{query:data.query});break;
    case 'view-gallery': {
      const p = (S.report.items || []).find((x) => x.paper === data.paper);
      if (p && p.gallery && p.gallery.length) {
        S.dialog = { type: 'gallery', images: p.gallery, index: parseInt(data.index, 10) || 0, title: p.title };
        renderOverlay();
      }
      break;
    }
    case 'run-demo': runDemo(); break;
    case 'stop-task': stopTask(); break;
    case 'set-filter':
      S.viewFilter = data.filter;
      S.showCount = 24;
      S.scrollReset = true;
      render();
      break;
    case 'more-findings':
      S.showCount += 24;
      render();
      break;
    case 'open-finding': {
      const h = (S.report.findings || []).find((x) => x.id === data.id);
      if (h) { S.dialog = { type: 'detail', finding: h }; renderOverlay(); }
      break;
    }
    case 'close-dialog': closeDialog(); break;
    case 'copy-finding':
      if (S.dialog && S.dialog.finding) copyText(detailText(S.dialog.finding), '已复制');
      break;
    case 'view-image':
      if (S.dialog && S.dialog.finding) {
        S.dialog = { type: 'image', finding: S.dialog.finding, index: parseInt(data.index, 10) || 0 };
        renderOverlay();
      }
      break;
    case 'back-detail':
      if (S.dialog && S.dialog.finding) {
        S.dialog = { type: 'detail', finding: S.dialog.finding };
        renderOverlay();
      }
      break;
    case 'copy-doi': copyText(data.doi || '', '已复制'); break;
    case 'open-history': openHistoryEntry(data.id); break;
    case 'methods-tab':
      S.methodsTab = data.tab === 'checklist' ? 'checklist' : 'video';
      S.methodsQuery = '';
      render();
      break;
    case 'open-method': {
      if (!S.methods) return;
      const card = (S.methods[S.methodsTab] || [])[parseInt(data.index, 10)];
      if (card) { S.dialog = { type: 'method', card }; renderOverlay(); }
      break;
    }
    case 'finish-tour':
      finishTour();
      S.tutorialOnboarding = false;
      S.dialog = null;
      renderOverlay();
      break;
    case 'tutorial-demo':
      finishTour();
      S.dialog = null;
      S.tutorialOnboarding = false;
      runDemo();
      break;
    case 'settings-test': testSettings(); break;
    default: extraActions(action,data); break;
  }
}
let journalTimer,sourceCall,suggestPos=-1;
function hideSuggestions(){
  for(const el of document.querySelectorAll('.suggest'))el.hidden=true;
  for(const el of document.querySelectorAll('[role=combobox]'))el.setAttribute('aria-expanded','false');
  suggestPos=-1;clearTimeout(journalTimer);sourceCall?.abort();
}
function suggest(t){
  hideSuggestions();
  if(!['org','journal'].includes(t.id))return;
  const school=t.id==='org',box=school?$('#schoolSuggest'):$('#journalSuggest');
  const q=t.value.trim();
  box.hidden=false;t.setAttribute('aria-expanded','true');
  if(school)box.innerHTML=schoolOptions(q);
  else{
    const local=journalExamples().filter(x=>simple(x).includes(simple(q))).slice(0,10);
    box.innerHTML=journalOptions(local);
    if(q.length>=3&&!local.some(x=>simple(x)===simple(q))&&!/^\d{4}-\d{3}[\dX]$/i.test(q)){
      sourceCall=new AbortController();const request=sourceCall;
      journalTimer=setTimeout(async()=>{
        try{
          const list=await api('journals',{query:q},request.signal);
          if(!request.signal.aborted&&list.length&&t.value.trim()===q&&document.activeElement===t){
            box.innerHTML=journalOptions(list);suggestPos=-1;
          }
        }catch(_){/* The full journal title remains usable. */}
      },500);
    }
  }
}
function fieldChanged(t){
  const k=t.dataset.filter;
  if(k&&Object.hasOwn(S.filters,k)){
    S.filters[k]=t.type==='checkbox'?t.checked:t.value;
    if(k==='country'&&S.filters.schoolId&&t.value&&t.value!=='CN'&&S.schoolsById?.get(S.filters.schoolId)?.cc!==t.value){
      chooseSchool('');$('#org').value='';toast('已清除其他地区的学校');
    }
  }
  if(t.id==='org'){
    S.filters.schoolId='';S.filters.organization=t.value;
  }else if(t.id==='queryInput')S.input=t.value;
  else if(t.id==='methodSearch'){S.methodsQuery=t.value;updateMethodList();}
  else if(t.id==='historySearch'){S.historyQuery=t.value;updateHistoryList();}
  else if(t.id==='autoPpt'&&S.dialog)S.dialog.autoPpt=t.checked;
  else if(t.id==='webSearch'&&S.dialog?.mode==='shared'){S.dialog.webSearch=t.checked;updateConfirmation();}
  else if(t.id==='visionOpt'&&S.dialog?.type==='full-preview'){
    S.dialog.vision=t.checked;
    if(S.pending)S.pending.vision=t.checked;
  }
  else if(t.id==='saveResult'&&S.dialog)S.dialog.save=t.checked;
  else if(t.id==='schoolFilter'||t.id==='province')updateSchools();
  else if(t.id==='wallSearch'&&S.dialog?.type==='wall'){S.dialog.term=t.value;drawWall();}
  else if(t.closest('.api-fields'))updateApiTarget(t);
}
document.addEventListener('focusin',e=>{if(['org','journal'].includes(e.target.id))suggest(e.target);else if(!e.target.closest('.suggest'))hideSuggestions();});
document.addEventListener('input',e=>{
  if(!e.isComposing)ReviewChat.edit(e.target);
  fieldChanged(e.target);
  if(['org','journal'].includes(e.target.id)&&!e.isComposing)suggest(e.target);
});
document.addEventListener('compositionend',e=>{ReviewChat.edit(e.target);if(['org','journal'].includes(e.target.id))suggest(e.target);});
document.addEventListener('change',e=>{
  const k=e.target.dataset.switch;
  if(['field','kind','sort'].includes(k)){changeFeed(k,e.target.value);return;}
  if(e.target.matches('select,input[type=checkbox],input[type=date]')){ReviewChat.edit(e.target);fieldChanged(e.target);}
});
document.addEventListener('click',e=>{
  if(e.target===$('#overlay')){closeDialog();return;}
  if(!e.target.closest('.combobox'))hideSuggestions();
  const el=e.target.closest('[data-action]');
  if(!el||el.tagName==='A'||el.disabled)return;
  e.preventDefault();
  if(el.dataset.action.startsWith('desk-'))return ReviewChat.action(el.dataset.action,{...el.dataset,el});
  handleAction(el.dataset.action,el.dataset);
});
document.addEventListener('keydown',e=>{
  if(e.isComposing)return;
  const t=e.target;
  if(e.key==='Escape'){
    e.preventDefault();
    if($('.suggest:not([hidden])'))hideSuggestions();
    else if(S.dialog)closeDialog();
    else if(S.advanced&&S.page==='home'){S.advanced=false;render();}
    return;
  }
  if(e.key==='F1'){e.preventDefault();if(!S.dialog)openTutorial();return;}
  if(S.dialog){
    if(e.key==='Enter'&&t.id==='ownKey'){e.preventDefault();$('#confirmMode')?.focus();}
    if(e.key==='Tab'){
      const list=[...document.querySelectorAll('#overlay button:not([disabled]),#overlay input:not([disabled]),#overlay select,#overlay a[href],#overlay summary')];
      if(!list.length)return;
      if(e.shiftKey&&(t===list[0]||!t.closest('#overlay'))){e.preventDefault();list.at(-1).focus();}
      else if(!e.shiftKey&&(t===list.at(-1)||!t.closest('#overlay'))){e.preventDefault();list[0].focus();}
    }
    return;
  }
  if(S.busy)return;
  if(t.matches('[role=combobox]')&&['ArrowDown','ArrowUp','Enter'].includes(e.key)){
    const box=t.parentElement.querySelector('.suggest');
    if(!box.hidden){
      const items=box.querySelectorAll('button');
      if(e.key==='Enter'){
        const picked=items[suggestPos]||items[0];
        if(picked&&(suggestPos>=0||t.id==='org'&&t.value.trim()&&schoolRank(S.schoolsById.get(picked.dataset.id),simple(t.value))<0)){e.preventDefault();picked.click();return;}
      }else if(items.length){
        e.preventDefault();
        suggestPos=(suggestPos+(e.key==='ArrowDown'?1:-1)+items.length)%items.length;
        items.forEach((x,i)=>x.classList.toggle('candidate',i===suggestPos));
        items[suggestPos].scrollIntoView({block:'nearest'});return;
      }
    }
  }
  if(e.key==='Enter'&&t.closest('.filters-box')&&t.matches('input:not([type=checkbox])')){e.preventDefault();hideSuggestions();doSearch();return;}
  if(e.key==='/'&&!t.matches('input,textarea,select')&&S.page==='home'){e.preventDefault();$('#globalQuery')?.focus();return;}
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='o'){e.preventDefault();$('#fileInput').click();}
});
let dragDepth = 0;
window.addEventListener('dragenter', (e) => {
  if (!e.dataTransfer || !Array.from(e.dataTransfer.types || []).includes('Files')) return;
  dragDepth++;
  if (S.page==='chat' && !S.busy && !S.dialog) {
    const comp = document.getElementById('composer');
    if (comp) comp.classList.add('drag');
  }
});
window.addEventListener('dragover', (e) => {
  if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files')) e.preventDefault();
});
window.addEventListener('dragleave', (e) => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) {
    const comp = document.getElementById('composer');
    if (comp) comp.classList.remove('drag');
  }
});
window.addEventListener('drop', (e) => {
  dragDepth = 0;
  const comp = document.getElementById('composer');
  if (comp) comp.classList.remove('drag');
  if (!e.dataTransfer || !e.dataTransfer.files || !e.dataTransfer.files.length) return;
  e.preventDefault();
  if (S.busy || S.dialog) return;
  const list = Array.from(e.dataTransfer.files).map((f) => ({ file: f, name: f.name, path: f.webkitRelativePath || f.name }));
  attachFiles(list);
});
/* ----------------------------------------------------------------- files */
document.getElementById('fileInput').addEventListener('change', (e) => {
  const files = Array.from(e.target.files || []).map((f) => ({ file: f, name: f.name, path: f.webkitRelativePath || f.name }));
  e.target.value = '';
  attachFiles(files);
});
doSearch();loadBootstrap();loadDirectory();syncQuota();Account.init();
