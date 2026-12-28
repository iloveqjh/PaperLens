'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {directory,parse,groupInstitutions}=require('../lib/catalog');
const {createDiscovery,openRecord}=require('../lib/discover');
const {schools,campuses}=directory();
const byName=name=>schools.find(s=>s.name===name);
const thu=byName('清华大学'),pku=byName('北京大学'),ordinary=byName('首都医科大学');
const person=(s,name='Hua Li',dept='Computer Science')=>({
  author:{display_name:name},
  institutions:[{id:'https://openalex.org/'+s.oid,country_code:s.cc,display_name:s.en}],
  affiliations:[{institution_ids:[s.oid],raw_affiliation_string:dept+', '+s.en}]
});
const work=(id,...authors)=>({id:'W'+id,doi:'10.1234/test.'+id,title:'Paper '+id,
  authorships:authors,publication_date:'2024-01-01',type:'article',primary_topic:{field:{id:'17'}}});
function server(get){
  const calls=[];
  const transport=async url=>{
    calls.push(url);
    const rows=get(url.searchParams);
    const offset=20*(Number(url.searchParams.get('page'))-1);
    return Response.json({meta:{count:rows.length},results:rows.slice(offset,offset+20)});
  };
  return {...createDiscovery({env:{},transport}),calls};
}

test('分类目录能回查到学校和唯一的 OpenAlex 机构，选校与分组只能取交集',async()=>{
  assert.equal(campuses.length,147);
  for(const [group,n] of [['985',39],['211',115],['双一流',147]]){
    const {members,missing}=groupInstitutions(group);
    assert.equal(missing,0);
    assert.equal(new Set(members.map(s=>s.oid)).size,n);
    assert.ok(members.every(s=>campuses.some(c=>c.id===s.id&&c.name===s.name&&c.flags.includes(group))));
  }
  const d=server(()=>[work(1,person(ordinary)),work(2,person(pku)),work(3,person(thu))]);
  for(const opts of [{campusGroup:'全部'},{campusGroup:'985',schoolId:ordinary.id},{country:'US'},
    {schoolId:byName('大连开放大学').id},{via:'epmc'},{campusGroup:'211',page:2,cursor:'wrong'}]){
    await assert.rejects(d.search({...opts,browse:true}));
  }
  assert.equal(d.calls.length,0);
  const data=await d.search({browse:true,campusGroup:'985',schoolId:thu.id,kind:'article',field:'17'});
  assert.deepEqual(data.items.map(r=>r.campusName),['清华大学']);
  assert.ok(d.calls[0].searchParams.get('filter').split(',').includes('institutions.id:'+thu.oid));
  assert.equal(data.items[0].campusId,thu.id);
  assert.deepEqual(data.items[0].campuses,[{id:thu.id,name:thu.name}]);
});

test('校园广场只接收可核对的中国院校，拒绝混用境内非高校与国外大学、错地区及相似校名',async()=>{
  const unknown={oid:'I123',en:'Example Institute',cc:'CN'};
  const foreign={oid:'I456',en:'Example University',cc:'US'};
  const areas=['CN','HK','MO','TW'].map(cc=>schools.find(s=>s.cc===cc&&s.oid));
  const d=server(()=>[...areas.map((s,i)=>work(i,person(s))),
    work(5,person(unknown),person(foreign)),work(6),work(7,person({...thu,cc:'US'})),
    work(8,{raw_affiliation_strings:['Tsinghua University Hospital, China']}),
    work(9,person({...unknown,en:thu.en})),work(10,{raw_affiliation_strings:['School of Art, Tsinghua University, China']})]);
  const data=await d.search({browse:true});
  assert.deepEqual(data.items.map(r=>r.campusId),[...areas.map(s=>s.id),thu.id]);
  assert.equal(openRecord(work(11)).campusName,'');
  assert.deepEqual(openRecord(work(12,person(thu),person(pku),person(thu))).campuses.map(c=>c.id),[thu.id,pku.id]);
  assert.equal(openRecord(work(13,{institutions:person(thu).institutions})).campusId,thu.id);
});

