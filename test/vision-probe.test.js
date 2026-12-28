'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {card,createRuntime}=require('../lib/vision-probe');
const {decodePNG}=require('../lib/png');
const {MODEL,ENDPOINT}=require('../lib/model');
const {shared,reply}=require('./http-fixture.cjs');
// The test endpoint sees only the encoded PNGs. Match the glyphs in each
// slot against templates after decoding, independently from the random draw.
function sample(data,i){
  const {width,rgb}=data;
  const bits=[];
  for(let y=0;y<7;y++)for(let x=0;x<5;x++)
    bits.push(rgb[3*(((2+y)*14+7)*width+(i*7+2+x)*14+7)]<80?1:0);
  return bits.join('');
}
const alphabet=Array.from({length:10},(_,i)=>sample(decodePNG(Buffer.from(card(String(i)),'base64')),0));
function read(data){
  const png=decodePNG(Buffer.from(data.split(',')[1],'base64'));
  return [0,1,2,3].map(i=>alphabet.indexOf(sample(png,i))).join('');
}
async function setup(t,codes=[]){
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pl-vision-test-'));
  t.after(()=>fs.rm(dir,{force:true,recursive:true}));
  const file=path.join(dir,'vision-probe-253.request');
  const env={PL_ADMIN_DIR:dir,QINIU_API_KEY:shared};
  const models=[];
  const transport=async(url,opts)=>{
    const body=JSON.parse(opts.body);
    assert.equal(url,ENDPOINT);
    assert.equal(opts.redirect,'error');
    assert.ok(!opts.body.includes(shared));
    models.push(body.model);
    const code=codes.shift();
    if(code===400)return new Response('image_url not supported',{status:400});
    if(code===429)return new Response('rate limited',{status:429});
    const images=body.messages[1].content.filter(x=>x.type==='image_url');
    const observations=images.map((img,i)=>({page:i+1,region:'中心',observation:code==='blank'?'0000':read(img.image_url.url)}));
    return reply({model:body.model,choices:[{message:{content:JSON.stringify({observations})}}]});
  };
  return {env,models,dir,arm:()=>fs.writeFile(file,'2.5.3'),get:()=>createRuntime(env,transport)};
}
test('没有站主请求不做图像调用，双图均正确时仅启用 1214，重启不重复测试',async t=>{
  const s=await setup(t),v=s.get();
  await v.start();assert.equal(s.models.length,0);
  await s.arm();await Promise.all([v.start(),v.start()]);
  assert.equal(v.mode(),'native');
  assert.equal(v.status().primary,'passed');
  const w=s.get();await w.start();
  assert.equal(w.mode(),'native');
  assert.deepEqual(s.models,[MODEL]);
  assert.deepEqual(await fs.readdir(s.dir),['vision-probe-253.json']);
  assert.deepEqual(JSON.parse(await fs.readFile(path.join(s.dir,'vision-probe-253.json'),'utf8')),
    {primary:'passed',fallback:'not-tested'});
});
test('上游明确不接受图片或未读出数字时只另试一次图像模型',async t=>{
  for(const state of [400,'blank']){
    const s=await setup(t,[state]),v=s.get();
    await s.arm();await v.start();
    assert.equal(v.mode(),'qwen');
    assert.equal(v.status().primary,state===400?'unsupported':'mismatch');
    assert.deepEqual(s.models,[MODEL,'qwen2.5-vl-72b-instruct']);
  }
});
test('两次未通过或限流均禁用，暂停期间的请求不会在后续重启触发',async t=>{
  for(const state of [[429],['blank','blank']]){
    const n=state.length,s=await setup(t,state),v=s.get();
    await s.arm();await v.start();
    assert.equal(v.mode(),'');assert.equal(v.status().state,'failed');
    assert.equal(s.models.length,n);
  }
  const paused=await setup(t);
  paused.env.PL_SHARED_OFF='1';
  await paused.arm();await paused.get().start();
  paused.env.PL_SHARED_OFF='0';
  await paused.get().start();
  assert.equal(paused.models.length,0);
});
