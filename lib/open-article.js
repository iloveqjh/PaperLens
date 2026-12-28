'use strict';
// Receives only records resolved by the server, never URLs supplied by clients.
const https=require('node:https');
const crypto=require('node:crypto');
const {Worker,isMainThread,parentPort,workerData}=require('node:worker_threads');
const {allowed}=require('./covers');
const {resolveTarget}=require('./outbound');
const {verifiesPage}=require('./cover-page');

const MAX_BYTES=8*1024*1024, MAX_HTML=2500000;
const MAX_TEXT=380000;
const doiPattern=/^10\.\d{4,9}\/[-._a-z0-9:;()+/]{1,210}$/i;
function approved(value){
  const url=allowed(value);
  if(!url)return '';
  const u=new URL(url);
  if(u.hash||[...u.searchParams.keys()].some(k=>/(?:token|key|signature|secret|pass|access|^sig$|credential)/i.test(k)))return '';
  return u.href;
}
const preprint=/^https:\/\/(?:arxiv\.org|www\.(?:biorxiv|medrxiv)\.org)\//i;
const earlyLink=/^https:\/\/www\.f6publishing\.com\/|in[-_]?press|accepted[-_]?manuscript/i;
function candidates(item,{pdfOnly=false,prepareVision=false}={}) {
  if(!item.oa)return [];
  const urls=(one,many)=>[...new Set([one,...(Array.isArray(many)?many.slice(0,16):[])].map(approved).filter(Boolean))];
  const html=urls(item.htmlUrl,item.htmlUrls), pdf=urls(item.pdfUrl,item.pdfUrls);
  const doi=doiPattern.test(item.doi)&&!/(?:^|\/)\.{1,2}(?:\/|$)/.test(item.doi)?'https://doi.org/'+encodeURI(item.doi):'';
  // Only derive canonical arXiv endpoints from an indexed OA location or
  // its own OA DOI. Keep any explicit version suffix intact.
  const arxiv=new Set();
  for(const link of [...pdf,...html]){
    const id=/^https:\/\/arxiv\.org\/(?:abs|pdf|html)\/(\d{4}\.\d{4,5}(?:v[1-9]\d*)?)(?:\.pdf)?$/i.exec(link)?.[1];
    if(id)arxiv.add(id);
  }
  const aid=/^10\.48550\/arxiv\.(\d{4}\.\d{4,5}(?:v[1-9]\d*)?)$/i.exec(item.doi)?.[1];
  if(aid&&!arxiv.size)arxiv.add(aid);
  const published=link=>!preprint.test(link)&&!earlyLink.test(link);
  const h=html.filter(published),p=pdf.filter(published);
  if(pdfOnly)return p.slice(0,3);
  const order=[];
  for(let i=0;i<Math.max(h.length,p.length);i++)order.push(...(prepareVision?[p[i],h[i]]:[h[i],p[i]]));
  if(!h.length&&!p.length&&!arxiv.size)order.push(doi);
  order.push(...pdf.filter(u=>earlyLink.test(u)));
  for(const id of arxiv)order.push('https://arxiv.org/pdf/'+id,'https://arxiv.org/html/'+id);
  order.push(...pdf,...html.filter(u=>!/^https:\/\/arxiv\.org\/abs\/\d{4}\.\d{4,5}(?:v[1-9]\d*)?$/i.test(u)));
  if(!h.length&&!arxiv.size)order.push(doi);
  return [...new Set(order.filter(Boolean))].slice(0,6);
}

