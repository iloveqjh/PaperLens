'use strict';
const crypto=require('node:crypto');
const {openArticle}=require('./open-article');
const BASE='https://pmc-oa-opendata.s3.amazonaws.com/';
const valid=id=>typeof id==='string'&&/^PMC[1-9]\d{0,11}$/.test(id);

// Every URL is constructed here, including the versioned file names. The
// manifest provides an identity check, never an arbitrary download target.
async function read(url,ctx,max,checksum){
  const timeout=AbortSignal.timeout(9000);
  const signal=ctx.signal?AbortSignal.any([ctx.signal,timeout]):timeout;
  const res=await (ctx.transport||fetch)(url,{signal,redirect:'error'});
  if(res.status!==200||res.redirected||Number(res.headers.get('content-length'))>max){
    await res.body?.cancel();throw Error('PMC 档案不可用');
  }
  const parts=[];let size=0;
  for await(const chunk of res.body){
    size+=chunk.length;if(size>max)throw Error('PMC 档案超出限制');
    parts.push(chunk);
  }
  const bytes=Buffer.concat(parts);
  if(checksum&&crypto.createHash('md5').update(bytes).digest('hex')!==checksum)throw Error('PMC 文件校验不符');
  return bytes.toString('utf8');
}

async function archiveRecord(pmc,ctx={}){
  if(!valid(pmc))return null;
  try{
    const data=await read(BASE+'?list-type=2&prefix='+pmc+'.&delimiter=%2F',ctx,200000);
    if(!data.includes('<IsTruncated>false</IsTruncated>'))return null;
    const versions=[...data.matchAll(/<Prefix>(PMC\d+)\.([1-9]\d{0,6})\/<\/Prefix>/g)]
      .filter(m=>m[1]===pmc).map(m=>Number(m[2]));
    if(!versions.length)return null;
    const version=Math.max(...versions),id=pmc+'.'+version,path=id+'/'+id;
    const m=JSON.parse(await read(BASE+path+'.json',ctx,500000));
    if(m.pmcid!==pmc||m.version!==version||m.is_pmc_openaccess!==true||typeof m.title!=='string'||!m.title.trim())return null;
    function file(ext){
      const prefix='s3://pmc-oa-opendata/'+path+'.'+ext, value=m[ext+'_url'];
      if(typeof value!=='string'||!value.startsWith(prefix))return null;
      const checksum=/^\?md5=([0-9a-f]{32})$/.exec(value.slice(prefix.length))?.[1];
      return value===prefix||checksum?{url:BASE+path+'.'+ext,checksum}:null;
    }
    const pdf=file('pdf'),xml=file('xml');
    if(!pdf&&!xml)return null;
    return {pmcid:pmc,title:m.title,pmid:/^\d{1,12}$/.test(m.pmid)?String(m.pmid):'',
      doi:typeof m.doi==='string'&&/^10\.\d{4,9}\/[-._a-z0-9:;()+/]{1,210}$/i.test(m.doi)?m.doi:'',
      isOpenAccess:'Y',archive:{id,pdf,xml,manuscript:m.is_manuscript===true,retracted:m.is_retracted===true}};
  }catch{ctx.signal?.throwIfAborted();return null;}
}

async function archiveFiles(item,ctx){
  const {pdf,xml,id}=item._archive;
  const transport=ctx.transport||fetch;
  const fixed=async(url,options)=>{
    if(url!==pdf.url)throw Error('档案地址不符');
    const res=await transport(url,{...options,redirect:'error'});
    if(res.status!==200||res.redirected){await res.body?.cancel();throw Error('档案下载未完成');}
    if(!pdf.checksum)return res;
    // Check the manifest digest while openArticle applies the PDF byte cap.
    async function* checked(){
      const hash=crypto.createHash('md5');
      for await(const chunk of res.body){hash.update(chunk);yield chunk;}
      if(hash.digest('hex')!==pdf.checksum)throw Error('档案文件校验不符');
    }
    const body=checked();body.cancel=()=>res.body.cancel();
    return {status:res.status,headers:res.headers,body};
  };
  const other={...item,pdfUrl:pdf?.url,pdfUrls:[],htmlUrl:'',htmlUrls:[],errors:[],_links:[]};
  const [doc,markup]=await Promise.all([
    pdf?openArticle(other,{...ctx,pdfOnly:true,transport:fixed}):null,
    xml?read(xml.url,ctx,7000000,xml.checksum).catch(()=>null):null,
  ]);
  ctx.signal?.throwIfAborted();
  const front=markup?.split('</front>',1)[0]||'';
  const version=/<article-id\b[^>]*pub-id-type=["']pmcid-ver["'][^>]*>([^<]+)<\/article-id>/.exec(front)?.[1];
  const pmc=/<article-id\b[^>]*pub-id-type=["']pmcid["'][^>]*>([^<]+)<\/article-id>/.exec(front)?.[1];
  return {doc,xml:version===id&&pmc===item.pmc?markup:null};
}
module.exports={archiveRecord,archiveFiles};
