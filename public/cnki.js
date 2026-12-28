'use strict';

// Public journal selection and local bibliography import share the review actions, not their source labels.
const CNKI=(()=>{
  const MAX_BYTES=4*1024*1024, MAX_ROWS=2000, PAGE=25;
  const fields={
    title:'题名|中文题名|篇名|论文题目|题目|标题|title|articletitle|papertitle|TI|T1|%T',
    authors:'作者|作者姓名|著者|责任者|author|authors|AU|A1|%A',
    org:'单位|作者单位|作者机构|机构|机构名称|作者地址|学位授予单位|organ|organization|institution|affiliation|affiliations|authoraddress|authoraffiliation|address|AD|%+',
    journal:'来源|来源期刊|刊名|期刊|期刊名称|文献来源|出版物名称|期刊名|出处|source|sourcetitle|journal|journaltitle|secondarytitle|JF|JO|J1|T2|%J|%B',
    year:'年|年份|出版年|发表年|发表时间|发表日期|出版日期|出版时间|出版年份|year|publicationyear|publicationdate|pubtime|PY|Y1|YR|DA|%D',
    abstract:'摘要|中文摘要|内容提要|abstract|summary|AB|N2|%X',
    doi:'doi|数字对象标识符|DO|%R',url:'链接|网址|url|UR|LK|%U',
    start:'RT|TY|%0|referencetype|reftype|参考文献类型|文献类型|srcdatabase|来源库',end:'ER'
  };
  const keys=new Map(Object.entries(fields).flatMap(([k,list])=>list.split('|').map(v=>[v.toLowerCase(),k])));
  function field(tag){
    const name=tag.normalize('NFKC').toLowerCase().replace(/[\s_()[\]{}]/g,'');
    for(const k of name.split(/[-—]/))if(keys.has(k))return keys.get(k);
    return '';
  }
  function decode(input){
    const b=new Uint8Array(input);
    if(b.length>MAX_BYTES)throw Error('题录文件请控制在 4 MB 内。');
    const encoding=b[0]===255&&b[1]===254?'utf-16le':b[0]===254&&b[1]===255?'utf-16be':'utf-8';
    try{return new TextDecoder(encoding,{fatal:true}).decode(b);}
    catch{
      try{return new TextDecoder('gb18030',{fatal:true}).decode(b);}
      catch{throw Error('无法识别文本编码。请另存为 UTF-8 再导入。');}
    }
  }
  function doiOf(value){
    const m=/^(?:(?:doi\s*[:：]\s*)|(?:https?:\/\/(?:dx\.)?doi\.org\/))?(10\.\d{4,9}\/[-._a-z0-9:;()+/]+)[.,，。；;]*$/i.exec(value.trim());
    if(!m)return '';
    let d=m[1].replace(/[;.]+$/,'').toLowerCase();
    if(d.endsWith(')')&&d.split(')').length>d.split('(').length)d=d.slice(0,-1);
    return d.length<=255&&!d.endsWith('/')?d:'';
  }
  // Do not share session parameters or arbitrary links from exported citation files.
  function publicUrl(value){
    if(!value)return '';
    let u;
    try{u=new URL(value);}catch{return '';}
    if(u.protocol!=='https:'||u.username||u.password||u.port)return '';
    if(/^[a-z0-9-]+\.cbpt\.cnki\.net$/.test(u.hostname)&&
       /^\/portal\/journal\/portal\/client\/paper\/[a-z0-9]{32}\/?$/.test(u.pathname)){
      return u.origin+u.pathname.replace(/\/$/,'');
    }
    if(u.hostname==='kns.cnki.net'&&/^\/(?:kcms\/detail\/detail\.aspx|kcms2\/article\/abstract)$/i.test(u.pathname)){
      const fields=new URLSearchParams();
      for(const [k,v] of u.searchParams){
        if(/^(?:dbcode|dbname|filename)$/i.test(k)&&/^[A-Za-z0-9_-]{1,64}$/.test(v))fields.set(k.toLowerCase(),v);
      }
      if(!fields.has('filename'))return '';
      fields.sort();
      return u.origin+u.pathname+'?'+fields;
    }
    return '';
  }
  function linkOf(row){
    return row.url||(row.doi?'https://doi.org/'+row.doi:'');
  }
  function paper(row){
    return {...row,source:'cnki',url:linkOf(row),abstract:row.abstract||'',pmid:'',pmc:'',oaId:''};
  }
  function byUrl(raw){
    const url=publicUrl(raw);
    const doi=typeof raw==='string'&&/^https:\/\/doi\.org\//i.test(raw)?doiOf(raw):'';
    if(!url&&!doi)return null;
    const match=r=>url?r.url===url:r.doi.toLowerCase()===doi;
    const row=feed.find(match);
    return row?paper(row):null;
  }
  function assign(row,k,v){
    v=v.trim();
    if(!v||!k)return;
    if(!row[k])row[k]=v;
    else if(['authors','org'].includes(k)&&row[k]!==v)row[k]+='；'+v;
  }
  function csv(text,sep,add){
    let header,row=[],cell='',quoted=false;
    function line(){
      row.push(cell);cell='';
      if(row.some(v=>v.trim())){
        if(!header)header=row.map(field);
        else{
          const item={};
          header.forEach((k,i)=>assign(item,k,row[i]||''));
          add(item);
        }
      }
      row=[];
    }
    for(let i=0;i<text.length;i++){
      const c=text[i];
      if(c==='"'&&quoted&&text[i+1]==='"'){cell+='"';i++;}
      else if(c==='"'&&(quoted||!cell))quoted=!quoted;
      else if(!quoted&&c===sep){
        if(row.length>=250)throw Error('表格列数过多，请只导出题录字段。');
        row.push(cell);cell='';
      }else if(!quoted&&c==='\n')line();
      else cell+=c;
    }
    if(quoted)throw Error('表格有未闭合的双引号，请检查原文件。');
    line();
  }
  function tagged(text,add){
    let row={},last='';
    const finish=()=>{if(Object.keys(row).length)add(row);row={};last='';};
    for(const raw of text.split('\n')){
      const s=raw.trim();
      if(!s){last='';continue;}
      const m=/^(\{[^}]{1,60}\}|\[[^\]]{1,60}\])\s*[:：=]?\s*(.*)$/.exec(s)
        || /^(%[A-Za-z0-9+])\s+(.*)$/.exec(s)
        || /^([A-Z][A-Z0-9])(?:\s+-\s*|\s+)(.*)$/.exec(s)
        || /^([^:：]{1,52})\s*[:：]\s*(.*)$/.exec(s);
      if(!m){
        if(last==='abstract')row.abstract=(row.abstract||'')+' '+s;
        continue;
      }
      const k=field(m[1]);
      last=k;
      if(k==='start'||k==='end'){finish();continue;}
      if(k==='title'&&row.title)finish();
      assign(row,k,m[2]);
    }
    finish();
  }
  function parse(input){
    if(typeof input!=='string'||input.length>MAX_BYTES||new TextEncoder().encode(input).length>MAX_BYTES)throw Error('单次导入的题录文本请控制在 4 MB 内。');
    const text=input.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').trim();
    if(!text||text.includes('\0'))throw Error('请使用导出的文本题录。Excel 请先另存为 CSV。');
    const rows=[];
    let skipped=0,invalid=0;
    function add(obj){
      if(rows.length+skipped>=MAX_ROWS)throw Error('一次最多导入 2,000 条题录，请分批导出。');
      if(!obj.title){skipped++;return;}
      const clean=k=>(obj[k]||'').replace(/[\u0000-\u001f\s]+/g,' ').trim();
      const doi=doiOf(clean('doi'))||(/^https?:\/\/(?:dx\.)?doi\.org\//i.test(clean('url'))?doiOf(clean('url')):'');
      if(obj.doi&&!doi)invalid++;
      const url=publicUrl(clean('url'));
      rows.push({...(url?{url}:{}),title:clean('title'),authors:clean('authors'),org:clean('org'),journal:clean('journal'),
        year:clean('year').match(/(?:18|19|20|21)\d{2}/)?.[0]||'',abstract:clean('abstract'),doi});
    }
    const first=text.split('\n',1)[0];
    const sep=['\t',',',';'].find(s=>first.includes(s)&&first.split(s).some(v=>field(v.replace(/"/g,''))==='title'));
    if(sep)csv(text,sep,add);
    else tagged(text,add);
    if(!rows.length)throw Error('未找到题名。请使用包含题名的 RefWorks、EndNote、NoteExpress、RIS 或带表头的 CSV。');
    return {rows,skipped,invalid};
  }
  const norm=s=>s.normalize('NFKC').toLowerCase().replace(/\s+/g,'');
  function matches(row,filters){
    return Object.entries(filters).every(([k,v])=>!v||norm(row[k]||'').includes(norm(v)));
  }
  function toText(row){
    return ['仅题录，未包含论文全文。','题名：'+row.title,row.authors&&'作者：'+row.authors,
      row.org&&'单位：'+row.org,row.journal&&'刊名：'+row.journal,row.year&&'年份：'+row.year,
      row.doi&&'DOI：'+row.doi,row.url&&'来源链接：'+row.url,row.keywords&&'关键词：'+row.keywords,row.abstract&&'摘要：'+row.abstract].filter(Boolean).join('\n');
  }

  let feed=[],data=null,busy=false,poll,requestId=0,error='';
  const empty=()=>({q:'',journal:'',from:'',to:'',page:0});
  let filters=empty();
  function reset(){filters=empty();clearTimeout(poll);requestId++;busy=false;}
  function stamp(v){return new Date(v).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});}
  function page(){
    return `<section class="ck page-scroll" aria-label="知网广场"><div class="ck-inner">
      <div class="ck-title"><h1>知网广场</h1><a class="btn outline mini" href="https://kns.cnki.net/kns8s/AdvSearch" target="_blank" rel="noopener noreferrer">知网高级检索 ${icon('arrow',14)}</a></div>
      ${ReviewChat.guide()}
      <div class="ck-search"><label class="ck-query">${icon('search',18)}<input id="ckQuery" placeholder="搜索题名、期刊、作者、单位" type="search" value="${esc(filters.q)}" aria-label="搜索知网广场" maxlength="150"></label>
        <select aria-label="选择期刊" data-ck-wall="journal" id="ckJournal">${journalOptions()}</select></div>
      <div class="ck-wall-dates"><label>从 <input aria-label="开始日期" type="date" id="ckFrom" value="${esc(filters.from)}"></label>
        <label>到 <input aria-label="结束日期" type="date" id="ckTo" value="${esc(filters.to)}"></label>
        <button class="btn outline mini" data-action="cnki-today">今天</button><button data-action="cnki-clear">重置</button></div>
      <div id="ckWallList">${list()}</div>
    </div></section>`;
  }
  function journalOptions(){
    const names=[...new Set(feed.map(p=>p.journal))].sort((a,b)=>a.localeCompare(b,'zh-CN'));
    return options([['','所有期刊'],...names.map(n=>[n,n])],filters.journal);
  }
  function list(){
    const f=filters,q=norm(f.q),rows=feed.filter(p=>(!q||norm([p.title,p.authors,p.org,p.journal,p.doi].join(' ')).includes(q))&&
      (!f.journal||p.journal===f.journal)&&(!f.from||p.date>=f.from)&&(!f.to||p.date<=f.to));
    const n=Math.max(1,Math.ceil(rows.length/12));
    f.page=Math.min(f.page,n-1);
    const note=data?.synced?'最近成功同步 '+stamp(data.synced):'本地题录快照';
    const status=[note,data?.refreshing?'同步中':data?.checked&&!data?.current?'上次同步未取得新数据':'',feed.length?'最新日期 '+feed[0].date:''].filter(Boolean).join(' · ');
    return `<div class="ck-wall-meta"><span>${rows.length} 篇 · ${esc(status)}</span>
        <button class="flat-btn" data-action="cnki-refresh" ${busy?'disabled':''}>${icon('refresh',14)} ${busy?'读取中':'刷新'}</button></div>
      <p class="ck-hint">${error?esc(error)+' ':''}${data?'轮询 '+data.coverage+' 家期刊的公开目录，选取部分新文，非知网全库。日期按出版时间，未标明时用发布时间。':''}</p>
      <div class="cn-shelf tiles ck-square">${rows.slice(f.page*12,f.page*12+12).map(p=>`<article class="cn-card result-row"><div class="card-copy">
        <div class="ck-sub"><b>${esc(p.journal)}</b><time>${esc(p.date)}${p.dateType==='发布'?' 发布':''}</time></div>
        <a class="entry-title card-title" href="${safeUrl(p.url)}" target="_blank" rel="noopener noreferrer">${esc(p.title)}</a>
        <div class="card-journal">${esc(p.org||'')}</div>
        ${ReviewChat.facts(p)}
        <div class="mini-tools"><button class="flat-btn" data-action="cnki-copy" data-code="${esc(p.code)}">${icon('copy',14)} 复制链接</button>
          <span class="flex-spacer"></span>${ReviewChat.downloadLink(p)}
          <button class="btn primary mini" data-action="cnki-open" data-code="${esc(p.code)}">上传复核 ${icon('arrow',14)}</button></div>
      </div></article>`).join('')}</div>
      ${rows.length?'':`<div class="no-results" role="status">${busy?'正在读取期刊题录…':f.from&&f.to&&f.from>f.to?'开始日期不能晚于结束日期。':f.from&&f.from===f.to?'当前已同步的题录中，'+esc(f.from)+' 暂无符合条件的论文。':'没有匹配的题录，试试调整搜索范围。'}</div>`}
      ${n>1?`<div class="ck-pager"><button data-action="cnki-prev" ${f.page?'':'disabled'}>上一页</button>${f.page+1} / ${n}<button data-action="cnki-next" ${f.page+1===n?'disabled':''}>下一页</button></div>`:''}`;
  }
  function update(){
    const el=$('#ckWallList');if(el)el.innerHTML=list();
  }
  async function load(){
    if(busy)return;
    clearTimeout(poll);busy=true;error='';update();const n=++requestId;
    try{
      const reply=await api('cnki',null,AbortSignal.timeout(12000));
      if(n!==requestId)return;
      data=reply;feed=data.items;
      const sel=$('#ckJournal');if(sel)sel.innerHTML=journalOptions();
    }catch{error='本次读取失败，请稍后刷新。';}
    finally{
      if(n===requestId){
        busy=false;update();
        poll=setTimeout(()=>{if(S.page==='cnki'&&!S.busy&&!document.hidden)load();},data?.refreshing?8000:300000);
      }
    }
  }
  function action(name,attrs){
    const p=feed.find(p=>p.code===attrs.code);
    if(name==='cnki-refresh')return load();
    if(name==='cnki-open')return p?ReviewChat.open(p):toast('题录已更新，请重新选择。');
    if(name==='cnki-copy')return p&&copyText(p.url,'已复制原文链接');
    if(name==='cnki-next'||name==='cnki-prev'){filters.page=Math.max(0,filters.page+(name==='cnki-next'?1:-1));}
    if(name==='cnki-clear')filters=empty();
    if(name==='cnki-today'){filters.from=filters.to=data?.today||showDate();filters.page=0;}
    render();$('.ck.page-scroll')?.scrollTo(0,0);
  }
  if(typeof document!=='undefined')document.addEventListener('input',e=>{
    const key=({ckQuery:'q',ckJournal:'journal',ckFrom:'from',ckTo:'to'})[e.target.id];
    if(key){filters[key]=e.target.value;filters.page=0;update();}
  });
  return {page,action,load,reset,parse,decode,matches,toText,byUrl};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=CNKI;
