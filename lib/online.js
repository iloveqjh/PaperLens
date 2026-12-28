'use strict';
const crypto = require('crypto');
const integrity = require('./integrity');
const {readPublic}=require('./public-data');
const {createDiscovery,pmcSources}=require('./discover');
const {clean}=require('./catalog');
const {openArticle,candidates,tableDetails,articleText,describe}=require('./open-article');
const {archiveRecord,archiveFiles}=require('./pmc-archive');
const { display, scanItems, broadenView, finalizeView } = require('./analyze');

const EPM = 'https://www.ebi.ac.uk/europepmc/webservices/rest/search';
const REST = 'https://www.ebi.ac.uk/europepmc/webservices/rest';
const ISSN = { Nature: new Set(['0028-0836', '1476-4687']), Science: new Set(['0036-8075', '1095-9203']) };
const DOI = /10\.\d{4,9}\/[-._a-z0-9:;()+/]+/i;
const MAX_FULLTEXT = 10;
const STOP = new Set(['the', 'and', 'for', 'with', 'from', 'that', 'this', 'are', 'was', 'were', 'has', 'have', 'not', 'but', 'its', 'their', 'into', 'using', 'based', 'study', 'paper', 'papers', 'about', 'find', 'related', 'review', 'some', 'how', 'what', 'why', 'can', 'does', 'between', 'among', 'over', 'under', 'more', 'than', 'also', 'been', 'being', 'which', 'when', 'where', 'will', 'would', 'could', 'should', 'may', 'might', 'our', 'your', 'you', 'they', 'them', 'there', 'here', 'of', 'in', 'on', 'to', 'a', 'an', 'is', 'it', 'as', 'by', 'at', 'or', 'be', 'we']);
const CN_MAP = [
  ['图像重复', 'image duplication'], ['图片重复', 'image duplication'], ['图像', 'image'], ['图片', 'image'], ['重复使用', 'duplication'],
  ['数据造假', 'data fabrication'], ['造假', 'misconduct'], ['学术不端', 'research misconduct'], ['论文工厂', 'paper mill'],
  ['统计', 'statistics'], ['引文', 'citation'], ['参考文献', 'references'], ['人工智能', 'artificial intelligence'],
  ['机器学习', 'machine learning'], ['深度学习', 'deep learning'], ['医学', 'medical'], ['临床', 'clinical'], ['癌症', 'cancer'],
  ['肿瘤', 'cancer'], ['综述', 'review'], ['检测', 'detection'], ['数据', 'data'], ['论文', 'paper'], ['研究', 'research'],
  ['基因', 'gene'], ['蛋白', 'protein'], ['细胞', 'cell'], ['材料', 'materials'], ['图像取证', 'image forensics'], ['可复现', 'reproducibility'],
];

function localKeywords(text) {
  let s = String(text || '');
  for (const [cn, en] of CN_MAP) if (s.includes(cn)) s += ' ' + en;
  const words = (s.match(/[A-Za-z][A-Za-z0-9-]{2,}/g) || []).map((w) => w.toLowerCase()).filter((w) => !STOP.has(w));
  const out = [];
  for (const w of words) {
    if (!out.includes(w)) out.push(w);
    if (out.length >= 8) break;
  }
  return out;
}

