'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {locateQuotes,selectFindings}=require('../lib/trace');
const {parse}=require('../lib/model');
const {runAnalysis}=require('../lib/analyze');
const {buildPptx}=require('../lib/pptx');

test('引文必须逐行回查，唯一原文可纠正页码，重复、杜撰和改动数字不作定位',()=>{
  const doc={format:'PDF',text:'[PDF 第 1 页]\n1| Repeated title\n2| 24 of 100 (24%).\n[PDF 第 2 页]\n1| Repeated title\n2| Table   2 summary'};
  const requested=[{page:0,line:1,quote:'Repeated title'},{page:2,line:3,quote:'24 of 100 (24%)'},
    {page:1,line:2,quote:'24 of 100 (25%)'},{page:2,line:2,quote:'Table 2 summary'}, {quote:'Nothing here'},null];
  assert.deepEqual(locateQuotes(doc,requested),{requested:6,anchors:[
    {quote:'24 of 100 (24%)',location:'第 1 页 · 提取行 2'},{quote:'Table 2 summary',location:'第 2 页 · 提取行 2'}]});
  const exposed=parse(JSON.stringify({summary:'示例',papers:[{id:'P001',scope:'复算',alternative:'口径',question:'查原表',anchors:requested}]}),['P001'],'',true,doc);
  assert.equal(exposed.byId.get('P001').anchors.length,2);
  assert.ok(!JSON.stringify(exposed.byId.get('P001')).includes('Nothing here'));
});

test('批量检查互相隔离并让不同类型的候选优先进入模型',()=>{
  const rows=['标签','标签','标签','图片','比例'].map((kind,id)=>({paper:'P001',id,kind}));
  rows.push({paper:'P001',kind:'引文',relatedPaper:'P002',id:5},{paper:'P001',background:true,kind:'文字',id:6},{paper:'P002',kind:'图表',id:7});
  assert.deepEqual(selectFindings(rows,'P001').map(r=>r.id),[0,3,4,1,2]);
});

test('真实入口对合成文稿复算，报告带原文件校验值，PPT 保留通过核对的引文',async()=>{
  const r=await runAnalysis({source:'local',files:[{path:'case.txt',data:Buffer.from('Study results\n10/100 (16%)\nEnd of article.').toString('base64')}],allowExcerpts:true,fullText:true},()=>{});
  const p=r.items[0];
  assert.ok(r.findings.some(f=>f.kind==='数值复算'));
  assert.equal(p.audit.numeric,1);
  assert.match(p.audit.sha256,/^[a-f0-9]{64}$/i);
  p.aiFullText={chars:45};
  p.aiReview={scope:'比例复算',alternative:'口径不同',question:'核对样本',...locateQuotes(r._fullPaper,[{quote:'10/100 (16%)'}])};
  delete r._fullPaper;
  const slides=buildPptx(r);
  assert.ok(slides.buffer.length>1000);
  assert.equal(p.aiReview.anchors[0].location,'提取行 2');
});

test('全篇引文全部无法定位时移除模型编造的结论和假定原数，部分匹配标出数量',()=>{
  const d={format:'PDF',text:'[PDF 第 1 页]\n1| Original row\n2| No patient count provided.'};
  const raw=anchors=>JSON.stringify({summary:'人数是 202',papers:[{id:'P001',scope:'人数是 202',alternative:'或为 203',question:'核对 202？',anchors}]});
  const bad={page:1,line:1,quote:'202 participants'};
  const missing=parse(raw([bad]),['P001'],'',true,d);
  assert.doesNotMatch(JSON.stringify([missing.summary,missing.byId.get('P001')]),/202|203/);
  assert.match(missing.summary,/无法核实/);
  const mixed=parse(raw([bad,{page:1,line:1,quote:'Original row'}]),['P001'],'',true,d);
  assert.match(mixed.summary,/1 \/ 2/);assert.match(mixed.byId.get('P001').scope,/待核实/);
});
