'use strict';
// Generate a reproducible example without an HTTP listener, a user account or a provider.
const fs = require('node:fs');
const path = require('node:path');
const { runAnalysis } = require('../lib/analyze');
const { buildPptx } = require('../lib/pptx');

async function main() {
  const report = await runAnalysis({source: 'demo'}, () => {});
  const {buffer} = buildPptx(report);
  const root = path.resolve(__dirname, '..', 'out');
  fs.mkdirSync(root, {recursive: true});
  const dest = fs.mkdtempSync(path.join(root, 'demo-'));
  fs.writeFileSync(path.join(dest, 'review.json'), JSON.stringify(report, null, 2) + '\n');
  fs.writeFileSync(path.join(dest, 'PaperLens-demo.pptx'), buffer);
  console.log('合成样本 · ' + report.summary);
  console.log('复核数据与 PPT 已保存到 ' + dest);
}
main().catch(err => { console.error(err.message); process.exitCode = 1; });