// Resolve and validate all DNS answers on each hop, then pin the validated
// address for this connection. Retain the original host for SNI and TLS.
async function get(uri,{signal,headers}){
  const url=new URL(uri);
  const target=await resolveTarget(new URL(url.origin));
  signal.throwIfAborted();
  return new Promise((resolve,reject)=>{
    const req=https.get(url,{headers,signal,agent:false,family:target.family,
      autoSelectFamily:false,rejectUnauthorized:true,maxHeaderSize:16384,
      lookup(_host,opts,done){
        if(opts?.all)done(null,[target]);
        else done(null,target.address,target.family);
      }
    },res=>resolve({status:res.statusCode,body:res,headers:{get:name=>res.headers[name]}}));
    req.once('error',reject);
  });
}
async function close(body){
  if(body?.destroy)body.destroy();
  else await body?.cancel().catch(()=>{});
}
async function download(first,signal,transport,onProgress){
  const request=(!transport||transport===fetch)?get:transport;
  let url=first;
  for(let hop=0;url&&hop<4;hop++){
    signal.throwIfAborted();
    const r=await request(url,{signal,method:'GET',redirect:'manual',headers:{
      'User-Agent':'PaperLens/2.5 (educational literature review)',
      Accept:'text/html, application/pdf','Accept-Encoding':'identity'
    }});
    if([301,302,303,307,308].includes(r.status)){
      await close(r.body);
      const loc=r.headers.get('location');
      url=loc?approved(new URL(loc,url)):'';
      continue;
    }
    const html=/^(?:text\/html|application\/xhtml\+xml)\b/i.test(r.headers.get('content-type')||'');
    const max=html?MAX_HTML:MAX_BYTES;
    if(r.status!==200||!approved(url)){
      await close(r.body);return null;
    }
    if(Number(r.headers.get('content-length'))>max){
      await close(r.body);throw Error('size');
    }
    const chunks=[];
    let n=0;
    for await(const chunk of r.body){
      signal.throwIfAborted();
      onProgress?.();
      n+=chunk.length;
      if(n>max)throw Error('size');
      chunks.push(chunk);
    }
    const buffer=Buffer.concat(chunks);
    if(!html&&buffer.subarray(0,1024).includes('%PDF-'))return {url,buffer,html:false};
    if(html)return {url,buffer,html:true};
    return null;
  }
  return null;
}

