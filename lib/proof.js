'use strict';
// No free-form expressions. An operation is accepted only on numbers from the
// stated lines of this submission. A verified calculation is not proof of the
// proposed statistical relationship.
const {tTwoSided}=require('./stat');
const num=/^[+-]?(?:\d{1,10}(?:\.\d{1,9})?|\.\d{1,9})$/;
const canonical=s=>String(s).normalize('NFKC').replace(/−/g,'-')
  .replace(/(?<![\d.,])\d{1,3}(?:,\d{3})+(?=$|[^\d,]|,(?!\d))/g,x=>x.replaceAll(',',''));
const sum=a=>a.reduce((v,n)=>v+n,0);
function calc(op,a){
  const [x,y]=a;
  switch(op){
    case 'sum':return sum(a);
    case 'mean':return sum(a)/a.length;
    case 'product':return a.reduce((v,n)=>v*n,1);
    case 'difference':if(a.length===2)return x-y;break;
    case 'ratio':if(a.length===2&&y!==0)return x/y;break;
    case 'percent':if(a.length===2&&y>0&&x>=0)return x/y*100;break;
    case 'changePct':if(a.length===2&&y>0)return (x-y)/y*100;break;
    case 'pTwoSided':if(a.length===2&&Math.abs(x)<=10000&&y>=.01&&y<=100000)return tTwoSided(x,y);break;
    case 'sd':if(a.length>1){const m=sum(a)/a.length;return Math.sqrt(sum(a.map(x=>(x-m)**2))/(a.length-1));}break;
    case 'pairedMean':case 'mae':case 'rmse':case 'weightedMean':{
      if(a.length%2!==0)return;
      const terms=[],w=[];
      for(let j=0;j<a.length;j+=2){
        const d=a[j]-a[j+1];
        if(op==='weightedMean'){if(a[j+1]<0)return;terms.push(a[j]*a[j+1]);w.push(a[j+1]);}
        else terms.push(op==='mae'?Math.abs(d):op==='rmse'?d**2:d);
      }
      const m=sum(terms)/(w.length?sum(w):terms.length);
      return op==='rmse'?Math.sqrt(m):m;
    }
  }
}
const operators={sum:'合计',mean:'均值',product:'乘积',difference:'差值',ratio:'比值',percent:'百分比',changePct:'相对变化率',sd:'样本标准差',pTwoSided:'双侧 P 值',pairedMean:'成对均差',mae:'平均绝对误差',rmse:'均方根误差',weightedMean:'加权平均'};
function index(doc){
  const lines=new Map();let page=1;
  for(const raw of doc.text.split('\n')){
    const h=/^\[PDF 第 (\d+) 页\]$/.exec(raw);
    if(h){page=+h[1];continue;}
    const m=/^(\d+)\| (.+)/.exec(raw);
    if(m)lines.set(page+':'+m[1],canonical(m[2]));
  }
  return lines;
}
function review(rows,doc,safe){
  if(!doc?.text||!Array.isArray(rows))return [];
  const lines=index(doc),proposals=[],seen=new Set(),tokens=new Map();
  function mentions(loc){
    if(!tokens.has(loc)){
      const counts=new Map();
      for(const n of lines.get(loc).match(/(?<![\d.])[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?!\d)/g)||[])counts.set(n,1+(counts.get(n)||0));
      tokens.set(loc,counts);
    }
    return tokens.get(loc);
  }
  function ref(r){
    if(!Array.isArray(r)||r.length!==3||!r.slice(0,2).every(Number.isSafeInteger))return;
    const [page,line]=r;
    if(!['string','number'].includes(typeof r[2]))return;
    const raw=canonical(r[2]),loc=page+':'+line,source=lines.get(loc);
    if(!source||!num.test(raw))return;
    if(!mentions(loc).has(raw))return;
    return {page,line,raw,loc};
  }
  for(const row of rows.slice(0,50)){
    if(!Array.isArray(row)||row.length!==4)continue;
    const [name,op,target,args]=row;
    if(typeof name!=='string'||typeof op!=='string'||!Object.hasOwn(operators,op)||!Array.isArray(args)||args.length<2||args.length>50)continue;
    const t=ref(target);if(!t)continue;
    const operands=args.map(ref);if(operands.some(x=>!x))continue;
    const count=new Map();let enough=true;
    for(const r of [t,...operands]){
      const k=r.loc+':'+r.raw;
      count.set(k,(count.get(k)||0)+1);
      if(count.get(k)>1){
        const n=mentions(r.loc).get(r.raw);
        if(n<count.get(k)){enough=false;break;}
      }
    }
    if(!enough)continue;
    const key=JSON.stringify([op,t,operands]);
    if(seen.has(key))continue;seen.add(key);
    const a=operands.map(x=>+x.raw),v=calc(op,a);
    if(!Number.isFinite(v)||Math.abs(v)>1e12)continue;
    const refs=[...new Map(operands.map(x=>[x.loc,{page:x.page,line:x.line}])).values()];
    const terms=operands.map(x=>x.raw).join(', ');
    proposals.push({label:'模型配对 · '+safe(name,42),page:t.page,line:t.line,refs,observed:'模型选值 '+t.raw,
      computed:operators[op]+'('+terms+') ≈ '+Number(v.toPrecision(8)),status:'unknown',proposal:true,
      detail:'仅为模型建议。数据已定位，配对、定义、单位和精度未经独立确认，不据此判断差异。'});
  }
  return proposals;
}
function add(item,rows){
  if(!item?.verification||!rows?.length)return;
  const {counts,ledger}=item.verification;
  for(const row of rows){
    ledger.push(row);counts.unknown++;counts.total++;
    counts.suggested=(counts.suggested||0)+1;
  }
  if(item.audit)item.audit.numeric=counts.evaluated;
  if(item.coverage)item.coverage.numericChecks=counts.evaluated;
}
module.exports={review,add,calc};
