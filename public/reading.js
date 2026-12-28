'use strict';
// Same checks on the server and on the reader's device.
const PaperReading=(()=>{
  const digits=s=>(s.normalize('NFKC').replaceAll('−','-').match(/[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?(?:\s*%)?/g)||[]).map(n=>n.replace(/\s/g,'')).sort().join('/');
  const safe=(src,t)=>typeof t==='string'&&/[\u4e00-\u9fff]/.test(t)&&digits(src)===digits(t)&&t.length<=Math.max(120,src.length*2);
  const labels={BACKGROUND:'背景',AIM:'目的',OBJECTIVE:'目的',OBJECTIVES:'目的',METHODS:'方法','MATERIALS AND METHODS':'材料与方法',RESULTS:'结果',CONCLUSION:'结论',CONCLUSIONS:'结论',DISCUSSION:'讨论',INTRODUCTION:'引言',PURPOSE:'目的'};
  const headings=new RegExp('^('+Object.keys(labels).sort((a,b)=>b.length-a.length).join('|')+')(?:\\s*[:：]\\s*|\\s+)');
  function split(source){
    const lines=typeof Intl.Segmenter==='function'
      ? [...new Intl.Segmenter('en',{granularity:'sentence'}).segment(source)].map(s=>s.segment)
      : source.split(/(?<=[.?!])\s+/);
    return lines.map(s=>s.trim()).filter(Boolean).map(source=>{
      const m=headings.exec(source);
      return m?{source,text:source.slice(m[0].length),label:labels[m[1]]}:{source,text:source,label:''};
    });
  }
  function join(units,outputs){
    return units.map(({source,text,label},i)=>{
      const result=safe(text,outputs[i])?outputs[i].trim():text;
      if(!label)return result;
      return result===text?'\n'+source:'\n'+label+'　'+result;
    }).join(' ').trim().replace(/ +\n/g,'\n');
  }
  // The browser and PPT use the same, successfully read page list. Never infer
  // image coverage from a preview or from a page named by the text model.
  function imagePages(list,total=Infinity){
    if(!Array.isArray(list))return [];
    return [...new Set(list.slice(0,48).filter(n=>Number.isSafeInteger(n)&&n>0&&n<=total))];
  }
  function visionSummary(v){
    if(!v||!['ok','failed','off','unavailable'].includes(v.status))return null;
    const clean=(s,n=600)=>typeof s==='string'?s.slice(0,n).replace(/\s+/g,' ').trim():'';
    const records=Array.isArray(v.observations)?v.observations.slice(0,256).filter(x=>clean(x?.region,96)&&clean(x.observation)):[];
    const pages=v.status==='ok'?imagePages(v.pages).filter(page=>records.some(x=>x.page===page)):[];
    const unique=new Map();
    for(const row of records)if(pages.includes(row.page)){
      const key=JSON.stringify([row.page,clean(row.region,96),clean(row.observation)]);
      if(!unique.has(key))unique.set(key,row);
    }
    const rows=[...unique.values()].map(row=>{
      const page=row.page;
      return {location:'第 '+page+' 页 · '+clean(row.region,96),
        observation:clean(row.observation),uncertainty:clean(row.uncertainty)};
    });
    const labels={off:'未启用图像助手',failed:'图像助手未完成',unavailable:'未取得可分析的图页',ok:'没有可用图像记录'};
    const title=pages.length>7?'图像助手已读 '+pages.length+' 页，观察待核实':pages.length?'图像助手已读第 '+pages.join('、')+' 页，观察待核实':labels[v.status];
    const message=v.status==='ok'&&!pages.length?'未找到与页码对应的图像观察。':clean(v.message)||(!pages.length?'未提供图像观察。':'');
    const note=pages.length?'图像观察需要对照原图和图注核实。':'';
    const model=clean(v.model,80);
    const lines=[[title,model].filter(Boolean).join(' · '),message,
      ...rows.map(r=>[r.location,r.observation,r.uncertainty].filter(Boolean).join('　')),note].filter(Boolean);
    return {title,model,rows,note,message,lines};
  }
  return {safe,split,join,imagePages,visionSummary};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=PaperReading;
