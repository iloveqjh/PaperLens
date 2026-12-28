'use strict';
// Loopback only. All external traffic is replaced by fixture transports.
const {test}=require('node:test'),assert=require('node:assert/strict');
const {imageSender}=require('../lib/personal');
const {card}=require('../lib/vision-probe');
const {personal,shared,custom,reply,service}=require('./http-fixture.cjs');
const {first,preview,confirm}=require('./single-pdf.test');
const images=[4,9].map(page=>({page,mime:'image/png',data:card('582'+page)}));
const system='读取图表',prompt='逐条返回转录',apiBase='https://model.example.org';
const dataUrl=b=>'data:image/png;base64,'+b;
const imageArgs={images,instruction:system,prompt,signal:new AbortController().signal};
const assistant='{"observations":[{"page":4,"region":"图 3","observation":"A 组 55%"}]}';

for(const [protocol,path,header,systemOf,partsOf,img,textPart,answer] of [
  ['chat','/v1/chat/completions','Authorization',d=>d.messages[0].content,d=>d.messages[1].content,
    b=>({type:'image_url',image_url:{url:dataUrl(b)}}),text=>({type:'text',text}),
    {choices:[{message:{content:assistant},finish_reason:'stop'}]}],
  ['responses','/v1/responses','Authorization',d=>d.instructions,d=>d.input[0].content,
    b=>({type:'input_image',image_url:dataUrl(b)}),text=>({type:'input_text',text}),
    {status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text:assistant}]}]}],
  ['anthropic','/v1/messages','x-api-key',d=>d.system,d=>d.messages[0].content,
    b=>({type:'image',source:{type:'base64',media_type:'image/png',data:b}}),text=>({type:'text',text}),
    {stop_reason:'end_turn',content:[{type:'text',text:assistant}]}],
  ['gemini','/v1beta/models/multimodal:generateContent','x-goog-api-key',
    d=>d.systemInstruction.parts[0].text,d=>d.contents[0].parts,
    b=>({inline_data:{mime_type:'image/png',data:b}}),text=>({text}),
    {candidates:[{finishReason:'STOP',content:{parts:[{text:assistant}]}}]}]
]){
  test('个人读图 '+protocol+' 仅发指定页、指定模型与对应认证头，返回转录原文',async()=>{
    const calls=[];
    const send=imageSender({...custom,model:'multimodal',protocol,apiBase},async(url,options)=>{
      calls.push([url,options]);return reply(answer);
    });
    assert.equal(await send(imageArgs),assistant);
    assert.equal(calls.length,1);
    const [url,options]=calls[0],d=JSON.parse(options.body);
    assert.equal(url,apiBase+path);assert.equal(options.redirect,'error');assert.equal(options.method,'POST');
    assert.equal(options.signal,imageArgs.signal);
    assert.equal(options.headers[header],header==='Authorization'?'Bearer '+personal:personal);
    assert.equal(JSON.stringify(options).includes(shared),false);
    assert.equal(options.body.includes(personal),false);
    if(protocol!=='gemini')assert.equal(d.model,'multimodal');
    if(protocol==='responses')assert.equal(d.store,false);
    assert.equal(systemOf(d),system);
    assert.deepEqual(partsOf(d),[textPart('PDF 第 4 页'),img(images[0].data),textPart('PDF 第 9 页'),img(images[1].data),textPart(prompt)]);
  });
}
test('个人读图沿用公网 HTTPS 配置检查，不向接口发送误填在正文的密钥，拒绝上游回显',async()=>{
  let sent=0;
  const send=async()=>{sent++;return reply({choices:[{message:{content:personal}}]});};
  for(const apiBase of ['https://127.0.0.1','https://service.local','http://model.example.org']){
    assert.throws(()=>imageSender({...custom,apiBase},send),/公网 HTTPS/);
  }
  const read=imageSender(custom,send);
  await assert.rejects(read({...imageArgs,prompt:personal}));
  assert.equal(sent,0);
  await assert.rejects(read(imageArgs),e=>!e.message.includes(personal));
  assert.equal(sent,1);
});
const personalTarget={apiBase:custom.apiBase,model:custom.model,protocol:custom.protocol};
const consent={personalVision:true,pageConsent:'personal-pages-v1'};
const privatePreview={...preview,...consent,prepareVision:true,personalTarget};
const privateConfirm={...confirm,...custom,...consent,personalTarget};
const changed=fields=>({...privateConfirm,...fields,personalTarget:{...personalTarget,...fields}});
async function local(request){
  const doc={format:'PDF',pageCount:9,reason:'',text:first.doi+'\n[PDF 第 1 页]\n1| Private synthetic manuscript\n2| Methods.'};
  if(request.prepareVision){
    const pages=images.map(i=>({...i}));
    pages.inventory=[{page:4,region:'图 3'},{page:9,region:'表 2'}];
    doc.visionPages=pages;
  }
  return {items:[{title:'Demo',paper:'P001'}],papers:1,source:'local',findings:[],warning:'',_fullPaper:doc};
}
const outcome=text=>reply({choices:[{message:{content:JSON.stringify(text)}}]});
const review={summary:'已核对',papers:[{id:'P001',scope:'文字与图例',alternative:'版本差异',question:'请核对'}]};
test('个人流程登录与明确同意后只走个人接口，图页提取、转录与文字推理隔离，不扣共享次数',async t=>{
  const {post,calls,base,cookie}=await service(t,{engine:{local},env:{PL_VISION_MODE:'native'},handle:async(_,options)=>{
    const content=JSON.parse(options.body).messages[1].content;
    return Array.isArray(content)?outcome({observations:[
      {page:4,region:'图 3',observation:'A 组 55%'},{page:9,region:'表 2',observation:'A 组 11/20'}
    ]}):outcome(review);
  }});
  const quota=async()=> (await(await fetch(base+'/api/quota',{headers:{cookie}})).json()).data.used;
  const before=await quota();
  assert.equal((await post('analyze',privatePreview,'')).status,401);
  assert.equal((await post('analyze',{...privatePreview,pageConsent:undefined})).status,400);
  const pre=await post('analyze',privatePreview);
  assert.deepEqual(pre.visionPages,[4,9]);assert.equal(calls.length,0);
  const req={...privateConfirm,previewId:pre.previewId};
  assert.equal((await post('analyze',{...req,model:'not-confirmed'})).status,400);
  assert.equal(calls.length,0);
  assert.equal((await post('analyze',req,'')).status,401);
  const done=await post('analyze',req);
  assert.equal(done.type,'result');assert.equal(done.result.aiEnabled,true);
  assert.equal(done.result.items[0].vision.coverage.complete,true);
  assert.equal(done.result.debited,0);assert.equal(await quota(),before);assert.equal(calls.length,2);
  for(const {uri,opts} of calls){
    assert.equal(uri,custom.apiBase+'/chat/completions');
    assert.equal(opts.headers.Authorization,'Bearer '+personal);
    assert.equal(opts.body.includes(personal)||opts.body.includes(shared),false);
  }
  assert.match(calls[0].opts.body,/image_url/);assert.doesNotMatch(calls[0].opts.body,/Private synthetic manuscript/);
  assert.doesNotMatch(calls[1].opts.body,/iVBORw0KGgo|data:image/);
  const data=JSON.parse(JSON.parse(calls[1].opts.body).messages[1].content);
  assert.deepEqual(data.visionObservations.map(i=>i.page),[4,9]);
  assert.match(data.papers[0].fullText,/Private synthetic manuscript/);
  assert.doesNotMatch(JSON.stringify([pre,done]),/iVBORw0KGgo|Private synthetic manuscript/);
});
test('更换图页收件方、个人地址、模型或协议后要求重新预览，拒绝侧不外呼',async t=>{
  const {post,calls}=await service(t,{engine:{local},env:{PL_VISION_MODE:'native'},handle:async()=>outcome(review)});
  for(const [start,end] of [
    [privatePreview,{...confirm,vision:true}],
    [preview,privateConfirm],
    [privatePreview,changed({apiBase:'https://another.example.org/v1'})],
    [privatePreview,changed({model:'other'})],
    [privatePreview,changed({protocol:'responses'})]
  ]){
    const pre=await post('analyze',start);
    assert.equal(pre.type,'full-preview');
    const done=await post('analyze',{...end,previewId:pre.previewId});
    assert.equal(calls.length,0);assert.equal(done.type,'error');assert.match(done.message,/接收方|变化|重新/);
  }
});
test('个人读图服务失败时只由同一接口继续全文复核，不切换至共享通道',async t=>{
  const {post,calls}=await service(t,{engine:{local},env:{PL_VISION_MODE:'native'},handle:async(_,opts)=>{
    if(Array.isArray(JSON.parse(opts.body).messages[1].content))return new Response('private-failure',{status:429});
    return outcome(review);
  }});
  const pre=await post('analyze',privatePreview);
  const {result}=await post('analyze',{...privateConfirm,previewId:pre.previewId});
  assert.equal(result.aiEnabled,true);assert.equal(result.debited,0);
  assert.equal(result.items[0].vision.status,'failed');assert.equal(result.items[0].vision.coverage.covered,0);
  assert.equal(calls.length,2);assert.ok(calls.every(c=>c.uri===custom.apiBase+'/chat/completions'));
  assert.doesNotMatch(JSON.stringify(result),/private-failure/);
});
