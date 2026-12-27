'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {parse,decode,matches,toText}=require('../public/cnki');

const exported=[
  'RT Journal Article','SR 1','A1 甲;乙','AD 示例大学','T1 例题一','JF 示例期刊',
  'YR 2021','AB 摘要内引用 10.1234/not-this','DO 10.1234/Ab.1',
  'RT Journal Article','T1 例题二','A1 丙','AB 文献 10.1234/not-an-identifier'
].join('\r\n');

test('RefWorks 和中文字段导出按条分开，不将摘要内的 DOI 当成当前论文',()=>{
  const {rows}=parse(exported);
  assert.equal(rows.length,2);
  assert.deepEqual(rows[0],{title:'例题一',authors:'甲;乙',org:'示例大学',journal:'示例期刊',year:'2021',
    abstract:'摘要内引用 10.1234/not-this',doi:'10.1234/ab.1'});
  assert.equal(rows[1].doi,'');
  const sample=parse('SrcDatabase-来源库:期刊\nTitle-题名：中文题录\nAuthor-作者:甲\nOrgan-单位:示例大学\nSource-文献来源:示例期刊\nPubTime-发表时间:2021-06-12');
  assert.ok(matches(sample.rows[0],{title:'中文',authors:'甲',org:'大学',journal:'期刊',year:'2021'}));
  assert.ok(!matches(sample.rows[0],{year:'2022'}));
  assert.match(toText(sample.rows[0]),/^仅题录，未包含论文全文。/);
});

test('EndNote 及 NoteExpress 保留重复作者、地址、跨行摘要、第二篇题名',()=>{
  const endnote=parse('%0 Journal Article\n%T 资料\n%A 甲\n%A 乙\n%+ 示例单位\n%J 期刊\n%D 2019\n%R doi:10.1234/a\n%0 Book\n%T 另一本');
  assert.equal(endnote.rows.length,2);
  assert.equal(endnote.rows[0].authors,'甲；乙');
  assert.equal(endnote.rows[0].org,'示例单位');
  assert.equal(endnote.rows[0].doi,'10.1234/a');
  const ne=parse('{Reference Type}: Journal Article\n{Title}: 模拟题录\n{Author Address}: 测试机构\n{Abstract}: 前半\n后半\n{DOI}: https://doi.org/10.4321/xy(z)\n{Reference Type}: Thesis\n{Title}: 第二份');
  assert.equal(ne.rows.length,2);
  assert.equal(ne.rows[0].abstract,'前半 后半');
  assert.equal(ne.rows[0].org,'测试机构');
  assert.equal(ne.rows[0].doi,'10.4321/xy(z)');
});

test('RIS 排除无题名记录，识别日期与期刊，仅显式 DOI 或标准 DOI 链接可直接复核',()=>{
  const raw='TY  - JOUR\nTI  - 模拟\nAU  - 甲\nA1  - 乙\nT2  - 某刊\nPY  - 2022/5\nUR  - https://doi.org/10.1234/X\nER  -\nTY  - JOUR\nAU  - 缺题名\nER  -\nTY  - JOUR\nTI  - 第二项\nDO  - https://example.org/10.1234/test\nER  -';
  const {rows,skipped,invalid}=parse(raw);
  assert.equal(rows.length,2);
  assert.equal(rows[0].authors,'甲；乙');
  assert.equal(rows[0].year,'2022');
  assert.equal(rows[0].journal,'某刊');
  assert.equal(rows[0].doi,'10.1234/x');
  assert.equal(rows[1].doi,'');
  assert.equal(skipped,1);
  assert.equal(invalid,1);
});

test('UTF-8、UTF-16、GB18030 与带引号 CSV 或制表符文本',()=>{
  const raw='题名,作者,单位,刊名,年,摘要,DOI\r\n"实例,二","甲,乙",示例大学,期刊,2020,"第一行\n第二行""引用""",10.1234/xyz';
  for(const encoding of ['utf8','utf16le']){
    const {rows}=parse(decode(Buffer.from('\uFEFF'+raw,encoding)));
    assert.equal(rows[0].title,'实例,二');
    assert.equal(rows[0].abstract,'第一行 第二行"引用"');
    assert.equal(rows[0].doi,'10.1234/xyz');
  }
  assert.equal(decode(Uint8Array.of(0xd6,0xd0,0xce,0xc4)),'中文');
  assert.equal(parse('Title\tYear\tDOI\n示例\t2024\t').rows[0].year,'2024');
  assert.throws(()=>parse('题名,作者\n"未闭合'),/双引号/);
  assert.throws(()=>parse('没有题名'),/题名/);
  assert.throws(()=>parse('Title,Year\n'+'test,2024\n'.repeat(2001)),/2,000/);
});

