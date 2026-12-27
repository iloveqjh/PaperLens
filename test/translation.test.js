'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {Readable}=require('node:stream');
const {EventEmitter}=require('node:events');
const {acceptable,createTranslations}=require('../lib/translation');
const {createApp}=require('../server');
const titles=require('../data/zh-titles.json');
const [ref,row]=Object.entries(titles).find(([,v])=>/[a-z]{3}/i.test(v.source));

test('翻译仅取已登记题录的指定字段，拒绝混入未知编号，限制标题与摘要批量',async()=>{
  const calls=[];
  const tr=createTranslations({},{
    async run(texts){calls.push(texts);return texts.map(t=>t.startsWith('Study')?'研究 41':'摘要 62');}
  });
  const paper={ref:'W41',title:'Study 41',abstract:'Abstract 62'};
  const attach=()=>tr.attach({items:[paper,{...paper,ref:'local-file'},{ref:'W42',title:'中文文献名称'}]});
  await assert.rejects(tr.translate(['W41'],'title'));
  attach();
  for(const [ids,part] of [
    [['W41','W999'],'title'],[['local-file'],'title'],[['W41'],'body'],
    [Array(13).fill('W41'),'title'],[['W41','W42'],'abstract'],[[],'title']
  ])await assert.rejects(tr.translate(ids,part));
  assert.equal(calls.length,0);
  assert.deepEqual((await tr.translate(['W41','W41','W42'],'title')).result,{W41:'研究 41'});
  assert.deepEqual((await tr.translate(['W41'],'abstract')).result,{W41:'摘要 62'});
  assert.equal(attach().items[0].titleZh,'研究 41');
  await tr.translate(['W41'],'title');
  assert.deepEqual(calls,[[paper.title],[paper.abstract]]);
});

test('题名须与字典来源一致，未配置本机翻译时保留原文',async()=>{
  const tr=createTranslations({},null);
  const register=title=>tr.attach({items:[{ref,title}]});
  assert.equal(register(row.source).items[0].titleZh,row.zh);
  assert.deepEqual(await tr.translate([ref],'title'),{ready:false,result:{[ref]:row.zh}});
  assert.equal(register(row.source+' revised').items[0].titleZh,undefined);
  assert.deepEqual(await tr.translate([ref],'title'),{ready:false,result:{}});
});

test('译文不得增删或更改数字，异常结果不进入缓存',async()=>{
  const title='Trial 17 in 2024 with 17 people';
  assert.ok(acceptable(title,'2024 年试验 17，共 17 人'));
  for(const wrong of ['2024 年试验 17','2024 年试验 17，共 18 人','2024 年试验 17，共 17 人，分 3 组',title]){
    assert.ok(!acceptable(title,wrong));
  }
  let calls=0;
  const tr=createTranslations({},{async run(){return [++calls===1?'2024 年试验 17，共 71 人':'2024 年试验 17，共 17 人'];}});
  tr.attach({items:[{ref:'W17',title}]});
  assert.deepEqual((await tr.translate(['W17'],'title')).result,{});
  assert.equal((await tr.translate(['W17'],'title')).result.W17,'2024 年试验 17，共 17 人');
  assert.equal(calls,2);
});

test('数字保护将小数、百分比、符号和科学计数法作为整体核对',()=>{
  const title='Response rate 5.2%';
  assert.ok(acceptable(title,'应答率 ５.２ ％'));
  for(const wrong of ['应答率 2.5%','应答率 5，2%','应答率 5.2','应答率 −5.2%']){
    assert.ok(!acceptable(title,wrong));
  }
  assert.ok(acceptable('A change of -3.8%','变化 −3.8%'));
  assert.ok(!acceptable('A change of +3.8%','变化 −3.8%'));
  assert.ok(!acceptable('Estimate 1.3e-4','估计值 1.3e+4'));
});

test('本机翻译异常后暂缓重试，已收录题名仍可显示',async()=>{
  let calls=0;
  const tr=createTranslations({},{async run(){calls++;throw Error('offline');}});
  tr.attach({items:[{ref,title:row.source},{ref:'W16',title:'An uncached title'}]});
  await assert.rejects(tr.translate(['W16'],'title'),/保留原文/);
  assert.deepEqual(await tr.translate([ref,'W16'],'title'),{ready:false,result:{[ref]:row.zh}});
  assert.equal(calls,1);
});

// Exercise the real request handler in memory. No listening port or network client.
async function post(server,route,body){
  const req=Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]),{
    method:'POST',url:route,headers:{'content-type':'application/json'},socket:{remoteAddress:'127.0.0.1'}
  });
  const res=Object.assign(new EventEmitter(),{
    setHeader(){},writeHead(status){this.status=status;},end(data){this.body=JSON.parse(data.toString());}
  });
  await server.listeners('request')[0](req,res);
  return res;
}

test('/api/zh 仅接受已展示的公开题录编号，不读取或扣减共享额度，不请求供应商',async t=>{
  let requests=0;
  const server=createApp({
    // Both quota storage and the provider would use the same blocked transport.
    env:{QINIU_API_KEY:'sk-'+'offline'.repeat(5),UPSTASH_REDIS_REST_URL:'https://quota.invalid',UPSTASH_REDIS_REST_TOKEN:'offline'},
    transport:async()=>{requests++;throw Error('offline');},
    discovery:{async search(){return {items:[{ref,title:row.source,abstract:'Public abstract 73'}]};}}
  });
  t.after(()=>server.emit('close'));
  const translate=body=>post(server,'/api/zh',body);
  const base={ids:[ref],part:'title'};
  assert.equal((await translate(base)).status,400);
  const list=await post(server,'/api/discover',{browse:true});
  assert.equal(list.status,200);
  assert.equal(list.body.data.items[0].titleZh,row.zh);
  for(const extra of [{text:'Unregistered text'},{mode:'shared'},{key:'offline'},{ids:[ref,'W0']},{part:'fulltext'}]){
    assert.equal((await translate({...base,...extra})).status,400);
  }
  const ok=await translate(base);
  assert.equal(ok.status,200);
  assert.deepEqual(ok.body.data.result,{[ref]:row.zh});
  const offline=await translate({...base,part:'abstract'});
  assert.equal(offline.status,200);
  assert.deepEqual(offline.body.data,{ready:false,result:{}});
  assert.equal(requests,0);
});

test('摘要按句检查，数值不符只保留该英文句子',async()=>{
  const tr=createTranslations({},{async run(texts){
    assert.deepEqual(texts,['Evidence from 3 schools.','There were 2.5% missing.']);
    return ['来自 3 所学校的证据。','有 5.2% 缺失。'];
  }});
  tr.attach({items:[{ref:'W8',title:'A paper',abstract:'BACKGROUND Evidence from 3 schools. RESULTS There were 2.5% missing.'}]});
  const x=await tr.translate(['W8'],'abstract');
  assert.equal(x.result.W8,'背景　来自 3 所学校的证据。\nRESULTS There were 2.5% missing.');
});
