'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {parse,decode,matches,toText}=require('../public/cnki');

const exported=[
  'RT Journal Article','SR 1','A1 甲;乙','AD 示例大学','T1 例题一','JF 示例期刊',
  'YR 2021','AB 摘要内引用 10.1234/not-this','DO 10.1234/Ab.1',
  'RT Journal Article','T1 例题二','A1 丙','AB 文献 10.1234/not-an-identifier'
].join('\r\n');

test('RefWorks 和中文字段导出按条分开，不将摘要内的 DOI 当成当前论文',()=>{
  const {rows}=parse(exported);
  assert.equal(rows.length,2);
  assert.deepEqual(rows[0],{title:'例题一',authors:'甲;乙',org:'示例大学',journal:'示例期刊',year:'2021',
    abstract:'摘要内引用 10.1234/not-this',doi:'10.1234/ab.1'});
  assert.equal(rows[1].doi,'');
  const sample=parse('SrcDatabase-来源库:期刊\nTitle-题名：中文题录\nAuthor-作者:甲\nOrgan-单位:示例大学\nSource-文献来源:示例期刊\nPubTime-发表时间:2021-06-12');
  assert.ok(matches(sample.rows[0],{title:'中文',authors:'甲',org:'大学',journal:'期刊',year:'2021'}));
  assert.ok(!matches(sample.rows[0],{year:'2022'}));
  assert.match(toText(sample.rows[0]),/^仅题录，未包含论文全文。/);
});

test('EndNote 及 NoteExpress 保留重复作者、地址、跨行摘要、第二篇题名',()=>{
  const endnote=parse('%0 Journal Article\n%T 资料\n%A 甲\n%A 乙\n%+ 示例单位\n%J 期刊\n%D 2019\n%R doi:10.1234/a\n%0 Book\n%T 另一本');
  assert.equal(endnote.rows.length,2);
  assert.equal(endnote.rows[0].authors,'甲；乙');
  assert.equal(endnote.rows[0].org,'示例单位');
  assert.equal(endnote.rows[0].doi,'10.1234/a');
  const ne=parse('{Reference Type}: Journal Article\n{Title}: 模拟题录\n{Author Address}: 测试机构\n{Abstract}: 前半\n后半\n{DOI}: https://doi.org/10.4321/xy(z)\n{Reference Type}: Thesis\n{Title}: 第二份');
  assert.equal(ne.rows.length,2);
  assert.equal(ne.rows[0].abstract,'前半 后半');
  assert.equal(ne.rows[0].org,'测试机构');
  assert.equal(ne.rows[0].doi,'10.4321/xy(z)');
});

test('RIS 排除无题名记录，识别日期与期刊，仅显式 DOI 或标准 DOI 链接可直接复核',()=>{
  const raw='TY  - JOUR\nTI  - 模拟\nAU  - 甲\nA1  - 乙\nT2  - 某刊\nPY  - 2022/5\nUR  - https://doi.org/10.1234/X\nER  -\nTY  - JOUR\nAU  - 缺题名\nER  -\nTY  - JOUR\nTI  - 第二项\nDO  - https://example.org/10.1234/test\nER  -';
  const {rows,skipped,invalid}=parse(raw);
  assert.equal(rows.length,2);
  assert.equal(rows[0].authors,'甲；乙');
  assert.equal(rows[0].year,'2022');
  assert.equal(rows[0].journal,'某刊');
  assert.equal(rows[0].doi,'10.1234/x');
  assert.equal(rows[1].doi,'');
  assert.equal(skipped,1);
  assert.equal(invalid,1);
});

test('UTF-8、UTF-16、GB18030 与带引号 CSV 或制表符文本',()=>{
  const raw='题名,作者,单位,刊名,年,摘要,DOI\r\n"实例,二","甲,乙",示例大学,期刊,2020,"第一行\n第二行""引用""",10.1234/xyz';
  for(const encoding of ['utf8','utf16le']){
    const {rows}=parse(decode(Buffer.from('\uFEFF'+raw,encoding)));
    assert.equal(rows[0].title,'实例,二');
    assert.equal(rows[0].abstract,'第一行 第二行"引用"');
    assert.equal(rows[0].doi,'10.1234/xyz');
  }
  assert.equal(decode(Uint8Array.of(0xd6,0xd0,0xce,0xc4)),'中文');
  assert.equal(parse('Title\tYear\tDOI\n示例\t2024\t').rows[0].year,'2024');
  assert.throws(()=>parse('题名,作者\n"未闭合'),/双引号/);
  assert.throws(()=>parse('没有题名'),/题名/);
  assert.throws(()=>parse('Title,Year\n'+'test,2024\n'.repeat(2001)),/2,000/);
});
