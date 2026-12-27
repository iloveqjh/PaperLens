'use strict';
const allowed=new Set(['www.ebi.ac.uk','api.openalex.org','api.crossref.org']);
async function readPublic(input, {signal, timeout=22500, max=16000000,transport=fetch,xml=false}={}) {
  const url=new URL(input);
  if(url.protocol!=='https:'||!allowed.has(url.host)||url.username||url.password)throw Error('数据源地址错误。');
  const timer=AbortSignal.timeout(timeout);
  const res=await transport(url,{headers:{Accept:xml?'application/xml':'application/json','User-Agent':'PaperLens/2.2 (educational literature review)'},redirect:'error',
    signal:signal?AbortSignal.any([signal,timer]):timer});
  if(!res.ok){
    await res.body?.cancel().catch(()=>{});
    const e=Error('公开索引暂不可用');e.status=res.status;throw e;
  }
  const data=[];let bytes=0;
  if(Number(res.headers.get('content-length'))>max){await res.body.cancel();throw Error('公开资料过大');}
  for await(const chunk of res.body){
    bytes+=chunk.length;if(bytes>max)throw Error('公开资料过大');data.push(chunk);
  }
  const text=Buffer.concat(data).toString('utf8');
  return xml?text:JSON.parse(text);
}
module.exports={readPublic};