const entities={nbsp:' ',lt:'<',gt:'>',amp:'&',apos:"'",quot:'"',le:'≤',ge:'≥',plusmn:'±',ndash:'–',mdash:'—',minus:'−'};
function plain(markup){
  return String(markup||'').replace(/<br\b[^>]*>/gi,' ').replace(/<[^>]*>/g,'')
    .replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi,(s,k)=>{
      if(k[0]!=='#')return entities[k]??s;
      const n=k[1].toLowerCase()==='x'?parseInt(k.slice(2),16):Number(k.slice(1));
      return n>0&&n<=0x10ffff?String.fromCodePoint(n):s;
    }).replace(/\s+/g,' ').trim();
}
function rows(block){
  const lines=[];
  for(const row of block.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)){
    const cells=[];
    for(const cell of row[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi))cells.push(plain(cell[1]));
    if(cells.length)lines.push(cells.join(' | '));
  }
  return lines;
}
function tableDetails(block,n){
  const label=plain(/<label\b[^>]*>([\s\S]*?)<\/label>/i.exec(block)?.[1]);
  const caption=plain(/<caption\b[^>]*>([\s\S]*?)<\/caption>/i.exec(block)?.[1]);
  const header=rows(/<thead\b[^>]*>([\s\S]*?)<\/thead>/i.exec(block)?.[1]||'').join(' / ');
  const foot=[...block.matchAll(/<(table-wrap-foot|tfoot)\b[^>]*>([\s\S]*?)<\/\1>/gi)].map(m=>plain(m[2].replace(/<\/(?:p|tr|td|fn)>/gi,' '))).join(' ');
  const name=[label,caption].filter(Boolean).join(' ');
  return {label:name||'〔表序 '+n+'，按原文出现顺序〕',header,foot};
}
function tableText(block,n,limits=[]){
  const {label,foot}=tableDetails(block,n);
  const lines=rows(block.replace(/<tfoot\b[^>]*>[\s\S]*?<\/tfoot>/gi,''));
  if(!lines.length){
    limits.push('第 '+n+' 张表没有可提取的表体，可能为图像表格。');
    return plain(block.replace(/<\/(?:label|title|p|fn|caption)>/gi,' '));
  }
  return [label,...lines,foot].filter(Boolean).join('\n');
}
// Convert document markup to text once. Keep inline markers next to the
// quoted value, and keep table/figure notes even when they follow references.
function articleText(source,limits){
  let n=0;
  const withTables=source.replace(/<table-wrap(?:\s[^>]*)?>([\s\S]*?)<\/table-wrap>|<table(?:\s[^>]*)?>[\s\S]*?<\/table>/gi,
    (block,wrapped)=>'\n'+tableText(wrapped??block,++n,limits).replace(/&/g,'&amp;').replace(/</g,'&lt;')+'\n');
  return withTables.replace(/<\/?(?:p|title|h[1-6]|div|sec|section|li|list-item|break|br|fig|figure|figcaption|caption|fn|dt|dd|blockquote|abstract|ref|kwd|disp-formula)\b[^>]*>/gi,'\n')
    .replace(/<\/(?:label|term|def|alt-text)>/gi,' ')
    .split(/\r?\n/).map(plain).filter(Boolean).join('\n');
}
function describe(doc,format,version){
  const limits=[...new Set(doc.warnings)];
  return {...doc,fullText:{complete:limits.length===0,format,version,limits}};
}
// Only take the article body. A title, an abstract or a sign-in page on its
// own does not constitute evidence of a readable full article.
function htmlBody(source,item){
  const html=source.replace(/<!--[\s\S]*?-->/g,'').replace(/<(script|style|nav|noscript|svg|form)\b[^>]*>[\s\S]*?<\/\1>/gi,'');
  const title=/<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1];
  const heading=/<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(html)?.[1];
  const canonical=/<meta\b[^>]*\b(?:citation_doi|dc\.identifier)\b[^>]*>/i.exec(html)?.[0];
  const uid=canonical?.match(/\b10\.\d{4,9}\/[-._a-z0-9:;()+/]+/i)?.[0];
  if(uid&&item.doi&&uid.toLowerCase()!==item.doi.toLowerCase())return null;
  if(!verifiesPage(plain(title)+' '+plain(heading)+' '+(canonical||''),item.title,item.doi))return null;
  const article=/<article\b[^>]*>([\s\S]*?)<\/article>/i.exec(html)?.[1];
  const main=article||/<main\b[^>]*>([\s\S]*?)<\/main>/i.exec(html)?.[1]||html.replace(/<(head|footer|aside)\b[^>]*>[\s\S]*?<\/\1>/gi,'');
  // Numbered headings in arXiv HTML often wrap the section number in a span.
  const sections=main.replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi,(_,n,s)=>
    '<h'+n+'>'+plain(s.replace(/<\/span>/gi,' ')).replace(/^(?:\d+(?:\.\d+)*|[IVXL]+)[.)]?\s+/i,'')+'</h'+n+'>');
  const start=sections.search(/>\s*(?:\d+\.?\s+)?(?:introduction|materials and methods|methods|background|引言|研究方法|材料与方法)\s*</i);
  if(start<0)return null;
  const specific=sections.slice(start+1).split(/>\s*(?:references|bibliography|参考文献)\s*</i,1)[0];
  if(plain(specific).length<1400||!/>\s*(?:\d+\.?\s+)?(?:(?:results|findings|discussion|conclusions?|experiments?|evaluation)\b|结果|讨论|结论)/i.test(specific))return null;
  const warnings=[];
  const text=articleText(sections,warnings);
  const refs=/(?:^|\n)(?:references|bibliography|参考文献)\s*\n([\s\S]+)/i.exec(text)?.[1];
  if(!refs?.trim())warnings.push('网页未提供可核对的文末参考文献，无法确认已读全文。');
  if(/<(?:article|main)\b/i.test(html)&&!article&&!/<\/main>/i.test(html))warnings.push('网页正文容器未闭合，内容可能截断。');
  if(text.length>MAX_TEXT)warnings.push('HTML 文字只纳入前 38 万字符，超出部分未读取。');
  return {pages:[text.slice(0,MAX_TEXT)],warnings,total_pages:1};
}
async function decode({bytes,html,title,doi,prepareVision}){
  if(html)return htmlBody(Buffer.from(bytes).toString('utf8'),{title,doi});
  const doc=await require('./pdf').extractPdfPages(bytes,{prepareVision});
  const text=doc.pages.join('\n');
  if(text.length<1400||!verifiesPage(doc.pages.slice(0,2).join(' '),title,doi))return null;
  if(!/(?:^|\n)\s*(?:[0-9.]+\s*)?(?:introduction|methods|materials and methods|background|results|discussion|conclusions?|table\s+1|引言|研究方法|结果|讨论|结论)\s*(?:\n|:)/im.test(text)&&text.length<4500)return null;
  return doc;
}
if(!isMainThread&&workerData?.openArticle){
  decode(workerData).then(data=>parentPort.postMessage(data)).catch(()=>parentPort.postMessage(null));
}
function extract(file,item,signal,prepareVision){
  signal.throwIfAborted();
  return new Promise(resolve=>{
    const worker=new Worker(__filename,{workerData:{openArticle:true,bytes:file.buffer,html:file.html,title:item.title,doi:item.doi,prepareVision},
      env:{},resourceLimits:{maxOldGenerationSizeMb:prepareVision?72:88},stdout:true,stderr:true});
    const abort=()=>done(null);
    const timer=setTimeout(abort,prepareVision?11000:7000);
    let ended=false;
    function done(result){
      if(ended)return;
      ended=true;clearTimeout(timer);signal.removeEventListener('abort',abort);
      worker.terminate().catch(()=>{});resolve(result);
    }
    signal.addEventListener('abort',abort,{once:true});
    worker.once('message',done);worker.once('error',abort);worker.once('exit',abort);
  });
}

