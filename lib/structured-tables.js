'use strict';
const {testT}=require('./stat');

// PDF text can contain any number of cells per physical line. Keep the
// original rows for evidence, and only join complete, bounded cell sequences.
const boundary=/^(?:续?表|图|table|fig(?:ure)?\.?) *[sS]?\d|^(?:注|说明|note) *[:.]/i;
const skip=/校正|调整后|加权|置换|单侧|单尾|单边|adjusted|weighted|permutation|one[- ]?(?:sided|tailed)|bonferroni|fdr|bootstrap/i;
const num=/^[+-]?(?:\d{1,8}(?:\.\d{1,10})?|\.\d{1,10})$/;
const prob=/^(<=|>=|[<>=≤≥])?([01](?:\.\d{1,10})?|\.\d{1,10})$/;
const dataCell=/^(?:[+-]?\d+(?:\.\d+)?%?|\d+\(\d+(?:\.\d+)?%\))$/;
const sep=/[|｜\s]+/;
const unique=rows=>[...new Set(rows)];
function clean(text){
  return text.replace(/[ａｎＮｔＴｐＰＤＦｄｆ＜＞．]/g,c=>c.normalize('NFKC'))
    .replace(/([<>≤≥]) +(?=[.\d])/g,'$1').replace(/ +%/g,'%')
    .replace(/(\d) +(\(\d+(?:\.\d+)?%\))/g,'$1$2');
}
function fields(text){
  return clean(text).trim().split(sep).filter(Boolean);
}
function slices(page){
  const nonempty=page.filter(r=>r.text);
  const out=[];
  for(let i=0;i<nonempty.length;i++){
    const r=nonempty[i];
    const blocked=r.text.length>380||boundary.test(r.text)||/[。！？]/.test(r.text);
    out.push({r,blocked,parts:blocked?[]:fields(r.text)});
  }
  return out;
}

