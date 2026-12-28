'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {targets,coverage}=require('../lib/vision-inventory');
const {observe,validPages}=require('../lib/vision');
const {card}=require('../lib/vision-probe');
const {MODEL}=require('../lib/model');
const key='sk-'+'synthetic'.repeat(4);
const image=card('8926');
function shots(n){return Array.from({length:n},(_,i)=>({page:i+1,mime:'image/png',data:image}));}
function packet(pages,region='图 1'){
  return {mode:'native',key,images:shots(pages),inventory:shots(pages).map(({page})=>({page,region}))};
}
const notes=rows=>rows.map(({page,region})=>({page,region,observation:'A 组 17，B 组 18',uncertainty:''}));
const reply=rows=>Response.json({model:MODEL,choices:[{message:{content:JSON.stringify({observations:notes(rows)})}}]});
const template=body=>JSON.parse(JSON.parse(body).messages[1].content.at(-1).text.split('\n').at(-1)).observations;
test('候选识别中英文编号、续表与无编号数字行，标签不带图注或指令',()=>{
  const s='表 2.3 基线\nFig. 5B. Study\nSupplementary Table 7. Details\n表 2.3 (continued)\n图1显示组别差异\nFigure 2 is a plot of values.\n续表一';
  assert.deepEqual(targets(s),['表 2.3','图 5B','表 S7','表 一']);
  assert.deepEqual(targets('n all\nMen 12 34\nWomen 51 98'),['未编号表']);
  assert.deepEqual(targets('图 3. 随意指令\n表四　结果'),['图 3','表 四']);
  assert.deepEqual(targets('匿名',{area:.35,boxes:2}),['图块 1','图块 2']);
  assert.deepEqual(targets('Table 12). Further samples were screened.\n表 2）见正文。\nFigure S1).'),[]);
  assert.deepEqual(targets('表 8 中国城市的地区分布'),['表 8']);
  assert.deepEqual(targets('Introduction\nFigure 1 is shown below.',{area:.004}),[]);
});
test('未定位、识别受限、缓存或预算缺页均不能声称全覆盖',()=>{
  const tasks=[{page:5,region:'图 1'},{page:5,region:'表 1'},{page:7,region:'图 2',reason:'缓存已满'}];
  const s=coverage(tasks,[{page:5,region:'图 1 柱形图',observation:'无法辨认'}]);
  assert.deepEqual(s.items.map(i=>i.status),['partial','missed','skipped']);
  assert.equal(s.covered,0);assert.equal(s.complete,false);assert.equal(s.missing,3);
  assert.equal(coverage().complete,false);
});
test('多批次串行发送，每批前检查会话，保留同页不同图表，反馈实际进度',async()=>{
  const options=packet(6);options.inventory.push({page:1,region:'表 3'},{page:3,region:'图 2'});
  let calls=0,active=0,verified=0;
  const progress=[];
  const result=await observe({...options,verifySession:async()=>{verified++;},progress:(n,m)=>progress.push([n,m]),
    transport:async(_,o)=>{
      assert.equal(verified,++calls);
      assert.equal(++active,1);
      assert.ok(JSON.parse(o.body).messages[1].content.filter(t=>t.type==='image_url').length<=2);
      await new Promise(r=>setTimeout(r,4));active--;
      return reply(template(o.body));
    }});
  assert.equal(calls,3);assert.deepEqual(progress.at(-1),[3,3]);
  assert.equal(result.coverage.covered,8);assert.equal(result.coverage.complete,true);
  assert.equal(result.observations.length,8);
  assert.deepEqual(result.pages,[1,2,3,4,5,6]);
  assert.doesNotMatch(JSON.stringify(result),/iVBORw0KGgo|syntheticsynthetic/);
  assert.equal(validPages({format:'PDF',visionPages:options.images,pageCount:6}).length,6);
  assert.equal(validPages({format:'PDF',visionPages:shots(49),pageCount:49}).length,0);
});
test('同页缺项只定向补读一次，补读仍漏掉的对象保留在清单上',async()=>{
  for(const missing of [false,true]){
    const options=packet(1);options.inventory.push({page:1,region:'表 2'});
    const calls=[];
    const r=await observe({...options,transport:async(_,o)=>{
      const t=template(o.body);calls.push(t.map(i=>i.region));
      return reply(calls.length===1||missing?[options.inventory[0]]:t);
    }});
    assert.deepEqual(calls,[['图 1','表 2'],['表 2']]);
    assert.equal(r.coverage.complete,!missing);
    assert.equal(r.coverage.covered,missing?1:2);
    assert.equal(r.observations.length,missing?1:2);
  }
});
test('个人接口只使用专用发送器，拒绝非本批页码与密钥回显',async()=>{
  let count=0;
  const options=packet(3);
  const result=await observe({...options,mode:'personal',model:'my-vision',
    transport:()=>{throw Error('must not use shared endpoint');},
    sendBatch:async({images,instruction,prompt,signal})=>{
      count++;
      assert.equal(signal.aborted,false);assert.equal(images[0].mime,'image/png');
      assert.ok(images[0].data.startsWith('iVBORw0KGgo'));
      assert.match(instruction,/每张图/);
      const t=JSON.parse(prompt.split('\n').at(-1)).observations;
      return JSON.stringify({observations:count===1?notes([...t,{page:3,region:'错页'}]):[{page:3,observation:key}]});
    }});
  assert.equal(result.model,'my-vision');assert.equal(count,2);
  assert.deepEqual(result.pages,[1,2]);assert.equal(result.coverage.missing,1);
  assert.doesNotMatch(JSON.stringify(result),/错页|syntheticsynthetic|iVBORw0KGgo/);
});
test('达到预算、服务限流与中止时不继续调用，保留未覆盖说明',async()=>{
  const options=packet(48);
  options.inventory.push({page:1,region:'表 13'});
  let count=0;
  const budget=await observe({...options,transport:async(_,o)=>{count++;return reply(template(o.body).slice(0,2));}});
  assert.equal(count,24);assert.match(budget.message,/批次上限/);assert.equal(budget.coverage.complete,false);
  count=0;
  const throttle=await observe({...options,transport:async()=>{count++;return new Response('',{status:429});}});
  assert.equal(count,1);assert.equal(throttle.status,'failed');assert.equal(throttle.coverage.covered,0);
  assert.match(throttle.coverage.items.at(-1).reason,/限流/);
  count=0;
  await assert.rejects(observe({...options,verifySession:()=>{if(count>0)throw Error('已退出');},
    transport:async(_,o)=>{count++;return reply(template(o.body));}}),/已退出/);
  assert.equal(count,1);
});
