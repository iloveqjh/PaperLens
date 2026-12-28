'use strict';
// The library is a trusted release artifact, never a document or a client setting.
const library=require('./audit-library');
const hash=require('node:crypto').createHash('sha256').update(JSON.stringify(library)).digest('hex');
const reference=k=>library['references/'+k+'.md'];
const checklist=reference('checklist');
const axes=[...checklist.matchAll(/^### (\d\d)\s+([^·\n]+)/gm)].map(m=>({id:m[1],title:m[2].trim()}));
const cards=reference('video-cases').split(/^### /m).slice(1).map(part=>{
  const title=part.split('\n')[0],match=name=>part.split('**'+name+'**')[1]?.split('\n')[0].trim();
  return [title,match('复核'),match('限制')].filter(Boolean).join('　');
});
if(axes.length!==16||cards.length!==58||Object.keys(library).length!==11)throw Error('论文复核方法库不完整');
const manuals=Object.keys(library).filter(k=>k.startsWith('references/')&&!/(checklist|video-cases)\.md$/.test(k));
const about=Object.freeze({name:'paper-data-audit',version:'3.0',hash,axes:axes.length,methods:cards.length,manuals:10});
// Retain all 16 checklists, the complete SKILL.md and the 58 method/limitation pairs.
// Route the longer subject manuals by manuscript features. Never send video transcripts.
const terms=/统计|样本|抽样|分母|对照|排除|重叠|校正|百分|分组|算式|差值|跨页|显著|区间|近似|舍入|少数|异常|图像|图表|曲线|图注|重复|坐标|数值|引文|声明|伦理|分析集|试验|版本|注册|授权|文献|署名|单位|交叉|训练|测试集|测量|公式|配对|流程|权重|数据集|检验|方法|引用|时间|基线|双侧|偏差|方向|更正|模型|因果|算法|代码|[a-z]{4,}/gi;
const termsOf=s=>new Set(s.toLowerCase().match(terms)||[]);
const sections=manuals.map(k=>[k,library[k].split('\n').map(l=>l.trim()).filter(l=>l.length>20&&l.length<480&&!/^(?:#|\x60|python|[>|]|- \x60)|https?:|scripts\/|\.py\b/i.test(l)).map(l=>[l,termsOf(l)])]);
function protocol(text){
  const keys=termsOf(text);
  const routes={};
  for(const [k,rows] of sections){
    const rank=rows.map(([s,set])=>[s,[...set].filter(t=>keys.has(t)).length]).filter(x=>x[1]).sort((a,b)=>b[1]-a[1]);
    if(rank.length)routes[k]=rank.slice(0,2).map(x=>x[0]);
  }
  return {version:about.version,guide:library['SKILL.md'],checklist,methods:cards,manuals:routes};
}
const clean=s=>String(s??'').replace(/\s+/g,' ').trim().slice(0,100);
// Index references shared by distant pages, including English captions and supplementary items.
function pageMap(pages){
  const index=new Map(),summary=[];
  const cite=/(?:图|表|fig(?:ure)?s?\.?|tables?)\s*([sS]?\d{1,4})(?!\d)/gi;
  const topics=[
    ['纳入与排除',/排除|纳入|筛选|失访|入组|剔除|受试|退出|enroll|exclud|includ|attrition|randomi/i],
    ['样本与分母',/样本|总体|分母|每组|总数|总计|[nN]\s*=|cohort|sample|denominator/i],
    ['实验条件',/保持|全部|统一|固定|始终|设定|实际|调整|改为|所有|constant|all\s|adjusted|fixed|actually/i],
    ['时点和顺序',/日期|时点|随访|基线|时间|锁库|采集|baseline|follow.up|period|collected/i],
    ['结局与推断',/终点|结局|提高|下降|因果|导致|显著|outcome|significant|increase|decrease|causal/i]
  ];
  function push(key,page,line){
    if(!index.has(key))index.set(key,new Map());
    const hits=index.get(key);
    if(!hits.has(page))hits.set(page,[]);
    if(hits.get(page).length<5)hits.get(page).push(line);
  }
  pages.forEach((s,i)=>{
    const lines=s.split(/\r?\n/);let numeric=0;
    lines.forEach((l,j)=>{
      if(/\d/.test(l))numeric++;
      for(const m of l.matchAll(cite))push((/^图|^fig/i.test(m[0])?'图':'表')+m[1].toUpperCase(),i+1,j+1);
      for(const [name,pattern] of topics)if(pattern.test(l))push(name,i+1,j+1);
    });
    summary.push({page:i+1,lines:lines.length,numeric});
  });
  const links=[];
  for(const [label,map] of index)if(map.size>1)links.push({label,locations:[...map].map(([p,ls])=>[p,ls])});
  return {summary,links:links.slice(0,150),more:Math.max(0,links.length-150)};
}
function build(pages,numbers){
  const ledger=numbers.ledger||[];
  const n=numbers.evaluated??numbers.checked??0;
  return {skill:about,checks:axes.map(x=>({...x,status:'未反馈',reason:''})),cross:{...pageMap(pages),pairs:require("./cross-review").repeats(pages)},
    counts:{total:numbers.total??n,evaluated:n,unknown:numbers.unchecked||0,conflicts:numbers.conflicts||0,omitted:numbers.omitted||0,clipped:!!numbers.clipped},ledger};
}
// Collect manuscript-specific reading targets. Do not infer a conflict merely
// because two quantities have a shared unit or keyword.
function plan(doc){
  const pages=[];let page;
  const rules=[
    ['条件',/必须|不得|不超过|至少|最多|全部|限定|唯一|严禁|固定|仅在|始终|定义|仅限|范围|不低于|不小于|均需|入选|满足|纳入|排除|≤|≥|only|within|excluding|criterion|criteria|at least|maximum|minimum|constant|always/i],
    ['推断',/显著|判定|符合|通过|降低|优于|增加|支持|证明|相关|引起|导致|因果|结论|consistent|associated|increase|decreas|conclu|significant|effect/i],
    ['推导',/算术|平均|标准|差异|总计|合计|加权|换算|计为|计算|测得|等于|率为|均值|中位数|average|mean|median|sum of|calculated|fold.change|adjusted/i],
    ['时间',/期间|日期|年\d|阶段|周期|终点|于.{0,9}后|时间|持续|截至|随访|记录|baseline|time |period|follow.up|recorded|duration/i]
  ];
  for(const raw of doc.text.split('\n')){
    const h=/^\[PDF 第 (\d+) 页\]$/.exec(raw);
    if(h||!page){page={page:h?+h[1]:1,targets:{}};pages.push(page);}
    const m=/^(\d+)\| (.+)/.exec(raw);
    if(!m)continue;
    for(const [k,re] of rules)if(re.test(m[2])){
      const ls=page.targets[k]??=[];
      if(ls.length<8)ls.push(+m[1]);
    }
  }
  return pages.filter(r=>Object.keys(r.targets).length).slice(0,90);
}
function dispatch(item,doc,redact){
  const a=item.verification;if(!a)return {};
  const links=a.cross.links.map(x=>[x.label,x.locations.map(([p,ls])=>p+':'+ls.join(',')).join(' ')]);
  const priority={conflict:0,unknown:1,pass:2};
  const rows=[...a.ledger].sort((x,y)=>priority[x.status]-priority[y.status]);
  const calculations=[];let budget=16000;
  for(const l of rows){
    const one=[l.page,l.line,l.status,...[l.label,l.observed,l.computed].map(x=>redact(clean(x)))];
    budget-=Buffer.byteLength(JSON.stringify(one));if(budget<0)break;
    calculations.push(one);
  }
  return {auditProtocol:protocol(doc.text),pageTasks:plan(doc),crossPageIndex:links,pairedStatements:a.cross.pairs.slice(0,45),numeric:{...a.counts,calculations,
    notListed:Math.max(0,a.counts.total-calculations.length)}};
}
function apply(item,rows){
  if(!item.verification||!Array.isArray(rows))return;
  for(const a of item.verification.checks){
    const row=rows.find(x=>Array.isArray(x)&&String(x[0]).padStart(2,'0')===a.id);
    if(!row||!['已检查','待核原件','缺少材料','不适用'].includes(row[1])||typeof row[2]!=='string'||!row[2].trim())continue;
    if(row[1]==='已检查'&&['03','04'].includes(a.id)&&/一致|无误|相符|正确|通过|成立/.test(row[2])){
      a.status='待核原件';a.reason='模型自述，须按复算清单复查。'+clean(row[2]);continue;
    }
    a.status=row[1]==='已检查' &&!/(?:页|[图表]\s*\d|[pP].?\d|行|第.{1,4}节)/.test(row[2])?'待核原件':row[1];a.reason=clean(row[2]);
  }
}
// Never deliver an arithmetically false ratio as a successful model verification.
function guard(text){
  return text.replace(/(?<![\d./-])(\d{1,9})\s*[÷/／]\s*(\d{1,9})\s*(?:[×*]\s*100\s*%?)?\s*(?:=|＝|≈)\s*(\d{1,3}(?:\.\d{1,6})?)\s*[%％]/gu,
    (eq,n,d,v)=>{if(!+d)return '【复算纠错：分母为零，所列比例和相关判断作废】';const places=v.split('.')[1]?.length||0;
      if(Math.abs(+n/+d*100-Number(v))<=.5*10**(-places)+1e-8)return eq;
      return '【复算纠错：'+n+' ÷ '+d+' = '+(100*n/d).toFixed(Math.max(1,places))+'%，模型所列 '+v+'% 不符，相关判断作废】';
    }).replace(/(【复算纠错：[^】]+】)[，,、 ]*(?:结果|二者|两者|比例|原文|该数值)?(?:与[^，。,；;]{0,16})?(?:完全)?(?:相符|吻合|一致|正确|无误|成立|无差异|无异常)/gu,'$1');
}
module.exports={build,dispatch,apply,guard,about,axes,protocol,pageMap};

// One account of the model's findings is kept in scope. The overview is built
// from returned coverage, avoiding a second independent narrative about it.
function overview(item,original){
  const a=item?.verification;
  if(!a)return original;
  const c=a.counts,vis=item.vision?.coverage,review=item.aiReview;
  const caution=review?.requested>review?.anchors?.length?'仅定位到 '+review.anchors.length+' / '+review.requested+' 处引文。':'';
  const scope=vis?.total?'图表有记录 '+vis.covered+'/'+vis.total+' 项。':'未取得逐图表覆盖记录。';
  return caution+'程序已算 '+c.evaluated+' 项，差异 '+c.conflicts+' 项，另有 '+c.unknown+' 项未核实。'+scope+
    '跨页对照 '+a.cross.pairs.length+' 组。模型意见见下文，统计结论须核实计算过程和口径。';
}
module.exports.overview=overview;