test('纯内存测试页面勾选、DOI 去重、按题录生成文本、重置和转义，不产生网络请求',async()=>{
  const handlers={},calls=[];
  const box={innerHTML:''};
  const ctx={
    module:{exports:{}},TextDecoder,TextEncoder,File,S:{page:'cnki'},
    document:{addEventListener:(key,fn)=>{handlers[key]=fn;},getElementById:()=>box},
    window:{addEventListener(){}},icon:()=>'',esc:x=>String(x||'').replace(/</g,'&lt;'),
    render(){},toast(){},openReview:p=>calls.push(p),
    doSearch:(kind,data)=>calls.push({kind,data})
  };
  vm.runInNewContext(fs.readFileSync(require.resolve('../public/cnki'),'utf8'),ctx);
  const c=ctx.module.exports;
  assert.match(c.page(),/https:\/\/kns.cnki.net\/kns8s\/AdvSearch/);
  handlers.input({target:{id:'ckPaste',dataset:{},value:exported+'\nRT Journal Article\nT1 <模拟>\nDO 10.1234/ab.1'}});
  await c.action('cnki-paste');
  assert.doesNotMatch(c.page(),/<模拟>/);
  assert.match(c.page(),/&lt;模拟/);
  await c.action('cnki-all');
  assert.equal(calls.length,0);
  await c.action('cnki-doi');
  assert.equal(calls[0].text,'10.1234/ab.1');
  assert.equal(calls[0].n,1);
  await c.action('cnki-meta');
  const {files,label}=calls[1];
  assert.ok(calls[1].local&&calls[1].metadataOnly);
  assert.equal(calls[1].n,1);
  assert.equal(files.length,1);
  assert.match(label,/仅题录/);
  const content=await files[0].file.text();
  assert.match(content,/例题二/);
  assert.doesNotMatch(content,/例题一/);
  await c.action('cnki-find',{i:'0'});
  assert.equal(calls[2].data.query,'例题一');
  c.reset();
  assert.doesNotMatch(c.page(),/例题二/);
});

const feed=require('../public/cnki-feed');

