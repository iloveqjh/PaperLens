'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {build,dispatch,guard,apply,about,protocol}=require('../lib/skill-engine');
const library=require('../lib/audit-library'),model=require('../lib/model');
const {matchComparisons,visionLedger}=require('../lib/cross-review');
const {reviewNumbers}=require('../lib/number-review');
const text=['共纳入 42 人\n表 4 招募日期','第二页方法','共纳入 51 人\n表 4 按方案分析'];
const doc={text:text.map((t,i)=>'[PDF 第 '+(i+1)+' 页]\n'+t.split('\n').map((v,j)=>j+1+'| '+v).join('\n')).join('\n')};
function item(){return {verification:build(text,reviewNumbers(text))};}
test('全文路径绑定完整主指令、16 方向、58 条方法及其适用限制',()=>{
 const s=protocol(doc.text);
 assert.equal(s.guide,library['SKILL.md']);assert.equal(s.checklist,library['references/checklist.md']);
 assert.equal(Object.keys(library).length,11);assert.equal(s.methods.length,58);
 assert.ok(s.methods.every(t=>t.split('　').length>=3));assert.equal(about.axes,16);
 const a=item(),input=model.reviewInput({fullText:true,_fullPaper:doc,items:[a]},[]);
 assert.deepEqual(input.auditProtocol,s);assert.ok(input.numeric.calculations.length);
 assert.ok(input.crossPageIndex.some(x=>x[0]==='表4'));assert.equal(input.pairedStatements.length,1);
 assert.deepEqual(input.pairedStatements[0].pages,[1,3]);assert.match(input.pairedStatements[0].result,/差异/);
 assert.deepEqual(model.reviewInput({items:[a]},[]),{papers:[]});
});
test('两项定位都必须回到当前文档；不存在的行、同页、空结论不纳入跨页对照',()=>{
 const valid=matchComparisons([[1,1,3,1,'核实入组口径'],[1,1,2,4,'假行'],[1,1,1,2,'同页'],[1,1,3,1,'']],doc,x=>x);
 assert.equal(valid.length,1);assert.equal(valid[0].left,'共纳入 42 人');
 assert.equal(valid[0].right,'共纳入 51 人');
 const a=item();apply(a,[['01','已检查','暂无'],['02','已检查','第1页第2行'],['03','不适用','']]);
 assert.deepEqual(a.verification.checks.slice(0,3).map(x=>x.status),['待核原件','已检查','未反馈']);
});
test('读图转录中的分式另算；复算依据保留页和图号，未核项仍单列',()=>{
 const a=item();a.vision={observations:[{page:2,region:'表 7',observation:'11/40=22.5%'}]};
 visionLedger(a);const last=a.verification.ledger.find(l=>l.region==='表 7');
 assert.equal(last.page,2);assert.equal(last.status,'conflict');assert.match(last.computed,/27.5/);
 assert.equal(a.verification.counts.conflicts,1);assert.equal(a.vision.calculations.length,1);
 assert.equal(a.verification.counts.total,a.verification.ledger.length);
});
test('摘要和模型判断不能把假比例写为一致，分母为零不认定为通过',()=>{
 assert.equal(guard('1/3≈33.3%'),'1/3≈33.3%');
 const wrong=guard('11/40=22.5%，与文中完全一致。');
 assert.match(wrong,/复算纠错.*27.5%/);assert.doesNotMatch(wrong,/一致/);
 assert.match(guard('4/0=0%'),/分母为零/);
 const reply=model.parse(JSON.stringify({summary:'11/40=10%',papers:[{id:'P001',scope:'11/40=10%',question:'应核哪一项',alternative:'其他说明'}]}),['P001'],'',true,doc);
 assert.match(reply.summary,/复算纠错/);assert.match(reply.byId.get('P001').scope,/复算纠错/);
});
