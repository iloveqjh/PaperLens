'use strict';
const stat = require('./stat');
const {groupedCounts} = require('./grouped-counts');
const {reportedCalculations} = require('./reported-calculations');
const {structuredTests} = require('./structured-tables');

// Only pair quantities with explicit structural evidence. Bare figures are
// inventoried separately; the ledger must not turn them into verified results.
const count = String.raw`(\d{1,8})`;
const unit = String.raw`(?:patients?|participants?|subjects?|cases?|people|persons?|samples?|items?|人|位|例|名|份|条|个|台|本|次|只|支|件|张|片|株|组|项|例次)`;
const fraction = count + String.raw` *(?:/|÷|\b(?:out +of|of)\b) *` + count + `(?: *${unit})?`;
const percent = String.raw`(\d{1,3}(?:\.\d{1,4})?) *%`;
const start = String.raw`(?<![\d./+<>≤≥-])(?<!\d,)`;
const join = String.raw`(?: *[\[(,，:：=] *(?:即|占(?:比)?|为|约占)? *| *(?:即|占(?:比)?|为|约占|corresponding to) *| +)`;
const ratios = new RegExp(start + '(?:' + [
  fraction + join + percent + String.raw`(?! *(?:CI\b|confidence|置信))`,
  percent + String.raw` *[\[(] *` + fraction + String.raw` *[\])]`,
  count + ` *${unit} *(?:患者|受试者|样本)? *中[, ]*(?:有|共)? *` + count + ` *${unit}` + join + percent + String.raw`(?! *(?:CI\b|confidence|置信))`,
].join('|') + ')', 'gi');

const estimate = String.raw`([+-]?(?:\d{1,8}(?:\.\d{1,6})?|\.\d{1,6}))`;
const label = String.raw`(?:\b(?:a?HR|a?OR|a?RR|IRR|SMD|MD|hazard ratio|odds ratio|risk ratio|relative risk|mean difference|mean|average|estimate)\b|β|风险比|比值比|优势比|相对危险度|均数差|平均值|均值|均数|点估计)`;
const unitCI = String.raw`(%|(?!to\b|and\b|or\b|in\b|of\b|for\b|with\b|confidence\b)[A-Za-zµμ℃°]{1,6}(?:/[A-Za-z]{1,4})?|毫秒|分钟|小时|秒|天|年|岁|克|千克|米|厘米|毫米|分|元)?`;
const point = new RegExp('(' + label + ')' + String.raw` *(?:值)? *(?:=|:|为|was|is)? *` + estimate +
  ' *'+unitCI+String.raw` *[,;]? *[\[(]? *(?:(?:该|其)(?:均值|均数|点估计)?的?)?(?:双侧)? *$`, 'i');
const confidence = new RegExp(
  String.raw`(?<![\d.])(?:(?:\d{2}(?:\.\d{1,2})? *% *)?(?:置信区间|\bconfidence interval(?: *\(CI\))?)|\d{2}(?:\.\d{1,2})? *% *CI)` +
  String.raw` *(?:=|:|为|was)? *[\[(]? *` + estimate + ' *'+unitCI+String.raw` *(?:-|~|至|到|to|,|;) *` +
  estimate + String.raw` *`+unitCI+String.raw`(?!\d|\.\d|,\d|[Ee][+-]?\d| *- *\d)`, 'gi');
const decimals = value => value.split('.')[1]?.length || 0;
const halfUnit = value => 0.5 * 10 ** -decimals(value);
const normalize = s => s.replace(/[０-９％（）／，：；＝＋～]/g,ch=>ch.normalize('NFKC'))
  .replace(/\s+/g,' ').trim().replace(/[‐‑‒–—−]/g,'-');
