'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {compareCaptions}=require('../lib/cross-captions');
const {analyze}=require('../lib/integrity');
const section='2.7. Observations\nAt 8 h after baseline the data were recorded\nas plotted (Figures 9(c)–9(d)).';
const legend='Figure 9: Outcomes.\n(c) Values at 11 hours. (d) Equivalent chart.';
const sample=pages=>({file:'sample.pdf',sha256:'1'.repeat(64),pages,warnings:[],total_pages:pages.length});

test('正文、续行引用与独立分图说明之间核对唯一时点，保留两页两行和章节',()=>{
  const result=analyze([sample([section,legend])],['P009']);
  const h=result.findings.find(x=>x.kind==='图表时点');
  assert.equal(result.summary.captionFlags,1);
  assert.equal(h.paper,'P009');
  assert.match(h.location,/第 2\.7 节 · 第 1 页 · 提取行 2 · 引用行 3 ↔ 第 2 页 · 提取行 2 · 图 9c/);
  assert.match(h.detail,/8 h.*11 hours/);
  assert.match(h.review,/原始记录/);
  assert.equal(h.priority,true);
});
test('中英文表注及合并图注的不同时间单位、直接分图引用、XML 位置',()=>{
  const matches=compareCaptions(['观察于3小时后进行（表7）。\n表7：在6小时后观察。']);
  assert.equal(matches.length,1);
  assert.match(matches[0].detail,/3小时.*6小时/);
  assert.equal(compareCaptions(['Observed at 1 day (Table 2).','Table 2: Readings at 24 hours.']).length,0);
  const xmldoc=sample(['At 8 h the chart was read (Fig. 12d).\nFigure 12\nA report. (c–d) Measured at 16 h.']);
  xmldoc.fullText={format:'XML'};
  const cross=analyze([xmldoc]).findings.find(x=>x.kind==='图表时点');
  assert.match(cross.location,/XML 提取行 1 ↔ XML 提取行 3/);
  assert.doesNotMatch(cross.location,/第 1 页/);
});
test('条件、分图或时间不明确时不验证，不为多时点、单位换算或持续时长报错',()=>{
  for(const [a,b] of [
    [section,legend.replace('11 hours','480 minutes')],
    [section,legend.replace('11 hours','6 and 11 hours')],
    [section,legend.replace('11 hours','6–11 hours')],
    [section,legend.replace('11 hours','11 hours after enrolment')],
    [section,legend.replace('at 11 hours','for 11 hours')],
    [section,legend.replace('Equivalent chart','Measured at 8 hours')],
    [section.replace('8 h','8 h, 10 h'),legend],
    [section.replace('9(c)–9(d)','9(c)–9(d) and 9(e)'),legend],
    [section.replace('9(c)–9(d)','9(e)'),legend],
    [section.replace('9(c)–9(d)','9'),legend],
    [section.replace('9(c)–9(d)','10(c)'),legend],
    [section,legend+'\n'+legend],
    [section.replace('8 h after baseline','about 8 h'),legend],
  ])assert.deepEqual(compareCaptions([a,b]),[],a+'\n'+b);
});
test('续图的重复标签与相同分图条件对照，排除联合处理、非图表段落和前置分图号',()=>{
  const page='Relative score\n0.0\n1.0\n2.0\nxxAB\nxxRT\nxxRT\n(m)\nFigure 13: Continued.';
  const description='Figure 13: Study.\n(m) Effect of AB52133 on outcome. (n) Other group.';
  const matches=compareCaptions([page,description]);
  assert.equal(matches.length,1);
  assert.equal(matches[0].label,'图 13m');
  assert.match(matches[0].detail,/xxAB、xxRT.*AB52133/);
  assert.equal(matches[0].one.line,5);
  assert.equal(matches[0].last.line,7);
  assert.equal(matches[0].two.page,2);
  assert.match(matches[0].review,/提取错序/);
  for(const [a,b] of [
    [page,description.replace('AB52133','xxRT and AB52133')],
    [page,description.replace('AB52133','xxRT')],
    [page,description.replace('(m)','(n)')],
    [page,description.replace('13','113')],
    [page.replace('0.0\n1.0',''),description],
    ['(l)\n'+page,description],
    [page.replace('xxAB','xxRT'),description],
    [page.replace('xxAB','AB52133'),description],
  ])assert.deepEqual(compareCaptions([a,b]),[]);
});
