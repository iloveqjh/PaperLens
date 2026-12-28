'use strict';

// Text checks require the operands, claim and relationship to be explicit.
// Never evaluate a formula or any embedded instruction from a manuscript.
const measure=String.raw`(?:例|位|名|人|份|个|件|只|次|项|台|张|片|株|支|组|袋|瓶|枚|箱|批|套|所|条|段|例次)`;
const initial=new RegExp(`(?:初始|起始|共计|招募|抽取|登记|筛选|接收|收集|收到|纳入|调查|共)(?:共计|共|了)? *(\\d{1,8}) *(${measure})`,'g');
const final=new RegExp(`(?:最终入组|剩余|余下|最终纳入|最终保留|最终分析|最终共|实际纳入|最终入选|实际入组|完成随访|保留|余)(?:分析|样本)?(?:共计|共|了|为)? *(\\d{1,8}) *(${measure})`);
const loss=/剔除|排除|退出|失访|脱落|淘汰|丢失|弃用|删除|未[能完]|不合格|未通过|缺失/;
const weighted=/加权|调整后|校正|标化|插补|配对|重复测量|聚类|抽样权重|bootstrap|weighted|adjusted|paired|imput|cluster|standardized|repeated.measures/i;
const groupBreak=/[甲乙丙丁ABCD]组|其他队列|其余组|包括子组|(?:亚组|分层|分批|分别纳入|补充纳入|新增|补录|重新入组|补招|增补|追加|替换|补入)/i;
const sameUnit=(a,b)=>a===b||(/^[名人位]$/.test(a)&&/^[名人位]$/.test(b));
const overlap=/重叠|重复|两者兼有|两项均|同时(?:存在|满足|符合|出现|涉及|命中|属于|被|有)|均满足两项|交集/;
const exclusive=/互斥|不重叠|不重复|无(?:交集|重叠|重复)|无一重复|互不重合/;
const loc=r=>'第 '+r.page+' 页 · 提取行 '+r.line;
const fmt=x=>String(Number(x.toPrecision(7)));
function flow(rows,api){
  const {record,mark}=api;
  for(let i=0;i<rows.length;i++){
    const r=rows[i];
    if(!/\d/.test(r.text)||r.text.length>1000)continue;
    for(const start of r.text.matchAll(initial)){
      const base=+start[1],unit=start[2];
      if(!base)continue;
      // Bound look-ahead. Do not skip over a second population or a table.
      const links=[r],offset=start.index+start[0].length;
      let bridge=r.text.slice(offset),end=final.exec(bridge);
      for(let j=i+1;!end&&j<rows.length&&j<=i+7&&bridge.length<360;j++){
        const next=rows[j];
        if(!next.text||next.page>r.page+1||next.text.length>500||/^(?:表|图|figure |table ) *\d/i.test(next.text))break;
        links.push(next);bridge+=' '+next.text;end=final.exec(bridge);
      }
      if(!end||end.index>360||!sameUnit(unit,end[2]))continue;
      const body=bridge.slice(0,end.index);
      if(!loss.test(body)||groupBreak.test(body)||weighted.test(body)||/另有|其他队列|再次筛选|重新招募|共纳入|另选|补充入组/.test(body))continue;
      const counts=[...body.matchAll(new RegExp(`(?<![.\\d])([0-9]{1,8}) *(${measure})`,'g'))];
      if(!counts.length||counts.length>5||counts.some(m=>!sameUnit(unit,m[2])))continue;
      const n=counts.map(m=>+m[1]);
      if(n.some(v=>v>base))continue;
      let adjustment=0;
      if(n.length>1){
        const last=counts.at(-1);
        const local=body.slice(Math.max(counts.at(-2).index+counts.at(-2)[0].length,last.index-13),last.index+last[0].length+17);
        if(n.length===3&&overlap.test(local)&&!exclusive.test(local)){
          adjustment=n.pop();if(adjustment>Math.min(...n))continue;
        }else if(!exclusive.test(body))continue;
      }
      const implied=base-n.reduce((s,v)=>s+v,0)+adjustment;
      if(implied<0)continue;
      const formula=`${base} − ${n.join(' − ')}${adjustment?' + '+adjustment:''} = ${implied}`;
      const last=links.at(-1);
      const to=links.length===1?offset+end.index+end[0].length:
        last.text.length-(bridge.length-end.index-end[0].length);
      for(const line of links)mark(line,line===r?start.index:0,line===last?to:line.text.length);
      record(last,{label:'样本流向',observed:end[1]+end[2],computed:formula,refs:links.slice(0,-1)},implied===+end[1]?null:{
        title:'按所列排除条件推算的样本数与后文不一致',
        location:loc(r)+(last!==r?' ↔ '+loc(last):''),
        detail:`按原文列出的计数，${formula}${unit}，文中为 ${end[1]}${end[2]}，相差 ${Math.abs(implied-end[1])}。`,
        review:'确认初始和最终口径、各项剔除的交集、补充入组及未列出的其他去向。'
      });
    }
  }
}
const operand=String.raw`(\d{1,8}(?:\.\d{1,5})?)`;
const expression=new RegExp(`(?<![\\d.+\\-*/=×÷])${operand} *([+×÷*/-]) *${operand} *= *${operand}(?!\\d|\\.\\d| *[%×+÷*/-]|[eE][+-]?\\d)`,'g');
const prosePct=new RegExp(`(?:共计|共纳入|共收集|合计|总计|样本量为|共|总数为) *(\\d{1,8}) *(${measure})[^0-9。;\\n]{0,10}?, *(?:其中|包括|有) *([\\p{Script=Han}]{0,9}) *(\\d{1,8}) *(${measure}) *[,(] *(?:占比?|为|比例为)? *(\\d{1,3}(?:\\.\\d{1,4})?) *%(?! *(?:CI|置信))`,'gu');
const proseOf=/\b(?:of|among) +(\d{1,8}) +(?:patients?|cases?|subjects?|people|participants?|observations?|samples?) *, *(\d{1,8}) *\( *(\d{1,3}(?:\.\d{1,4})?) *%\)/gi;
// A reported unweighted proportion and an explicit denominator imply an
// interval of possible integer counts. Never invent an observed numerator.
const possibleCount=/(?:\bn\b|样本量|样本数|总人数|总例数|分母) *(?:=|为|:) *(\d{1,8}) *(?:[,;)] *){1,2}((?:[\p{Script=Han}]{0,10}(?:率|占比|比例)|[a-z-]+ (?:rate|proportion))) *(?:=|:|为|is|was)? *(\d{1,3}(?:\.\d{1,4})?) *%(?! *[([] *\d+ *\/)/giu;
const denominator=/(?:\bn\b|样本量|样本数|总人数|总例数) *(?:=|为|:) *(\d{1,8})(?!\d|[.,] *\d)/gi;
function direct(r,{record,mark,checkRatio,halfUnit}){
  if(weighted.test(r.text))return;
  for(const m of r.text.matchAll(prosePct)){
    const [,total,u,label,n,v,pct]=m;
    if(!+total||!sameUnit(u,v))continue;
    checkRatio(r,+n,+total,pct,(label||'原文')+'占比');
    mark(r,m.index,m.index+m[0].length);
  }
  for(const m of r.text.matchAll(proseOf)){
    if(!+m[1])continue;
    checkRatio(r,+m[2],+m[1],m[3]);
    mark(r,m.index,m.index+m[0].length);
  }
  // Keep explicit percentage equations separate from ordinary arithmetic.
  for(const m of r.text.matchAll(/(?<![\d.,+*/÷-])(\d{1,8}) *[÷/] *(\d{1,8}) *[×*] *100 *%? *= *(\d{1,3}(?:\.\d{1,4})?) *%/g)){
    if(!+m[2])continue;
    checkRatio(r,+m[1],+m[2],m[3],'比例等式');
    mark(r,m.index,m.index+m[0].length);
  }
  for(const m of r.text.matchAll(expression)){
    const [,a,op,b,v]=m;
    if(/[+×÷*/-] *$|\d,$/.test(r.text.slice(Math.max(0,m.index-5),m.index)))continue;
    if((op==='/'||op==='÷')&&!+b)continue;
    const n=op==='+'?+a+ +b:op==='-'?a-b:op==='×'||op==='*'?a*b:a/b;
    if(!Number.isFinite(n)||Math.abs(n)>1e10)continue;
    mark(r,m.index,m.index+m[0].length);
    record(r,{label:'原文明示等式',observed:m[0],computed:fmt(n)},Math.abs(n-v)<=halfUnit(v)+1e-9?null:{
      title:'列出的算式与结果需核对',detail:`原文 ${m[0]}，按显示数字直接计算约为 ${fmt(n)}。`,
      review:'核对运算符、单位、计算括号和输入值原始精度。中间值如有舍入，应回到未舍入的原数。'
    });
  }
}
function summaries(r,{record,mark,halfUnit}){
  if(weighted.test(r.text)||r.text.length>600)return;
  const all=[...r.text.matchAll(denominator)];
  if(all.length!==1||!+all[0][1])return;
  const n=+all[0][1];
  for(const p of r.text.matchAll(possibleCount)){
    if(/增长率|百分比变化|变化率|累计|风险|风险率|速率|生存率|多重|每千|率比|潜在|拟合|估计|incidence|growth|change|hazard|survival/i.test(p[2]))continue;
    const value=p[3],half=halfUnit(value);
    const smallest=Math.max(0,Math.ceil(n*(+value-half)/100-1e-9));
    const largest=Math.min(n,Math.floor(n*(+value+half)/100+1e-9));
    const compatible=smallest<=largest;
    const computed=compatible?'可能的整数计数 '+smallest+' 至 '+largest:'按原显示精度舍入，不存在相容的整数计数';
    mark(r,p.index,p.index+p[0].length);
    record(r,{label:'计数可行性 · '+p[2],observed:'n='+n+'，'+value+'%',computed,
      detail:'只检查百分比能否由该分母上的整数计数得到，不代表核实了真实分子。'},compatible?null:{
      title:'样本量与所列百分比未找到相容整数',
      detail:`按相邻样本量 ${n} 和 ${p[2]} ${value}%，${computed}。`,
      review:'核对实际分母和比例定义，排除缺失、分层、不同分析集、模型估计、加权及截断。'
    });
  }
  const consume=m=>mark(r,m.index,m.index+m[0].length);
  const one=pattern=>{
    const hits=[...r.text.matchAll(pattern)];
    return hits.length===1?hits[0]:null;
  };
  const sd=one(/(?:\bSD\b|样本标准差|标准差) *(?:=|:|为|是)? *(\d{1,8}(?:\.\d{1,6})?)(?![\d.]|\s*%)/gi);
  const se=one(/(?:\bSEM?\b|标准误差?|均值标准误) *(?:=|:|为|是)? *(\d{1,8}(?:\.\d{1,6})?)(?![\d.]|\s*%)/gi);
  if(sd&&se&&n>1&&/独立|independent|sd *\/ *√/i.test(r.text)){
    const expected=sd[1]/Math.sqrt(n);
    const limit=halfUnit(se[1])+halfUnit(sd[1])/Math.sqrt(n);
    const computed=`${sd[1]} ÷ √${n} ≈ ${fmt(expected)}`;
    consume(all[0]);consume(sd);consume(se);
    record(r,{label:'SE 与 SD',observed:'SE = '+se[1],computed},Math.abs(expected-se[1])<=limit+1e-9?null:{
      title:'均值标准误与标准差、样本量不匹配',detail:`按独立等权观测，SE = ${computed}。文中为 ${se[1]}，差异大于显示精度所能解释的范围。`,
      review:'核对该处 SE 是否为简单均值标准误，确认单位、样本量、权重、相关性及模型估计方法。'
    });
  }
  const mean=one(/(?:\bmean\b|算术平均值|算术均值|均值|平均数|平均分) *(?:=|:|为|是)? *([+-]?\d{1,6}\.\d{1,6})(?!\d| *%)/gi);
  if(mean&&/(?:得分|评分|观测值|原始值|计数|每[人例项])[^。;]{0,10}整数|整数(?:得分|评分|观测|计数)|integer (?:scores?|observations?|counts?)/i.test(r.text)&&!/多题|题均|平均后/.test(r.text)){
    const sum=mean[1]*n,delta=halfUnit(mean[1])*n;
    if(!Number.isSafeInteger(Math.round(sum))||Math.abs(sum)>1e7)return;
    const lo=sum-delta,hi=sum+delta;
    const computed=`${n} × ${mean[1]} 的总和区间约为 [${Number(lo.toFixed(8))}, ${Number(hi.toFixed(8))}]`;
    consume(all[0]);consume(mean);
    record(r,{label:'整数均值可行性',observed:'均值 '+mean[1],computed},Math.ceil(lo-1e-8)<=Math.floor(hi+1e-8)?null:{
      title:'按整数观测重建均值时找不到可行总分',detail:computed+'，区间内没有整数。',
      review:'仅当每个独立个体提供一个等权整数时适用，需排除多题平均、加权、插补、截断与缺失值。'
    });
  }
}
function reportedCalculations(pages,api){
  const rows=pages.flat();
  flow(rows,api);
  for(const row of rows)if(/\d/.test(row.text)){
    direct(row,api);
    summaries(row,api);
  }
}
module.exports={reportedCalculations};
