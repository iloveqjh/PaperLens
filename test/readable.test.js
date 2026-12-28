'use strict';
const assert=require('node:assert/strict');
const test=require('node:test');
const {setTimeout:sleep}=require('node:timers/promises');
const {createShelf}=require('../lib/readable');
const {card}=require('../lib/vision-probe');
const {service}=require('./http-fixture.cjs');
const sampleCard=n=>({ref:'W452'+n,openalex:'W452'+n,doi:'10.1234/'+n,oa:true,title:'题名'+n,date:'2025-02-12',pdfUrl:'https://arxiv.org/pdf/1234.56789'});
const sample={items:[1,2,3].map(sampleCard),sample:true};
const result=article=>({source:'selection',items:[{...article,paper:'P001',origin:'开放PDF',coverage:{textChars:3000}}],
  findings:[],_fullPaper:{text:'1| Private cached research text.',format:'PDF',pageCount:2,reason:'',
    visionPages:[{page:1,mime:'image/png',data:card('7781')}]}});
async function settle(s){
  for(let i=0;i<100&&s.list().checking;i++)await sleep(8);
  assert.ok(!s.list().checking);
}
test('可读广场必须有同一论文的可提交全文，不回传缓存正文、截图或模型观察',async t=>{
  let time=10,calls=0;
  const s=createShelf({sample,canWork:()=>true,delay:1,clock:()=>time,load:async id=>{
    calls++;
    const r=result(sample.items.find(p=>p.ref===id));
    if(id.endsWith('2'))r._fullPaper.reason='仅有摘要';
    if(id.endsWith('3'))r.items[0].doi='10.1234/1';
    return r;
  }});t.after(s.stop);
  s.warm();s.warm();await settle(s);
  assert.equal(calls,3);assert.equal(s.list().ready,1);
  assert.deepEqual(s.decorate(sample).items.map(p=>p.fullStatus),['ready','missing','missing']);
  assert.doesNotMatch(JSON.stringify(s.list()),/Private cached|iVBORw|_fullPaper|visionPages/);
  const r=s.get('W4521');
  r._fullPaper.visionPages.length=0;r.items[0].aiReview={scope:'account1'};delete r._fullPaper;
  const b=s.get('W4521');
  assert.equal(b._fullPaper.visionPages[0].page,1);
  assert.equal(b.items[0].aiReview,undefined);
  assert.ok(!JSON.stringify(b).includes('iVBORw'));
  assert.equal(s.get('W4522'),null);
  time+=7200001;assert.equal(s.get('W4521'),null);assert.equal(s.list().ready,0);
});
test('广场目录只按已知 W 号回读，外部索引失败时保留已知的公开版本，撤稿后不再列为可读',async t=>{
  const s=createShelf({sample,delay:1,canWork:()=>true,load:async id=>result(sample.items.find(p=>p.ref===id))});
  t.after(s.stop);
  const d=s.withDirectory({lookup:async()=>{throw Error('index offline');}});
  const a=await d.lookup(['W4521','W4530']);
  assert.equal(a.length,1);a[0].title='changed';
  assert.equal((await d.lookup(['W4521']))[0].title,'题名1');
  await assert.rejects(d.lookup(['W4530']),/index/);
  s.warm();await settle(s);
  assert.equal(s.list().ready,3);
  s.remember({items:[{...sampleCard(1),retracted:true}]});
  assert.equal(s.get('W4521'),null);assert.equal(s.list().ready,2);
});
test('新版不提供服务端自动抓取、封面或旧可读缓存入口',async t=>{
  const {base,calls,post}=await require('./http-fixture.cjs').service(t);
  for(const endpoint of ['readable','cover/W1234.png'])assert.equal((await fetch(base+'/api/'+endpoint)).status,404);
  assert.equal((await post('search',{refs:['W1234'],mode:'rules'})).status,400);
  assert.equal(calls.length,0);
});
