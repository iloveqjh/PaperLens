'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {display,runAnalysis,scanItems}=require('../lib/analyze');
const {payload,createGateway,MODEL}=require('../lib/model');
const {createPersonalGateway}=require('../lib/personal');

const flags={fullText:true,allowExcerpts:true};
const upload=text=>({path:'local-identity.markdown',data:Buffer.from(text).toString('base64')});
const config={apiBase:'https://model.example.org',model:'example',key:'fake-only-personal-1234'};
const shared='sk-'+'only-test'.repeat(2);
function article(doc){
  const state={items:[{_doc:doc,title:'演示',version:'开放PDF · 待刊稿',abstract:'Short abstract',files:{},_files:[],errors:[]}],review:{mode:'规则'}};
  const {media}=scanItems(state);
  return {...display(state,{...flags,source:'selection'},media),...flags};
}
const paper=()=>article({file:'study.pdf',pages:['Title\nIntroduction\nOpening point','Results\nFinal analysis 41 (82%).','Table 9\nNotes 0.13\nReferences\nFinal reference'],total_pages:3});
const answer={summary:'示例',papers:[{id:'P001',scope:'信息'.repeat(240),alternative:'请检查表头',question:'分母为多少？'}]};

test('整篇按页和行发送，从引言到最后一条文献，不发送内部字段或重复摘要',()=>{
  const view=paper();
  const data=payload(view)[0];
  assert.equal(data.fullText,'[PDF 第 1 页]\n1| Title\n2| Introduction\n3| Opening point\n[PDF 第 2 页]\n1| Results\n2| Final analysis 41 (82%).\n[PDF 第 3 页]\n1| Table 9\n2| Notes 0.13\n3| References\n4| Final reference');
  assert.equal(data.format,'PDF');assert.equal(data.pageCount,3);assert.match(data.origin,/待刊/);
  assert.ok(!data.abstract&&!data.excerpts&&!view._reviewExcerpts);
  assert.ok(!JSON.stringify(data).includes('study.pdf'));
  assert.ok(!JSON.stringify(payload({...view,fullText:false})).includes('Opening point'));
  assert.throws(()=>payload({...view,allowExcerpts:false}));
  assert.throws(()=>payload({...view,items:[...view.items,...view.items]}));
  assert.equal(payload({...view,webSearch:true})[0].fullText,data.fullText);
});

test('本地整篇仅在明确选择时准备，保留表格和文献定位，清理凭据、联络方式和文件路径',async()=>{
  const text='Introduction\nStudy details\n'+
    '邮箱 private@example.org 电话: 010-77771111 学号: 12345678\n'+
    'Bearer token-never-forward api_key: sample-private-credential\n'+
    'C:\\Users\\Private\\documents.txt\nResults\nA\t19.2% \tB\nReferences\nhttps://doi.org/10.1234/example?private=value';
  const args={source:'local',files:[upload(text)]};
  for(const opts of [{},{allowExcerpts:true},{fullText:true},{fullText:true,allowExcerpts:'true'}]){
    const partial=await runAnalysis({...args,...opts},()=>{});
    assert.ok(!partial._fullPaper);
  }
  const view=await runAnalysis({...args,...flags},()=>{});
  const item=payload({...view,...flags})[0];
  assert.equal(item.format,'MD');
  assert.match(item.fullText,/7\| A\t19.2% \tB/);
  assert.match(item.fullText,/https:\/\/doi.org\/10.1234\/example/);
  assert.doesNotMatch(JSON.stringify(item),/private|example\.org|77771111|12345678|token-never|local-identity/i);
});

test('缺页、空页、只有摘要、提取不完整、UTF-8 超限时禁止以节选或摘要替代',async()=>{
  const cases=[
    [undefined,/摘要/],
    [{file:'p.pdf',pages:['Title and results',''],total_pages:2},/第 2 页/],
    [{file:'p.pdf',pages:['Text'],total_pages:5},/共 5 页/],
    [{file:'p.pdf',pages:['Abstract\nSome results.']},/摘要/],
    [{file:'p.xml',pages:['Introduction and an incomplete article'],fullText:{format:'XML',complete:false,limits:['参考文献不完整']}},/参考文献/],
    [{file:'p.txt',pages:['文字段'.repeat(14000)]},/120000/]
  ];
  let sent=0;
  const send=()=>sent++;
  for(const [doc,reason] of cases){
    const view=article(doc);
    assert.match(view._fullPaper.reason,reason);
    assert.equal(view._fullPaper.text,'');
    await assert.rejects(createGateway({transport:send}).call(shared,view,send));
    await assert.rejects(createPersonalGateway({transport:send}).call(config,view,send));
  }
  assert.equal(sent,0);
});

