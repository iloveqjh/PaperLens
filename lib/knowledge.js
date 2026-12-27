'use strict';
// Search only fixed method terms. Never send files, names, free text or a user URL to search.
const ENDPOINT='https://api.qnaigc.com/v1/search/web';
const sites=['publicationethics.org','ori.hhs.gov','nih.gov','nature.com','science.org',
  'icmje.org','equator-network.org','cochrane.org','bmj.com','nsfc.gov.cn','most.gov.cn','cas.cn','who.int'];
const topics=[
  [/图像|图片|印迹|条带|显微|western blot|imaging|拼接|镜像/i,'科研图像 重复使用 共同对照 image integrity guidelines'],
  [/样本|失访|随机|分组|盲法|分母|流程/i,'随机试验 受试者流程 分析集 CONSORT participant flow'],
  [/比例|合计|百分|统计|舍入|显著|p值|区间|均值|数值|恒差|数据表/i,'统计报告 样本量 置信区间 舍入 SAMPL statistical reporting'],
  [/文字|重合|引用|抄袭|重复发表|一稿多投/i,'论文 重复发表 文字复用 COPE text recycling guidelines'],
  [/勘误|更正|撤稿|撤回/i,'期刊更正及撤稿规范 COPE retraction correction guidelines'],
  [/伦理|知情|审批|试验注册/i,'研究伦理 知情同意 试验注册 ICMJE research participants']
];
function topic(view){
  for(const term of [view.reviewFocus,(view.findings||[]).map(f=>f.kind).join(' ')]){
    const topic=topics.find(([pattern])=>pattern.test(term||''));
    if(topic)return topic[1];
  }
  return '科研诚信 数据报告规范 research reporting guidelines EQUATOR';
}
function reference(row,key){
  if(typeof row?.url!=='string'||row.url.length>550||typeof row.title!=='string'||typeof row.content!=='string')return;
  let url;
  try{url=new URL(row.url);}catch{return;}
  if(url.protocol!=='https:'||url.username||url.password||url.port||
     !sites.some(d=>url.hostname===d||url.hostname.endsWith('.'+d)))return;
  url.hash='';url.search='';
  const tidy=(s,n)=>s.replace(/<[^>]{0,300}>/g,' ').replace(/\s+/g,' ').trim().slice(0,n);
  const title=tidy(row.title,100),snippet=tidy(row.content,260);
  if(!title||!snippet||[url.href,title,snippet].some(v=>v.includes(key)||/sk-[a-z0-9._-]{10,}/i.test(v)))return;
  return {url:url.href,title,host:url.hostname,snippet};
}
async function lookup({transport,key,view,signal,readLimited}){
  const query=topic(view);
  const fallback=message=>({query,sources:[],message});
  try{
    const timeout=AbortSignal.timeout(9500);
    const response=await transport(ENDPOINT,{method:'POST',redirect:'error',headers:{'Content-Type':'application/json',Authorization:'Bearer '+key},
      body:JSON.stringify({query,max_results:6,search_type:'web',site_filter:sites}),signal:signal?AbortSignal.any([timeout,signal]):timeout});
    if(!response.ok){
      await response.body?.cancel().catch(()=>{});
      return fallback([401,402,403].includes(response.status)?'当前 Key 没有搜索权限或搜索余额不足，本次未使用联网资料。':'搜索暂不可用，本次未使用联网资料。');
    }
    const raw=await readLimited(response,140000);
    if(raw.includes(key))throw Error();
    const json=JSON.parse(raw);
    if(json.success!==true||!Array.isArray(json.data?.results))throw Error();
    const sources=[];
    for(const row of json.data.results.slice(0,6)){
      const ref=reference(row,key);
      if(!ref||sources.some(s=>s.url===ref.url))continue;
      sources.push({id:'S'+(sources.length+1),...ref});
      if(sources.length===3)break;
    }
    return {query,sources,message:sources.length?'检索摘要只用于核对方法。请打开原文确认适用条件。':'未找到符合条件的来源，本次未使用联网资料。'};
  }catch{
    signal?.throwIfAborted();
    return fallback('搜索超时或结果不可用，本次未使用联网资料。');
  }
}
module.exports={lookup,ENDPOINT,topic};
