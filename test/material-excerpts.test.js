'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {runAnalysis,scanItems,display}=require('../lib/analyze');
const {addTables,jatsToText}=require('../lib/online');
const {payload,MODEL,createGateway}=require('../lib/model');
const {createPersonalGateway}=require('../lib/personal');

const upload=(name,text)=>({path:name,data:Buffer.from(text).toString('base64')});
const analyze=opts=>runAnalysis({source:'local',...opts},()=>{});
function article(doc,extra={}){
  const state={items:[{_doc:doc,files:{},title:'演示文章',errors:[],_files:[],...extra}],review:{mode:'规则复核'}};
  const {media}=scanItems(state);
  return display(state,{source:'selection',allowExcerpts:true},media);
}
function excerpts(view){
  return payload({...view,allowExcerpts:true})[0].excerpts||[];
}

test('本地正文须前后两次明确许可，只传定位与清洗的短节选',async()=>{
  const files=[upload('private-file.txt',[
    'Introduction','Background text without numbers. '.repeat(150),
    'RESULTS','The cohort included 414 patients and 88 (21.3%) events.',
    'testbox@example.org https://example.org/person/private sk-'+'fake'.repeat(5)+' Bearer secret-for-fixture',
    'References','157 patients not included as observations.'
  ].join('\n'))];
  for(const allowExcerpts of [undefined,false,'true']){
    const result=await analyze({files,allowExcerpts});
    assert.ok(!Object.hasOwn(result,'_reviewExcerpts'));
    assert.ok(!JSON.stringify(payload(result)).includes('414 patients'));
  }
  const view=await analyze({files,allowExcerpts:true});
  assert.ok(!payload(view)[0].excerpts);
  const rows=excerpts(view);
  assert.match(rows[0].location,/文本 提取行 3/);
  assert.match(rows[0].text,/414 patients/);
  assert.deepEqual(Object.keys(rows[0]),['location','text']);
  assert.doesNotMatch(JSON.stringify(rows),/testbox|example\.org|fakefake|secret-for-fixture|private-file|Background text|157 patients/);
  const {_reviewExcerpts,...report}=view;
  assert.ok(!JSON.stringify(report).includes('414 patients'));
});

test('参考文献后的表头、跨页脚注和分行上标可以与结果段共同进入模型',()=>{
  const view=article({file:'paper.pdf',pages:[
    'Results\nAmong 402 patients, 53\nparticipants (13.2%) reported a change.\nReferences\nReference-only 44.5%',
    'Table 5 Adjusted analysis\nGroup | risk | P value',
    'B 1.01 (0.73-1.40) 0.071\nb',
    'bP <0.05.\nAdjusted for age.'
  ]});
  const rows=excerpts(view);
  for(const [page,pattern] of [[1,/53 participants/],[2,/Table 5/],[3,/0\.071 b/],[4,/bP <0\.05/]]){
    assert.ok(rows.some(r=>r.location.includes('第'+page+'页')&&pattern.test(r.text)));
  }
  assert.doesNotMatch(JSON.stringify(rows),/Reference-only/);
});

test('XML 数值行可关联表头与标记说明，返回定位不伪造 PDF 页码',()=>{
  const xml='<article><body><table-wrap><label>Table 8</label><table><thead><tr><th>Analysis</th><th>P value</th></tr></thead>'+
    '<tbody><tr><td>Visit</td><td>0.092<sup>a</sup></td></tr><tr><td>Follow-up</td><td>0.35</td></tr></tbody>'+
    '</table><table-wrap-foot><p>aP &lt; 0.05.</p></table-wrap-foot></table-wrap></body></article>';
  const data={pmc:'PMC123456',errors:[],_files:[],files:{}};
  addTables(xml,data);
  const view=article({file:'paper.txt',pages:[jatsToText(xml)]},data);
  const rows=excerpts(view), all=rows.map(r=>r.text).join(' ');
  assert.ok(rows.every(r=>r.location.startsWith('XML')));
  assert.match(all,/Table 8/);
  assert.match(all,/P value/);
  assert.match(all,/0\.092\s*a/);
  assert.match(all,/aP < 0\.05/);
});

test('授权表格保留人数与百分比的组合内容，明确标注的个人字段与公式不外发',async()=>{
  const file=upload('sensitive-data.tsv','姓名\t病历号\tN\tEvents (%)\t补充\n私人姓名\tMED123\t205\t32 (15.6%)\t=privateFormula(1)\n');
  const view=await analyze({files:[file],allowExcerpts:true});
  const text=JSON.stringify(excerpts(view));
  assert.match(text,/205 \| 32 \(15\.6%\)/);
  assert.doesNotMatch(text,/姓名|MED123|privateFormula|sensitive-data/);
});

test('无正文的题录不把摘要伪装成正文节选',()=>{
  const view=article(undefined,{abstract:'Only the abstract lists 562 cases.'});
  assert.equal(view._reviewExcerpts.P001.length,0);
  assert.equal(excerpts(view).length,0);
});

test('共享与自带模型使用同一组证据，单篇与十篇的请求字数受限，均不访问网络',async()=>{
  for(const n of [1,10]){
    const items=Array.from({length:n},(_,i)=>({paper:'P'+i,title:'测试论文'.repeat(45),journal:'J'.repeat(80),
      abstract:'学术摘要'.repeat(300),coverage:{textChars:34000,values:300,privateField:'never-forward'}}));
    const excerpts=Object.fromEntries(items.map(p=>[p.paper, Array.from({length:15},(_,i)=>({
      location:'PDF 第'+(i+1)+'页',text:'Data '+i+' '+('80 (23.4%) '.repeat(50))
    }))]));
    const view={source:'doi',allowExcerpts:true,_reviewExcerpts:excerpts,items,
      findings:items.flatMap(p=>[1,2,3].map(i=>({id:'E'+i,kind:'统计报告',paper:p.paper,location:'抽取位置'.repeat(45),detail:'数字'.repeat(125)})))};
    const sent=[];
    const transport=async(_url,options)=>{
      sent.push(options.body);
      const content=JSON.stringify({summary:'板式演示',papers:items.map(p=>({id:p.paper,scope:'对照'.repeat(140),alternative:'复核',question:'原始值'}))});
      return Response.json({model:MODEL,choices:[{message:{content}}]});
    };
    const shared=await createGateway({transport}).call('sk-'+'fixture'.repeat(3),view,async()=>{});
    await createPersonalGateway({transport}).call({apiBase:'https://test.example.org',protocol:'chat',model:'example',key:'test-fixture-key'},view,async()=>{});
    assert.equal(shared.byId.get('P0').scope.length,280);
    assert.equal(sent.length,2);
    assert.equal(JSON.parse(sent[0]).messages[1].content,JSON.parse(sent[1]).messages[1].content);
    for(const body of sent){
      assert.ok(body.length<=26000);
      assert.doesNotMatch(body,/never-forward|_reviewExcerpts/);
      const req=JSON.parse(body);
      const {papers}=JSON.parse(req.messages[1].content);
      assert.equal(papers.length,n);
      for(const p of papers){
        assert.ok(p.excerpts.length>=1 && p.excerpts.length<=15);
        assert.ok(p.excerpts.every(e=>e.text.length<=470));
      }
      assert.ok(req.max_tokens>800 && req.max_tokens<=4000);
    }
  }
});
