'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {reviewNumbers}=require('../lib/number-review');

test('按列映射复算任意指标、英文字段和不同组别，不依赖指标名枚举',()=>{
  const r=reviewNumbers([
    '区域 总数 出借件数 留存件数 出借率(%)\n北区 40 33 7 82.5\n西区 35 21 14 50.0',
    'Group Total Defects Other Defect rate\nInitial batch 75 30 45 40%\nFinal batch 64 16 48 30%',
    '类别 总件数 中签数 中签率\n复试 49 7 14.3%'
  ]);
  assert.equal(r.conflicts,2);
  assert.equal(r.evaluated,9);
  assert.equal(r.unchecked,0);
  assert.match(r.hits[0].detail,/出借件数.*21 ÷ 35 .*60\.0/);
  assert.match(r.hits[1].detail,/Final batch.*16 ÷ 64 .*25\./);
  assert.equal(r.total,r.passed+r.unchecked+r.conflicts);
  assert.ok(r.ledger.every(v=>v.page>=1&&v.line>=1&&v.label&&v.observed&&v.computed));
});

test('各列有独立样本量时按列复算，保留分母来源',()=>{
  const r=reviewNumbers(['处理 (n = 24) 对照 (n=40)\n新鲜 6 (25%) 20 (55%)\n干燥 3 (12.5%) 8 (20%)']);
  assert.equal(r.evaluated,4);
  assert.equal(r.conflicts,1);
  const flag=r.ledger.find(x=>x.status==='conflict');
  assert.deepEqual(flag.refs,[{page:1,line:1}]);
  assert.match(flag.computed,/20 ÷ 40/);
});
test('跨页续表按原表号和同名列计算多列总数，重复表头不能串入别表',()=>{
  const a='表 5 各组概况\n组别 总人数 优秀 普通\n甲 20 7 13\n乙 32 9 23';
  const b='续表 5\n组别 总人数 优秀 普通\n丙 48 20 28\n合计 100 37 63';
  const r=reviewNumbers([a,b]);
  assert.equal(r.hits.length,2);
  assert.ok(r.hits.every(h=>h.location.includes('第 1 页')&&h.location.includes('第 2 页')));
  assert.ok(r.ledger.some(x=>x.status==='conflict'&&x.refs.some(p=>p.page===1)&&x.page===2));
  assert.equal(reviewNumbers([a,b.replace('续表 5','表 6 另一组')]).hits.length,0);
  assert.equal(reviewNumbers([a,b.replace('组别 总人数 优秀 普通\n','')]).hits.length,2);
  assert.equal(reviewNumbers([a,b.replace('37 63','36 64')]).hits.length,0);
});
test('样本去重后核对结局人数，交集不明或更换统计对象时不猜',()=>{
  const page1='一共抽取 350 份记录，41 份存在漏填，22 份未签字，8 份同时存在两项问题。按记录号排除上述记录。';
  const page2='最终纳入 287 份。';
  const r=reviewNumbers([page1,page2]);
  assert.equal(r.conflicts,1);
  assert.deepEqual(r.ledger[0].refs,[{page:1,line:1}]);
  assert.match(r.hits[0].detail,/350 − 41 − 22 \+ 8 = 295/);
  assert.equal(reviewNumbers([page1,page2.replace('287','295')]).hits.length,0);
  assert.equal(reviewNumbers([page1.replace('8 份同时存在两项问题。',''),page2]).hits.length,0);
  assert.equal(reviewNumbers([page1,page2.replace('份','人')]).hits.length,0);
});
test('核对均值、同尺度区间、均值标准误和整数得分，保留未知事项',()=>{
  const r=reviewNumbers([
    '实验组均值为 43.2 kg，该均值的双侧 95% 置信区间为 38.1 至 40.5 kg。',
    '独立观测，n=144，SD=3.6，SE=0.05。',
    '整体整数评分，n=7，均值=4.22。',
    '均值 42 m，95%CI 为 4.2 至 5.8 km。',
    'N= 110，满意度 88%。',
    '校正后 3/25 (23.1%)'
  ]);
  assert.equal(r.conflicts,3);assert.equal(r.hits.length,3);
  assert.ok(r.ledger.some(v=>v.status==='unknown'&&v.line===1&&v.page===5&&v.observed.includes('88%')));
  assert.ok(r.ledger.some(v=>v.status==='unknown'&&v.page===6));
  assert.equal(reviewNumbers(['独立 n=144 SD=3.6 SE=0.30','整数评分，n=7，均值=4.14。']).conflicts,0);
});
test('同句分子分母和明示算式核对，t 检验已单列不重复生成主报告',()=>{
  const r=reviewNumbers(['共纳入 140 人，其中合格 42 人，占20%。\nOf 95 participants, 19 (20%) reported a change.',
    '28 + 4 = 32， 11 × 7 = 88。\n18/30 = 60%。\nt(10)=1.2, p=.002']);
  assert.equal(r.ledger.filter(x=>x.status==='pass').length,3);
  assert.equal(r.ledger.filter(x=>x.status==='conflict').length,3);
  assert.equal(r.hits.length,2);
  assert.ok(r.ledger.some(x=>x.label==='t 检验'&&x.status==='conflict'));
});
test('百分比对应的计数只能检验可行范围，有明确不同分母时不替换',()=>{
  const r=reviewNumbers(['n=20，签收率为32.5%。','n=20，签收率为35.0%。','n=20，累计生存率为32.5%。','n=20，签收率为32.5% (13/40)']);
  assert.equal(r.conflicts,1);
  assert.equal(r.hits.length,1);
  assert.match(r.hits[0].detail,/20 .*32.5%/);
  assert.ok(r.ledger.some(v=>v.status==='unknown'&&v.page===3));
  assert.ok(r.ledger.some(v=>v.page===4&&v.status==='pass'&&v.computed.includes('13 ÷ 40')));
});
test('显式比例等式、置信区间负号和基于原始列合计的交叉核查',()=>{
  const r=reviewNumbers(['12 / 50 × 100% = 25%', '风险比＝0.90 (95% CI 0.83 to 1.05)',
    '表 7 互斥且完备的分级\n类别 总数 甲 乙 丙\n第一组 45 17 14 16']);
  assert.equal(r.evaluated,3);assert.equal(r.conflicts,2);
  assert.ok(r.hits.some(x=>x.detail.includes('24.000%')));
  assert.ok(r.hits.some(x=>x.detail.includes('相差 2')));
});
test('明细与摘要分离，先保留冲突并公开省略量',()=>{
  const r=reviewNumbers(['1/2 (50%)\n'.repeat(1400)+'9/10 (60%)']);
  assert.equal(r.evaluated,1401);assert.equal(r.clipped,true);assert.ok(r.ledger.length<=1000);
  assert.ok(r.ledger.some(x=>x.line===1401&&x.status==='conflict'));
  assert.equal(r.omitted,r.total-r.ledger.length);
  assert.ok(Buffer.byteLength(JSON.stringify(r.ledger))<180010);
});
test('分母存疑的表格和不明确的百分比留在未核对清单',()=>{
  const table='项目 人数 完成 完成率\n甲 60 30 40%\n乙 20 4 20%';
  for(const s of ['加权估计\n'+table,table+'\n注：按性别标化',table.replace('完成率','留存率')]){
    const r=reviewNumbers([s]);
    assert.equal(r.hits.length,0);assert.ok(r.unchecked>=2);
  }
});
