'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {reviewNumbers}=require('../lib/number-review');

test('规范千分位保留整串，混合小数点和歧义数字不拆分',()=>{
  const r=reviewNumbers(['4,800/12,000 (40.0%)\n3,050.25 + 150.75 = 3,201.00\n12,500/1,250,000 (1.00%)']);
  assert.equal(r.passed,3);
  assert.equal(r.unchecked,0);
  assert.ok(r.ledger.some(x=>x.computed.includes('12500 ÷ 1250000')));
  for(const token of ['1,25','1.234,00','0,625','1,2,300','2,,000','1.200.500','1,500.2.5']){
    const row=reviewNumbers([token+'/3,000 (50.0%)']);
    assert.equal(row.evaluated,0,token);
    assert.ok(row.ledger.some(v=>v.status==='unknown'&&v.observed===token));
  }
  assert.equal(reviewNumbers(['3/1,200 (0,25%)']).hits.length,0);
});
test('港口与物流宽表每项事件独立核对，不要求构成互斥分组',()=>{
  const r=reviewNumbers([
    '船次 N 返航数 返航率(%) 巡航数 巡航率(%)\n南线 2,000 100 5.0 200 15.0',
    'Region Total orders Refund count Refund rate (%) Return count Return rate (%)\nEast 42,500 4,250 10.0 8,500 22.0',
    '分区\n总订单数\n延迟数\n延迟率\n破损数\n破损率\n西南\n12,000\n1,200\n10.0\n2,400\n19.0'
  ]);
  assert.equal(r.evaluated,6);
  assert.equal(r.conflicts,3);
  assert.equal(r.unchecked,0);
  assert.ok(r.ledger.some(v=>v.line===12&&v.refs.some(p=>p.line===11)&&v.refs.some(p=>p.line===8)));
});
test('多列同名占比只在严格交替时按邻列匹配。具名列可按名称跨列',()=>{
  const r=reviewNumbers([
    '馆区 总数 借出件数 比例 报损件数 比例\n甲 1,000 200 20.0 300 31.0',
    '站点 n 重试数 成功数 成功率 重试率\nA 20,000 1,000 5,000 25.0 5.0'
  ]);
  assert.equal(r.evaluated,4);
  assert.equal(r.conflicts,1);
  for(const header of ['馆区 总数 借出件数 报损件数 比例 比例','馆区 未标注 借出件数 借出率 报损件数 报损率','馆区 借出总数 借出件数 借出率 报损总数 报损率']){
    const row=reviewNumbers([header+'\n甲 1,000 200 300 5.0 8.0']);
    assert.equal(row.hits.length,0);
    assert.ok(row.unchecked>0);
  }
  const extra=reviewNumbers(['馆区 总数 借出件数 借出率 报损件数 报损率\n甲 1,000 200 100 30 5 9']);
  assert.equal(extra.evaluated,0);
});

test('交通线路纵排列名、单位断行和逐格行值保留原始坐标',()=>{
  const s='线路\nn\n（车次）\n晚点\n次数\n（次）\n晚点\n率\n（%）\n甲\n100\n30\n50.0\n乙\n120\n20\n16.7';
  const r=reviewNumbers([s]);
  assert.equal(r.evaluated,2);
  assert.equal(r.unchecked,0);
  assert.equal(r.conflicts,1);
  assert.equal(r.ledger[0].line,13);
  assert.ok([1,11,12].every(line=>r.ledger[0].refs.some(ref=>ref.line===line)));
  assert.match(r.ledger[0].computed,/30 ÷ 100/);
});
test('零售表头带单位或裸比例，支持无组名行和小数尺度',()=>{
  const r=reviewNumbers([
    '门店 n（笔） 退货数（笔） 退货率（%）\n西区 80 12 25.0\n东区 30 12 40.0',
    '样本量 n\n发生数\n发生率\n60\n10\n8.0',
    '门店 n 发生数 比例\n北区 50 13 0.26\n东区 50 24 0.42',
    'Region N Events Percentage\nOutlet 50 15 30.0'
  ]);
  assert.equal(r.evaluated,5);
  assert.equal(r.conflicts,2);
  assert.equal(r.unchecked,1);
  assert.ok(r.ledger.some(v=>v.status==='unknown'&&v.observed==='0.42'));
  assert.match(r.hits[1].detail,/暂按百分数/);
});
test('教育项目参数纵排与单行书写，显式双侧 P 不能用单侧结果解释',()=>{
  const a='参数 值\n自由度 df\n16\nt 统计量\n2.120\n双侧 P 值\n0.025';
  const b='自由度=16，t统计量=2.120，双侧P=0.050';
  const c='df\n16\nt\n2.120\nP\n0.025';
  const r=reviewNumbers([a,b,c]);
  assert.equal(r.conflicts,1);
  assert.equal(r.passed,1);
  assert.equal(r.unchecked,1);
  assert.match(r.ledger[0].computed,/0\.0499/);
  assert.equal(r.ledger[0].line,7);
  assert.deepEqual(r.ledger[0].refs.map(v=>v.line),[3,5]);
});
test('横排列名、纵排列名、参数对调、显式不等号',()=>{
  const r=reviewNumbers([
    '项目 t 自由度 双侧P\n写作 -2.120 16 0.050\n阅读 2.120 16 0.250',
    '项目\n自由度\nt统计量\n双侧P值\n听力\n16\n2.120\n0.050',
    'df 16\nt value -2.120\ntwo-tailed p < 0.06',
    't统计量2.120\n自由度16\n双侧P0.050'
  ]);
  assert.equal(r.evaluated,5);
  assert.equal(r.conflicts,1);
  assert.equal(r.unchecked,0);
  assert.match(r.hits[0].detail,/阅读/);
});
test('不跨表、不拼残行、不重复内联 t、不将非原始率按计数核算',()=>{
  for(const s of [
    '门店 n 发生数 比例\n北区 50 13\n东区 50 24 48.0',
    '门店 n 出货数 退货率\n北区 50 13 40.0',
    '门店 n 发生数 比例\n北区 50 13 40.0\n注：加权',
    '班别 n 增长数 增长率\n一班 50 13 40.0',
    '自由度 16\nt 值 2.120\n表 2\n双侧P 0.88',
    '自由度 16\nt 值 2.120\n双侧P 0.88\n注：校正后结果',
    'df 16\nt 2.120\n单侧P 0.88',
    'df 16\nt 2.120\n双侧P 0.5e-4'
  ])assert.equal(reviewNumbers([s]).hits.length,0,s);
  assert.equal(reviewNumbers(['t(16)=2.120, p=0.025']).total,1);
});
