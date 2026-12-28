'use strict';
const {rebuildCounts}=require('./structured-tables');

// Keep each table independent. Identical headers alone cannot link two
// different tables. Require an explicit continuation, or the same table ID.
const adjusted=/加权|校正|标化|调整后|标准化|累积发生|非互斥|多选|人年|weighted|standardiz|adjusted|kaplan.meier|multiple responses/i;
const groupName=/^[\p{L}_-]{1,22}$/u;
const totalName=/^(?:总(?:计|数|量|[\p{Script=Han}]{1,8}[数量])|[\p{Script=Han}]{1,8}总[数量]|样本量|样本数|人数|例数|合计|分母|n|total|subjects|patients|size|denominator|total_[a-z]+)$/iu;
const sumName=/^(?:合计|总计|全部|总体|汇总|总和|total|overall|all)$/i;
const caption=/^(?:续?表|table) *([sS]?\d{1,4}[a-zA-Z]?)(?=[ .(、:：]|$)/i;
const continuation=/^续表(?: *\d+)?|^(?:表|table) *[sS]?\d+[a-zA-Z]? *(?:\(?续\)?|\(?continued\)?)/i;
const num=/^\d{1,8}$/;
const rate=/^(\d{1,3}(?:\.\d{1,4})?)%$/;
const sum=arr=>arr.reduce((s,v)=>s+v,0);
const shortList=arr=>arr.length<=7?arr.join(' + '):arr.slice(0,4).join(' + ')+' … 共 '+arr.length+' 项';
const location=r=>'第 '+r.page+' 页 · 提取行 '+r.line;
const cells=s=>s.replace(/[|｜]/g,' ').trim().replace(/ +%/g,'%').split(/ +/);
const name=s=>s.toLowerCase().replace(/\((?:[例人个只张件次份名台册笔辆班单户条项车学位宗批包箱所门本]{1,4}|n|%)\)$/,'');
const stem=s=>s.replace(/(?:例数|人数|个数|件数|数量|次数|总数|组数|数|counts?|cases?)$/i,'')
  .replace(/[_-]$/,'').replace(/([a-z]{3,})s$/i,'$1');
function englishFields(s){
  // "Total Defects Other Defect rate" has a separate Total column.
  // Bind a plural noun to Total only before an explicitly named count.
  return s.replace(/\bSample +size\b/gi,'size')
    .replace(/\bTotal +([a-z]{2,}s)\b(?= +[a-z_-]+ +counts?\b)/gi,'total_$1')
    .replace(/\b([a-z][a-z_-]{0,24}) +(counts?|rate|pct|percentage|percent|proportion)\b/gi,
      (all,label,kind)=>/^(?:size|n|total|count|denominator|sample|group|rate|pct|percentage|percent|proportion|subjects|patients)$/i.test(label)||
        (/s$/i.test(label)&&!/^counts?$/i.test(kind))?all:label+'_'+kind);
}
function header(row){
  let raw=row.text;
  if(raw.length>240)return;
  raw=raw.replace(/^[ |｜]+|[ |｜]+$/g,'').replace(/ *\( *n *= *(\d{1,8}) *\)/gi,'(n=$1)').replace(/ *\/ *%/g,'(%)');
  if(!groupName.test(raw.split(/[ |｜]/)[0])){
    if(!/^[^ ]+\(n=\d+\) /i.test(raw))return;
    raw='分组 '+raw;
  }
  const fields=cells(englishFields(raw.replace(/ +\((?:[例人只张件次份n%]|个)\)/gi,s=>s.trim())));
  if(fields.length<3||fields.length>18)return;
  const names=fields.slice(1).map(name),total=names.findIndex(s=>totalName.test(s));
  const embedded=fields.slice(1).map(s=>s.match(/\(n *=? *(\d{1,8})\)$/i)?.[1]);
  if(total<0&&!embedded.every(n=>+n>0))return;
  if(names.filter(s=>totalName.test(s)).length>1)return;
  const rates=[],counts=[],unsupported=[];
  names.forEach((n,index)=>{
    if(index===total)return;
    if(/(?:率|占比|比例|百分比|百分数|构成比|rate|percentage|percent|proportion|pct|%)$/i.test(n)||fields[index+1].includes('%'))rates.push(index);
    else if(!/^(?:mean|se|sem|sd|p|ci|平均值?|均值|标准差|标准误|[ptf]值)$/i.test(n))counts.push(index);
    else unsupported.push(index);
  });
  const pairs=[];
  const alternating=rates.length>=2&&rates.length===counts.length&&rates.every((i,k)=>i===counts[k]+1);
  for(const i of rates){
    const key=stem(names[i].replace(/(?:比率|率|占比|比例|百分比|百分数|构成比|rate|percentage|percent|proportion|pct|%)$/i,''));
    const choices=counts.filter(j=>key&&stem(names[j])===key);
    if(choices.length===1)pairs.push({value:choices[0],pct:i,indicator:names[choices[0]]});
    else if(!key&&alternating)pairs.push({value:i-1,pct:i,indicator:names[i-1]});
    else if(counts.length===1&&(!key||/^(?:发生数|事件数|发生次数|发生例数|例数|人数|事件人数|分子|events?|count)$/i.test(names[counts[0]])&&/^(?:发生|事件|event)$/i.test(key)))pairs.push({value:counts[0],pct:i,indicator:names[counts[0]]});
  }
  return {fields,names,total,counts,rates,pairs,embedded,unsupported,row,key:names.join('|')};
}
function dataRow(r,h){
  if(!r.text||r.text.length>380||adjusted.test(r.text))return;
  const parts=cells(r.text.replace(/(\d)\s+\((\d+(?:\.\d+)?%)\)/g,'$1($2)'));
  if(parts.length<h.names.length+1)return;
  const values=parts.splice(-h.names.length),label=parts.join(' ');
  if(!label||label.length>48||/[，,。；;:!?]|待核数值|(?:^| )\d+[.%]/.test(label))return;
  // Excess numeric cells must not silently become part of a group name:
  // doing so can shift every remaining observation by one column.
  if(parts.length>1&&parts.some(v=>/^[+-]?\d+(?:\.\d+)?%?$/.test(v)))return;
  if(!values.every(s=>/^(?:[+-]?\d{1,8}(?:\.\d{1,6})?%?|\d{1,8}\(\d{1,3}(?:\.\d{1,4})?%\))$/.test(s)))return;
  if(h.total>=0&&!num.test(values[h.total]))return;
  return {r,label,values,grand:sumName.test(label),h};
}
function heading(r){
  if(!r)return '';
  return (r.text.match(caption)?.[1]||'').toLowerCase();
}
function tables(rows){
  const out=[];
  let active=null,recent=null;
  for(const page of rows){
    for(let n=0;n<page.length;n++){
      const row=page[n];
      if(!row.text)continue;
      const id=heading(row);
      if(id||continuation.test(row.text)){
        const old=active;
        active=null;recent={id,row};
        if(old&&continuation.test(row.text)&&(!id||old.id===id)&&old.last.page+1>=row.page){
          active=old;
          active.continued=row.page;
          active.adjusted||=adjusted.test(row.text);
        }
        continue;
      }
      const h=header(row);
      if(h){
        const prev=page[n-1];
        const title=recent&&recent.row.page===row.page&&row.line-recent.row.line<=2?recent:null;
        const prior=out.at(-1);
        const resume=prior&&prior.h.key===h.key&&prior.last.page+1===row.page&&
          ((title?.id&&title.id===prior.id)||(!title?.id&&title&&continuation.test(title.row.text)));
        if(!resume){
          active={h,id:title?.id||'',rows:[],last:row,adjusted:false,disjoint:/互斥且完备|互斥且完整|互斥且覆盖|mutually exclusive and exhaustive/i.test(prev?.text||'')};
          out.push(active);
        }else active=prior;
        active.adjusted||=adjusted.test(prev?.text||'')||adjusted.test(row.text);
        active.h=h;active.last=row;recent=null;
        continue;
      }
      if(!active)continue;
      if(active.last.page!==row.page&&active.continued!==row.page){
        active=null;
        continue;
      }
      const data=dataRow(row,active.h);
      if(data){
        active.rows.push(data);
        active.last=row;
      }else{
        active.adjusted||=adjusted.test(row.text);
        active=null;
      }
    }
  }
  return out.filter(t=>t.rows.length);
}
function summary(rows){
  const first=(rows[0]||[]).map(r=>r.text).join('\n').slice(0,6000);
  const match=/摘\s*要[ :：]?/.exec(first);
  if(!match)return null;
  const body=first.slice(match.index+match[0].length).split(/关键词|材料与方法|引言|研究方法|研究背景|^表 *\d/m)[0];
  if(adjusted.test(body))return null;
  const totals=[...body.replace(/\s+/g,'').matchAll(/(?:共纳入|共计|合计|共收集|总计)(\d{1,8})(?:张|件|例|人|只|个|份|次|项|片)[^。；]{0,18}?,其中(\d{1,8})(?:张|件|例|人|只|个|份|次|项|片)([\p{Script=Han}]{1,16})(?=[,。；;])/gu)];
  if(totals.length!==1)return null;
  const [,total,value,phrase]=totals[0];
  const start=first.slice(0,match.index).split('\n').length-1;
  const firstRow=rows[0].slice(start).find(r=>r.text.replace(/\s/g,'').includes('其中'+value));
  return {total:+total,value:+value,phrase,row:firstRow||rows[0][start]};
}
function groupedCounts(pages,{record,mark,checkRatio}){
  const items=tables(rebuildCounts(pages,header)),abs=summary(pages);
  const candidates=[];
  for(const table of items){
    const {names,total,counts,rates,pairs,unsupported}=table.h;
    const rows=table.rows.filter(x=>!x.grand),totals=table.rows.filter(x=>x.grand);
    const distinct=new Set(rows.map(x=>x.label)).size===rows.length;
    if(table.adjusted){
      for(const {r} of table.rows)for(const original of r.orig||[r])original.reason='表格可能使用加权、校正、重复响应或其他分母，无法按普通计数复算。';
      continue;
    }
    // Multiple measured outcomes can co-occur. Separate count/percentage
    // pairs are not evidence that the counts form an exhaustive partition.
    const parallel=!table.disjoint&&rates.length>=2&&new Set(pairs.map(p=>p.value)).size>=2;
    let partitions=total>=0&&counts.length>=2&&!unsupported.length&&!parallel;
    for(const {r,label,values,h} of table.rows){
      if(h.embedded.every(v=>+v))mark(h.row,0,h.row.text.length);
      const denom=+values[total];
      const validCounts=counts.every(k=>num.test(values[k]));
      const looksPartition=!parallel&&counts.length>=2&&validCounts&&!unsupported.length;
      const sameSum=looksPartition&&sum(counts.map(k=>+values[k]))===denom;
      partitions&&=sameSum;
      const used=new Set();
      if(looksPartition&&!sameSum&&(counts.length===2||table.disjoint)&&total>=0){
        const diff=sum(counts.map(k=>+values[k]))-denom;
        const disjoint=table.disjoint;
        const info={label:label+' · 分组和',observed:String(denom),computed:shortList(counts.map(k=>values[k]))+' = '+(denom+diff),
          refs:[h.row],detail:'分项合计与总数相差 '+Math.abs(diff)+(disjoint?'，与原表互斥且完备的说明不一致。':'。未确证是否互斥、完备，需核对原表。'),status:disjoint?'conflict':'unknown'};
        record(r,info,disjoint?{title:'互斥分组与总数不一致',detail:info.detail,review:'核对缺失类别及重叠集合。'}:null);
        // Never use a questionable row total as a verified denominator.
        r.reason='分项与总数不相等。类别可能重叠或不完整，暂不按总数换算。';
        continue;
      }
      if(sameSum&&counts.length>=2&&total>=0){
        record(r,{label:label+' · 行内合计',observed:String(denom),computed:shortList(counts.map(k=>values[k]))+' = '+denom,
          refs:[h.row],detail:'仅核算分项之和，不据此认定各类互斥。'});
        counts.forEach(k=>used.add(k));used.add(total);
      }
      for(const {value,pct,indicator} of pairs){
        const raw=values[pct];
        const hasUnit=raw.endsWith('%')||h.fields[pct+1].includes('%')||
          /百分比|百分数|percent|pct/i.test(h.fields[pct+1]);
        const v=(raw.endsWith('%')?raw:raw+'%').match(rate)?.[1];
        if(!denom||!num.test(values[value])||!v)continue;
        const where=r.origins?.[pct]||r;
        const refs=[...new Set([h.row.orig?.[0]||h.row,r.origins?.[total],r.origins?.[value],h.row.orig?.at(-1),...(h.row.orig||[]),...(r.orig||[])])].filter(x=>x&&x!==where);
        if(!hasUnit){
          if(/‰|万|千|每|人时|累计|存活|生存|变化|增长|密度|频率|年化|风险/.test(h.fields[pct+1]))continue;
          // Missing % is not enough to assume 0..100 for a decimal fraction.
          if(+v<=1&&+v!==0){
            const q=+values[value]/denom,margin=0.5*10**-(v.split('.')[1]?.length||0);
            const possible=Math.abs(q-v)<=margin+1e-9||Math.abs(100*q-v)<=margin+1e-9;
            record(where,{label:label+' · '+indicator+'比例',observed:v,computed:values[value]+' ÷ '+denom+' ≈ '+Number(q.toPrecision(6)),
              refs,status:possible?'pass':'unknown',detail:possible?'原表无单位，至少一种比例尺度与计数相容。':'原表无单位，需确认小数或百分数尺度及分母。'});
            used.add(total);used.add(value);used.add(pct);
            continue;
          }
          if(+v>100)continue;
        }
        checkRatio(where,+values[value],denom,v,label+' · '+indicator+'占比'+(hasUnit?'':'（未标单位，暂按百分数）'),refs);
        used.add(total);used.add(value);used.add(pct);
      }
      for(let k=0;k<values.length;k++){
        const m=values[k].match(/^(\d{1,8})\((\d{1,3}(?:\.\d{1,4})?)%\)$/);
        const d=+h.embedded[k]||denom;
        if(!m||!d)continue;
        checkRatio(r,+m[1],d,m[2],label+' · '+names[k],[h.row]);
        used.add(k);if(total>=0)used.add(total);
      }
      if(r.origins){
        for(const original of r.orig){
          const mapped=r.origins.map((x,k)=>x===original?k:-1).filter(k=>k>=0);
          if(mapped.length&&mapped.every(k=>used.has(k)))mark(original,original.text.startsWith(label)?label.length:0,original.text.length);
          else original.reason='部分列未识别可复算口径，需按表头和脚注核对。';
        }
      }
      else if(used.size===values.length)mark(r,r.text.startsWith(label)?label.length:0,r.text.length);
      else if(used.size<values.length)r.reason='部分列未识别可复算口径，需按表头和脚注核对。';
      if(!used.size&&rates.length&&!r.reason)r.reason='未能唯一匹配比例列与对应的计数或分母。';
    }
    if(rows.length>=2&&distinct&&totals.length===1&&totals[0]===table.rows.at(-1)&&total>=0){
      const end=totals[0],places=[...new Set(rows.map(x=>x.h.row))];
      for(const k of [total,...counts]){
        const parts=rows.map(x=>x.values[k]);
        if(!parts.every(v=>num.test(v))||!num.test(end.values[k]))continue;
        const observed=end.values[k],computed=sum(parts.map(Number));
        const info={label:names[k]+' · 列合计',observed,computed:shortList(parts)+' = '+computed,refs:[...places,rows[0].r,rows.at(-1).r]};
        record(end.r,info,+observed===computed?null:{
          title:'分组计数与合计行不一致',location:location(rows[0].r)+' ↔ '+location(end.r),
          detail:'“'+names[k]+'”列的分组合计 '+info.computed+'，原表合计 '+observed+'。',
          review:'核对续表、未列类别、重复计入和脚注。若各组并非独立、完整，不能要求直接相加。'
        });
      }
    }
    if(!abs||!partitions||!distinct||rows.length<2||sum(rows.map(x=>+x.values[total]))!==abs.total)continue;
    for(const {indicator,value} of pairs){
      if(!abs.phrase.endsWith(indicator)||/未|不|无|非|排除|失败/.test(abs.phrase))continue;
      candidates.push({rows,indicator,value});
    }
  }
  if(candidates.length===1){
    const {rows,indicator,value}=candidates[0];
    const parts=rows.map(x=>+x.values[value]),n=sum(parts),computed=shortList(parts)+' = '+n;
    const info={label:'摘要与分组合计 · '+indicator,observed:String(abs.value),computed,refs:[abs.row,rows[0].h.row,rows.at(-1).r]};
    record(rows[0].r,info,n===abs.value?null:{
      title:'摘要计数与分组表合计不一致',location:'第 1 页摘要 ↔ '+location(rows[0].h.row)+' 至 '+location(rows.at(-1).r),
      detail:'总数均为 '+abs.total+'。摘要报告“'+abs.phrase+'” '+abs.value+'，表中“'+indicator+'”列为 '+computed+'，相差 '+Math.abs(n-abs.value)+'。',
      review:'核实摘要与表格的时点、事件定义、样本和分析集是否完全相同，各组是否独立且覆盖总体。'
    });
  }
}
module.exports={groupedCounts};