let active=0;
async function openArticle(item,ctx={}){
  const links=candidates(item,ctx);
  if(!links.length)return null;
  if(active>=3){item.errors.push('开放全文读取繁忙，可稍后再试。');return null;}
  active++;
  const deadline=AbortSignal.timeout(ctx.pdfOnly?39000:22000);
  const signal=ctx.signal?AbortSignal.any([ctx.signal,deadline]):deadline;
  try{
    let partial=null,reason='';
    for(const [i,link] of links.entries()){
      try{
        const timeout=ctx.pdfOnly&&links.length===1?36000:i<links.length-1?
          (link.startsWith('https://doi.org/')?5500:links.length>2?6500:11000):16000;
        const idle=new AbortController();
        const timer=setTimeout(()=>idle.abort(),16000);
        let file;
        try{
          file=await download(link,AbortSignal.any([signal,AbortSignal.timeout(timeout),idle.signal]),ctx.transport,()=>timer.refresh());
        }finally{clearTimeout(timer);}
        if(!file||ctx.pdfOnly&&file.html)continue;
        const doc=await extract(file,item,signal,ctx.prepareVision===true);
        if(!doc){reason=file.html?'网页未通过题名、正文结构或篇幅核对。':'PDF 未通过解析、题名或正文长度核对。';continue;}
        if(!partial||!doc.warnings.length)partial={doc,url:file.url,pre:preprint.test(link)||preprint.test(file.url),format:file.html?'HTML':'PDF',
          sha256:crypto.createHash('sha256').update(file.buffer).digest('hex')};
        if(!ctx.fullText||!doc.warnings.length)break;
      }catch(error){
        ctx.signal?.throwIfAborted();
        if(error.message==='size')reason='开放文件超过下载上限（HTML 250 万字节，PDF 8 MiB）。';
        if(error.name==='AbortError'||error.name==='TimeoutError')reason='读取开放全文超时。';
        if(deadline.aborted)break;
      }
    }
    if(partial){
      const {doc,url,format,sha256,pre}=partial;
      const early=/in[-_]?press|accepted[-_]?manuscript/i.test(url);
      const version='开放'+format+(pre?' · 预印本':early?' · 待刊稿':'')+(ctx.fullText&&doc.warnings.length?' · 文字不完整':'');
      item.version=version;
      item._links.unshift({label:version,url});
      if(pre)item.errors.push('读取的是公开预印本，页码、内容及结论须与正式发表版分开核对。');
      else if(early)item.errors.push('该稿为待刊版本，页码和数据请与正式发表版核对。');
      item.errors.push(...doc.warnings);
      const fileId=item.openalex||item.pmc||'article';
      return describe({...doc,file:fileId+'.'+format.toLowerCase(),sha256},format,version);
    }
    item.errors.push((reason||'开放链接未返回可核对的正文。')+'请上传可检索的 PDF。');
    return null;
  }finally{active--;}
}
module.exports={openArticle,candidates,tableDetails,articleText,htmlBody,describe};
