'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { runAnalysis } = require('../lib/analyze');
const { buildPptx } = require('../lib/pptx');
const { getBootstrap } = require('../server');

test('离线演示重算第 9 行，保留反例并生成可读的幻灯片包', async () => {
  const report = await runAnalysis({source: 'demo'}, () => {});
  assert.equal(report.source, 'demo');
  assert.equal(report.items.length, 1);
  const finding = report.findings.find(f => f.sample?.to === 'B9');
  assert.match(finding.detail, /11\/12/);
  assert.deepEqual(finding.sample, {from:'A9', to:'B9', value:'2.54', expected:'0.54', actual:'0.55', difference:'+0.01'});
  assert.match(report.summary, /像素相同/);
  const {buffer} = buildPptx(report);
  assert.equal(buffer.subarray(0,2).toString(), 'PK');
  assert.ok(buffer.includes(Buffer.from('ppt/slides/slide6.xml')));
});

test('公开版保留方法来源，58 张卡片均能返回原发布页', () => {
  const {video, checklist} = getBootstrap();
  assert.equal(video.length, 58);
  assert.equal(checklist.length, 16);
  for (const card of video) {
    assert.equal(new URL(card.link.url).protocol, 'https:');
    assert.ok(card.fields.length >= 2);
  }
});

test('安装锁定依赖后，PDF 首页引擎可在本机初始化', async () => {
  const {PDFiumLibrary} = require('@hyzyla/pdfium');
  const pdfium = await PDFiumLibrary.init();
  try { assert.equal(typeof pdfium.loadDocument, 'function'); }
  finally { pdfium.destroy(); }
});