// Match an entire row, including when the label stands on a line of its own.
// Never borrow a missing cell from the next labelled row.
function readRow(lines,start,width,valid,unlabelled=false){
  let label='',values=[],origins=[];
  for(let i=start;i<lines.length&&i<=start+width+1;i++){
    const {r,parts,blocked}=lines[i];
    if(blocked||!parts.length)return;
    let offset=0;
    if(i===start&&!unlabelled){
      offset=parts.findIndex(valid);
      if(offset<0)offset=parts.length;
      if(offset===0&&parts.length===width+1)offset=1;
      label=parts.slice(0,offset).join(' ');
      if(!label||label.length>48||/[,;:=!?]|待核数值/.test(label))return;
    }
    for(const cell of parts.slice(offset)){
      if(!valid(cell))return;
      values.push(cell);origins.push(r);
    }
    if(values.length>width)return;
    if(values.length===width)return {label,values,origins,end:i};
  }
}
const headerStart=/^(?:n|total|sample +size|denominator|分母|总[量数计]|样本[量数]|人数|例数)(?:[ (|｜/]|$)/i;
const possibleTotal=/(?:^|[\s|｜(])(?:n|total|sample|denominator)(?:[ (|｜/)]|$)|分母|样本|总|例数|人数|合计/i;
function headerText(parts){
  return clean(parts.join(' ')).replace(/[|｜]/g,' ').replace(/ +/g,' ')
    .replace(/ *\( *([^ /()]{1,8}) *\)/g,'($1)')
    .replace(/(?:^| )n\((?:样本量|样本数|总计|人数|总数|总量)\)/ig,' n')
    .replace(/ *\/ *([%例人次个件份张名台册笔辆班单户条项]+)(?= |$)/g,'($1)')
    .replace(/(?:样本量|样本数|总人数|总数|总计|人数|例数) +n(?= |$|\()/gi,'n')
    .replace(/(样本|总人|总例|总件|总次|总个) +([数量])(?= |$|\()/g,'$1$2')
    .replace(/([\p{Script=Han}]) +(率|数)(?= |$|\()/gu,'$1$2')
    .replace(/([^数率量 ]) +(件数|次数|数量|个数|百分比|占比|比例)(?= |$|\()/gu,'$1$2')
    .trim();
}
function readHeader(lines,start,parse){
  const first=lines[start];
  if(first.blocked||first.parts.some(x=>dataCell.test(x))||/[=.,;:]/.test(first.r.text))return;
  if(!possibleTotal.test(first.r.text)&&!possibleTotal.test(lines[start+1]?.r.text||''))return;
  let raw=[];
  for(let i=start;i<lines.length&&i<start+16;i++){
    const {r,parts,blocked}=lines[i];
    if(blocked||/[,;:=]/.test(r.text)||parts.some(x=>dataCell.test(x)))break;
    raw.push(r.text);
    if(raw.length>1&&raw.join('').length>240)break;
    const text=headerText(raw);
    const unlabelled=headerStart.test(text);
    const orig=lines.slice(start,i+1).map(l=>l.r);
    const row={...first.r,text:(unlabelled?'分组 ':'')+text,orig};
    const h=parse(row);
    if(!h||!h.pairs.length||h.total<0||h.unsupported.length)continue;
    // Reject arbitrary prose or captions folded into the first columns.
    if(!unlabelled&&h.total!==0&&i>start)continue;
    if(i+1>=lines.length||/^(?:\(%\)|%|\/)/.test(lines[i+1].r.text))continue;
    const width=h.names.length;
    const valid=s=>dataCell.test(s);
    const labelled=unlabelled&&!valid(lines[i+1].parts[0])&&/^[\p{L}][\p{L}\d_-]{0,14}$/u.test(lines[i+1].parts[0]);
    if(readRow(lines,i+1,width,valid,unlabelled&&!labelled))return {row,end:i,width,unlabelled:unlabelled&&!labelled};
  }
}
function rebuildCounts(pages,parse){
  return pages.map(page=>{
    const lines=slices(page),out=[];
    for(let i=0;i<lines.length;i++){
      const head=readHeader(lines,i,parse);
      if(!head){out.push(lines[i].r);continue;}
      out.push(head.row);i=head.end;
      for(;;){
        const match=readRow(lines,i+1,head.width,s=>dataCell.test(s),head.unlabelled);
        if(!match)break;
        const orig=lines.slice(i+1,match.end+1).map(x=>x.r);
        const label=match.label||('第'+orig[0].line+'行');
        out.push({...orig[0],text:label+' '+match.values.join(' '),orig,origins:match.origins});
        i=match.end;
      }
    }
    return out;
  });
}

function key(s){
  const f=s.toLowerCase().replace(/[() -]/g,'');
  if(/^(?:自由度(?:df)?|df|degreesoffreedom)$/.test(f))return 'df';
  if(/^(?:t(?:值|统计量|检验统计量|statistic|stat|value)?|统计量t)$/.test(f))return 't';
  if(/^(?:(?:双侧|双尾|双边|two(?:sided|tailed))p(?:值|value)?|p(?:值|value)?(?:双侧|双尾|双边|two(?:sided|tailed)))$/.test(f))return 'two';
  if(/^p(?:值|value)?$/.test(f))return 'p';
}
function tokens(r){
  return fields(clean(r.text)
    .replace(/\bdegrees +of +freedom\b/ig,'df')
    .replace(/\btwo[- ](?:tailed|sided)\b/ig,'双侧')
    .replace(/(?:双侧|双边|双尾) *[pP] *(?:值|value)?/gi,'双侧P ')
    .replace(/\b([pt]) +(值|统计量|statistic|value)\b/ig,'$1$2')
    .replace(/([pt]) +(值|统计量)/ig,'$1$2')
    .replace(/p *值? *\( *(双侧|双边|双尾) *\)/ig,'双侧P')
    .replace(/自由度 *(?:\( *df *\)|df\b)/ig,'自由度')
    .replace(/t *统计量 *\( *t *\)/ig,'t统计量')
    .replace(/t *检验 *统计量/ig,'t统计量')
    .replace(/(自由度|t统计量|t值|p值)(?=[+-]?[.\d])/ig,'$1 ')
    .replace(/(?<![<>])=|[,:;、]|为/g,' ').replace(/([^\s<>≤≥])([<>≤≥])/g,'$1 $2'))
    .map(v=>({v,k:key(v),r}));
}
function combine(parts){
  // A single heading such as "双侧 / P / 值" can occupy several PDF lines.
  const joined=[];
  for(let i=0;i<parts.length;i++){
    const a=parts[i],b=parts[i+1];
    if(b&&/^(?:双侧|双边|双尾|自由|自由度|t|p|双侧p)$/i.test(a.v)){
      const k=key(a.v+b.v);
      if(k){joined.push({k,v:a.v+b.v,r:a.r});i++;continue;}
    }
    joined.push(a);
  }
  return joined.filter((a,i)=>a.v!=='值'||!['p','two'].includes(joined[i-1]?.k));
}
function complete(keys){
  return keys.includes('df')&&keys.includes('t')&&(keys.includes('two')||keys.includes('p'));
}
function verifyT(keys,vals,label,api){
  const pIndex=keys.indexOf(keys.includes('two')?'two':'p');
  const p=vals[pIndex],df=vals[keys.indexOf('df')],t=vals[keys.indexOf('t')];
  const m=prob.exec(p.v);
  if(!m||!num.test(t.v)||!/^\d{1,6}(?:\.\d{1,6})?$/.test(df.v)||+df.v<=0||+m[2]>1)return;
  const explicit=keys.includes('two'),sign=m[1]||'=';
  const info={label:(label?label+' · ':'')+'表列 t 检验',observed:'df='+df.v+'，t='+t.v+'，'+(explicit?'双侧 ':'')+'P '+sign+' '+m[2],
    refs:unique([df.r,t.r,p.r]).filter(r=>r!==p.r)};
  let result;
  try{result=testT(t.v,+df.v,sign,m[2]);}
  catch(e){info.status='unknown';info.detail=e.message;api.record(p.r,info);return;}
  const fits=result.compatible.includes('双侧');
  info.computed='双侧 P '+result.two_sided.map(x=>x.toPrecision(6)).join(' 至 ');
  info.detail=result.detail;
  if(explicit&&!fits&&result.compatible.length)info.detail+='原表明确标注双侧，单侧相容不能解释该标注。';
  if(!explicit&&!fits&&result.compatible.length)info.status='unknown';
  const conflict=!fits&&!info.status;
  const src=unique(vals.map(v=>v.r));
  for(const r of src){
    let offset=0;
    for(const value of vals.filter(v=>v.r===r)){
      const digits=value.v.replace(/^[<>=≤≥]+/,'');
      const index=r.text.indexOf(digits,offset);
      if(index>=0){offset=index+digits.length;api.mark(r,index,offset);}
    }
  }
  api.record(p.r,info,conflict?{
    title:'表列 t 统计量、自由度与 P 值需核对',
    location:'第 '+p.r.page+' 页 · 提取行 '+src.map(r=>r.line).sort((a,b)=>a-b).join('、'),
    detail:(label?label+'。':'')+info.observed+'。'+info.computed+'。'+
      (explicit?'按所标双侧检验，计入末位舍入后仍不相容。':'按常规未校正单双侧检验均不相容。'),
    review:'对照原表行列、自由度精度和检验方向，排除校正、置换检验或列错位。'
  }:null);
}
function structuredTests(pages,api){
  for(const page of pages){
    const lines=slices(page);
    for(let i=0;i<lines.length;i++){
      const first=lines[i];
      if(first.blocked||!/\b(?:df|p|t)\b|自由|统计量|双[侧尾边]|[pt]值|[ｔＴｐＰ]/i.test(first.r.text))continue;
      let stream=[];
      for(let j=i;j<lines.length&&j<i+12;j++){
        if(lines[j].blocked)break;
        stream=combine([...stream,...tokens(lines[j].r)]);
        if(stream.length>12)break;
        const offset=stream.findIndex(x=>x.k);
        if(offset<0)continue;
        const items=stream.slice(offset);
        const a=items.filter((x,k)=>k%2===0).map(x=>x.k);
        const h=items.map(x=>x.k);
        const guarded=lines.slice(Math.max(0,i-2),j+1).some(l=>skip.test(l.r.text));
        if(items.length===6&&complete(a)&&!guarded&&!skip.test(lines[j+1]?.r.text||'')){
          const values=items.filter((x,k)=>k%2===1);
          verifyT(a,values,'',api);
          i=j;break;
        }
        if(items.length===3&&complete(h)){
          const prev=lines[i-1]?.r.text||'';
          const hasLabel=/^(?:项目|名称|类别|分组|组别|指标|变量|比较|参数|地区|组|group|parameter|variable|measure|metric|item)$/i.test(prev);
          const startValue=lines[j+1]?.parts[0]||'';
          const unlabelled=offset===0&&(!hasLabel||num.test(startValue)||prob.test(startValue));
          let at=j;
          const table=[];
          for(;;){
            const data=readRow(lines,at+1,3,s=>num.test(s)||prob.test(s),unlabelled);
            if(!data)break;
            table.push(data);
            at=data.end;
          }
          if(!guarded&&!skip.test(lines[at+1]?.r.text||'')){
            for(const data of table)if(!skip.test(data.label))verifyT(h,data.values.map((v,k)=>({v,r:data.origins[k]})),data.label,api);
          }
          i=at;break;
        }
        if(items.length>=6)break;
      }
    }
  }
}
module.exports={rebuildCounts,structuredTests};
