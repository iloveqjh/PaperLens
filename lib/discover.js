'use strict';
const {readPublic}=require('./public-data');
const {parse,match,clean,codeOf,simplify,compact,validDate,classification,groupInstitutions}=require('./catalog');
const ALEX='https://api.openalex.org/';
const EPMC='https://www.ebi.ac.uk/europepmc/webservices/rest/search';
const fields='id,doi,title,publication_date,primary_topic,type,primary_location,best_oa_location,authorships,open_access,cited_by_count,is_retracted,ids,abstract_inverted_index';
const pmcFilterNotice='Europe PMC 不支持按 OpenAlex 学科或文献类型筛选。请改用 OpenAlex，或清除这两项筛选。';
const pmcCampusNotice='高校广场需要 OpenAlex 的作者单位编号，无法改用 Europe PMC。';
const per=20;
const stripUrl=s=>String(s||'').replace(/^https?:\/\/(?:dx\.)?doi\.org\//i,'').trim().toLowerCase();
const safeValue=s=>clean(s,270).replace(/["|:\\,;()[\]{}*?~^+<>]/g,' ').replace(/\s+/g,' ').trim();
const quoted=s=>'"'+safeValue(s)+'"';
const alternatives=xs=>compact(xs.map(quoted)).filter(x=>x.length>2).join(' OR ');
// Keep more than the first link. Some repositories return a landing page
// or a stale link even when another indexed location offers the whole paper.
function publicSources(locations){
  const pdfUrls=[],htmlUrls=[];
  function add(target,raw){
    if(typeof raw!=='string'||raw.length>1400||!/^https:\/\//i.test(raw)||target.length>=10)return;
    try{
      const url=new URL(raw);
      if(url.protocol!=='https:'||url.username||url.password||url.port||url.hash||
          [...url.searchParams.keys()].some(k=>/(?:token|key|signature|secret|pass|access|^sig$|credential)/i.test(k)))return;
      if(!target.includes(url.href))target.push(url.href);
    }catch(_){/* Unusable PDF links do not invalidate a bibliographic record. */}
  }
  for(const loc of locations.slice(0,50)){
    if(loc?.is_oa!==true)continue;
    add(pdfUrls,loc.pdf_url);
    add(htmlUrls,loc.landing_page_url);
  }
  return {pdfUrls,htmlUrls,pdfUrl:pdfUrls[0]||'',htmlUrl:htmlUrls[0]||''};
}
function pmcSources(row){
  const list=row.fullTextUrlList?.fullTextUrl;
  return publicSources((Array.isArray(list)?list:[]).slice(0,50).map(x=>({
    is_oa:x?.availabilityCode==='OA',
    pdf_url:/^pdf$/i.test(x?.documentStyle)?x.url:'',
    landing_page_url:/^html$/i.test(x?.documentStyle)?x.url:''
  })));
}
function makeAbstract(index) {
  const tokens=[];
  for(const [word,places] of Object.entries(index||{})){
    if(!Array.isArray(places))continue;
    for(const i of places)if(Number.isInteger(i)&&i>=0&&i<320)tokens[i]=word;
  }
  return clean(tokens.join(' '),1200);
}
function authorRows(row){
  return (row.authorships||[]).map(a=>{
    const inst=(a.institutions||[]).map(x=>({id:codeOf(x.id),name:clean(x.display_name),cc:x.country_code}));
    let affiliations=(a.affiliations||[]).map(x=>{
      const ids=(x.institution_ids||[]).map(codeOf);
      return {ids,name:x.raw_affiliation_string,countries:compact(inst.filter(i=>ids.includes(i.id)).map(i=>i.cc))};
    });
    if(!affiliations.length)affiliations=(a.raw_affiliation_strings||[]).map(name=>({name,ids:[]}));
    const linked=new Set(affiliations.flatMap(aff=>aff.ids));
    for(const i of inst)if(!linked.has(i.id))affiliations.push({name:i.name,ids:[i.id],countries:compact([i.cc])});
    return {name:clean(a.author?.display_name||a.raw_author_name,96),raw:clean(a.raw_author_name,96),orcid:a.author?.orcid||a.raw_orcid,countries:a.countries,institutions:inst,affiliations};
  });
}
function openRecord(row,f){
  const id=codeOf(row.id);
  if(!/^W\d+$/.test(id))return null;
  const authors=authorRows(row);
  const matched=match(authors,f);
  if(!matched)return null;
  const source=row.primary_location?.source||{};
  const refCode=value=>codeOf(String(value||'').replace(/\/+$/,''));
  const pmid=refCode(row.ids?.pmid),pmc=refCode(row.ids?.pmcid);
  const oaUrl=row.open_access?.oa_url;
  const oaPdf=typeof oaUrl==='string'&&/(?:\.pdf(?:$|\?)|^https:\/\/arxiv\.org\/pdf\/)/i.test(oaUrl);
  const item={ref:id,openalex:id,doi:stripUrl(row.doi),pmid:/^\d+$/.test(pmid)?pmid:'',pmc:/^PMC\d+$/i.test(pmc)?pmc.toUpperCase():'',
    ...classification(codeOf(row.primary_topic?.field?.id),row.type),venueType:clean(source.type,28),
    title:clean(row.title,450)||'题名缺失',authors:authors.slice(0,40).map(a=>a.name).join(', ')+(authors.length>40?' 等':''),
    journal:clean(source.display_name,120)||'来源未标注',date:validDate(row.publication_date)?row.publication_date:'',year:clean(row.publication_date,4),
    abstract:makeAbstract(row.abstract_inverted_index),oa:row.open_access?.is_oa===true,citedBy:row.cited_by_count??0,source:'OpenAlex',
    campusId:matched.campusId,campusName:matched.campusName,campuses:matched.campuses,
    ...publicSources(row.open_access?.is_oa===true?[row.best_oa_location,row.primary_location,
      {is_oa:true,pdf_url:oaPdf?oaUrl:'',landing_page_url:oaPdf?'':oaUrl},
      ...(Array.isArray(row.locations)?row.locations.slice(0,47):[])]:[]),
    match:matched.label||'',authorMatch:matched.name||'',orcid:matched.orcid||'',retracted:!!row.is_retracted,
    status:row.is_retracted?'索引有撤稿标记，请核对出版方通知':'需核对出版方更新记录'};
  item.url=item.doi?'https://doi.org/'+encodeURI(item.doi):'https://openalex.org/'+id;
  return item;
}
// Europe PMC assigns multiple publication types. Translate clear matches for display only.
function pmcKind(types){
  const names=types.map(s=>s.toLowerCase());
  for(const [label,id] of [['retraction of publication','retraction'],['published erratum','erratum'],
    ['preprint','preprint'],['systematic review','review'],['review','review'],['editorial','editorial'],
    ['letter','letter'],['book chapter','book-chapter'],['book','book'],['journal article','article']]){
    if(names.includes(label))return id;
  }
  return '';
}
function pmcRecord(row,f) {
  const authors=(row.authorList?.author||[]).map(a=>({
    name:clean([a.firstName,a.lastName].filter(Boolean).join(' ')||a.fullName,100),
    full:clean(a.fullName,100),raw:clean([a.lastName,a.firstName].filter(Boolean).join(' '),100),
    orcid:a.authorId?.value,affiliations:(a.authorAffiliationDetailsList?.authorAffiliation||[]).map(x=>({name:x.affiliation}))
  }));
  const good=match(authors,f);
  if(!good)return null;
  const pmc=row.pmcid||'',doi=stripUrl(row.doi),pmid=row.pmid||(row.source==='MED'?row.id:'');
  const j=row.journalInfo?.journal||{};
  const ref=doi||pmc||(pmid?'PMID:'+pmid:'');
  if(!ref)return null;
  const date=validDate(row.firstPublicationDate)?row.firstPublicationDate:'';
  const types=row.pubTypeList?.pubType||[];
  return {ref,pmc,pmid,doi,title:clean(row.title,450)||'题名缺失',authors:clean(row.authorString||authors.map(a=>a.name).join(', '),1600),contacts:require('./paper-desk').authorContacts(row),
    ...classification('',pmcKind(types)),
    campusId:good.campusId,campusName:good.campusName,campuses:good.campuses,
    ...pmcSources(row.isOpenAccess==='Y'?row:{}),
    journal:clean(j.title||j.medlineAbbreviation||row.journalTitle,120)||'来源未标注',
    abstract:clean(row.abstractText,1200),year:row.pubYear,date,source:'Europe PMC',oa:row.isOpenAccess==='Y',
    citedBy:row.citedByCount??0,match:good.label||'',authorMatch:good.name||'',orcid:good.orcid||'',
    retracted:/Retracted Publication/i.test(types.join(' ')),
    url:doi?'https://doi.org/'+encodeURI(doi):pmc?'https://europepmc.org/articles/'+pmc:'https://europepmc.org/article/MED/'+pmid};
}
function epmcQuery(f) {
  const cond=[];
  const block=(field,vals)=>{if(vals.length)cond.push('('+vals.map(v=>field+':'+quoted(v)).join(' OR ')+')');};
  if(f.query)for(const t of f.query.split(/\s+/).slice(0,16))block('TITLE_ABS',[t]);
  if(f.issn)cond.push('ISSN:'+f.issn);
  else if(f.journal)block('JOURNAL',[f.journal]);
  if(f.from||f.to)cond.push('FIRST_PDATE:['+(f.from||'1000-01-01')+' TO '+(f.to||'2100-12-31')+']');
  if(f.oa)cond.push('OPEN_ACCESS:y');
  if(f.country&&!f.school)block('AFF',({US:['USA','United States'],GB:['United Kingdom','UK','England','Scotland','Wales'],CN:['China','Taiwan','Hong Kong','Macao','Macau'],MO:['Macau','Macao'],HK:['Hong Kong'],TW:['Taiwan'],KR:['Korea','South Korea']})[f.country.id]||[f.country.en]);
  block('AFF',f.orgs);block('AFF',f.terms);
  if(f.author.orcid)block('AUTHORID',[f.author.orcid]);
  else block('AUTH',f.author.names);
  if(!cond.length)cond.push('PUB_TYPE:"Journal Article"');
  return cond.join(' AND ')+(f.sort==='cited'?' sort_cited:y':f.sort==='new'?' sort_date:y':'');
}
function chooseRows(rows,f,map){
  const results=[];
  for(const row of rows){
    const p=map(row,f);
    if(!p?.date||p.date<f.from||p.date>f.to||(f.oa&&!p.oa))continue;
    if((f.field&&p.fieldId!==f.field)||(f.kind&&p.kindId!==f.kind))continue;
    if(f.browse&&(p.title==='题名缺失'||!/^10\.\d+\/\S+$/.test(p.doi)))continue;
    results.push(p);
  }
  if(f.sort==='new'){
    // Day precision only. Keep every type; surface journal papers before front matter on the same day.
    function priority(p){
      if(!f.browse)return 0;
      return (p.kindId==='paratext'?-8:0)+(p.venueType==='journal'?4:0)+(p.abstract?2:0)+(p.authors?1:0);
    }
    results.sort((a,b)=>b.date.localeCompare(a.date)||priority(b)-priority(a));
  }
  const seen=new Set();
  return results.filter(p=>{
    const key=p.doi||p.ref;
    if(seen.has(key))return false;
    seen.add(key);
    return true;
  });
}
function createDiscovery({env=process.env,transport=fetch}={}){
  const journalCache=new Map();
  async function alex(endpoint,params,signal){
    const url=new URL(ALEX+endpoint);
    for(const [k,v] of Object.entries(params))if(v)url.searchParams.set(k,v);
    if(env.OPENALEX_API_KEY)url.searchParams.set('api_key',env.OPENALEX_API_KEY);
    try{
      const data=await readPublic(url,{transport,signal,max:24000000});
      if(!Array.isArray(data?.results))throw Error('无效的索引响应');
      return data;
    }
    catch(e){
      signal?.throwIfAborted();
      throw Error(({429:'OpenAlex 检索额度暂时用完，请稍后重试。',401:'OpenAlex 暂未接受站点的检索凭据。',403:'OpenAlex 当前拒绝访问，请稍后重试。',400:'OpenAlex 未接受本组条件，试试简化检索词。'})[e.status]||'OpenAlex 暂时不可用，请稍后重试。');
    }
  }
  async function getSources(text,signal){
    const q=clean(text,140);
    if(!q)return [];
    const id=simplify(q);
    if(journalCache.has(id))return journalCache.get(id);
    const res=await alex('sources',{search:q,filter:'type:journal',per_page:'12',select:'id,display_name,issn,issn_l,alternate_titles'},signal);
    const list=res.results.map(j=>({name:clean(j.display_name,180),id:codeOf(j.id),issn:j.issn_l||j.issn?.[0]||'',alt:(j.alternate_titles||[]).slice(0,8)}));
    if(journalCache.size>=100)journalCache.delete(journalCache.keys().next().value);
    journalCache.set(id,list);return list;
  }
  // One OR filter accepts at most 100 IDs. Track the raw offset of each sorted stream,
  // so the next page resumes exactly where the merge stopped, even on same-day ties.
  async function groupedPage(f,params,members,signal){
    const batches=[];
    for(let i=0;i<members.length;i+=100)batches.push(members.slice(i,i+100));
    const offsets=f.cursor==='*'&&f.page===1?batches.map(()=>0):f.cursor.split(',').map(Number);
    if(offsets.length!==batches.length||offsets.some(v=>!Number.isInteger(v)||v<0||v>(f.page-1)*per*2)){
      throw Error('高校分类翻页信息已失效，请重新检索。');
    }
    const streams=batches.map((batch,i)=>({
      schools:new Set(batch.map(s=>s.id)),offset:offsets[i],rows:[],count:Infinity,
      filter:params.filter+',institutions.id:'+batch.map(s=>s.oid).join('|')
    }));
    const relevance=f.sort==='relevance'&&f.query;
    const rank=r=>f.sort==='cited'?r.cited_by_count:relevance?r.relevance_score:r.publication_date;
    async function refill(s){
      if(s.rows.length||s.offset>=s.count)return;
      const data=await alex('works',{...params,filter:s.filter,page:1+Math.floor(s.offset/per),
        select:relevance?fields+',relevance_score':fields,sort:relevance?'relevance_score:desc':params.sort||'publication_date:desc'},signal);
      s.rows=data.results.slice(s.offset%per);
      s.count=s.rows.length?Number(data.meta?.count??(s.offset+s.rows.length)):s.offset;
    }
    const results=[],seen=new Set();
    let scanned=0;
    while(results.length<per&&scanned<per*2){
      if(streams.some(s=>!s.rows.length&&s.offset<s.count))await Promise.all(streams.map(refill));
      let best;
      for(const s of streams)if(s.rows.length&&(!best||rank(s.rows[0])>rank(best.rows[0])))best=s;
      if(!best)break;
      const row=best.rows.shift();
      best.offset++;scanned++;
      const item=openRecord(row,f);
      // Multiple schools may have co-authored the same paper. Its first qualifying school
      // owns it across all pages, independently of which query returned it first.
      if(!item||!best.schools.has(item.campusId)||seen.has(item.doi||item.ref))continue;
      seen.add(item.doi||item.ref);
      results.push(item);
    }
    const items=chooseRows(results,f,p=>p);
    const count=streams.reduce((n,s)=>n+s.count,0);
    const more=f.page<100&&streams.some(s=>s.offset<s.count);
    return {items,count,scanned,more,countEstimated:true,next:more?streams.map(s=>s.offset).join(','):''};
  }
  async function fromAlex(f,signal){
    const filter=[];
    if(f.from)filter.push('from_publication_date:'+f.from);
    if(f.to)filter.push('to_publication_date:'+f.to);
    if(f.field)filter.push('primary_topic.field.id:'+f.field);
    if(f.kind)filter.push('type:'+f.kind);
    if(f.browse)filter.push('has_doi:true','display_name:!null');
    if(f.country)filter.push('institutions.country_code:'+(f.country.id==='CN'?'CN|HK|MO|TW':f.country.id));
    else if(f.campusOnly)filter.push('institutions.country_code:CN|HK|MO|TW');
    if(f.campusOnly&&!f.school&&!f.campusGroup)filter.push('institutions.type:education');
    const group=f.campusGroup&&!f.school?groupInstitutions(f.campusGroup):null;
    if(group){
      if(!group.members.length)throw Error('该高校分类暂无可核对的公开机构编号。');
      if(group.missing)f.hints.push(group.missing+' 所学校缺少唯一的公开机构编号，未纳入本次检索。');
      if(group.members.length<=100)filter.push('institutions.id:'+group.members.map(s=>s.oid).join('|'));
    }
    if(f.campusOnly&&f.school&&!f.school.oid)f.hints.push('该校暂无公开机构编号，只核对完整校名，可能漏收。');
    if(f.school?.oid)filter.push('institutions.id:'+f.school.oid);
    if(f.orgs.length&&!f.school?.oid)filter.push('raw_affiliation_strings.search:'+alternatives(f.orgs));
    if(f.terms.length)filter.push('raw_affiliation_strings.search:'+alternatives(f.terms));
    if(f.author.orcid)filter.push('authorships.author.orcid:'+f.author.orcid);
    else if(f.author.user)filter.push('raw_author_name.search:'+alternatives(f.author.names));
    if(f.issn)filter.push('primary_location.source.issn:'+f.issn);
    else if(f.journal){
      const list=await getSources(f.journal,signal);
      const matches=list.filter(s=>[s.name,...s.alt].some(x=>simplify(x)===simplify(f.journal)));
      if(matches.length!==1)throw Error('未能唯一匹配这本期刊。请从检索建议选择或填写 ISSN。'+(list.length?' 可能是 '+list.slice(0,3).map(x=>x.name+' '+x.issn).join('、'):''));
      filter.push('primary_location.source.id:'+matches[0].id);
    }
    if(f.oa)filter.push('is_oa:true');
    const params={filter:filter.join(','),search:f.query,select:fields,per_page:per,page:f.page,
      sort:f.sort==='cited'?'cited_by_count:desc':f.sort==='new'?'publication_date:desc':undefined};
    const info={via:'openalex',label:'OpenAlex',page:f.page,hints:f.hints,
      reviewed:f.campusOnly||f.orgs.length>0||!!f.author.user||!!f.dept};
    if(group?.members.length>100)return {...info,...await groupedPage(f,params,group.members,signal)};
    const data=await alex('works',params,signal);
    const items=chooseRows(data.results,f,openRecord);
    const count=Number(data.meta?.count||0);
    return {...info,items,count,scanned:data.results.length,more:f.page<100&&data.results.length>0&&count>per*f.page};
  }
  async function fromPMC(f,signal){
    if(f.campusOnly)throw Error(pmcCampusNotice);
    if(f.field||f.kind)throw Error(pmcFilterNotice);
    const params=new URLSearchParams({query:epmcQuery(f),format:'json',pageSize:String(per),resultType:'core',cursorMark:f.cursor});
    let payload;
    try{
      payload=await readPublic(EPMC+'?'+params.toString(),{signal,transport});
      if(!Array.isArray(payload?.resultList?.result))throw Error('无效的索引响应');
    }
    catch(e){signal?.throwIfAborted();throw Error('Europe PMC 当前未返回结果。请切换 OpenAlex 或稍后重试。');}
    const rows=payload.resultList.result;
    const items=chooseRows(rows,f,pmcRecord);
    const next=payload.nextCursorMark;
    return {via:'epmc',label:'Europe PMC',items,count:payload.hitCount||0,scanned:rows.length,page:f.page,hints:f.hints,
      more:!!(f.page<100&&rows.length&&next&&next!==f.cursor&&payload.hitCount>per*f.page),next:next||'',reviewed:f.orgs.length>0||!!f.author.user||!!f.dept};
  }
  async function search(input,signal){
    const f=parse(input);
    if(f.via==='epmc')return fromPMC(f,signal);
    try{return await fromAlex(f,signal);}
    catch(e){
      if(f.via==='openalex'||!e.message.startsWith('OpenAlex')||f.page>1)throw e;
      signal?.throwIfAborted();
      if(f.campusOnly)throw Error(e.message+' '+pmcCampusNotice);
      if(f.field||f.kind)throw Error(e.message+' Europe PMC 不支持当前的学科或文献类型筛选。');
      try{const fallback=await fromPMC(f,signal);fallback.notice='OpenAlex 暂不可用，本页改查 Europe PMC，主要收录生物医学文献。';return fallback;}
      catch(_){signal?.throwIfAborted();throw Error('两个公开索引均未响应，请稍后重试。你也可以上传文件进行复核。');}
    }
  }
  // Re-fetch public records instead of trusting titles or abstracts sent by a browser.
  async function lookup(ids,signal){
    const rows=[];
    for(const field of ['openalex','doi']){
      const vals=ids.filter(id=>field==='openalex'?/^W\d+$/.test(id):/^10\.\d+\//.test(id));
      for(let i=0;i<vals.length;i+=10){
        const batch=vals.slice(i,i+10);
        const data=await alex('works',{filter:field+':'+batch.join('|'),select:fields+',locations',per_page:batch.length},signal);
        for(const row of data.results){
          const rec=openRecord(row);
          if(rec && batch.includes(rec[field]))rows.push(rec);
        }
      }
    }
    return rows;
  }
  return {search,getSources,lookup};
}
module.exports={createDiscovery,openRecord,epmcQuery,pmcRecord,authorRows,pmcSources};
