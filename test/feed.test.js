'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {directory,parse,today}=require('../lib/catalog');
const {createDiscovery}=require('../lib/discover');

const work=(id,extra={})=>({
  id:'https://openalex.org/W'+id,title:'Paper '+id,doi:'https://doi.org/10.1234/Test.'+id,
  publication_date:'2024-04-02',primary_topic:{field:{id:'https://openalex.org/fields/17'}},
  authorships:[{institutions:[{id:'https://openalex.org/I99065089',country_code:'CN'}]}],type:'review',...extra
});
const alex=(results,count=results.length)=>Response.json({results,meta:{count}});
function index(respond){
  const calls=[];
  const transport=async url=>{calls.push(url);return respond(url);};
  return {...createDiscovery({env:{},transport}),calls};
}

test('学科与类型使用非空、唯一的 OpenAlex 编码及中文标签，非法输入不会发起检索',async()=>{
  const {fields,kinds}=directory();
  for(const entries of [fields,kinds]){
    assert.equal(new Set(entries.map(i=>i.id)).size,entries.length);
    assert.ok(entries.every(({id,name})=>typeof id==='string'&&id&&/\p{Script=Han}/u.test(name)));
  }
  assert.equal(fields.length,26);
  assert.equal(fields.find(i=>i.id==='17').name,'计算机科学');
  for(const k of ['article','review','preprint','book-chapter','conference-paper']){
    assert.ok(kinds.some(i=>i.id===k));
  }
  const d=index(()=>alex([]));
  for(const bad of [{field:17},{field:'17|27'},{field:'10'},{kind:'review,has_doi:true'},
    {kind:'constructor'},{kind:['review']},{from:'2024-02-30'},{from:'2024-03-01',to:'2024-02-29'}]){
    await assert.rejects(d.search(bad));
  }
  assert.equal(d.calls.length,0);
});

test('北京时间零点切换日期，未填结束日期默认今天，手动输入未来日期不能绕过上限',t=>{
  const clock=t.mock.method(Date,'now',()=>Date.parse('2025-12-31T15:59:59Z'));
  assert.equal(parse().to,'2025-12-31');
  clock.mock.mockImplementation(()=>Date.parse('2025-12-31T16:00:00Z'));
  assert.equal(parse().to,'2026-01-01');
  assert.equal(parse({to:'2100-01-01'}).to,'2026-01-01');
  assert.equal(parse({to:'2025-01-02'}).to,'2025-01-02');
  assert.throws(()=>parse({from:'2026-01-02'}),/今天/);
});

test('广场请求索引按日期倒序，复验日期、题名、DOI 并按较新记录去重',async()=>{
  const d=index(()=>alex([
    work(1),work(2,{publication_date:today()}),work(3,{publication_date:'2024-02-30'}),
    work(4,{publication_date:null}),work(5,{publication_date:'2100-12-31'}),
    work(6,{doi:null}),work(7,{title:' <i> </i> '}),work(8,{doi:'10.1234/test.1',publication_date:'2024-05-01'}),
    work(9,{primary_topic:null,type:null,publication_date:'2024-01-01'})
  ],100));
  const data=await d.search({browse:true,field:'',kind:''});
  const p=d.calls[0].searchParams;
  assert.equal(p.get('sort'),'publication_date:desc');
  assert.equal(p.get('filter'),'to_publication_date:'+today()+',has_doi:true,display_name:!null,institutions.country_code:CN|HK|MO|TW,institutions.type:education');
  assert.deepEqual(data.items.map(i=>i.ref),['W2','W8','W9']);
  assert.equal(data.more,true);
  assert.equal(data.items[2].field,'学科未标注');
  assert.equal(data.items[2].kindId,'');
  assert.equal(data.items[2].kind,'类型未标注');
  assert.equal(data.scanned,9);
});

test('学科、类型和日期合并传给 OpenAlex，过滤返回中的错类、缺类和越界记录，翻页保留条件',async()=>{
  const d=index(()=>alex([work(1),work(2,{type:'article'}),work(3,{primary_topic:null}),
    work(4,{primary_topic:{field:{id:'27'}}}),work(5,{publication_date:'2024-03-31'}),
    work(6,{publication_date:'2024-04-03'})],40));
  const data=await d.search({browse:true,field:'17',kind:'review',from:'2024-04-01',to:'2024-04-02',page:2});
  assert.equal(data.more,false);
  assert.equal(data.page,2);
  const p=d.calls[0].searchParams;
  assert.equal(p.get('page'),'2');
  assert.ok(p.get('select').split(',').includes('primary_topic'));
  assert.ok(p.get('select').split(',').includes('type'));
  for(const v of ['primary_topic.field.id:17','type:review','from_publication_date:2024-04-01','to_publication_date:2024-04-02']){
    assert.ok(p.get('filter').split(',').includes(v));
  }
  assert.deepEqual(data.items.map(i=>[i.ref,i.fieldId,i.field,i.kindId,i.kind]),[['W1','17','计算机科学','review','综述']]);
});

