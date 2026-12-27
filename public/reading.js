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
  return {safe,split,join};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=PaperReading;
