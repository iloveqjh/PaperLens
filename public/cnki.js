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
    const row=feed.find(match)||state.rows.find(match);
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

  // Never treat locally supplied imports as part of the public journal selection.
  const feed=(typeof CNKI_FEED!=='undefined'?CNKI_FEED:typeof require==='function'?require('./cnki-feed'):[]).map((r,i)=>({...r,i,year:r.date.slice(0,4)}));
  const journals=[...new Set(feed.map(r=>r.journal))].sort((a,b)=>a.localeCompare(b,'zh-CN'));
  const WALL_PAGE=12;
  const newFilters=()=>({q:'',journal:'',from:'',to:'',order:'desc'});
  const fresh=()=>({
    tab:'wall',wall:{...newFilters(),page:0,batch:false,picked:new Set()},
    rows:[],selected:new Set(),filters:{},page:0,query:'',paste:'',notes:''
  });
  let state=fresh();
  const reset=()=>{state=fresh();};
  const columns={title:'题名',org:'单位',authors:'作者',journal:'刊名',year:'年份'};
  const filtered=()=>state.rows.filter(r=>matches(r,state.filters));
  const selected=()=>state.rows.filter(r=>state.selected.has(r.i));
  const dois=rows=>[...new Set(rows.map(r=>r.doi).filter(Boolean))];
  function results(){
    const rows=filtered(),picked=selected(),n=dois(picked).length,missing=picked.filter(p=>!p.doi).length;
    const pages=Math.max(1,Math.ceil(rows.length/PAGE));
    const start=state.page*PAGE;
    const all=rows.length&&rows.every(r=>state.selected.has(r.i));
    const hidden=picked.filter(r=>!matches(r,state.filters)).length;
    return `<div class="ck-summary" aria-live="polite">筛出 ${rows.length} / ${state.rows.length} 条 · 已选 ${picked.length} 条${hidden?'（含 '+hidden+' 条筛选外题录）':''}
      <button data-action="cnki-all" ${!rows.length?'disabled':''}>${all?'取消本次筛选':'选中筛选结果'}</button>
      ${picked.length?'<button data-action="cnki-none">清空选择</button>':''}</div>
      <div class="ck-tools">
        <button class="btn primary" data-action="cnki-doi" ${n?'':'disabled'}>${icon('link',16)}按 DOI 复核${n?' · '+n:''}</button>
        <button class="btn outline" data-action="cnki-meta" ${missing?'':'disabled'}>仅复核无 DOI 题录${missing?' · '+missing:''}</button>
      </div>
      <p class="ck-hint">两类分开提交，每批最多 50 篇。DOI 去重后查公开来源。无 DOI 只对题录及所含摘要做规则检查，无法核对全文。</p>
      ${rows.slice(start,start+PAGE).map(r=>`<article class="ck-row">
        <label><input type="checkbox" data-ck-row="${r.i}" ${state.selected.has(r.i)?'checked':''}>
         <span><strong>${esc(r.title)}</strong>
          <span class="ck-byline">${esc([r.authors,r.journal,r.year].filter(Boolean).join(' · '))}</span>
          ${r.org?'<span class="ck-byline">'+esc(r.org)+'</span>':''}
         </span></label>
        <div class="ck-meta"><span>${esc(r.doi||'无可用 DOI')}</span>
        <button data-action="cnki-find" data-i="${r.i}">在本站补查 ${icon('arrow',14)}</button></div>
        <div class="ck-meta">${rowActions(r,'import')}</div>
        ${r.abstract?'<details><summary>摘要</summary><p>'+esc(r.abstract)+'</p></details>':''}
      </article>`).join('')||'<p class="ck-empty">没有符合条件的题录。<button data-action="cnki-filters">重置筛选</button></p>'}
      ${pages>1?`<div class="ck-pager"><button class="btn outline" data-action="cnki-prev" ${state.page?'':'disabled'}>上一页</button>
        ${state.page+1} / ${pages}<button class="btn outline" data-action="cnki-next" ${state.page+1<pages?'':'disabled'}>下一页</button></div>`:''}`;
  }
  function wallFiltered(){
    const w=state.wall,terms=w.q.trim().split(/\s+/).filter(Boolean).map(norm);
    const list=feed.filter(r=>{
      if(w.journal&&w.journal!==r.journal||w.from&&r.date<w.from||w.to&&r.date>w.to)return false;
      if(!terms.length)return true;
      const text=norm([r.title,r.authors,r.org,r.journal,r.keywords,r.doi].join('\n'));
      return terms.every(term=>text.includes(term));
    });
    return w.order==='asc'?list.reverse():list;
  }
  function rowActions(r,source){
    const attrs=`data-source="${source}" data-i="${r.i}"`;
    return `${linkOf(r)?`<button class="flat-btn copy-link" data-action="cnki-link" ${attrs}>${icon('copy',13)} ${r.url?'复制链接':'复制 DOI 链接'}</button>`:''}
      <span class="flex-spacer"></span>
      <button class="btn outline mini" data-action="cnki-chat" ${attrs} title="${r.doi?'转到 AI 数据分析':'无 DOI，仅对题录做规则检查'}">${r.doi?'AI 分析':'题录分析'} ${icon('arrow',14)}</button>`;
  }
  function card(r){
    const picked=state.wall.picked.has(r.i);
    const link=`href="${esc(r.url)}" rel="noopener noreferrer" target="_blank"`;
    return `<article class="cn-card ${picked?'chosen':''}">
      ${typeof paperSheet==='function'?`<a class="open-cover" ${link} aria-label="在知网期刊门户打开《${esc(r.title)}》">${paperSheet({...r,ref:r.url})}</a>`:''}
      <div class="card-copy">
        <div class="campus-byline">
          ${state.wall.batch?`<button class="pick-box" data-action="cnki-pick" data-i="${r.i}" aria-pressed="${picked}" aria-label="选择 ${esc(r.title)}">${picked?icon('check',14):''}</button>`:''}
          <span class="ck-journal" title="${esc(r.journal)}">${esc(r.journal)}</span><time datetime="${r.date}">${r.date}</time>
        </div>
        <a class="entry-title card-title" lang="zh" ${link} title="在知网期刊门户查看详情">${esc(r.title)}</a>
        <div class="card-journal" title="${esc(r.authors)}">${esc(r.authors)}</div>
        <div class="card-journal" title="${esc(r.org)}">${esc(r.org)}</div>
        <div class="mini-tools">${rowActions(r,'wall')}</div>
      </div>
    </article>`;
  }
  function batchTools(picked,all){
    const ids=dois(picked).length,plain=picked.filter(r=>!r.doi).length;
    return `<div class="ck-tools ck-wall-batch">
      <span>已选 ${picked.length} 篇</span>
      <button data-action="cnki-pick-page">${all?'取消选中本页':'选中本页'}</button>
      ${picked.length?'<button data-action="cnki-unpick">清空选择</button>':''}
      <span class="flex-spacer"></span>
      <button class="btn primary mini" data-action="cnki-wall-doi" ${ids?'':'disabled'}>按 DOI 复核 · ${ids}</button>
      <button class="btn outline mini" data-action="cnki-wall-meta" ${plain?'':'disabled'}>仅复核无 DOI 题录 · ${plain}</button>
    </div><p class="ck-hint">两类分开提交，每批最多 50 篇。无 DOI 的题录仅做规则检查。切换筛选条件会清空选择。</p>`;
  }
  function wallList(){
    const w=state.wall,rows=wallFiltered();
    const start=w.page*WALL_PAGE,slice=rows.slice(start,start+WALL_PAGE);
    const pages=Math.ceil(rows.length/WALL_PAGE);
    if(!feed.length)return '<p class="ck-empty">未能加载期刊题录，请刷新或使用「导入题录」。</p>';
    if(!rows.length){
      const invalid=w.from&&w.to&&w.from>w.to;
      return `<p class="ck-empty" role="status">${invalid?'开始日期不能晚于结束日期。':'选编中没有匹配的论文。可前往知网高级检索。'}
         <button data-action="cnki-wall-clear">清空筛选</button></p>`;
    }
    const picked=feed.filter(r=>w.picked.has(r.i));
    return `<div class="ck-wall-meta"><span role="status">${rows.length} 篇 · 知网期刊门户公开题录选编</span>
      <button data-action="cnki-batch" aria-pressed="${w.batch}">${icon('multi',14)}${w.batch?'退出多选':'批量复核'}</button></div>
      ${w.batch?batchTools(picked,slice.every(r=>w.picked.has(r.i))):''}
      <div class="cn-shelf tiles ck-square">${slice.map(card).join('')}</div>
      ${pages>1?`<div class="ck-pager">
        <button class="btn outline" data-action="cnki-wall-prev" ${w.page?'':'disabled'}>上一页</button>
        ${w.page+1} / ${pages}
        <button class="btn outline" data-action="cnki-wall-next" ${w.page+1<pages?'':'disabled'}>下一页</button>
      </div>`:''}`;
  }
  function wall(){
    const w=state.wall;
    return `<div class="ck-search">
      <div class="ck-query">${icon('search',19)}
        <input id="ckWallQuery" type="search" value="${esc(w.q)}" placeholder="搜题名、作者、学校、学院或 DOI" maxlength="260" aria-label="搜索知网广场题录" autocomplete="off">
      </div>
      <select aria-label="期刊" data-ck-wall="journal"><option value="">全部期刊</option>
        ${journals.map(name=>`<option ${w.journal===name?'selected':''}>${esc(name)}</option>`).join('')}
      </select>
      <select aria-label="出版时间排序" data-ck-wall="order">
        <option value="desc">最新发表</option><option value="asc" ${w.order==='asc'?'selected':''}>最早发表</option>
      </select>
    </div>
    <div class="ck-wall-dates">
      <label>出版日期 <input aria-label="开始日期" type="date" data-ck-wall="from" value="${esc(w.from)}"></label>
      <label>至 <input aria-label="结束日期" type="date" data-ck-wall="to" value="${esc(w.to)}"></label>
      <button data-action="cnki-wall-clear">重置</button>
    </div>
    <div id="ckWallList">${wallList()}</div>`;
  }
  function page(){
    const isWall=state.tab==='wall';
    return `<section class="ck page-scroll" aria-label="知网广场"><div class="ck-inner">
      <div class="ck-title"><h1>知网广场</h1>
        <a class="btn outline mini" href="https://kns.cnki.net/kns8s/AdvSearch" target="_blank" rel="noopener noreferrer">知网高级检索 ${icon('arrow',14)}</a>
      </div>
      <div class="ck-tabs">
        <button data-action="cnki-wall" aria-pressed="${isWall}">期刊论文</button>
        <button data-action="cnki-import" aria-pressed="${!isWall}">导入题录${state.rows.length?' · '+state.rows.length:''}</button>
        ${!isWall&&state.rows.length?'<button class="ck-reset" data-action="cnki-reset">清空题录</button>':''}
      </div>
      <input id="ckFile" type="file" hidden multiple accept=".txt,.csv,.tsv,.ris,.enw,.net,.ne,.ref,.refworks,.ciw">
      ${isWall?wall():imports()}
    </div></section>`;
  }
  function updateWall(){
    const el=document.getElementById('ckWallList');
    if(el)el.innerHTML=wallList();
  }
  function filterWall(key,value){
    const w=state.wall;
    if(w[key]===value)return;
    w[key]=value;
    w.page=0;
    if(key!=='order')w.picked.clear();
    updateWall();
  }
  function imports(){
    const loaded=state.rows.length>0;
    return `<div class="ck-search">
        <div class="ck-query">${icon('search',19)}<input id="ckQuery" value="${esc(state.query)}" placeholder="输入题名或关键词" maxlength="260" aria-label="检索词" autocomplete="off">
          <button data-action="cnki-copy">${icon('copy',15)}复制</button></div>
      </div>
      <div class="ck-sub"><span>复制检索词后，在知网官网粘贴并导出题录。</span>
        <button data-action="cnki-index">改用本站公开索引 ${icon('right',14)}</button></div>
      ${loaded?`<div class="ck-bar"><h2>本地导入 · ${state.rows.length} 条</h2>
        <button data-action="cnki-filters">重置筛选</button><button data-action="cnki-more">${icon('plus',15)}追加文件</button></div>
        <p class="ck-hint">仅按导出内容展示，未验证来源。本站补查结果来自公开索引。${esc(state.notes)}</p>
        <div class="ck-filters">${Object.entries(columns).map(([key,label])=>`<input aria-label="按${label}筛选" placeholder="${label}" data-ck-filter="${key}" value="${esc(state.filters[key])}" maxlength="80" autocomplete="off">`).join('')}</div>
        <div id="ckResults">${results()}</div>`:
        `<div class="ck-import">
          <button data-action="cnki-more" class="ck-drop">${icon('folder',30)}
            <strong>选择或拖入题录文件</strong><span>RefWorks、EndNote、NoteExpress、RIS、CSV</span></button>
          <details class="ck-paste" ${state.paste?'open':''}><summary>粘贴导出的题录文本</summary>
            <textarea id="ckPaste" rows="6" maxlength="4194304" placeholder="粘贴包含题名、作者等字段的记录" aria-label="题录文本" autocomplete="off">${esc(state.paste)}</textarea>
            <button class="btn primary" data-action="cnki-paste">读取题录</button>
          </details></div>
          <p class="ck-hint">每次最多 4 MB，可筛选 2,000 条。文件在本页解析，确认复核时才会发送所选内容。刷新或切换账号将清空题录。</p>`}
      `;
  }
  function merge(parsed){
    const rows=parsed.flatMap(p=>p.rows);
    if(state.rows.length+rows.length>MAX_ROWS)throw Error('当前页最多容纳 2,000 条题录。请先清空或分批处理。');
    const count=k=>parsed.reduce((n,p)=>n+p[k],0);
    const notes=(count('skipped')?'跳过 '+count('skipped')+' 条无题名记录。':'')+
      (count('invalid')?count('invalid')+' 条 DOI 格式需核对。':'');
    state.rows.push(...rows.map((r,i)=>({...r,i:i+state.rows.length})));
    Object.assign(state,{tab:'import',page:0,paste:'',filters:{},notes});
    render();toast('已读入 '+rows.length+' 条题录');
  }
  async function readFiles(files){
    const active=state;
    if(!files.length)return;
    try{
      if(files.length>10||files.reduce((n,f)=>n+f.size,0)>MAX_BYTES)throw Error('一次最多 10 个文件，总大小不超过 4 MB。');
      const parsed=[];
      for(const file of files){
        const bytes=await file.arrayBuffer();
        if(active!==state||S.page!=='cnki')return;
        parsed.push(parse(decode(bytes)));
      }
      merge(parsed);
    }catch(e){if(active===state&&S.page==='cnki')openWarn('未导入本批题录',e.message);}
  }
  function update(){
    const list=document.getElementById('ckResults');
    if(list)list.innerHTML=results();
  }
  function search(query){
    if(!query.trim())return toast('请先输入题名或关键词');
    return doSearch('start',{query:query.trim().slice(0,260)});
  }
  function review(part,rows=selected()){
    const ids=dois(rows),plain=rows.filter(r=>!r.doi);
    const n=part==='doi'?ids.length:plain.length;
    if(!n)return toast('请勾选要复核的题录');
    if(n>50)return toast('请缩小选择范围，每批最多复核 50 篇');
    if(part==='doi')return openReview({text:ids.join('\n'),n,label:'按 '+n+' 个 DOI 补查公开来源，仅发送标识'});
    const files=plain.map(r=>{
      const name='仅题录-'+String(r.i+1).padStart(4,'0')+'.txt';
      return {file:new File([toText(r)],name,{type:'text/plain;charset=utf-8'}),path:name,name};
    });
    return openReview({n,local:true,files,metadataOnly:true,label:'仅题录 · '+n+' 条无 DOI 记录，不含论文全文'});
  }
  async function action(name,data={}){
    if(S.busy||S.page!=='cnki')return;
    const w=state.wall;
    switch(name){
      case 'cnki-wall':case 'cnki-import':
        state.tab=name==='cnki-wall'?'wall':'import';render();return;
      case 'cnki-wall-clear':
        Object.assign(w,newFilters(),{page:0});w.picked.clear();render();return;
      case 'cnki-wall-prev':case 'cnki-wall-next':{
        const last=Math.max(0,Math.ceil(wallFiltered().length/WALL_PAGE)-1);
        w.page=Math.min(last,Math.max(0,w.page+(name==='cnki-wall-prev'?-1:1)));
        updateWall();
        document.getElementById('ckWallList')?.scrollIntoView?.({block:'start'});
        return;
      }
      case 'cnki-batch':
        w.batch=!w.batch;w.picked.clear();updateWall();return;
      case 'cnki-pick':{
        const i=Number(data.i);
        if(!feed[i]||!w.batch)return;
        w.picked.has(i)?w.picked.delete(i):w.picked.add(i);
        updateWall();
        document.querySelector?.('[data-action="cnki-pick"][data-i="'+i+'"]')?.focus({preventScroll:true});
        return;
      }
      case 'cnki-pick-page':{
        const start=w.page*WALL_PAGE;
        const rows=wallFiltered().slice(start,start+WALL_PAGE);
        const all=rows.every(r=>w.picked.has(r.i));
        for(const r of rows)all?w.picked.delete(r.i):w.picked.add(r.i);
        updateWall();return;
      }
      case 'cnki-unpick':w.picked.clear();updateWall();return;
      case 'cnki-wall-meta':case 'cnki-wall-doi':
        return review(name==='cnki-wall-meta'?'meta':'doi',feed.filter(r=>w.picked.has(r.i)));
      case 'cnki-chat':case 'cnki-link':{
        const row=(data.source==='wall'?feed:state.rows)[Number(data.i)];
        if(!row)return toast('题录已更新，请重新选择');
        if(name==='cnki-chat')return ReviewChat.open(paper(row));
        if(!linkOf(row))return toast('这条题录没有可复制的链接');
        return ReviewChat.copyUrl(linkOf(row));
      }
      case 'cnki-reset':state={...fresh(),tab:'import',wall:w};render();return;
      case 'cnki-more':document.getElementById('ckFile').click();return;
      case 'cnki-paste':try{merge([parse(state.paste)]);}catch(e){openWarn('未能读取题录',e.message);}return;
      case 'cnki-copy':{
        const input=document.getElementById('ckQuery');
        if(!state.query.trim()){input.focus();return toast('请先输入检索词');}
        try{await navigator.clipboard.writeText(state.query.trim());toast('已复制，请在知网检索框粘贴');}
        catch{input.select();toast('已选中检索词，请手动复制');}
        return;
      }
      case 'cnki-index':return search(state.query);
      case 'cnki-find':return search(state.rows[Number(data.i)]?.title||'');
      case 'cnki-filters':state.filters={};state.page=0;render();return;
      case 'cnki-all':{
        const rows=filtered(),all=rows.every(r=>state.selected.has(r.i));
        for(const r of rows)all?state.selected.delete(r.i):state.selected.add(r.i);
        break;
      }
      case 'cnki-none':state.selected.clear();break;
      case 'cnki-doi':return review('doi');
      case 'cnki-meta':return review('meta');
      case 'cnki-prev':case 'cnki-next':
        state.page+=name==='cnki-prev'?-1:1;
        document.querySelector('.ck-filters')?.scrollIntoView({block:'start'});
        break;
      default:return;
    }
    update();
  }
  if(typeof document!=='undefined'){
    window.addEventListener('pagehide',reset);
    document.addEventListener('input',e=>{
      const t=e.target;
      if(t.id==='ckWallQuery')filterWall('q',t.value);
      if(t.id==='ckQuery')state.query=t.value;
      if(t.id==='ckPaste')state.paste=t.value;
      if(t.dataset.ckFilter){state.filters[t.dataset.ckFilter]=t.value;state.page=0;update();}
    });
    document.addEventListener('change',e=>{
      const t=e.target;
      if(['journal','order','from','to'].includes(t.dataset.ckWall))filterWall(t.dataset.ckWall,t.value);
      if(t.id==='ckFile'){const files=Array.from(t.files);t.value='';readFiles(files);}
      if(t.dataset.ckRow!==undefined){
        const i=Number(t.dataset.ckRow);
        t.checked?state.selected.add(i):state.selected.delete(i);
        update();document.querySelector('[data-ck-row="'+i+'"]')?.focus({preventScroll:true});
      }
    });
    window.addEventListener('drop',e=>{
      if(e.target.closest?.('.rc-compose'))return;
      if(S.page!=='cnki'||!e.dataTransfer?.files?.length)return;
      e.preventDefault();e.stopImmediatePropagation();
      if(!S.busy&&!S.dialog)readFiles(Array.from(e.dataTransfer.files));
    },true);
  }
  return {page,action,reset,parse,decode,matches,toText,byUrl};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=CNKI;
