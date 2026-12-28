'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {review,calc,add}=require('../lib/proof');
const skill=require('../lib/skill-engine');
const doc={text:'[PDF 第 1 页]\n1| 原始客流 81\n2| 区间客流 16\n3| 组一 41\n4| 组二 30\n[PDF 第 2 页]\n1| 当日合计 102\n2| 达成率 19.75%\n3| 抽查 41+41'};
const safe=x=>x,one=['总量','sum',[2,1,'102'],[[1,1,'81'],[1,2,'16']]];
test('模型配对限定页、行、原数，程序独立重算，未核项不被覆盖',()=>{
 const rows=review([one,one,['区间','percent',[2,2,'19.75'],[[1,2,'16'],[1,1,'81']]]],doc,safe);
 assert.equal(rows.length,2);assert.equal(rows[0].status,'unknown');assert.match(rows[0].computed,/97/);
 assert.equal(rows[1].status,'unknown');
 const i={verification:skill.build(['总量'],{checked:0,unchecked:2,total:2}),audit:{},coverage:{}};
 add(i,rows);
 assert.equal(i.verification.counts.conflicts,0);assert.equal(i.verification.counts.unknown,4);
 assert.equal(i.coverage.numericChecks,0);assert.equal(i.verification.counts.suggested,2);
});
test('错误配对、乱改数字、伪造运算、不存在的行号或分母异常不执行',()=>{
 for(const bad of ['__proto__','constructor',undefined,'Math.max','sum()','*/'])
  assert.equal(review([['x',bad,...one.slice(2)]],doc,safe).length,0);
 for(const args of [[[1,1,'8'],[1,2,'16']],[[2,1,'102'],[1,2,'16']],[[1,3,'41'],[1,3,'41']],[[2,5,'102'],[1,2,'16']]])
  assert.equal(review([[...one.slice(0,3),args]],doc,safe).length,0);
 assert.equal(review([[...one.slice(0,3),[[2,3,'41'],[2,3,'41']]]],doc,safe).length,1);
 assert.equal(calc('pTwoSided',[1,900000]),undefined);assert.equal(calc('percent',[2,0]),undefined);
});
test('均差、相对变化、均方根误差、样本标准差、加权均值各自使用对应口径',()=>{
 assert.equal(calc('mae',[7,5,6,8]),2);assert.equal(calc('pairedMean',[7,5,6,8]),0);
 assert.equal(calc('rmse',[7,5,6,8]),2);assert.equal(calc('sd',[1,2,3]),1);
 assert.equal(calc('changePct',[20,16]),25);assert.equal(calc('weightedMean',[5,4,10,6]),8);
 assert.ok(Math.abs(calc('pTwoSided',[1,1])-.5)<1e-7);
});
test('有条件、时间和结论的远页均进入任务，统计自述不能证明复算',()=>{
 const a={verification:skill.build(['最少30条','结论提升'],{checked:0})};
 const p=skill.dispatch(a,{text:'[PDF 第 1 页]\n1| 基线至少30条\n[PDF 第 8 页]\n2| 结论显示效果显著'},safe);
 assert.deepEqual(p.pageTasks.map(x=>x.page),[1,8]);
 skill.apply(a,[['04','已检查','第2页都正确']]);
 assert.equal(a.verification.checks[3].status,'待核原件');
});

test('候选量即使可定位也不能直接标差异，千分位不得拆成多个操作数',()=>{
 const d={text:'[PDF 第 1 页]\n1| 航程 1,235 米\n2| 航程 1,900 米\n3| 总人数 98'};
 const row=['任意原数','sum',[1,3,'98'],[[1,1,'1,235'],[1,2,'1900']]];
 const a=review([row],d,safe);
 assert.equal(a[0].status,'unknown');assert.equal(a[0].proposal,true);
 row[3][0][2]='235';assert.equal(review([row],d,safe).length,0);
});

test('摘要仅汇总实有证据，原始模型判断在正文单列',()=>{
 const item={verification:skill.build(['第1行'],{checked:0}),aiReview:{requested:3,anchors:[{}]}};
 const s=skill.overview(item,'无依据的独立断言');
 assert.match(s,/1 \/ 3/);assert.doesNotMatch(s,/独立断言/);assert.match(s,/已算 0 项/);
});
