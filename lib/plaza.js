'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {openRecord}=require('./discover');
const {today}=require('./catalog');

// The landing page shows a dated, public sample until the live feed arrives.
// A search result, a user's query or a private document must never enter this cache.
function readSample(file=path.join(__dirname,'..','data','plaza.json')){
  if(!fs.existsSync(file))return null;
  const source=JSON.parse(fs.readFileSync(file,'utf8'));
  const items=source.results.map(r=>openRecord(r)).filter(p=>p?.campusId&&p.doi&&p.date&&p.date<=today()&&p.title!=='题名缺失')
    .sort((a,b)=>b.date.localeCompare(a.date));
  if(!items.length)return null;
  return {items,via:'openalex',label:'OpenAlex',sample:true,captured:source.captured,
      page:1,more:false,scanned:items.length,count:items.length};
}
function createPlaza(discovery,{clock=Date.now,sample=readSample(),stopSignal=()=>null}={}){
  const pages=new Map(),pending=new Map();
  const publicOnly=o=>o.browse===true&&!(o.query||o.organization||o.schoolId||o.department||o.author||o.journal||o.country||o.from||o.to)
    && (!o.via||['auto','openalex'].includes(o.via)) && (!o.cursor||o.cursor==='*');
  function publicArgs(o){
    return {browse:true,via:'openalex',campusGroup:o.campusGroup??'',field:o.field??'',kind:o.kind??'',sort:o.sort||'new',oa:o.oa===true,page:o.page??1};
  }
  function key(o){return today()+' '+JSON.stringify(publicArgs(o));}
  function peek(){
    const recent=pages.get(key({}));
    return recent&&clock()-recent.stamp<300000?recent.data:sample;
  }
  async function search(input,signal){
    if(!publicOnly(input))return discovery.search(input,signal);
    const id=key(input),cached=pages.get(id);
    if(cached&&clock()-cached.stamp<300000)return cached.data;
    if(!pending.has(id)){
      // Requests from different readers share the fetch, not a cancellation signal.
      const stop=stopSignal(),timeout=AbortSignal.timeout(23000);
      const group=stop?AbortSignal.any([stop,timeout]):timeout;
      const loading=Promise.resolve().then(()=>discovery.search(publicArgs(input),group)).then(data=>{
        group.throwIfAborted();
        if(pages.size>=72)pages.delete(pages.keys().next().value);
        const stamp=clock(),recent={...data,captured:new Date(stamp).toISOString()};
        pages.set(id,{data:recent,stamp});return recent;
      }).finally(()=>pending.delete(id));
      pending.set(id,loading);
    }
    try{
      const result=await pending.get(id);
      signal?.throwIfAborted();
      return result;
    }catch(err){
      signal?.throwIfAborted();
      if(cached&&clock()-cached.stamp<3600000)return {...cached.data,notice:'实时索引暂时不可用，正在显示上一份缓存。'};
      throw err;
    }
  }
  return {peek,search};
}
module.exports={createPlaza,readSample};
