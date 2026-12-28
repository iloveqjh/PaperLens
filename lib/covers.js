'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {renderPage}=require('./cover-page');
const coverRoot=path.join(__dirname,'..','data','covers');
const hosts=new Set([
  'pmc-oa-opendata.s3.amazonaws.com',
  'www.f6publishing.com','www.wjgnet.com','f6publishing.blob.core.windows.net',
  'www.nature.com','link.springer.com','www.science.org','www.pnas.org','pmc.ncbi.nlm.nih.gov',
  'www.sciencedirect.com','www.sciopen.com','www.chinesechemsoc.org','arxiv.org',
  'journals.plos.org','www.mdpi.com','mdpi-res.com','www.frontiersin.org','public-pages-files-2025.frontiersin.org',
  'www.tandfonline.com','onlinelibrary.wiley.com','academic.oup.com','peerj.com','journals.sagepub.com',
  'www.aanda.org','pubs.acs.org','iopscience.iop.org','www.jstage.jst.go.jp','www.cell.com','linkinghub.elsevier.com',
  'www.biorxiv.org','www.medrxiv.org','journals.asm.org','www.ebi.ac.uk','europepmc.org','media.sciltp.com',
  'www.the-innovation.org','www.sciltp.com','www.fpub.org','www.sciengine.com','journal.hep.com.cn','www.aclweb.org','aclanthology.org'
]);
function allowed(input){
  try{
    const u=new URL(input);
    if(!hosts.has(u.hostname)||u.protocol!=='https:'||u.username||u.password||u.port||u.href.length>1400)return '';
    return u.href;
  }catch{return '';}
}
async function fetchPdf(input,transport=fetch){
  let href=allowed(input);
  const signal=AbortSignal.timeout(13000),max=12*1024*1024;
  for(let redirect=0;href&&redirect<3;redirect++){
    const r=await transport(href,{headers:{Accept:'application/pdf','User-Agent':'PaperLens/2.2 (open access first-page preview)'},signal,redirect:'manual'});
    if(r.status>=300&&r.status<400){
      await r.body?.cancel();
      const location=r.headers.get('location');href=location?allowed(new URL(location,href)):'';
      continue;
    }
    if(!r.ok||Number(r.headers.get('content-length'))>max||/text\/html/.test(r.headers.get('content-type')||'')){
      await r.body?.cancel();return null;
    }
    let n=0;const parts=[];
    for await(const chunk of r.body){
      n+=chunk.length;if(n>max)return null;parts.push(chunk);
      if(parts.length===1&&n>10&&!Buffer.from(chunk).subarray(0,1024).includes('%PDF-'))return null;
    }
    const bytes=Buffer.concat(parts);
    return bytes.subarray(0,1024).includes('%PDF-')?bytes:null;
  }
  return null;
}
const validId=s=>/^W\d{1,16}$/.test(s);
function createCovers({env=process.env,transport=fetch,decode=renderPage}={}){
  const staticIds=new Set((fs.existsSync(coverRoot)?fs.readdirSync(coverRoot):[]).filter(s=>/^W\d+\.png$/.test(s)).map(s=>s.slice(0,-4)));
  const records=new Map(),pending=new Map(),recent=new Map();
  let active=0,lastMinute=0,started=0;
  function attach(result){
    if(!result?.items)return result;
    const items=result.items.map(p=>{
      const id=p.openalex;
      if(!validId(id))return p;
      const bundled=staticIds.has(id);
      if(!bundled){
        if(env.PL_LIVE_COVERS==='0'||!p.oa||!allowed(p.pdfUrl))return p;
        if(records.size>=3200)records.delete(records.keys().next().value);
        records.set(id,{pdfUrl:p.pdfUrl,doi:p.doi,title:p.title});
      }
      return {...p,cover:'/api/cover/'+id+'.png',coverReady:bundled};
    });
    return {...result,items};
  }
  async function load(id){
    if(!validId(id))return null;
    if(staticIds.has(id))return fs.promises.readFile(path.join(coverRoot,id+'.png'));
    const row=records.get(id);
    if(!row)return null;
    const cached=recent.get(id);
    if(cached&&Date.now()<cached.until)return cached.data;
    if(pending.has(id))return pending.get(id);
    const minute=Math.floor(Date.now()/60000);
    if(lastMinute!==minute){lastMinute=minute;started=0;}
    if(active>=3||started>=36)return null;
    active++;started++;
    const task=(async()=>{
      let data;
      try{
        const pdf=await fetchPdf(row.pdfUrl,transport);
        if(pdf)data=await decode(pdf,row);
      }catch{data=null;}
      if(recent.size>=92)recent.delete(recent.keys().next().value);
      recent.set(id,{data,until:Date.now()+(data?3600000:300000)});
      return data;
    })().finally(()=>{active--;pending.delete(id);});
    pending.set(id,task);
    return task;
  }
  return {attach,load};
}
module.exports={createCovers,fetchPdf,allowed};