test('精确检索保留无 DOI 记录及索引原有被引顺序，不混用不同作者的学校与院系',async()=>{
  const school=directory().schools.find(s=>s.name==='清华大学');
  const person=(name,inst)=>({author:{display_name:name},affiliations:[{raw_affiliation_string:inst}]});
  const hit=person('Hua Li','Computer Science, Tsinghua University, China');
  const split=[person('Hua Li','Tsinghua University, China'),person('Yun Chen','Computer Science, Tsinghua University, China')];
  const d=index(()=>alex([work(1,{doi:null,authorships:[hit]}),work(2,{authorships:split}),
    work(3,{authorships:[hit],publication_date:'2024-04-05'})]));
  const data=await d.search({schoolId:school.id,country:'CN',author:'Hua Li',department:'计算机学院',
    journal:'Nature',query:'机器学习',sort:'cited',kind:'review'});
  const p=d.calls[0].searchParams;
  assert.equal(p.get('sort'),'cited_by_count:desc');
  assert.equal(p.get('search'),'machine learning');
  assert.match(p.get('filter'),/primary_location.source.issn:0028-0836/);
  assert.doesNotMatch(p.get('filter'),/has_doi|display_name:!null/);
  assert.deepEqual(data.items.map(i=>i.ref),['W1','W3']);
  assert.match(data.items[0].match,/Hua Li.*Computer Science.*Tsinghua/);
});

test('指定学科或类型时禁止改查 Europe PMC，翻页或手选来源失败也不静默更换来源',async()=>{
  const d=index(()=>new Response('',{status:429}));
  for(const filter of [{field:'17'},{kind:'book-chapter'}]){
    await assert.rejects(d.search({...filter,via:'epmc'}),/Europe PMC 不支持/);
  }
  assert.equal(d.calls.length,0);
  await assert.rejects(d.search({kind:'preprint'}),/OpenAlex.*Europe PMC 不支持/);
  await assert.rejects(d.search({via:'openalex'}),/OpenAlex/);
  await assert.rejects(d.search({page:2}),/OpenAlex/);
  assert.deepEqual(d.calls.map(url=>url.host),Array(3).fill('api.openalex.org'));
});

test('高级检索无分类条件时明确提示切换索引，Europe PMC 也须按日期过滤和翻页',async()=>{
  const row={title:'Review',doi:'10.1234/review',firstPublicationDate:'2024-02-29',
    pubTypeList:{pubType:['Journal Article','Review']}};
  const d=index(url=>url.host==='api.openalex.org'?Response.json({error:'unavailable'}):
    Response.json({hitCount:63,nextCursorMark:'next',resultList:{result:[row,
      {...row,doi:'10.1234/future',firstPublicationDate:'2100-01-01'},
      {...row,doi:'10.1234/new',firstPublicationDate:'2024-03-01'},
      {...row,doi:null,pmid:'12345'}]}}));
  const data=await d.search({browse:false});
  assert.equal(data.via,'epmc');
  assert.match(data.notice,/Europe PMC.*生物医学/);
  assert.equal(data.more,true);
  assert.deepEqual(data.items.map(i=>i.date),['2024-03-01','2024-02-29','2024-02-29']);
  assert.equal(data.items.at(-1).ref,'PMID:12345');
  assert.equal(data.items[0].kind,'综述');
  assert.equal(data.items[0].fieldId,'');
  assert.ok(d.calls[1].searchParams.get('query').includes(' TO '+today()+'] sort_date:y'));
  await d.search({browse:false,page:2,via:data.via,cursor:data.next});
  assert.equal(d.calls[2].searchParams.get('cursorMark'),'next');
});

test('索引均异常时返回可操作的简明错误，不把错误响应伪装成空列表',async()=>{
  const d=index(()=>Response.json({error:'invalid'}));
  await assert.rejects(d.search({}),/两个公开索引/);
  assert.equal(d.calls.length,2);
});