test('按作者和院系筛选需同一条单位记录，非浏览模式显式分类仍核对高校',async()=>{
  const split=person(thu,'Hua Li','Art');
  split.institutions.push(...person(ordinary).institutions);
  split.affiliations.push(...person(ordinary).affiliations);
  const d=server(()=>[work(1,split),work(2,person(ordinary),person(thu,'Yun Chen')),work(3,person(thu))]);
  for(const browse of [true,false]){
    const data=await d.search({browse,author:'Hua Li',department:'计算机学院',campusGroup:'985'});
    assert.deepEqual(data.items.map(r=>r.ref),['W3']);
    assert.match(data.items[0].match,/Hua Li.*Computer Science.*Tsinghua/);
  }
  const off=createDiscovery({env:{},transport:async()=>new Response('',{status:429})});
  await assert.rejects(off.search({browse:true}),/无法改用 Europe PMC/);
  await assert.rejects(off.search({campusGroup:'985'}),/无法改用 Europe PMC/);
});

test('一条单位同时列出两校时，只有与院系直接对应的学校可通过筛选',()=>{
  const joint=person(thu);
  joint.institutions.push(...person(pku).institutions);
  joint.affiliations=[{institution_ids:[thu.oid,pku.oid],
    raw_affiliation_string:'Art, Tsinghua University; Computer Science, Peking University'}];
  const f={browse:true,department:'计算机学院'};
  assert.equal(openRecord(work(1,joint),parse({...f,schoolId:thu.id})),null);
  assert.equal(openRecord(work(1,joint),parse(f)).campusId,pku.id);
});

test('211 和双一流完整分批，跨批合著只计一次，后续页继续上页日期且不漏记录',async()=>{
  for(const campusGroup of ['211','双一流']){
    const {members}=groupInstitutions(campusGroup);
    const first=members[0],last=members.at(-1);
    const firstBatch=[],secondBatch=[];
    for(let n=1;n<=57;n++){
      const authors=n%9===0?[person(last),person(first)]:[person(n%2?first:last)];
      const item=work(n,...authors);
      item.publication_date=new Date(Date.UTC(2024,5,1-n)).toISOString().slice(0,10);
      if(n%2||n%9===0)firstBatch.push(item);
      if(n%2===0||n%9===0)secondBatch.push(item);
    }
    const allIds=new Set();
    const d=server(p=>{
      const ids=p.get('filter').split(',').find(i=>i.startsWith('institutions.id:')).split(':')[1].split('|');
      assert.ok(ids.length<=100);
      ids.forEach(id=>allIds.add(id));
      return ids.includes(first.oid)?firstBatch:secondBatch;
    });
    let cursor='*';
    const refs=[];
    for(let page=1;page<=3;page++){
      const data=await d.search({browse:true,campusGroup,page,cursor});
      refs.push(...data.items.map(i=>i.ref));
      cursor=data.next;
      assert.equal(data.more,page<3);
      assert.equal(data.countEstimated,true);
    }
    assert.equal(allIds.size,members.length);
    assert.deepEqual(refs,Array.from({length:57},(_,i)=>'W'+(i+1)));
  }
});

test('仅返回索引明确标记开放获取的 HTTPS PDF，缺失、冲突及带凭据的链接留空',()=>{
  const url='https://example.org/paper.pdf';
  const row={...work(1,person(thu)),open_access:{is_oa:true},best_oa_location:{is_oa:true,pdf_url:url}};
  assert.equal(openRecord(row).pdfUrl,url);
  assert.equal(openRecord({...row,best_oa_location:null,primary_location:row.best_oa_location}).pdfUrl,url);
  for(const patch of [{open_access:{is_oa:false}},{best_oa_location:{is_oa:false,pdf_url:url}},
    {best_oa_location:{is_oa:true,pdf_url:'http://example.org/paper.pdf'}},
    {best_oa_location:{is_oa:true,pdf_url:'https://user@example.org/paper.pdf'}},
    {best_oa_location:{is_oa:true,landing_page_url:url}}]){
    assert.equal(openRecord({...row,...patch},parse({browse:true})).pdfUrl,'');
  }
});
