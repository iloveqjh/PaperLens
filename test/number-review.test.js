'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {reviewNumbers}=require('../lib/number-review');

test('手算分数、百分比和截止末位的舍入边界，涵盖前后排列和中文',()=>{
  const r=reviewNumbers([
    'n/N = 2/3 (66.7%)\r\n12% (1/8)\n1 out of 8 participants (13%)',
    '本组有 30 例患者中有 9 例，占30.0％\r9 of 20 cases (45%)',
  ]);
  assert.equal(r.checked,5);
  assert.deepEqual(r.hits,[]);
});

test('明确的偏差给出原数、算式、定位和分析集核实步骤',()=>{
  const r=reviewNumbers(['','\n\n本组10人中有3人，占20%。\n47.0% (8/20) and 7 out of 20 (42%)']);
  assert.equal(r.checked,3);
  assert.equal(r.hits.length,3);
  assert.match(r.hits[0].location,/第 2 页 · 提取行 3/);
  assert.match(r.hits[0].detail,/3 ÷ 10 × 100% ≈ 30/);
  assert.match(r.hits[0].detail,/20%/);
  assert.match(r.hits[1].detail,/8 ÷ 20/);
  assert.match(r.hits[2].review,/分析集/);
});

test('截断与超出截断范围的偏差分别提示',()=>{
  const {hits}=reviewNumbers(['n/N = 2/3 (66.6%)\n2/3 (66.5%)']);
  assert.equal(hits.length,2);
  assert.match(hits[0].title,/可由截断解释/);
  assert.doesNotMatch(hits[1].title,/可由截断解释/);
});

test('不拼接相邻行，不猜分母，排除不等式、加权值、日期及置信水平',()=>{
  const r=reviewNumbers([
    '30 participants included.\n12 patients (55%).\n7/30\n40%\n30/0 (50%)',
    '6.1/100 (42%)\n< 2/10 (30%)\nweighted 2/10 (40%)\n1/25 95% CI: 0.05–0.08',
    '2025/08/02 40%\n4/1210%\n10/200 (≥3%)\n13:25, 5:20 (88%)',
  ]);
  assert.equal(r.checked,1);
  assert.deepEqual(r.hits,[]);
});

test('置信区间的顺序、同一估计量范围以及中文和英文符号',()=>{
  const r=reviewNumbers([
    'OR=1.51, 95% confidence interval (CI): 1.20–1.54\r\n风险比为1.20（95%置信区间：1.35至2.30）',
    'β=−0.11 (95% CI: −1.64 to −0.45)\n95%CI: 0.90-0.15\nRR 0.73 [95% CI 0.72, 0.76]',
  ]);
  assert.equal(r.checked,5);
  assert.equal(r.hits.length,3);
  assert.match(r.hits[0].detail,/风险比 = 1.20.*1.20 < 下限 1.35/);
  assert.match(r.hits[1].detail,/-0.11 > 上限 -0.45/);
  assert.match(r.hits[1].review,/偏差校正/);
  assert.match(r.hits[2].detail,/0.90 > 上限 0.15/);
});

test('缺少统计量标签、末位舍入重叠、尺度不同及文字干扰不报告超界',()=>{
  const r=reviewNumbers([
    'N = 19 (95% CI: 1.02 to 1.78)\nHR=0.91 (95%CI: 0.92–1.20)',
    'RR=0.20 (95% CI: 12%-23%)\nOR 1.5, adjusted for age (95% CI 1.80–2.52)',
    'OR 1.2, median time 6.0 months (95% CI: 5.3-6.5)\n95% CI: 0.2 ± 0.1',
    'Number of visits: 0 or 1 (95% CI: 11.0–19.0)',
  ]);
  assert.deepEqual(r.hits,[]);
});

test('批量上限约束，重复统计仍保留检查条数',()=>{
  assert.deepEqual(reviewNumbers([]),{checked:0,hits:[]});
  const r=reviewNumbers(['3/9 (65%)\n'.repeat(2000)]);
  assert.equal(r.checked,1000);assert.equal(r.hits.length,24);
  assert.equal(reviewNumbers(['x'.repeat(400000),'3/9 (65%)']).checked,0);
  assert.equal(reviewNumbers(Array(300).fill('').concat('3/9 (65%)')).checked,0);
});

test('按表头核对分组百分数和摘要，支持不同组名及跨行断字，不把分母不同的摘要当成对应关系',()=>{
  const base='摘要 两组共纳入 100 人，其中 64 人初次通\n过。\n材料与方法\n表 3 评估\n组别 人数 通过 未通过 通过率\n对照 50 30 20 60.0%\n干预 50 42 8 80.0%';
  const check=s=>require('../lib/number-review').reviewNumbers([s]).hits;
  assert.equal(check(base).length,2);
  assert.equal(check(base.replace('64 人','72 人').replace('80.0','84.0')).length,0);
  assert.equal(check(base.replace('100 人','200 人')).length,1);
  assert.equal(check(base.replace('42 8','42 10')).length,0);
  assert.equal(check(base.replace('表 3','加权估计 表 3')).length,0);
});