function identifiers(text) {
  const ids = [];
  const normalized = String(text || '').replace(/\b(doi|pmid)\s*[:：]\s*/gi, '$1:').replace(/;(?=\s*(?:10\.|https?:|PMID:|PMC\d|W\d))/ig,' ');
  for (let raw of normalized.trim().split(/[\s,，、；]+/)) {
    if (!raw) continue;
    let token = raw.trim().replace(/^[<>《》"“”。]+|[<>《》"“”。]+$/g, '').replace(/[.;]+$/, '');
    try { token = decodeURIComponent(token); } catch (_) { /* keep raw */ }
    if (token.length > 1400) throw new Error('链接太长，请直接粘贴 DOI。');
    if (/^(?:https?:\/\/|www\.)/i.test(token)) {
      let url;
      try { url = new URL(token.startsWith('www.') ? 'https://' + token : token); }
      catch (_) { throw new Error('无法从这个链接识别论文。请提供 DOI、Nature 文章页、Science DOI 链接、PMC 或 PubMed 文章页。'); }
      const host = url.hostname.toLowerCase().replace(/^www\./, '');
      const p = url.pathname.replace(/^\/+|\/+$/g, '');
      const m = DOI.exec(p);
      if (m) token = m[0];
      else if (host==='openalex.org' && /^W\d{3,14}$/i.test(p))token=p.toUpperCase();
      else if (host === 'nature.com' && /^articles\/[A-Za-z0-9._-]+$/.test(p)) token = '10.1038/' + p.split('/')[1].replace(/\.pdf$/, '');
      else if (['pmc.ncbi.nlm.nih.gov', 'ncbi.nlm.nih.gov', 'europepmc.org'].includes(host) && /\bPMC[0-9]+\b/i.test(p)) token = /\bPMC[0-9]+\b/i.exec(p)[0];
      else if (host === 'pubmed.ncbi.nlm.nih.gov' && /^\d+$/.test(p)) token = 'PMID:' + p;
      else if (host === 'europepmc.org' && /^article\/med\/\d+$/i.test(p)) token = 'PMID:' + p.split('/').pop();
      else throw new Error('无法从这个链接识别论文。请提供 DOI、Nature 文章页、Science DOI 链接、PMC 或 PubMed 文章页。');
    }
    token = token.replace(/^doi:/i, '');
    if (token.endsWith(')') && (token.match(/\)/g) || []).length > (token.match(/\(/g) || []).length) token = token.slice(0, -1);
    if (/^10\.\d{4,9}\/[-._a-z0-9:;()+/]+$/i.test(token) && token.length <= 225) token = token.toLowerCase();
    else if (/^(?:PMC|PMID:)\d{1,12}$/i.test(token)||/^W\d{3,14}$/i.test(token)) token = token.toUpperCase();
    else throw new Error('未识别的论文标识，请检查 DOI 和链接，或改用关键词检索。');
    if (!ids.includes(token)) ids.push(token);
  }
  if (ids.length < 1 || ids.length > 50) throw new Error('一次可查询 1 到 50 个标识。请粘贴 DOI 或支持的论文链接。');
  return ids;
}

function idQuery(value) {
  if (value.startsWith('PMC')) return 'PMCID:' + value;
  if (value.startsWith('PMID:')) return '(EXT_ID:' + value.slice(5) + ' AND SRC:MED)';
  return 'DOI:"' + value + '"';
}

function journalName(row) {
  const info = (row.journalInfo && row.journalInfo.journal) || {};
  const codes = new Set([info.issn, info.essn].filter(Boolean));
  for (const [name, allowed] of Object.entries(ISSN)) {
    for (const c of codes) if (allowed.has(c)) return name;
  }
  const title = info.title || info.medlineAbbreviation || row.journalTitle || row.journalAbbreviation || '期刊不明';
  if (!codes.size && ['Science (New York, N.Y.)', 'Science', 'Nature'].includes(title)) {
    return title === 'Nature' ? 'Nature' : 'Science';
  }
  return ISSN[title] ? title + '（ISSN 不符）' : title;
}

function makeLinks(obj) {
  const links = [];
  const doi = (obj.doi || '').toLowerCase();
  if (doi) {
    links.push({ label: 'DOI 原文', url: 'https://doi.org/' + encodeURI(doi) });
    links.push({ label: 'Europe PMC', url: 'https://europepmc.org/search?query=DOI%3A%22' + encodeURIComponent(doi) + '%22' });
  }
  if (obj.pmc && /^PMC\d+$/.test(obj.pmc)) {
    links.push({ label: 'PMC 全文', url: 'https://www.ncbi.nlm.nih.gov/pmc/articles/' + obj.pmc + '/' });
  }
  if (obj.pmid) links.push({ label: 'PubMed', url: 'https://pubmed.ncbi.nlm.nih.gov/' + obj.pmid + '/' });
  return links;
}

function record(row) {
  const notices = (row.commentCorrectionList && row.commentCorrectionList.commentCorrection) || [];
  const descriptions = ((row.pubTypeList && row.pubTypeList.pubType) || []).concat(notices.map((c) => c.type || ''));
  const flags = descriptions.join(' ').toLowerCase();
  let status = '未检出关联通知，仍需核对';
  if (flags.includes('retracted publication') || flags.includes('retraction in')) status = '已撤稿';
  else if (notices.length || flags.includes('retraction') || flags.includes('erratum')) status = '有出版记录待核对';
  const pmid = String(row.pmid || (row.source === 'MED' ? row.id : '') || '');
  const doi = (row.doi || '').toLowerCase();
  const pmc = row.pmcid || '';
  const cleanTitle = String(row.title || '无题名').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim() || '无题名';
  const item = {
    pmid, source: row.source || (pmid ? 'MED' : ''), id: String(row.id || pmid || ''),
    pmc, doi, title: cleanTitle.slice(0,460),date:row.firstPublicationDate||'',citedBy:row.citedByCount, journal: journalName(row), year: row.pubYear || '',
    abstract: String(row.abstractText || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 1200),
    authors: String(row.authorString || '').slice(0, 240),
    status, notices, oa: row.isOpenAccess === 'Y', files: {}, errors: [], skipped: [], _files: [],
    ...pmcSources(row.isOpenAccess==='Y'?row:{}),
  };
  item._links = makeLinks(item);
  item._figures = [];
  return item;
}

