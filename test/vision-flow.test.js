'use strict';
// Loopback only. Fake PDF reader, mailer and both upstream transports.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {MODEL,TARGET,ENDPOINT}=require('../lib/model');
const {card}=require('../lib/vision-probe');
const {shared,personal,custom,service,reply}=require('./http-fixture.cjs');
const {preview,confirm,first,file}=require('./single-pdf.test');
const cards=['1234','9876','2541'].map(card);
const note=n=>({page:1,region:'图 A',observation:'读图记录 '+n,uncertainty:'待对照图例'});
const answer=(model,data)=>reply({model,choices:[{message:{content:JSON.stringify(data)}}]});
const text=n=>first.doi+' [PDF 第 1 页]\n1| Private contents '+n+'\n2| Results and conclusions.';
const body=call=>JSON.parse(call.opts.body);
const user=call=>JSON.parse(body(call).messages[1].content);
const isImage=call=>Array.isArray(body(call).messages[1].content);
const dataUrl=n=>'data:image/png;base64,'+cards[n];
const assertPrivate=value=>assert.doesNotMatch(JSON.stringify(value),/Private contents|iVBORw0KGgo|data:image|_fullPaper|discarded-note/);

async function fixture(t,{mode='qwen',assist,model,missing=[],noImages=[]}={}){
  const reads=[];
  async function reader(request){
    reads.push(request);
    const items=(request.refs||request.files).map((_,i)=>({title:'Study '+i,paper:'P00'+(i+1)}));
    const view={items,papers:items.length,source:request.refs?'selection':'local',findings:[],warning:''};
    if(!request.allowExcerpts)return view;
    const docs=items.map((item,i)=>{
      if(missing.includes(i))return {reason:'没有全文'};
      const doc={format:'PDF',pageCount:1,text:text(i),reason:''};
      if(request.prepareVision&&!noImages.includes(i)){
        // Match the private, non-enumerable property of the real loader.
        Object.defineProperty(doc,'visionPages',{configurable:true,value:[{page:1,mime:'image/png',data:cards[i]}]});
      }
      return doc;
    });
    if(items.length===1)view._fullPaper=docs[0];
    else view._fullPapers=Object.fromEntries(items.map((item,i)=>[item.paper,docs[i]]));
    return view;
  }
  const http=await service(t,{env:{PL_VISION_MODE:mode},engine:{online:reader,local:reader},handle:async(_,opts)=>{
    const req=JSON.parse(opts.body),content=req.messages[1].content;
    if(Array.isArray(content)){
      if(assist)return assist(req);
      const image=content.find(c=>c.type==='image_url').image_url.url;
      const index=cards.findIndex((_,i)=>dataUrl(i)===image);
      return answer(req.model,{observations:[note(index),{...note(index),page:8,observation:'discarded-note'}]});
    }
    if(model)return model(req);
    const [paper]=JSON.parse(content).papers;
    return answer(req.model,{summary:'完成核对',papers:[{id:paper.id,scope:'正文',alternative:'可能是缩写',question:'图例有无注明？'}]});
  }});
  return {...http,reads};
}

test('勾选共享读图，图像助手只看内部图片，1214 只接收有效转录和完整原文，每篇扣一次',async t=>{
  const {post,calls,base,cookie,app,advance,reads}=await fixture(t);
  const pre=await post('analyze',preview);
  assert.equal(pre.type,'full-preview');
  assert.equal(reads[0].prepareVision,true);
  assert.deepEqual(pre.papers[0].visionPages,[1]);
  assert.deepEqual(pre.visionPages,[1]);assert.match(pre.visionModel,/Qwen/i);
  assertPrivate(pre);assert.equal(calls.length,0);
  assert.equal((await (await fetch(base+'/api/quota')).json()).data.used,0);
  const request={...confirm,previewId:pre.previewId,vision:true,saveHistory:true};
  const {result}=await post('analyze',request);
  assert.equal(result.aiEnabled,true);
  assert.deepEqual(calls.map(isImage),[true,false]);
  assert.equal(body(calls[0]).model,pre.visionModel.toLowerCase());
  assert.equal(body(calls[1]).model,MODEL);
  for(const c of calls){
    assert.equal(c.uri,ENDPOINT);assert.equal(c.opts.redirect,'error');
    assert.equal(c.opts.headers.Authorization,'Bearer '+shared);
    assert.ok(!c.opts.body.includes(shared));
  }
  assert.doesNotMatch(calls[0].opts.body,/Private contents/);
  assert.deepEqual(body(calls[0]).messages[1].content.filter(c=>c.type==='image_url').map(c=>c.image_url.url),[dataUrl(0)]);
  assert.doesNotMatch(calls[1].opts.body,/iVBORw0KGgo|data:image|discarded-note/);
  assert.equal(user(calls[1]).papers[0].fullText,text(0));
  assert.deepEqual(user(calls[1]).visionObservations,[note(0)]);
  assert.deepEqual(result.items[0].vision.observations,[note(0)]);
  assert.equal(result.items[0].vision.status,'ok');
  assert.equal(result.debited,1);assert.equal(result.quota.used,1);
  assert.equal((await app.accountActivity({page:1})).items[0].today.shared,1);
  const history=await (await fetch(base+'/api/history',{headers:{cookie}})).json();
  assert.equal(history.data.length,1);assertPrivate([pre,result,history]);
  assert.doesNotMatch(JSON.stringify(history),/读图记录/);
  advance(305);
  assert.equal((await post('analyze',request)).type,'error');
  assert.equal(calls.length,2);
});