// An ASCII comma inside a digit run can be a thousands separator or a
// decimal comma. Never let a malformed run yield an isolated numeric suffix.
// Chinese commas stay punctuation until after this step.
function numericRow(raw,page,line){
  const ambiguous=[];
  const text=raw.replace(/[０-９．]/g,c=>c.normalize('NFKC'))
    .replace(/(?<!\d)\d+(?:[.,]+\d+)+/g,(token,index,s)=>{
      if(/^\d+\.\d+$/.test(token))return token;
      const left=s.slice(Math.max(0,index-48),index);
      const right=s.slice(index+token.length,index+token.length+16);
      // A comma after a reported fraction is often a clause separator.
      if(/\d *[/÷] *$/.test(left)&&/^\d+,\d{1,2}(?:\.\d+)?$/.test(token)&&/^ *[%％]/.test(right))return token;
      const grouped=/^[1-9]\d{0,2}(?:,\d{3})+(?:\.\d+)?$/.test(token);
      const uncertain=/\b(?:[pt]|OR|HR|RR|SD|SE|CI)\b *[=<>≤≥:(\[]* *$|(?:置信区间|均值|统计量|标准差|[pt]值) *[:=为(]* *$/i.test(left)||
        /^ *[%％‰]/.test(right)||/[\[(] *$/.test(left)&&/^ *[\])]/.test(right);
      if(grouped&&!uncertain)return token.replaceAll(',','');
      ambiguous.push(token);
      return '〔待核数值〕';
    });
  return {page,line,text:normalize(text),ambiguous};
}
const short = (v,n) => String(v??'').slice(0,n);
const ref = r => ({page:r.page,line:r.line});

// Keep the original 24-finding highlight limit, but continue checking the
// document. If a ledger exceeds response budgets, retain conflicts first.
function collector(clipped){
  const result={checked:0,hits:[],ledger:[],evaluated:0,total:0,unchecked:0,conflicts:0,passed:0,clipped,omitted:0};
  const buckets={conflict:[],pass:[],unknown:[]};
  function record(row,info,issue,emit=true){
    const status=info.status||(issue?'conflict':'pass');
    result.total++;
    if(status==='unknown')result.unchecked++;
    else{
      result.evaluated++;
      if(status==='conflict')result.conflicts++;else result.passed++;
    }
    if(issue&&emit&&result.hits.length<24)result.hits.push({location:`第 ${row.page} 页 · 提取行 ${row.line}`,...issue});
    const bucket=buckets[status];
    if(bucket.length>=1000)return;
    const item={...ref(row),label:short(info.label,72),observed:short(info.observed,160),
      computed:short(info.computed,160),status,detail:short(info.detail||issue?.detail,280)};
    if(info.refs?.length)item.refs=info.refs.slice(0,8).map(ref);
    bucket.push(item);
  }
  function finish(){
    let bytes=0;
    for(const item of [...buckets.conflict,...buckets.pass,...buckets.unknown]){
      bytes+=Buffer.byteLength(JSON.stringify(item))+1;
      if(bytes>180000||result.ledger.length>=1000)break;
      result.ledger.push(item);
    }
    result.ledger.sort((a,b)=>a.page-b.page||a.line-b.line);
    result.checked=Math.min(result.evaluated,1000);
    result.omitted=result.total-result.ledger.length;
    result.clipped||=result.omitted>0;
    return result;
  }
  return {record,finish};
}
function mark(r,from,to){(r.spans||=[]).push([from,to]);}
function ratio(record,row,n,total,value,label='比例',refs=[]){
  if(!total)return;
  const precision=decimals(value),scale=10**precision;
  // Integer arithmetic at the displayed precision. Half-unit ties are compatible.
  const difference=n*100*scale-Number(value.replace('.',''))*total;
  const computed=`${n} ÷ ${total} × 100% ≈ ${(100*n/total).toFixed(precision+3)}%`;
  const info={label,observed:`${n}/${total}，${value}%`,computed,refs};
  if(Math.abs(difference)*2<=total&&n<=total&&+value<=100)return record(row,info);
  const truncation=n<=total&&difference>0&&difference<total;
  if(truncation)info.status='unknown';
  record(row,info,{
    title:truncation?'百分比可由截断解释':'计数占比与列出的百分比需核对',
    detail:`${label}。原文 ${n}/${total} 对应 ${value}%。复算 ${computed}。`+
      (truncation?`直接截到小数点后 ${precision} 位可得原值。`:'按原显示精度舍入无法解释。'),
    review:'先核对原版行列和分母，确认是否剔除缺失值、使用不同分析集或加权比例，再查作者采用的舍入或截断规则。'
  });
}
function interval(record,row,m){
  const [,lo,lu,hi,hu]=m;
  if((lu&&hu&&lu!==hu)||((lu==='%'||hu==='%')&&lu!==hu))return;
  const suffix=hu||lu||'';
  const range=`[${lo}${lu||''}, ${hi}${hu||''}]`;
  const before=row.text.slice(Math.max(0,m.index-100),m.index);
  const p=point.exec(before);
  const paired=p&&p[1]!=='or'&&(p[3]||'')===suffix;
  const info={label:'置信区间端点顺序',observed:range,computed:`${lo} ≤ ${hi}`};
  mark(row,m.index,m.index+m[0].length);
  if(+lo>+hi){
    info.computed=`${lo} > ${hi}`;
    return record(row,info,{
      title:'置信区间端点顺序需核对',
      detail:`原文区间 ${range}，下限 ${lo} > 上限 ${hi}。按常用下限 ≤ 上限的写法，顺序相反。`,
      review:'请对照原表和统计软件输出，检查是否按上限在前列示，或负号、列顺序在排版及文字提取时发生变化。'
    });
  }
  if(!paired){
    info.detail='仅检查端点次序。未定位到同尺度的点估计，未重建区间。';
    return record(row,info);
  }
  const [,name,value]=p;
  mark(row,m.index-p[0].length,m.index);
  const bound=+value<+lo?lo:hi;
  const gap=+value<+lo?+lo-value:+value-hi;
  info.label=name+' 与置信区间';
  info.observed=`${value}${suffix}，${range}`;
  info.computed=`越界量 ${Math.max(0,gap).toPrecision(5)}，末位舍入余量 ${(halfUnit(value)+halfUnit(bound)).toPrecision(4)}`;
  if(gap<=halfUnit(value)+halfUnit(bound)+1e-8)return record(row,info);
  record(row,info,{
    title:'点估计落在所列置信区间之外',
    detail:`原文 ${name} = ${value}${suffix}，区间 ${range}。${value} ${+value<+lo?'< 下限':'> 上限'} ${bound}，超出两者末位舍入余量。`,
    review:'某些偏差校正区间可不含点估计。核对原表的模型、尺度和分析集是否相同，再查区间构造方法及原始统计输出。'
  });
}

function checkT(records,rows,record){
  for(const t of records){
    const r=rows[t.page-1]?.[t.line-1];if(!r)continue;
    const [raw]=r.text.slice(t.column-1).match(/^t *\( *\d+ *\) *= *[-+.\d]+ *[,;] *p *[<>=≤≥]+ *[.\d]+/i)||[];
    if(raw)mark(r,t.column-1,t.column-1+raw.length);
    // The integrity engine already emits this finding, do not duplicate it.
    record(r,{label:'t 检验',observed:raw||'见原行',computed:t.two_sided?'双侧 P '+t.two_sided.map(x=>x.toPrecision(6)).join(' 至 '):'',
      status:!t.compatible?'unknown':!t.compatible.length?'conflict':t.compatible.includes('双侧')?'pass':'unknown',detail:t.detail});
  }
}
function inventory(row,record){
  if(row.ambiguous?.length)record(row,{label:'数字分隔符待核对',observed:row.ambiguous.slice(0,10).join('、'),
    status:'unknown',detail:'分隔符可能表示小数点、分组或多个值，未将片段拆作独立数字。请对照原文格式。'});
  const spans=(row.spans||[]).sort((a,b)=>a[0]-b[0]);
  const numbers=[];
  let i=0;
  for(const token of row.text.matchAll(/[+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?%?/g)){
    while(i<spans.length&&spans[i][1]<=token.index)i++;
    if(!spans[i]||token.index<spans[i][0])numbers.push(token[0]);
  }
  if(!numbers.length)return;
  const label=numbers.some(n=>n.endsWith('%'))?'未配对比例':/\b(?:SD|SE|CI|[ptF])\b|均值|均数|区间|标准差/i.test(row.text)?'未配对统计量':'未配对数字';
  record(row,{label,observed:numbers.slice(0,12).join('、')+(numbers.length>12?'…':''),computed:'',
    detail:row.reason||'缺少唯一可用的分母、运算关系或统计口径。可能包含编号、日期和单位，需对照原行。',status:'unknown'});
}

function reviewNumbers(pages){
  if(!Array.isArray(pages)||!pages.length)return {checked:0,hits:[]};
  let left=400000,clipped=pages.length>300;
  const rows=[],texts=[];
  for(let page=0;page<Math.min(pages.length,300);page++){
    const raw=String(pages[page]??'');
    let part=raw.slice(0,left);
    left-=part.length;
    if(part.length<raw.length){
      clipped=true;
      part=part.slice(0,Math.max(0,part.lastIndexOf('\n')+1,part.lastIndexOf('\r')+1));
    }
    const lines=part.split(/\r\n?|\n/).map((s,i)=>numericRow(s,page+1,i+1));
    rows.push(lines);
    texts.push(lines.map(r=>r.text).join('\n'));
    if(!left){clipped||=page+1<pages.length;break;}
  }
  const {record,finish}=collector(clipped);
  const checkRatio=(...args)=>ratio(record,...args);
  groupedCounts(rows,{record,mark,checkRatio});
  structuredTests(rows,{record,mark});
  checkT(stat.scan(texts,Number.MAX_SAFE_INTEGER).checks,rows,record);
  for(const page of rows)for(const row of page){
    const line=row.text;
    if(!/\d/.test(line))continue;
    if(line.includes('%')&&!/\b(?:weighted|adjusted|standardized)\b|加权|标化|校正后/i.test(line)){
      for(const m of line.matchAll(ratios)){
        const n=m[1]??m[5]??m[8],d=m[2]??m[6]??m[7],value=m[3]??m[4]??m[9];
        if(!+d||/[<>≤≥] *$/.test(line.slice(Math.max(0,m.index-4),m.index)))continue;
        checkRatio(row,+n,+d,value);
        mark(row,m.index,m.index+m[0].length);
      }
    }
    for(const m of line.matchAll(confidence))interval(record,row,m);
  }
  reportedCalculations(rows,{record,mark,checkRatio,halfUnit});
  for(const page of rows)for(const row of page)if(/\d/.test(row.text)||row.ambiguous.length)inventory(row,record);
  return finish();
}

module.exports={reviewNumbers};