test('大于旧请求上限的全文进入共享和四种个人协议，拒绝后不重试',async()=>{
  const view=article({file:'long.pdf',pages:['演示研究'.repeat(9500)+'\nEnd of paper']});
  const doc=view._fullPaper;
  assert.ok(Buffer.byteLength(doc.text)>108000&&Buffer.byteLength(doc.text)<=120000);
  for(const protocol of ['shared','chat','responses','anthropic','gemini']){
    let charges=0,requests=0;
    const bodies=[];
    const transport=async(_,options)=>{
      requests++;
      bodies.push(options.body);
      const content=JSON.stringify(answer);
      if(requests>1)return new Response('Not accepted',{status:400});
      if(protocol==='gemini')return Response.json({candidates:[{content:{parts:[{text:content}]}}]});
      if(protocol==='anthropic')return Response.json({content:[{type:'text',text:content}]});
      if(protocol==='responses')return Response.json({output_text:content});
      return Response.json({model:MODEL,choices:[{message:{content}}]});
    };
    const invoke=()=>protocol==='shared'?
      createGateway({transport}).call(shared,view,async n=>{charges+=n;}):
      createPersonalGateway({transport}).call({...config,protocol},view,async n=>{charges+=n;});
    const review=await invoke();
    assert.equal(review.byId.get('P001').scope.length,480);
    assert.equal(charges,1);assert.equal(requests,1);
    const req=JSON.parse(bodies[0]);
    const data=JSON.parse(req.messages?.at(-1).content??req.input??req.contents[0].parts[0].text);
    assert.equal(data.papers[0].fullText,doc.text);
    assert.ok(!bodies[0].includes(config.key)&&!bodies[0].includes(shared));
    await assert.rejects(invoke());
    assert.equal(charges,2);assert.equal(requests,2);
  }
});

test('共享全文逐篇提交，同一批只检索一次且不传正文到搜索引擎',async()=>{
  const batchSearch={}, text='专属全文材料'.repeat(3400);
  let searches=0,models=0;
  const transport=async(_,options)=>{
    const body=JSON.parse(options.body);
    if(!body.messages){
      searches++;
      assert.ok(!options.body.includes('专属全文材料'));
      return Response.json({success:true,data:{results:[{url:'https://www.equator-network.org/method/',title:'Example',content:'Reporting guidance'}]}});
    }
    const material=JSON.parse(body.messages.at(-1).content);
    assert.ok(material.papers[0].fullText.includes(text));
    assert.equal(material.references[0].id,'S1');
    models++;
    return Response.json({model:MODEL,choices:[{message:{content:JSON.stringify(answer)}}]});
  };
  const gateway=createGateway({transport});
  for(let i=0;i<2;i++){
    const view=article({file:'study.pdf',pages:[text]});
    const review=await gateway.call(shared,{...view,batchSearch,webSearch:true},async()=>{});
    assert.equal(review.knowledge.sources.length,1);
  }
  assert.equal(models,2);assert.equal(searches,1);
});

test('正文含当前个人 Key 时在计费前拒绝，模型回显凭据时不交给浏览器',async()=>{
  const view=paper();let calls=0;
  const transport=async()=>{
    calls++;
    return Response.json({choices:[{message:{content:JSON.stringify({...answer,summary:config.key})}}]});
  };
  const send=createPersonalGateway({transport});
  const before=async()=>{calls++;};
  await assert.rejects(send.call(config,{...view,_fullPaper:{...view._fullPaper,text:config.key}},before));
  assert.equal(calls,0);
  await assert.rejects(send.call(config,view,before),e=>!e.message.includes(config.key));
  assert.equal(calls,2);
});
