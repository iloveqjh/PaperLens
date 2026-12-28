'use strict';
// Pair a repeated endpoint only when it is tied to the same explicitly named
// group or to the same aggregate. Different units and windows stay separate.
function repeats(pages){
  const facts=new Map(),pairs=[];
  const sample=/(?:共计|总计|合计|共纳入|总样本量|样本总量|最终纳入|入组总数|总人数|total sample size|total enrolled)\s*(?:为|为数|[=:：]|was|of|is)?\s*(\d{1,8})\s*(例|位|人|份|项|个|组|名|件|次|只|块|张|台|批|participants?|patients?|subjects?|samples?)/gi;
  const measured=/(?:^|[,;。；，\s])([a-z0-9一二三四五六七八九十甲乙丙丁]{1,6}\s*组|实验组|试验组|干预组|对照组|group\s+[a-z\d]{1,5})\s*(?:的)?([\p{Script=Han}]{1,12}(?:数|率|均值|均数|总量)|n|mean|count|rate)\s*(?:为|等于|[=：:]|was|is)\s*([+\-]?\d+(?:\.\d+)?)\s*(%|例|人|次|项|个|只|件|张|cm|mm|mg|kg|kPa|mL|ms|s|g|m)?/giu;
  function add(key,m,r,reported){
    if(facts.size>=2500&&!facts.has(key))return;
    const n=Number(reported);if(!Number.isFinite(n))return;
    const old=facts.get(key);
    const value={...r,n,s:m[0].trim(),p:reported.split('.')[1]?.length||0};
    if(!old){facts.set(key,value);return;}
    if(old.page===r.page||pairs.length>=150)return;
    const tolerance=(old.p||value.p)?(10**(-old.p)+10**(-value.p))/2:0;
    pairs.push({source:'原文',pages:[old.page,r.page],lines:[old.line,r.line],left:old.s,right:value.s,
      result:Math.abs(n-old.n)>tolerance+1e-9?'数值有差异，先核对时间点、分析集和分组定义。':'按显示精度未见数值差异，仍需核对口径。'});
  }
  pages.forEach((raw,i)=>raw.split(/\r?\n/).forEach((line,j)=>{
    const r={page:i+1,line:j+1},t=line.normalize('NFKC');
    for(const m of t.matchAll(sample))add('总量/'+m[2].toLowerCase(),m,r,m[1]);
    for(const m of t.matchAll(measured))add((m[1].replace(/\s/g,'')+'/'+m[2]).toLowerCase()+'/'+(m[4]||''),m,r,m[3]);
  }));
  return pairs;
}
// Model suggestions require both line numbers to resolve in this particular PDF.
// The UI distinguishes matched locations from independent verification.
function matchComparisons(rows,doc,safe){
  if(!Array.isArray(rows)||!doc?.text)return [];
  const lines=new Map();let p=1;
  for(const l of doc.text.split('\n')){
    const h=/^\[PDF 第 (\d+) 页\]/.exec(l);if(h)p=+h[1];
    const m=/^(\d+)\| (.+)/.exec(l);if(m)lines.set(p+':'+m[1],m[2]);
  }
  const out=[];
  for(const r of rows.slice(0,20)){
    if(!Array.isArray(r)||r.length!==5||!r.slice(0,4).every(Number.isSafeInteger)||r[0]===r[2]||typeof r[4]!=='string')continue;
    const l=lines.get(r[0]+':'+r[1]),t=lines.get(r[2]+':'+r[3]);
    if(l&&t&&r[4].trim())out.push({source:'模型定位',pages:[r[0],r[2]],lines:[r[1],r[3]],left:safe(l,90),right:safe(t,90),result:safe(r[4],190)});
  }
  return out;
}
function visionLedger(item){
  if(!item.verification||!item.vision?.observations?.length)return;
  const {reviewNumbers}=require('./number-review');
  const summary=item.verification.counts;
  const add=[];
  for(const row of item.vision.observations){
    const sample=reviewNumbers([row.observation]);
    for(const l of sample.ledger||[]){
      const entry={page:row.page,line:0,region:row.region,label:l.label,observed:l.observed,computed:l.computed,status:l.status,
        detail:'按读图转录复算，须回看原图。'+l.detail};
      if(add.length<400)add.push(entry);else summary.omitted++;
    }
    summary.evaluated+=sample.evaluated||0;summary.unknown+=sample.unchecked||0;
    summary.conflicts+=sample.conflicts||0;summary.total+=sample.total||0;
    summary.omitted+=sample.omitted||0;
  }
  item.verification.ledger.push(...add);
  if(item.audit)item.audit.numeric=summary.evaluated;
  if(item.coverage)item.coverage.numericChecks=summary.evaluated;
  item.vision.calculations=add.filter(l=>l.status!=='unknown').slice(0,150).map(l=>[l.page,l.region,l.status,l.observed,l.computed]);
}
module.exports={repeats,matchComparisons,visionLedger};
