'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {job}=require('../lib/job');
const {runAnalysis}=require('../lib/analyze');
const {runSearch}=require('../lib/online');
const {makeDemoTexture}=require('../lib/images');
const {payload}=require('../lib/model');

const flags={fullText:true,allowExcerpts:true};
const upload=(path,text)=>({path,data:Buffer.from(text).toString('base64')});
const local=files=>runAnalysis({source:'local',files,...flags},()=>{});

test('上传批量正文保留每份末行和独立行号，图表仅规则，损坏的 PDF 与知网题录不作全文',async()=>{
  const files=[
    upload('this-study.md','Introduction\nFirst report.\nReferences\nEnd of alpha'),
    upload('data.csv','a,b\n1,2\n2,3\n3,4\n4,5\n5,6\n6,7'),
    upload('images/plot.png',makeDemoTexture(80,60)),
    upload('another-study.txt','Introduction\nSecond report.\nReferences\nEnd of beta'),
    upload('bad.pdf','broken PDF'),
    upload('仅题录-01.txt','仅题录，未包含论文全文。\n题名：论文甲'),
  ];
  const view=await job('local',{source:'local',files,...flags},()=>{},AbortSignal.timeout(20000));
  assert.equal(view.items.length,6);
  assert.deepEqual(Object.keys(view._fullPapers),view.items.map(i=>i.paper));
  assert.ok(!view._fullPaper&&!view._reviewExcerpts);
  const doc=name=>view._fullPapers[view.items.find(i=>i.title===name).paper];
  assert.match(doc('this-study.md').text,/^\[MD 提取行\]\n1\| Introduction[\s\S]*4\| End of alpha$/);
  assert.doesNotMatch(doc('this-study.md').text,/beta/);
  assert.match(doc('another-study.txt').text,/^\[TXT 提取行\]\n1\| Introduction[\s\S]*4\| End of beta$/);
  assert.doesNotMatch(doc('another-study.txt').text,/alpha/);
  for(const name of ['data.csv','plot.png'])assert.match(doc(name).reason,/仅做规则/);
  assert.match(doc('仅题录-01.txt').reason,/仅题录/);
  assert.equal(view.items.find(i=>i.title==='仅题录-01.txt').coverage.textChars,0);
  for(const name of ['data.csv','plot.png','bad.pdf','仅题录-01.txt']){
    assert.ok(doc(name).reason);
    assert.equal(doc(name).text,'');
  }
});

test('批量中超限或摘要文稿不连累其他文稿，十份上限和单篇旧结构保留',async()=>{
  const files=Array.from({length:10},(_,i)=>upload(i+'.txt','Introduction\nResults\nReferences\nEnd '+i));
  files[2]=upload('2.txt','Abstract\nSummary only.');
  files[6]=upload('6.txt','正文中文'.repeat(12000));
  const view=await local(files);
  assert.equal(Object.keys(view._fullPapers).length,10);
  assert.match(view._fullPapers.P003.reason,/摘要/);
  assert.match(view._fullPapers.P007.reason,/120000/);
  assert.doesNotMatch(view._fullPapers.P007.reason,/节选/);
  assert.match(view._fullPapers.P010.text,/End 9$/);
  assert.equal((await local([files[0]]))._fullPaper.text,view._fullPapers.P001.text);
  const over=await local([...files,upload('10.txt','A report')]);
  assert.ok(!over._fullPapers&&!over._fullPaper&&!over._reviewExcerpts);
  const rules=await runAnalysis({source:'local',files,fullText:true},()=>{});
  assert.ok(!rules._fullPapers&&!rules._fullPaper&&!rules._reviewExcerpts);
});

test('广场与 DOI 混合批次去重后按实际论文编号交给单篇模型，受限论文隔离',async()=>{
  const openA='10.1234/alpha',openB='10.1234/beta',closed='10.1234/closed';
  const refs=['W100001',openA,closed,openB];
  const discovery={lookup:async ids=>ids.includes(refs[0])?[{openalex:refs[0],doi:openA,oa:true}]:[]};
  const transport=async url=>{
    const pmc=/\/(PMC\d+)\/fullTextXML$/.exec(String(url))?.[1];
    if(pmc)return new Response('<article><body><p>Results 10.</p></body><back><ref-list><ref>Final '+pmc+'</ref></ref-list></back></article>',{headers:{'Content-Type':'application/xml'}});
    return Response.json({resultList:{result:[
      {doi:openA,pmcid:'PMC767001',title:'First',isOpenAccess:'Y'},
      {doi:openB,pmcid:'PMC767002',title:'Second',isOpenAccess:'Y'},
      {doi:closed,title:'Restricted',isOpenAccess:'N',abstractText:'Not a paper.'},
    ]}});
  };
  const view=await runSearch({refs,...flags},()=>{},{transport,discovery});
  assert.deepEqual(view.items.map(p=>p.doi),[openA,closed,openB]);
  assert.match(view._fullPapers.P002.reason,/未标注开放/);
  assert.equal(view._fullPapers.P002.text,'');
  for(const index of [0,2]){
    const item=view.items[index];
    const [sent]=payload({items:[item],source:view.source,...flags,_fullPaper:view._fullPapers[item.paper]});
    assert.equal(sent.id,item.paper);
    assert.ok(sent.fullText.endsWith('Final '+item.pmc));
    assert.ok(!sent.excerpts&&!sent.abstract);
    assert.doesNotMatch(sent.fullText,/Not a paper/);
  }
  const rules=await runSearch({refs},()=>{},{transport,discovery});
  assert.ok(!rules._fullPapers&&!rules._fullPaper&&!rules._reviewExcerpts);
  assert.ok(rules.items[2].coverage.textChars>0);
});