test('上传预览读图服务受限，保留全文推理，未重试或二次扣费',async t=>{
  const {post,calls}=await fixture(t,{mode:'native',assist:()=>new Response('',{status:429})});
  const pre=await post('analyze',preview);
  assert.equal(pre.visionModel,TARGET);
  const {result}=await post('analyze',{...confirm,previewId:pre.previewId,vision:true});
  assert.deepEqual(calls.map(isImage),[true,false]);
  assert.ok(calls.every(c=>body(c).model===MODEL));
  assert.equal(result.items[0].vision.status,'failed');
  assert.equal(result.aiEnabled,true);assert.equal(result.debited,1);
  assert.equal(user(calls[1]).visionObservations,undefined);
  assert.equal(user(calls[1]).papers[0].fullText,text(0));
  assertPrivate(result);
});

test('规则、个人接口、未勾选与未配置的服务均不发图片，个人接口不使用站长额度',async t=>{
  const {post,review,calls,reads,advance}=await fixture(t);
  const rule=await post('analyze',{mode:'rules',files:[file]});
  assert.equal(rule.status,400);assert.equal(calls.length,0);assert.equal(reads.length,0);
  const own=await review('analyze',{files:[file],...custom});
  assert.equal(own.result.aiEnabled,true);assert.equal(own.result.debited,0);
  assert.equal(calls[0].opts.headers.Authorization,'Bearer '+personal);
  assert.equal(body(calls[0]).model,custom.model);
  for(const vision of [undefined,false]){
    const res=await review('analyze',{files:[file],mode:'shared',vision});
    assert.equal(res.result.items[0].vision.status,'off');
    assert.equal(res.result.debited,1);advance(305);
  }
  assert.equal(calls.length,3);
  for(const c of calls){
    assert.equal(isImage(c),false);assert.equal(user(c).visionObservations,undefined);
    assert.doesNotMatch(c.opts.body,/iVBORw0KGgo/);
  }
  const off=await fixture(t,{mode:'disabled'});
  const res=await off.review('analyze',{files:[file],mode:'shared',vision:true});
  assert.equal(res.result.items[0].vision.status,'unavailable');
  assert.ok(!off.reads[0].prepareVision);assert.deepEqual(off.calls.map(isImage),[false]);
});

test('重复上传多篇直接拒绝，无图 PDF 仅做文字复核',async t=>{
  const {post,calls}=await fixture(t,{noImages:[0]});
  assert.equal((await post('analyze',{...preview,files:[file,file]})).status,400);
  const pre=await post('analyze',preview);
  assert.equal(pre.visionPages,undefined);
  const {result}=await post('analyze',{...confirm,previewId:pre.previewId,vision:true});
  assert.equal(result.items[0].vision.status,'unavailable');assert.deepEqual(calls.map(isImage),[false]);
});

test('图像、模型、转录由服务端决定，拒绝客户端替换和非共享流程强制发送',async t=>{
  const {post,calls}=await fixture(t);
  assert.equal((await post('analyze',{...preview,vision:true})).status,400);
  const pre=await post('analyze',preview);
  for(const fake of [{vision:'true'},{visionModel:'client'},{visionPages:[1]},{images:[cards[1]]},
    {visionObservations:[note(2)]},{...custom,vision:true}]){
    assert.equal((await post('analyze',{...confirm,previewId:pre.previewId,vision:true,...fake})).status,400);
  }
  assert.equal(calls.length,0);
  const response=await post('analyze',{...confirm,previewId:pre.previewId,vision:true});
  assert.equal(response.result.debited,1);assert.deepEqual(calls.map(isImage),[true,false]);
});

test('一次图像读取后正文模型失败，保留图像记录，不重试',async t=>{
  const {review,calls}=await fixture(t,{model:()=>new Response('',{status:503})});
  const {result}=await review('analyze',{files:[file],mode:'shared',vision:true});
  assert.deepEqual(calls.map(isImage),[true,false]);
  assert.equal(result.aiEnabled,false);assert.equal(result.debited,1);
  assert.equal(result.items[0].vision.status,'ok');
  assert.equal(result.items.length,1);assertPrivate(result);
});
