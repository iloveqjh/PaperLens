'use strict';
// A bounded cache of *public* papers. This module has no login, model, user
// input, uploaded files or access to requests made by individual readers.
const {validPages:pagesOf}=require('./vision');
const {hidePages}=require('./vision-pages');
const {payload}=require('./model');
const ENTRY_LIMIT=12,MAX_BYTES=12*1024*1024;
const MAX_ATTEMPTS=18,TTL=2*60*60*1000;
function createShelf({sample,load,canWork,clock=Date.now,delay=1800}){
  const directory=new Map(),ready=new Map(),misses=new Map();
  let next=0,timer=null,job=null,stopped=false,attempts=0,front=[];
  function remember(listing){
    for(const p of listing?.items||[]){
      if(!/^W\d{3,14}$/.test(p.ref)||p.ref!==p.openalex||!p.doi||!p.title)continue;
      const old=directory.get(p.ref);
      if(old&&(old.doi!==p.doi||old.title!==p.title||p.retracted&&!old.retracted||old.oa&&!p.oa)){
        ready.delete(p.ref);misses.delete(p.ref);
      }
      directory.set(p.ref,p);
    }
    if(listing&&!listing.sample)front=listing.items.filter(p=>directory.has(p.ref)).map(p=>p.ref);
    while(directory.size>160){
      const key=directory.keys().next().value;
      directory.delete(key);ready.delete(key);misses.delete(key);
    }
    return listing;
  }
  remember(sample);
  // Only immutable metadata seen by the server in a public listing can be used
  // as a fallback. Never accept a browser-supplied URL, title or abstract.
  function withDirectory(discovery){
    return {...discovery,async lookup(ids,signal){
      signal?.throwIfAborted();
      const known=ids.filter(id=>directory.has(id)).map(id=>structuredClone(directory.get(id)));
      const rest=ids.filter(id=>{
        const p=directory.get(id);
        return !p||!p.oa||!p.pdfUrl||misses.has(id);
      });
      if(!rest.length)return known;
      if(!known.length)return discovery.lookup(rest,signal);
      try{
        const rows=await discovery.lookup(rest,signal);
        signal?.throwIfAborted();
        for(const rec of rows){
          const existing=known.find(p=>p.openalex===rec.openalex);
          if(!existing)known.push(rec);
          else if(existing.doi===rec.doi){
            for(const field of ['pdfUrl','htmlUrl']){
              const key=field+'s';
              const links=rec.oa?[rec[field],...(rec[key]||[]),existing[field],...(existing[key]||[])]:[];
              existing[key]=[...new Set(links.filter(Boolean))].slice(0,16);
              existing[field]=existing[key][0]||'';
            }
            existing.oa=rec.oa;
            existing.pmc ||= rec.pmc;
            existing.retracted ||= rec.retracted;
          }
        }
        return known;
      }
      catch(e){signal?.throwIfAborted();return known;}
    }};
  }
  function expire(){
    const now=clock();
    for(const [id,row] of ready)if(row.until<=now)ready.delete(id);
    for(const [id,until] of misses)if(until<=now)misses.delete(id);
  }
  function decorate(listing){
    if(!listing?.items)return listing;
    expire();
    return {...listing,items:listing.items.map(p=>{
      const row=ready.get(p.ref);
      if(row&&p.oa&&p.doi===row.doi&&!p.retracted)return {...p,fullStatus:'ready',fullChars:row.chars,fullFormat:row.format};
      return {...p,fullStatus:misses.has(p.ref)?'missing':'unknown'};
    })};
  }
  function list(){
    expire();
    const items=[...ready.keys()].map(id=>directory.get(id)).filter(Boolean).sort((a,b)=>String(b.date||'').localeCompare(a.date||''));
    return decorate({items,count:items.length,ready:items.length,checking:!!(timer||job),more:false,
      label:'可直接分析',via:'openalex',page:1,scanned:attempts});
  }
  function get(id){
    expire();
    const row=ready.get(id);
    if(!row)return null;
    const {result,images}=JSON.parse(row.buffer);
    if(images.length)result._fullPaper.visionPages=images;
    hidePages(result);
    return result;
  }
  function add(card,result){
    const doc=result?._fullPaper,paper=result?.items?.[0];
    if(!doc||doc.reason||!doc.text?.trim()||result.items.length!==1||!paper?.oa||paper.doi!==card.doi||
      paper.openalex!==card.ref||!['PDF','HTML','XML'].includes(doc.format)||result.source!=='selection'||
      result.aiEnabled||paper.aiReview||!paper.coverage?.textChars)return false;
    payload({...result,fullText:true,allowExcerpts:true});
    const {_fullPaper,_reviewExcerpts,...publicResult}=result;
    if(Buffer.byteLength(JSON.stringify(publicResult))>900000)return false;
    const images=pagesOf(doc);
    const buffer=Buffer.from(JSON.stringify({result:{...publicResult,_fullPaper:{...doc,visionPages:undefined}},images}));
    let size=buffer.length;
    for(const row of ready.values())size+=row.buffer.length;
    if(size>MAX_BYTES)return false;
    ready.set(card.ref,{buffer,doi:card.doi,chars:Array.from(doc.text).length,format:doc.format,until:clock()+TTL});
    return true;
  }
  function pick(){
    const eligible=p=>p?.oa&&!p.retracted&&(p.pdfUrl||p.pmc)&&!ready.has(p.ref)&&!misses.has(p.ref);
    // Alternate the newest public feed with the dated snapshot; a new or slow
    // publisher should not block every other candidate.
    if(attempts%2){
      const live=front.map(id=>directory.get(id)).find(eligible);
      if(live)return live;
    }
    return [...directory.values()].find(eligible);
  }
  function schedule(ms=delay){
    if(stopped||job||timer||ready.size>=ENTRY_LIMIT||attempts>=MAX_ATTEMPTS||!pick())return;
    timer=setTimeout(()=>{timer=null;void step();},ms);timer.unref?.();
  }
  async function step(){
    if(stopped||job)return;
    if(!canWork()){schedule(4000);return;}
    const p=pick();
    if(!p)return;
    const ctrl=new AbortController();
    job=ctrl;attempts++;
    try{
      const signal=AbortSignal.any([ctrl.signal,AbortSignal.timeout(55000)]);
      const result=await load(p.ref,signal);
      signal.throwIfAborted();
      if(directory.get(p.ref)?.doi!==p.doi||directory.get(p.ref)?.title!==p.title||directory.get(p.ref)?.retracted||!directory.get(p.ref)?.oa)return;
      if(!add(p,result))misses.set(p.ref,clock()+TTL);
    }catch{
      if(!ctrl.signal.aborted)misses.set(p.ref,clock()+TTL);
    }finally{
      job=null;schedule();
    }
  }
  function warm(){
    if(stopped)return;
    expire();
    if(clock()>=next){next=clock()+TTL;attempts=0;}
    schedule();
  }
  function stop(){stopped=true;clearTimeout(timer);timer=null;job?.abort();}
  function resume(){stopped=false;}
  return {remember,withDirectory,decorate,list,get,warm,stop,resume};
}
module.exports={createShelf};