function plaza(){
  const handlers={},box={innerHTML:''},calls=[];
  const context={
    module:{exports:{}},CNKI_FEED:feed,TextDecoder,TextEncoder,URL,URLSearchParams,File,S:{page:'cnki'},
    document:{getElementById:()=>box,addEventListener:(key,fn)=>{handlers[key]=fn;}},
    window:{addEventListener:(key,fn)=>{handlers[key]=fn;}},
    icon:()=>'',esc:v=>String(v??'').replace(/</g,'&lt;').replace(/"/g,'&quot;'),
    paperSheet:r=>`<span class="title-cover">${r.title}</span>`,
    render(){},toast(){},openReview:p=>calls.push(p),
    ReviewChat:{copyUrl:async url=>calls.push({url}),open:async p=>calls.push(p)}
  };
  vm.runInNewContext(fs.readFileSync(require.resolve('../public/cnki'),'utf8'),context);
  return {cnki:context.module.exports,box,calls,handlers,
    input:(id,value)=>handlers.input({target:{id,value,dataset:{}}}),
    select:(ckWall,value)=>handlers.change({target:{dataset:{ckWall},value}})};
}

test('公开题录逐条保留期刊门户直达链接、题名和出版时间，重复记录已去除',()=>{
  const {byUrl}=require('../public/cnki');
  assert.ok(feed.length>=100);
  assert.equal(new Set(feed.map(p=>p.url)).size,feed.length);
  assert.equal(new Set(feed.map(p=>p.title)).size,feed.length);
  for(const [i,r] of feed.entries()){
    assert.match(r.url,/^https:\/\/[a-z0-9-]+\.cbpt\.cnki\.net\/portal\/journal\/portal\/client\/paper\/[a-z0-9]{32}$/);
    assert.equal(new Date(r.date).toISOString().slice(0,10),r.date);
    assert.ok(!i||feed[i-1].date>=r.date);
    assert.ok(r.authors&&r.journal&&r.org&&r.title);
    assert.doesNotMatch([r.title,r.authors,r.journal,r.org].join(' '),/[<>†@]/);
    assert.equal(byUrl(r.url).title,r.title);
    if(r.doi)assert.equal(byUrl('https://doi.org/'+r.doi).title,r.title);
  }
});

test('知网首屏可读、可翻页，日期范围、关键词、期刊和排序共同生效',async()=>{
  const {cnki,box,input,select}=plaza();
  const html=cnki.page();
  assert.ok(html.includes(feed[0].title)&&html.includes(feed[0].url));
  assert.match(html,/公开题录选编/);
  assert.match(html,/title-cover/);
  assert.match(html,/复制链接/);
  assert.match(html,/AI 分析/);
  assert.doesNotMatch(html,/ckPaste/);
  await cnki.action('cnki-wall-next');
  assert.ok(!box.innerHTML.includes(feed[0].title));
  select('order','asc');
  assert.ok(box.innerHTML.includes(feed.at(-1).title));
  const chosen=feed.find(r=>r.title.startsWith('大语言模型赋能国际中文教育'));
  select('journal',chosen.journal);
  select('from',chosen.date);select('to',chosen.date);
  input('ckWallQuery','云南大学 肖锐 中文教育');
  assert.ok(box.innerHTML.includes(chosen.title));
  assert.ok(!box.innerHTML.includes(feed.at(-1).title));
  select('to','2024-01-01');
  assert.match(box.innerHTML,/结束日期/);
  select('to',chosen.date);
  input('ckWallQuery','<img>');
  assert.match(box.innerHTML,/没有匹配/);
  assert.doesNotMatch(cnki.page(),/<img>/);
  await cnki.action('cnki-wall-clear');
  assert.ok(cnki.page().includes(feed[0].title));
});

test('复制和聊天使用同一篇文献，按筛选后的原始索引定位，无 DOI 仍保留可核对的题录',async()=>{
  const {cnki,input,box,calls}=plaza();
  for(const row of [feed.find(r=>!r.doi),feed.find(r=>r.doi)]){
    input('ckWallQuery',row.title);
    assert.ok(box.innerHTML.includes(row.doi?'AI 分析':'题录分析'));
    const i=box.innerHTML.match(/data-action="cnki-chat" data-source="wall" data-i="(\d+)"/)[1];
    await cnki.action('cnki-link',{i,source:'wall'});
    await cnki.action('cnki-chat',{i,source:'wall'});
    assert.equal(calls.shift().url,row.url);
    const p=calls.shift();
    assert.equal(p.url,row.url);
    assert.equal(p.title,row.title);
    assert.equal(p.doi,row.doi);
    assert.equal(p.source,'cnki');
    assert.equal(p.abstract,'');
    assert.equal(p.year,row.date.slice(0,4));
    assert.equal(cnki.byUrl(row.url+'?utm_source=share#share').url,p.url);
    assert.equal(cnki.byUrl(row.url.replace('.cnki.net/','.cnki.net.example.org/')),null);
  }
});

test('本地导入仅共享可识别的题录链接，账号重置后不再匹配，聊天栏拖入文件不被题录截获',async()=>{
  const {cnki,calls,input,handlers}=plaza();
  const url='https://kns.cnki.net/kcms2/article/abstract?dbcode=CJFD&filename=TEST01';
  input('ckPaste','题名,链接\n本地示例,'+url+'&token=private\n不可信链接,https://example.org/share');
  await cnki.action('cnki-paste');
  assert.match(cnki.page(),/未验证来源/);
  assert.doesNotMatch(cnki.page(),/token|example.org/);
  assert.equal(cnki.byUrl(url).title,'本地示例');
  assert.equal(cnki.byUrl('https://example.org/share'),null);
  await cnki.action('cnki-link',{i:'0',source:'import'});
  assert.equal(calls.shift().url,url);
  await cnki.action('cnki-chat',{i:'1',source:'import'});
  assert.equal(calls.shift().url,'');
  handlers.drop({target:{closest:s=>s==='.rc-compose'},dataTransfer:{files:[{}]},preventDefault:()=>assert.fail('聊天区文件被拦截')});
  cnki.reset();
  assert.equal(cnki.byUrl(url),null);
  assert.equal(cnki.byUrl(feed[0].url).title,feed[0].title);
});

test('知网广场批量复核区分有无 DOI 的记录，改变筛选时清理选择',async()=>{
  const {cnki,input,box,calls}=plaza();
  const plain=feed.findIndex(r=>!r.doi),doi=feed.findIndex(r=>r.doi);
  await cnki.action('cnki-batch');
  await cnki.action('cnki-pick',{i:plain});
  await cnki.action('cnki-pick',{i:doi});
  assert.match(box.innerHTML,/已选 2 篇/);
  await cnki.action('cnki-wall-doi');
  await cnki.action('cnki-wall-meta');
  assert.equal(calls[0].text,feed[doi].doi);
  assert.ok(calls[1].local&&calls[1].metadataOnly);
  assert.equal(calls[1].n,1);
  assert.equal(calls[1].files.length,1);
  const content=await calls[1].files[0].file.text();
  assert.ok(content.includes(feed[plain].title)&&content.includes(feed[plain].url));
  assert.ok(!content.includes(feed[doi].title));
  input('ckWallQuery',feed[doi].title);
  assert.match(box.innerHTML,/已选 0 篇/);
});
