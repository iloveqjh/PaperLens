'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createPlaza,readSample}=require('../lib/plaza');
const {today}=require('../lib/catalog');

test('默认广场缓存只合并同一页、同类的公开浏览，具体检索互不影响',async()=>{
  const sample={sample:true},calls=[];
  let time=Date.now();
  const p=createPlaza({search:async f=>{calls.push(f);return {items:[{ref:'W'+calls.length}]};}},{sample,clock:()=>time});
  assert.equal(p.peek(),sample);
  const first={browse:true,sort:'new',page:1};
  const all=await Promise.all(Array.from({length:15},()=>p.search(first)));
  assert.equal(calls.length,1);
  assert.ok(all.every(x=>x===p.peek()));
  for(const params of [{kind:'review'},{field:'17'},{page:2},{sort:'cited'},{oa:true}])await p.search({...first,...params});
  assert.equal(calls.length,6);
  for(let i=0;i<2;i++)await p.search({...first,author:'Example Author'});
  assert.equal(calls.length,8);
  assert.equal(p.peek().items[0].ref,'W1');
  time+=301000;
  assert.equal(p.peek(),sample);
  assert.equal((await p.search(first)).items[0].ref,'W9');
});
test('上游暂时离线只能回显相同条件的近期记录，过期、异类和取消不误报成功',async()=>{
  let ok=true,t=Date.now();
  const p=createPlaza({async search(){if(ok)return {items:[]};throw Error('离线');}},{sample:null,clock:()=>t});
  const f={browse:true,kind:'article'};
  await p.search(f);ok=false;t+=300100;
  assert.match((await p.search(f)).notice,/缓存/);
  await assert.rejects(p.search({...f,kind:'review'}),/离线/);
  await assert.rejects(p.search(f,AbortSignal.abort()),{name:'AbortError'});
  t+=3600000;
  await assert.rejects(p.search(f),/离线/);
});
test('首屏快照保留公开出处和日期，不伪装成实时检索',()=>{
  const sample=readSample();
  if(!sample){assert.ok(today()<require('../data/plaza.json').results.at(-1).publication_date);return;}
  assert.ok(sample.sample&&sample.captured);
  assert.ok(sample.items.every((p,i)=>p.date<=today()&&(!i||sample.items[i-1].date>=p.date)&&p.doi&&p.kindId&&p.ref&&p.url.startsWith('https://doi.org/')));
  assert.equal(new Set(sample.items.map(p=>p.doi)).size,sample.items.length);
});
