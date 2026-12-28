'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {service}=require('./http-fixture.cjs');
const {authorContacts,createDesk}=require('../lib/paper-desk');
const {eligible,links,parse,createFeed}=require('../lib/cnki-live');
const feed=require('../public/cnki-feed');
const paper=feed[0],url=paper.url,host=new URL(url).hostname;
test('两个广场按题名发码，卡片有作者、联系方式、原文入口和内部地址码',async t=>{
  const {post,base,calls}=await service(t);
  const ctx={esc:s=>String(s??'').replaceAll('<','&lt;'),icon:()=>'',safeUrl:String};
  const ui=vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../public/review-chat.js'),'utf8')+'\nReviewChat',ctx);
  for(const source of ['plaza','cnki']){
    const r=await(await fetch(base+'/api/'+source)).json();
    assert.ok(r.data.items.length>5);assert.ok(r.data.items.every(p=>/^PL-([A-F0-9]{4}-){2}[A-F0-9]{4}$/.test(p.code)));
    const p=r.data.items[0],facts=ui.facts({...p,authors:'<img>作者'});
    assert.match(facts,/作者/);assert.match(facts,/联系方式/);assert.match(facts,/地址码/);assert.ok(!facts.includes('<img>'));
    assert.ok(ui.downloadLink(p).includes(p.pdfUrl||p.url));
    const item=(await post('paper-code',{code:p.code.toLowerCase()})).data;
    assert.equal(item.title,p.title);
  }
  assert.equal((await post('paper-code',{code:'W1234',url:'https://example.org'})).status,400);
  assert.equal(calls.length,0);
});
test('联系方式只采用相同 DOI 的公开作者署名字段，不从摘要或其他文章取邮箱',async()=>{
  const authorList={author:[{fullName:'Test',authorAffiliationDetailsList:{authorAffiliation:[{affiliation:'University, abc@example.org'}]}}]};
  assert.equal(authorContacts({authorList})[0].email,'abc@example.org');
  assert.deepEqual(authorContacts({abstractText:'abc@example.org'}),[]);
  const d=createDesk({transport:async()=>Response.json({resultList:{result:[{doi:'10.1234/other',authorList}]}})});
  try{assert.deepEqual(await d.contacts({doi:'10.1234/test',code:'test'}),[]);}finally{d.close();}
});
const sample='<div class="paperDetail_tt">公开期刊示例</div><div class="paperDetail_author"><a onclick="clickAuthorAction(\'测试\')">测试</a></div>'+
  '<div class="paperDetail_email"><b>邮箱(Email):</b>example@example.org</div><div class="paperDetail_doi paperDetail_publicationTime"><b>出版时间：</b>2026-06-15</div>';
test('知网日期以原页为准，不采用未来日期、当前抓取时间和其他网站链接',()=>{
  assert.ok(eligible(url));assert.equal(parse(sample,url).date,'2026-06-15');
  assert.equal(parse(sample,url).contacts[0].email,'example@example.org');
  assert.equal(parse(sample,url,'2026-06-14'),null);
  assert.equal(parse(sample.replace('2026-06-15','2026-02-31'),url),null);
  assert.equal(parse(sample.replace('2026-06-15',''),url),null);
  assert.deepEqual(links('<a href="'+url+'">文章</a><a href="'+url.replace(host,'example.org')+'">其他</a>',host),[url]);
  for(const p of feed)assert.ok(eligible(p.url));
});
test('知网抓取合并并发，单个期刊失败不清空可用题录，五分钟内不重复请求',async()=>{
  let count=0,now=Date.now();
  const journal=createFeed({clock:()=>now,enabled:true,transport:async u=>{
    count++;if(count>2)throw Error('unavailable');
    return new Response(u===url?sample:'<a href="'+url+'">题名</a>',{headers:{'content-type':'text/html'}});
  }});
  try{
    const r=journal.warm();assert.equal(journal.warm(),r);await r;
    const first=journal.view();assert.equal(first.current,1);
    const n=count;await journal.warm();assert.equal(count,n);
    now+=301000;await journal.warm();const second=journal.view();
    assert.equal(second.current,0);assert.equal(second.synced,first.synced);
    assert.ok(second.items.find(x=>x.title==='公开期刊示例'));
  }finally{journal.stop();}
});

test('同一期刊首页优先补入新链接，旧链接继续保留',async()=>{
  const other=url.replace(/[a-f0-9]{32}$/,'1'.repeat(32));
  const journal=createFeed({enabled:true,transport:async u=>{
    if(!u.startsWith('https://'+host+'/'))throw Error('different journal');
    return new Response(u===other?sample:'<a href="'+url+'">原文</a><a href="'+other+'">新增</a>',{headers:{'content-type':'text/html'}});
  }});
  try{
    await journal.warm();const {items}=journal.view();
    assert.ok(items.some(p=>p.url===other));assert.ok(items.some(p=>p.url===url));
  }finally{journal.stop();}
});