const getJson=readPublic;
async function lookup(ids,ctx){
  const groups=[];
  for(let i=0;i<ids.length;i+=5)groups.push(ids.slice(i,i+5));
  const results=[],errors=[];
  let next=0;
  const worker=async()=>{
    while(next<groups.length){
      ctx.signal?.throwIfAborted();
      const idx=next++,group=groups[idx];
      try{
        const params=new URLSearchParams({query:group.map(idQuery).join(' OR '),format:'json',pageSize:'25',resultType:'core'});
        const payload=await getJson(EPM+'?'+params.toString(),ctx);
        results[idx]=(payload.resultList?.result||[]).map(record).filter(it=>[it.doi,it.pmc,'PMID:'+it.pmid].some(id=>group.includes(id)));
      }catch(_){ctx.signal?.throwIfAborted();errors.push(idx);}
    }
  };
  await Promise.all(Array.from({length:Math.min(3,groups.length)},worker));
  if(errors.length===groups.length)throw Error('公开题录服务暂不可用。');
  return {items:results.flat().filter(Boolean),partial:errors.length};
}

function decodeEntities(s) {
  return s.replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
}

// Keep citation text even when no DOI is available. Structured citation
// fields can be adjacent without separators. Supply a space, not new data.
function referenceText(block,index){
  const label=/<label\b[^>]*>([\s\S]*?)<\/label>/i.exec(block)?.[1];
  const text=decodeEntities(block.replace(/<label\b[^>]*>[\s\S]*?<\/label>/gi,'')
    .replace(/<[^>]+>/g,' ')).replace(/\s+/g,' ').trim();
  if(!text)return '';
  const ids=new Set();
  for(const m of block.matchAll(/\bhref\s*=\s*["']https?:\/\/(?:dx\.)?doi\.org\/(10\.\d{4,9}\/[-._;():+/A-Za-z0-9]+)["']/gi)){
    if(!text.toLowerCase().includes(m[1].toLowerCase()))ids.add(m[1]);
  }
  const marker=label?.replace(/<[^>]*>/g,'').trim().replace(/^[\[(]|[\].)]$/g,'')||index;
  return '['+marker+'] '+text+(ids.size?' '+[...ids].join(' '):'');
}
function jatsToText(xml,warnings=[]){
  const body=/<body\b[^>]*>([\s\S]*?)<\/body>/i.exec(xml);
  if(!body||!/<(?:p|table-wrap|list-item)\b/i.test(body[1])||
    !body[1].replace(/<title\b[^>]*>[\s\S]*?<\/title>/gi,'').replace(/<[^>]*>/g,'').trim())throw Error('索引无正文段落');
  const front=/<front\b[^>]*>([\s\S]*?)<\/front>/i.exec(xml)?.[1]||'';
  const tail=xml.slice(body.index+body[0].length).split(/<\/article>/i,1)[0];
  const parts=[];
  for(const m of front.matchAll(/<(article-title|subtitle|abstract|trans-abstract|author-notes|kwd-group)\b[^>]*>[\s\S]*?<\/\1>/gi)){
    parts.push(m[0]);
  }
  const end=body[1]+'\n'+tail;
  let refs=0;
  const withRefs=end.replace(/<ref-list\b[^>]*>([\s\S]*?)<\/ref-list>/gi,(_,list)=>{
    const entries=[];
    for(const row of list.matchAll(/<ref\b[^>]*>([\s\S]*?)<\/ref>/gi)){
      const text=referenceText(row[1],++refs);
      if(!text)warnings.push('XML 参考文献含未提供文字的条目。');
      else entries.push(text.replace(/&/g,'&amp;').replace(/</g,'&lt;'));
    }
    if(!entries.length)warnings.push('XML 未提供可解析的参考文献内容。');
    return '\nReferences\n'+entries.join('\n')+'\n';
  });
  const content=articleText(withRefs,warnings);
  if(!content)throw Error('正文无可读文本');
  if(!refs&&/<xref\b[^>]*\bref-type\s*=\s*["']bibr["']/i.test(end))warnings.push('正文引用了文献，但 XML 缺少参考文献表。');
  if(!/<\/article>/i.test(xml))warnings.push('XML 文章未闭合，内容可能截断。');
  if(/<article\b[^>]*\barticle-type\s*=\s*["']abstract["']/i.test(xml))warnings.push('XML 标记为摘要，无法确认包含研究正文。');
  const expected=Number(/<ref-count\b[^>]*\bcount\s*=\s*["'](\d+)["']/i.exec(front)?.[1]);
  if(expected>refs)warnings.push('按 XML 题录应有 '+expected+' 条参考文献，仅取得 '+refs+' 条。');
  const text=[...parts.map(p=>articleText(p,warnings)),content].filter(Boolean).join('\n');
  if(text.length>380000)warnings.push('XML 文字只纳入前 38 万字符，超出部分未读取。');
  return text.slice(0,380000);
}

function extractFigures(xml, pmc) {
  const figs = [];
  const re = /<fig\b[^>]*>([\s\S]*?)<\/fig>/gi;
  let m;
  while ((m = re.exec(xml)) && figs.length < 12) {
    const block = m[1];
    const href = /<(?:graphic|media)\b[^>]*(?:xlink:href|href)\s*=\s*["']([^"']+)["']/i.exec(block);
    if (!href) continue;
    const raw = href[1].trim();
    if (!raw || raw.length > 200 || raw.includes('..')) continue;
    const labelMatch = /<label\b[^>]*>([\s\S]*?)<\/label>/i.exec(block);
    const captionMatch = /<caption\b[^>]*>([\s\S]*?)<\/caption>/i.exec(block);
    const clean = (s) => decodeEntities(String(s || '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
    const label = clean(labelMatch && labelMatch[1]) || ('Figure ' + (figs.length + 1));
    const caption = clean(captionMatch && captionMatch[1]).slice(0, 180);
    const url = 'https://europepmc.org/articles/' + encodeURIComponent(pmc) + '/bin/' + raw.split('/').map(encodeURIComponent).join('/');
    figs.push({ label: '原图 · ' + label, url, caption });
  }
  return figs;
}

// Convert only unambiguous rectangular body tables. Never drop an empty cell,
// footnote or unit to obtain a numeric match. Coordinates refer to the XML body.
function addTables(xml,item){
  let count=0, skipped=0,size=0;
  item._tableNotes=[];
  for(const m of xml.matchAll(/<table-wrap(?:\s[^>]*)?>([\s\S]*?)<\/table-wrap>/gi)){
    count++;
    if(count>25||size>1900000){skipped++;continue;}
    const block=m[1],body=/<tbody(?:\s[^>]*)?>([\s\S]*?)<\/tbody>/i.exec(block);
    const {label:caption,header,foot}=tableDetails(block,count);
    item._tableNotes[count-1]={label:caption.slice(0,300),header:header.slice(0,800),foot:foot.slice(0,900)};
    if(!body||/<(?:td|th)\b[^>]*\b(?:colspan|rowspan)\s*=\s*["'](?!1["'])/i.test(body[1])||/<(?:td|th)\b[^>]*\/>/i.test(body[1])){skipped++;continue;}
    const rows=[];
    for(const row of body[1].matchAll(/<tr(?:\s[^>]*)?>([\s\S]*?)<\/tr>/gi)){
      const cells=[];
      for(const cell of row[1].matchAll(/<t[dh](?:\s[^>]*)?>([\s\S]*?)<\/t[dh]>/gi)){
        const raw=cell[1];
        const txt=/<(?:xref|sup|sub|inline-formula)\b/i.test(raw)?'〔含标记〕':decodeEntities(raw.replace(/<[^>]+>/g,' ')).replace(/[\s"]+/g,' ').trim().replace(/^−/,'-');
        cells.push(txt.slice(0,200));
      }
      rows.push(cells);
    }
    if(!rows.length||!rows[0].length||rows.length>3000||rows.some(r=>r.length!==rows[0].length||r.length>100)){skipped++;continue;}
    const name=item.pmc+'-XML-T'+count+'.tsv';
    const label=clean(/<label\b[^>]*>([\s\S]*?)<\/label>/i.exec(block)?.[1],44);
    const buffer=Buffer.from(rows.map(r=>r.join('\t')).join('\n'));
    size+=buffer.length;
    if(size>2000000){skipped++;continue;}
    item._files.push({name,ext:'.tsv',buffer});
    item.files[name]={sha256:crypto.createHash('sha256').update(buffer).digest('hex'),caption:label||'XML 表 '+count};
  }
  if(skipped)item.errors.push(skipped+' 张含合并单元格、非结构化或超出范围的表未比较');
  if(item._files.length)item.errors.push('XML 表坐标从表体首行起算，T 表示 XML 出现顺序。原图须另行核对。');
}
async function fromArchive(item,ctx){
  const {doc,xml}=await archiveFiles(item,ctx);
  const {id,pdf,manuscript}=item._archive;
  const warnings=[];
  let text='';
  if(xml){
    try{
      text=jatsToText(xml,warnings);
      item._figures=extractFigures(xml,item.pmc);
      addTables(xml,item);
    }catch{item.errors.push('该版本 XML 结构化表格未能完整读取。');}
  }
  const label='PMC 开放档案 '+id+(manuscript?' · 作者稿':'');
  if(doc?.fullText?.complete&&(!text||(doc.pages.join('').length>=text.length*.7&&Buffer.byteLength(doc.pages.join('\n'))<=108000))){
    item.version=label+' · PDF';
    doc.fullText.version=item.version;
    item._links.unshift({label:item.version,url:pdf.url});
    return doc;
  }
  if(text){
    item.version=label+' · XML'+(warnings.length?' · 文字不完整':'');
    item.errors.push(...warnings);
    item._links.unshift({label:item.version,url:item._archive.xml.url});
    return describe({file:id+'.xml',pages:[text],sha256:crypto.createHash('sha256').update(xml).digest('hex'),warnings,total_pages:1},'XML',item.version);
  }
  item.errors.push('未取得可核对的 PMC 版本正文，请上传可检索的完整 PDF。');
  return null;
}
// A shared PMID never overrides a contradictory DOI or PMC ID.
function compatible(a,b){
  return ['doi','pmid','pmc'].every(k=>!a[k]||!b[k]||String(a[k]).toLowerCase()===String(b[k]).toLowerCase());
}
function mergeSources(item,other){
  if(!other.oa||!compatible(item,other))return;
  item.oa=true;
  item.pmc ||= other.pmc;
  item.doi ||= other.doi;
  for(const key of ['pdfUrl','htmlUrl']){
    const urls=[item[key],other[key],...(item[key+'s']||[]),...(other[key+'s']||[])];
    item[key+'s']=[...new Set(urls.filter(Boolean))].slice(0,16);
    item[key]=item[key+'s'][0]||'';
  }
}
async function alternateText(item,ctx){
  // PMC records discovered via DOI or a gallery card should get the same
  // recovery path as explicit PMCID submissions. Never mix two versions.
  if(!item._archiveTried&&/^PMC[1-9]\d{0,11}$/.test(item.pmc)){
    item._archiveTried=true;
    const data=await archiveRecord(item.pmc,ctx);
    if(data){
      const entry=record(data);
      if(compatible(item,entry)){
        entry._archive=data.archive;
        const doc=await fromArchive(entry,ctx);
        if(doc){
          for(const key of ['_files','_figures','_tableNotes','files','version','errors'])item[key]=entry[key];
          item._links.unshift(entry._links[0]);
          if(data.archive.retracted)item.status='档案有撤稿标记，请核对出版方通知';
          return doc;
        }
      }
    }
  }
  return openArticle(item,ctx);
}
async function fetchFullText(item,ctx={}){
  if(!item.oa)return null;
  if(item._archive){
    const doc=await fromArchive(item,ctx);
    if(doc||!item._indexFallback)return doc;
    // Never combine content across versions. Restart with the verified
    // index metadata, discarding all partial archive processing state.
    const fallback=item._indexFallback;
    delete item._indexFallback;
    delete item._archive;
    delete item._tableNotes;
    Object.assign(item,fallback);
    item._archiveTried=true;
  }
  if(!/^PMC\d+$/.test(item.pmc))return openArticle(item,ctx);
  try{
    const xml=await readPublic(REST+'/'+item.pmc+'/fullTextXML',{signal:ctx.signal,transport:ctx.transport,timeout:16000,max:7000000,xml:true});
    const warnings=[];
    const text=jatsToText(xml,warnings);
    if(ctx.fullText&&warnings.length){
      const fallback=await alternateText(item,ctx);
      if(fallback)return fallback;
    }
    item._figures=extractFigures(xml,item.pmc);
    addTables(xml,item);
    // Use the indexed version-of-record PDF for page, label and image checks
    // when available. Keep the PMC tables and never blend manuscript text.
    if(ctx.fullText&&!warnings.length&&candidates(item,{pdfOnly:true}).length){
      const other={...item,errors:[],_links:[]};
      const pdf=await openArticle(other,{...ctx,pdfOnly:true});
      if(pdf?.fullText?.complete&&pdf.fullText.format==='PDF'&&!/待刊稿|预印本/.test(other.version)&&
          pdf.pages.join('').length>=text.length*.7&&Buffer.byteLength(pdf.pages.join('\n'))<=108000){
        item.version=other.version;
        item._links.unshift(...other._links);
        return pdf;
      }
    }
    item.version=warnings.length?'Europe PMC XML · 文字不完整':'Europe PMC 开放全文 XML';
    item.errors.push(...new Set(warnings));
    return describe({file:item.pmc+'.xml',pages:[text],sha256:crypto.createHash('sha256').update(xml).digest('hex'),
      warnings:[...new Set(warnings)],total_pages:1},'XML',item.version);
  }catch(e){
    ctx.signal?.throwIfAborted();
    const fallback=await alternateText(item,ctx);
    if(!fallback&&e.message==='公开资料过大')item.errors.push('XML 文件超过 700 万字节，未读取正文。');
    if(!fallback&&!item.errors.length)item.errors.push('未能读取开放正文，请上传可检索的完整 PDF。');
    return fallback;
  }
}
function parseRefs(req){
  if(req.refs!==undefined){
    if(!Array.isArray(req.refs)||!req.refs.length||req.refs.length>50)throw Error('请选择 1 至 50 篇论文。');
    return [...new Set(req.refs.map(raw=>{
      if(typeof raw!=='string'||raw.length>350)throw Error('标识格式不正确。');
      if(/^W\d{3,14}$/.test(raw))return raw;
      const ids=identifiers(raw);
      if(ids.length!==1)throw Error('请逐项选择论文。');
      return ids[0];
    }))];
  }
  const text=String(req.text||'').trim();
  if(!text||text.length>14000)throw Error('请粘贴 DOI、PMID、PMC 或论文链接。');
  return identifiers(text);
}
function oaItem(row){
  const item={...row,id:row.openalex,_files:[],_figures:[],errors:[],skipped:[],files:{},_links:makeLinks(row)};
  item._links.unshift({label:'OpenAlex',url:'https://openalex.org/'+row.openalex});
  return item;
}
async function resolveRefs(refs,ctx,emit){
  const isAlex=id=>/^W\d+$/.test(id);
  const direct=refs.filter(id=>!isAlex(id));
  const oaRefs=refs.filter(isAlex),gaps=[];
  let alex=[],epmc=[],oaFailure=false,epmcFailure=false;
  const oaLookup=async (ids,signal=ctx.signal)=>{
    if(!ids.length)return [];
    try{return await ctx.discovery.lookup(ids,signal);}
    catch(_){oaFailure=true;gaps.push('OpenAlex 暂时无法回读题录。');return [];}
  };
  emit(9,'按标识核对论文版本');
  alex=await oaLookup(oaRefs);
  ctx.signal?.throwIfAborted();
  const supplement=[...new Set([...direct,...alex.map(a=>a.pmid?'PMID:'+a.pmid:a.doi||a.pmc).filter(Boolean)])];
  emit(19,'查询开放全文与更正记录');
  const pmcs=direct.filter(id=>/^PMC[1-9]\d{0,11}$/.test(id)).slice(0,MAX_FULLTEXT);
  const archives=new Map();
  let cursor=0;
  const recovery=Promise.allSettled(Array.from({length:Math.min(pmcs.length,3)},async()=>{
    while(cursor<pmcs.length){
      const id=pmcs[cursor++];
      const data=await archiveRecord(id,ctx);
      if(data){
        const row=record(data);
        row._archive=data.archive;
        row.status=data.archive.retracted?'档案有撤稿标记，请核对出版方通知':'PMC 开放档案，需核对出版方更正记录';
        archives.set(id,row);
      }
    }
  }));
  const unresolved=direct.filter(id=>id.startsWith('10.')&&!alex.some(a=>a.doi===id));
  // Resolve DOI locations alongside the PMC lookup, not serially. Both
  // providers can supply a usable record if the other is unavailable.
  const timer=AbortSignal.timeout(12000);
  const extra=oaLookup(unresolved,ctx.signal?AbortSignal.any([timer,ctx.signal]):timer);
  if(supplement.length){
    const indexCtx=pmcs.length===supplement.length||!direct.length&&alex.length&&alex.every(a=>a.oa&&candidates(a).length)?{...ctx,timeout:6500}:ctx;
    try{const fetched=await lookup(supplement,indexCtx); epmc=fetched.items;if(fetched.partial)gaps.push('部分 Europe PMC 题录暂时不可用，已保留可读取的记录。');}
    catch(_){epmcFailure=true;gaps.push('Europe PMC 暂不可用，部分更正记录未核对。');}
  }
  const [others]=await Promise.all([extra,recovery]);
  ctx.signal?.throwIfAborted();
  alex.push(...others);
  const seen=new Set(),items=[],not_found=[];
  for(const ref of refs){
    const oa=alex.find(r=>r.openalex===ref||r.doi===ref);
    const matched=epmc.filter(r=>[r.doi,r.pmc,'PMID:'+r.pmid].includes(ref)||
      (oa&&compatible(oa,r)&&((oa.doi&&oa.doi===r.doi)||(oa.pmid&&oa.pmid===r.pmid)||(oa.pmc&&oa.pmc===r.pmc))));
    const indexed=matched[0];
    for(const extra of matched.slice(1))mergeSources(indexed,extra);
    const archived=archives.get(ref);
    const pm=archived||indexed;
    if(archived&&indexed&&archived.pmc===indexed.pmc&&
       (!archived.doi||!indexed.doi||archived.doi===indexed.doi)&&
       (!archived.pmid||!indexed.pmid||archived.pmid===indexed.pmid)){
      if(archived._archive.retracted)indexed.status=archived.status;
      else archived.status=indexed.status;
      archived.notices=indexed.notices;
      for(const field of ['journal','authors','year','date','citedBy'])archived[field]=indexed[field];
      if(indexed.oa)archived._indexFallback=indexed;
    }
    if(!pm&&!oa){not_found.push(ref);continue;}
    const key=pm?.doi||oa?.doi||pm?.pmc||pm?.pmid||ref;
    if(seen.has(key))continue;
    seen.add(key);
    const item=pm||oaItem(oa);
    if(oa&&pm){
      item.openalex=oa.openalex;item.citedBy=oa.citedBy;
      item.abstract ||= oa.abstract;item.date ||= oa.date;
      mergeSources(item,oa);
      if(item._indexFallback)mergeSources(item._indexFallback,oa);
      item._links.push({label:'OpenAlex',url:'https://openalex.org/'+oa.openalex});
      if(oa.retracted)item.status='索引有撤稿标记，请核对出版方通知';
    }
    items.push(item);
  }
  if(!items.length&&(oaFailure||epmcFailure))throw Error('公开索引未能完成题录核对。请换个时间再试，不扣共享额度。');
  return {items,not_found,gaps};
}
async function runSearch(req,emit=()=>{},{signal,transport=fetch,discovery=createDiscovery({transport})}={}){
  // Prefer a complete open version for rules, too. Preparing model input
  // remains separate and requires the caller's explicit authorization below.
  const ctx={signal,transport,discovery,fullText:true,
    prepareVision:req.prepareVision===true&&req.allowExcerpts===true&&req.fullText===true};
  const refs=parseRefs(req);
  const state=await resolveRefs(refs,ctx,emit);
  state.review={mode:'规则复核'};
  const eligible=state.items.filter(it=>it.oa&&(/^PMC\d+$/.test(it.pmc)||candidates(it).length));
  const targets=eligible.slice(0,MAX_FULLTEXT);
  let next=0,done=0;
  emit(31,'找到 '+state.items.length+' 篇题录，可尝试读取 '+targets.length+' 篇开放全文');
  const worker=async()=>{
    while(next<targets.length){
      signal?.throwIfAborted();
      const item=targets[next++];
      const doc=await fetchFullText(item,ctx);
      if(doc){
        item._doc=doc;
      }
      done++;
      emit(32+Math.floor(done*33/targets.length),'已处理开放全文 '+done+'/'+targets.length);
    }
  };
  await Promise.all(Array.from({length:Math.min(targets.length,ctx.prepareVision?1:3)},worker));
  for(const it of state.items)if(!it._doc){
    it.version=it.abstract?'仅题录与摘要':'仅题录';
    if(!it.errors.length)it.errors.push(!it.oa?'索引未标注开放获取，请上传有权使用的全文。':
      eligible.includes(it)&&!targets.includes(it)?'超出本批开放全文数量上限。':'没有可读取的开放正文链接，请上传全文。');
  }
  const covered=state.items.filter(a=>a._doc).length;
  if(covered<state.items.length)state.gaps.push((state.items.length-covered)+' 篇未读取正文。可上传可检索的 PDF 或数据表继续检查。');
  if(covered)state.gaps.push(ctx.prepareVision?'PDF 图像检查范围见各篇结果，未读取外部附件。':
    '模型接收文字，不含图片像素和附件。PDF 内嵌图的程序比对范围见各篇报告。');
  if(eligible.length>MAX_FULLTEXT)state.gaps.push('每批最多提取前 '+MAX_FULLTEXT+' 篇开放全文。');
  emit(69,'核对结构化表格，整理原图位置');
  const {media,docs}=scanItems(state,null);
  const view=display(state,{source:req.refs?'selection':'doi',journal:'all',allowExcerpts:req.allowExcerpts,reviewFocus:req.reviewFocus,fullText:req.fullText===true},media);
  if(docs.length){
    emit(81,'复算数值，交叉核对正文、图注、表格和引文');
    try{
      const result=integrity.analyze(docs,docs.map(d=>d.paper));
      broadenView(view,result,state);
      const formats=new Map(view.items.map(it=>[it.paper,/PDF/.test(it.origin)?'PDF':/HTML/.test(it.origin)?'HTML':'XML']));
      for(const f of view.findings)if(['文字重合','统计报告','引文条目','显著性标记','数值复算','图表时点','分图标签'].includes(f.kind)){
        f.location=f.location.replace(/(?:(P\d+) · )?第 1 页 · 提取行/g,(match,id)=>{
          const fmt=formats.get(id||f.paper);
          return fmt==='PDF'?match:(id?id+' · ':'')+fmt+' 提取行';
        });
      }
      for(const item of view.items)if(item.coverage.textChars){
        const fmt=formats.get(item.paper);
        item.note+=fmt==='PDF'?' · 按下载版本的 PDF 页码定位，表格以文字层读取。':' · 按 '+fmt+' 文本行定位，行号不对应期刊页码。';
      }
    }catch(_){view.warning+=' 正文检查未完成，建议上传原文。';}
  }else if(view.items.length&&!view.values){
    view.summary='收录 '+view.items.length+' 篇题录，其中 '+view.items.filter(i=>i.abstract).length+' 篇有摘要。尚未取得正文或数据，不能据此排除问题。';
  }
  view.missing=state.not_found;
  view.queryText=refs.join(' ');
  finalizeView(view,media);emit(100,'已整理逐篇检查范围');return view;
}

// Related research
async function fetchCitations(paper,ctx) {
  if (!paper.pmid || !paper.source) return { citations: [], references: [] };
  const out = { citations: [], references: [] };
  const base = REST + '/' + encodeURIComponent(paper.source) + '/' + encodeURIComponent(paper.pmid);
  try {
    const data = await getJson(base + '/citations?format=json&pageSize=10',ctx);
    const rows = (data.citationList && data.citationList.citation) || [];
    out.citations = rows.slice(0, 10).map((r) => record(r));
  } catch (_) { ctx.signal?.throwIfAborted(); }
  try {
    const data = await getJson(base + '/references?format=json&pageSize=10',ctx);
    const rows = (data.referenceList && data.referenceList.reference) || [];
    out.references = rows.slice(0, 10).map((r) => record(r));
  } catch (_) { ctx.signal?.throwIfAborted(); }
  return out;
}

async function runRelated(req,ctx={}) {
  const paper = req.paper && typeof req.paper === 'object' ? req.paper : {};
  const title = String(paper.title || '').trim();
  if (!title) throw new Error('缺少目标论文题名，无法查找相关论文。');
  const keywords=localKeywords(title+' '+(paper.abstract||''));
  const plan={source:'local',keywords,rationale:'按题名关键词和 Europe PMC 引用关系查找，不使用 AI 额度。'};
  const candidates = [];
  const seen = new Map();
  const targetKey = (paper.doi || paper.pmc || paper.pmid || title).toLowerCase();
  function add(item, relation) {
    const key = (item.doi || item.pmc || (item.pmid ? 'pmid:' + item.pmid : '') || item.title || '').toLowerCase();
    if (!key || key === targetKey || item.title === title) return;
    if (seen.has(key)) {
      const old = seen.get(key);
      if (relation && !old.relation.includes(relation)) old.relation = old.relation + ' / ' + relation;
      return;
    }
    const rec = {
      title: item.title, doi: item.doi || '', pmc: item.pmc || '', pmid: item.pmid || '',
      journal: item.journal || '', year: item.year || '', abstract: item.abstract || '',
      authors: item.authors || '', relation: relation || '相关', links: item._links || makeLinks(item),
      status: item.status || '', aiReason: '', aiRelation: '',
    };
    seen.set(key, rec);
    candidates.push(rec);
  }
  // 1) citations and references (objective relation).
  try {
    const rel = await fetchCitations(paper,ctx);
    rel.citations.forEach((it) => add(it, '被引'));
    rel.references.forEach((it) => add(it, '参考文献'));
  } catch (_) { ctx.signal?.throwIfAborted(); }
  // 2) EPMC similar-topic search using keywords.
  if (keywords.length) {
    try {
      const expr = '(' + keywords.slice(0, 8).map((k) => `TITLE_ABS:"${String(k).replace(/["\\]/g, '')}"`).join(' OR ') + ') AND OPEN_ACCESS:y';
      const params = new URLSearchParams({ query: expr, format: 'json', pageSize: '14', resultType: 'core' });
      const payload = await getJson(EPM + '?' + params.toString(),ctx);
      for (const row of (payload.resultList && payload.resultList.result) || []) add(record(row), '相似主题');
    } catch (_) { ctx.signal?.throwIfAborted(); }
  }
  return {
    paper: { title, doi: paper.doi || '', pmc: paper.pmc || '', pmid: paper.pmid || '', journal: paper.journal || '', year: paper.year || '' },
    aiPlan: plan, aiSummary: '', aiError:'', items: candidates.slice(0, 18),
  };
}

module.exports = { runSearch, runRelated, identifiers, localKeywords, parseRefs, addTables, fetchFullText, jatsToText };
