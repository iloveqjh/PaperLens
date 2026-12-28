'use strict';
// Only the public issue and paper pages of the journals already in our catalogue.
// Never download article PDFs, submit a search term or follow an arbitrary URL.
const fs=require('node:fs'),path=require('node:path');
const sample=require('../public/cnki-feed');
const {today}=require('./catalog');
const base='/portal/journal/portal/client/';
const journals=new Map(sample.map(p=>[new URL(p.url).hostname,p.journal]));
const clear=s=>String(s||'').replace(/<[^>]*>/g,' ').replace(/&#64;/g,'@').replace(/&amp;/g,'&').replace(/&nbsp;/g,' ').replace(/\s+/g,' ').trim();
function eligible(url){
  let u;try{u=new URL(url);}catch{return false;}
  return journals.has(u.hostname)&&u.origin==='https://'+u.hostname&&u.href==='https://'+u.hostname+u.pathname&&
    /^\/portal\/journal\/portal\/client\/paper\/[a-f0-9]{32}$/i.test(u.pathname);
}
function links(html,host){
  if(!journals.has(host))return [];
  const out=new Set();
  const text=html.slice(0,1300000).split(/name=["'](?:beiyinpaihang|xiazai|guokanliulan)["']/i)[0];
  for(const m of text.matchAll(/<a\b[^>]{0,600}?\bhref=["']([^"'<>]{1,210}\/paper\/[a-f0-9]{32})["']/gi)){
    try{
      const u=new URL(m[1],'https://'+host);
      if(u.hostname===host&&eligible(u))out.add(u.href);
      if(out.size>=12)break;
    }catch{}
  }
  return [...out];
}
function parse(html,url,until=today()){
  if(!eligible(url))return null;
  const host=new URL(url).hostname;
  const section=html.slice(0,1250000).split(/class="paper_wechat"/)[0];
  const fields=new Map();
  for(const m of section.matchAll(/<div\s+class="(paperDetail_[^"]{1,90})"[^>]*>([\s\S]{0,6500}?)<\/div>/gi)){
    const id=m[1].split(' ').at(-1);
    if(!fields.has(id))fields.set(id,m[2]);
  }
  const val=k=>clear(fields.get('paperDetail_'+k));
  const day=k=>val(k).match(/\b\d{4}-\d{2}-\d{2}\b/)?.[0]||'';
  const date=day('publicationTime')||day('publishTimeDate'),title=val('tt');
  const iso=new Date(date+'T00:00:00Z');
  if(!title||title.length>450||!date||date>until||!Number.isFinite(+iso)||iso.toISOString().slice(0,10)!==date)return null;
  const names=fn=>[...new Set([...section.matchAll(new RegExp('onclick="clickAuthor'+fn+"Action\\('([^'<>]{1,200})'\\)",'g'))].map(m=>clear(m[1])))].slice(0,40).join(' ');
  const authors=names('')||val('author');
  if(!authors||authors.length>1500)return null;
  const email=val('email').match(/[a-z0-9_.+-]+@[a-z0-9.-]+\.[a-z]{2,24}/ig)||[];
  const doi=(val('doi').match(/10\.\d{4,9}\/[a-z\d._;()/:+-]+/i)?.[0]||'').toLowerCase();
  return {journal:journals.get(host),url,date,title,authors,org:names('Unit').slice(0,520),doi,
    dateType:day('publicationTime')?'出版':'发布',contacts:email.slice(0,4).map(email=>({name:'论文公开邮箱',email}))};
}
async function request(url,transport,stop){
  const res=await transport(url,{signal:AbortSignal.any([stop,AbortSignal.timeout(8000)]),redirect:'error',
    headers:{Accept:'text/html','User-Agent':'PaperLens/2.6 (public journal metadata)'}});
  if(!res.ok||!/text\/html/i.test(res.headers.get('content-type')||'')){
    await res.body?.cancel().catch(()=>{});throw Error('刊站暂不可用');
  }
  const parts=[];let size=0;
  for await(const block of res.body){size+=block.length;if(size>1800000)throw Error('目录超限');parts.push(block);}
  return Buffer.concat(parts).toString('utf8');
}
function createFeed({dir,transport=fetch,clock=Date.now,enabled=false}={}){
  const disk=dir&&path.join(dir,'paper-desk','journals.json');
  let meta={checked:0,synced:0,cursor:0,current:0,items:[]},job,timer,controller,stopped=false;
  if(disk&&fs.existsSync(disk)){
    try{
      const old=JSON.parse(fs.readFileSync(disk,'utf8'));
      if(Array.isArray(old.items)&&old.items.every(p=>eligible(p.url)&&p.title))meta={...meta,...old};
    }catch{console.warn('CNKI public cache unavailable');}
  }
  function view(){
    const map=new Map(sample.map(p=>[p.url,p]));
    for(const row of meta.items)map.set(row.url,{...map.get(row.url),...row});
    const items=[...map.values()].filter(p=>p.date<=today()).sort((a,b)=>b.date.localeCompare(a.date));
    return {items,checked:meta.checked,synced:meta.synced,refreshing:!!job,current:meta.current,coverage:journals.size,today:today()};
  }
  async function cycle(ctrl){
    const hosts=[...journals.keys()];
    const found=[],cursor=meta.cursor;
    const seen=new Set([...sample,...meta.items].map(p=>p.url));
    let reached=0;
    for(let i=0;i<3&&!ctrl.signal.aborted;i++){
      const host=hosts[(cursor+i)%hosts.length];
      try{
        const home=await request('https://'+host+base+'index',transport,ctrl.signal);
        const urls=links(home,host);
        // Start with newly listed titles. Revisit the leading paper if the issue is already indexed.
        const order=urls.filter(u=>!seen.has(u)).concat(urls.filter(u=>seen.has(u)));
        for(const link of order.slice(0,2)){
          if(ctrl.signal.aborted)return;
          try{
            const row=parse(await request(link,transport,ctrl.signal),link);
            if(row){found.push(row);reached++;break;}
          }catch{}
        }
      }catch{}
    }
    if(ctrl.signal.aborted)return;
    const map=new Map(meta.items.map(p=>[p.url,p]));
    for(const p of found)map.set(p.url,p);
    const items=[...map.values()].sort((a,b)=>b.date.localeCompare(a.date)).slice(0,450);
    meta={cursor:(cursor+3)%hosts.length,checked:clock(),synced:reached?clock():meta.synced,current:reached,items};
    if(disk){
      await fs.promises.writeFile(disk+'.tmp',JSON.stringify(meta),{mode:0o600});
      await fs.promises.rename(disk+'.tmp',disk);
    }
  }
  function warm(){
    if(stopped||!enabled||job)return job;
    if(meta.checked&&clock()-meta.checked<5*60000){
      if(!timer){timer=setTimeout(()=>{timer=null;warm();},5*60000-(clock()-meta.checked)+150);timer.unref();}
      return;
    }
    clearTimeout(timer);controller=new AbortController();
    job=cycle(controller).catch(()=>{console.warn('CNKI public refresh failed');}).finally(()=>{
      job=null;
      if(!stopped){timer=setTimeout(warm,5*60000+1000);timer.unref();}
    });
    return job;
  }
  function stop(){stopped=true;clearTimeout(timer);timer=null;controller?.abort();}
  function resume(){stopped=false;}
  return {warm,view,stop,resume};
}
async function getEmail(url,transport,signal){
  if(!eligible(url))return [];
  const page=parse(await request(url,transport,signal),url);
  if(!page)throw Error('期刊题录暂不可用。');
  return page.contacts;
}
module.exports={links,parse,eligible,createFeed,getEmail};
