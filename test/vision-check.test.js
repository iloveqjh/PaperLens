'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {shared,reply}=require('./http-fixture.cjs');
const {createCheck}=require('../lib/vision-check');
const {card}=require('../lib/vision-probe');
const {observe}=require('../lib/vision');
const {MODEL}=require('../lib/model');
const images=[11,12].map(n=>({page:n,mime:'image/png',data:card(String(1000+n))}));
const call=transport=>observe({images,key:shared,mode:'native',transport});
const msg=content=>reply({model:MODEL,choices:[{message:{content}}]});

test('读图请求列出实际页码，接受明确的字符串页码及分块 JSON，丢弃没有来源的页',async()=>{
  const result=await call(async(_,input)=>{
    const parts=JSON.parse(input.body).messages[1].content;
    assert.deepEqual(JSON.parse(parts.at(-1).text.split('\n').at(-1)).observations.map(x=>x.page),[11,12]);
    const observations=[{page:1,observation:'错误序号'},{page:'第 12 页',observation:'两组'},
      {page:'11',region:'左图',observation:'最右柱'},{page:'11-12',observation:'弃用'}];
    return msg([{type:'text',text:'\x60\x60\x60json\n'},{type:'text',text:JSON.stringify({observations})+'\n\x60\x60\x60'}]);
  });
  assert.deepEqual(result.pages,[11,12]);assert.equal(result.observations[1].region,'未注明具体区域');
  assert.equal(result.observations[0].observation,'最右柱');
});
test('读图故障分类不透传服务回复，不从顺序猜测页码，拒绝密钥回显',async()=>{
  for(const [send,pattern] of [
    [()=>msg(JSON.stringify({observations:[{page:1,region:'图',observation:'一组'}]})),/页码/],
    [()=>msg(JSON.stringify({observations:[{page:11,observation:'https://invalid.example'}]})),/观察内容/],
    [()=>msg('Private prompt'),/格式/],[()=>msg(shared),/隐私/],
    [()=>new Response('Private prompt'+shared,{status:413}),/大小限制/],
    [()=>new Response('Private prompt',{status:429}),/限流/],
    [()=>msg(null),/为空/],[()=>reply({model:'other'}),/模型/]
  ]){
    let count=0;
    const row=await call(async()=>{count++;return send();});
    assert.equal(count,1);assert.equal(row.status,'failed');assert.deepEqual(row.pages,[]);
    assert.match(row.message,pattern);assert.ok(!JSON.stringify(row).includes(shared));
    assert.doesNotMatch(JSON.stringify(row),/Private prompt|invalid\.example|iVBOR/);
  }
});
test('历史图页请求超时后默认压缩，启动时只读状态，无论重启多少次均不外呼',async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pl-check-test-'));
  t.after(()=>fs.rm(dir,{force:true,recursive:true}));
  const receipt=path.join(dir,'vision-check-254.json');
  const setup=()=>createCheck({PL_ADMIN_DIR:dir});
  assert.equal(setup().status().state,'idle');
  const history={state:'done',first:'timeout',second:'not-tested',profile:'normal'};
  await fs.writeFile(receipt,JSON.stringify(history));
  for(let i=0;i<2;i++){
    const control=setup();
    assert.deepEqual(control.status(),{...history,profile:'compact'});
    assert.equal(control.profile(),'compact');assert.equal(control.start,undefined);
    assert.deepEqual(JSON.parse(await fs.readFile(receipt,'utf8')),history);
  }
  await fs.writeFile(receipt,JSON.stringify({...history,first:shared}));
  const invalid=setup();
  assert.equal(invalid.status().state,'interrupted');assert.equal(invalid.profile(),'normal');
  assert.ok(!JSON.stringify(invalid.status()).includes(shared));
});
test('正式读图容许超过 29 秒的返回，压缩后页码与尺寸不变，用户取消可中止',async t=>{
  const {decodePNG}=require('../lib/png');
  const real=AbortSignal.timeout.bind(AbortSignal);
  const deadlines=[];
  t.mock.method(AbortSignal,'timeout',ms=>{deadlines.push(ms);return real(ms);});
  const ctrl=new AbortController();
  let calls=0;
  const transport=async(_,options)=>{
    calls++;
    const parts=JSON.parse(options.body).messages[1].content.filter(x=>x.type==='image_url');
    for(let i=0;i<parts.length;i++){
      const decode=s=>decodePNG(Buffer.from(s,'base64'));
      const a=decode(images[i].data),b=decode(parts[i].image_url.url.split(',')[1]);
      assert.equal(a.width,b.width);assert.equal(a.height,b.height);
    }
    if(calls>1){ctrl.abort();options.signal.throwIfAborted();}
    return msg(JSON.stringify({observations:images.map(({page})=>({page,observation:'图中数字'}))}));
  };
  const options={images,key:shared,mode:'native',profile:'compact',transport,signal:ctrl.signal};
  assert.deepEqual((await observe(options)).pages,[11,12]);
  assert.deepEqual(deadlines,[90000]);
  await assert.rejects(observe(options),{name:'AbortError'});
  assert.equal(calls,2);
});
