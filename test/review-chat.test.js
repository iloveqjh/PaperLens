'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const CNKI = require('../public/cnki');
const feed = require('../public/cnki-feed');

const source = name => fs.readFileSync(path.join(__dirname,'..','public',name),'utf8');
const chat = source('review-chat.js');
const previewCount = source('app.js').match(/function previewCount\(files\)[\s\S]*?\n\}/)[0];

function setup() {
  const events = {}, pending = [], copies = [], notices = [], prompts = [];
  const S = { page:'home', mode:'rules', saved:[] };
  const scope = {
    S, URL, File, modes:{rules:'仅规则'}, icon:()=>'', mark:()=>'',
    esc:val=>String(val).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;'),
    document:{
      addEventListener(type,fn){events[type]=fn;},
      getElementById(){return null;},
      createElement(){return {focus(){},select(){},setSelectionRange(){},remove(){}};},
      body:{append(){}},
      execCommand(){return false;}
    },
    window:{prompt:(_,value)=>prompts.push(value)},
    navigator:{clipboard:{writeText:async value=>copies.push(value)}},
    CNKI:{...CNKI},
    setPage:page=>{ S.page=page; },
    toast:msg=>notices.push(msg),
    openReview:args=>{ pending.push(args); S.pending=args; }
  };
  const ui = vm.runInNewContext(previewCount+'\n'+chat+'\nReviewChat',scope);
  const input = value=>events.input({target:{id:'reviewChatInput',value}});
  const click = (rc,index=0)=>events.click({target:{closest:()=>({dataset:{rc,index}})}});
  const enter = opts=>events.keydown({target:{id:'reviewChatInput'},key:'Enter',preventDefault(){},...opts});
  return {ui,S,scope,pending,copies,prompts,notices,input,click,enter};
}

test('dock and workspace share a draft, with deduplication across OpenAlex, DOI and PMID',async ()=>{
  const {ui,S,pending,input,click,enter}=setup();
  input('请核对表格的百分比');
  assert.match(ui.dock(),/请核对表格的百分比/);
  const paper={title:'<测试> 1',ref:'W123456',doi:'10.1234/example',pmid:'8833'};
  assert.equal(await ui.open(paper),true);
  assert.equal(S.page,'chat');
  assert.match(ui.page(),/&lt;测试/);
  assert.match(ui.page(),/请核对表格的百分比/);
  assert.equal(pending.length,0);
  await ui.open([paper,{title:'测试 2',oaId:'https://openalex.org/W123457'}]);
  input('https://doi.org/10.1234/EXAMPLE?utm=demo PMID:8833，请核对表格的百分比');
  enter({isComposing:true});
  enter({shiftKey:true});
  S.dialog={type:'login'}; enter(); S.dialog=null;
  assert.equal(pending.length,0);
  enter();
  assert.equal(pending[0].fromChat,true);
  assert.deepEqual(Array.from(pending[0].refs),['W123456','W123457']);
  assert.equal(pending[0].n,2);
  assert.equal(pending[0].reviewFocus,'请核对表格的百分比');
  assert.equal(pending[0].context[1].title,'测试 2');
  assert.match(ui.page(),/请核对表格的百分比/);
  click('remove',1); click('send');
  assert.equal(pending[1].n,1);
  ui.reset();
  assert.doesNotMatch(ui.page(),/请核对表格的百分比|&lt;测试/);
});

test('raw links, DOI, PMID, PMC and OpenAlex resolve to public identifiers, not URL parameters',()=>{
  const {input,enter,pending}=setup();
  input([
    'https://pmc.ncbi.nlm.nih.gov/articles/PMC1234/;https://pubmed.ncbi.nlm.nih.gov/5678/',
    'https://openalex.org/W123456 https://www.nature.com/articles/demo-id.pdf',
    'https://www.science.org/doi/10.1234/art.5678?utm=test',
    'DOI: 10.1234/EXAMPLE PMC1234 PMID：5678 W123456',
    '核对样本量与合计'
  ].join('\n'));
  enter();
  assert.deepEqual(Array.from(pending[0].refs),['PMC1234','PMID:5678','W123456','10.1038/demo-id','10.1234/art.5678','10.1234/example']);
  assert.equal(pending[0].reviewFocus,'核对样本量与合计');
});

test('known CNKI links without DOI become explicit metadata-only text, no private URL query',async ()=>{
  const {ui,scope,input,enter,pending}=setup();
  scope.CNKI.byUrl=url=>url.startsWith('https://example.cnki.net/paper/a') ?
    {title:'题录一',year:'2025',abstract:'示例摘要',authors:['甲','乙'],source:'cnki'} : null;
  input('https://example.cnki.net/paper/a?tracking=example 核对摘要');
  enter();
  assert.equal(pending[0].local,true);
  assert.equal(pending[0].metadataOnly,true);
  assert.match(ui.page(),/新建对话并上传 PDF/);
  assert.equal(pending[0].reviewFocus,'核对摘要');
  assert.equal(pending[0].n,1);
  const txt=await pending[0].files[0].file.text();
  assert.match(txt,/仅题录/); assert.match(txt,/甲、乙/); assert.match(txt,/示例摘要/);
  assert.doesNotMatch(txt,/tracking/);
  assert.match(ui.page(),/不含|仅复核题录/);
});

test('real bundled CNKI papers and plaza copy links preserve titles and choose the right task',async ()=>{
  const {ui,input,enter,pending,S}=setup();
  const meta=feed.find(item=>!item.doi), linked=feed.find(item=>item.doi);
  input(meta.url+'?tracking=example');
  enter();
  assert.equal(pending[0].local,true);
  const text=await pending[0].files[0].file.text();
  assert.ok(text.includes(meta.title));
  assert.doesNotMatch(text,/tracking/);
  ui.reset();
  input(linked.url);
  enter();
  assert.equal(pending[1].refs[0],linked.doi.toLowerCase());
  assert.equal(pending[1].metadataOnly,false);
  assert.equal(pending[1].label,linked.title);
  ui.reset();
  S.listing={items:[{title:'已显示的论文',ref:'W123456',doi:'10.1234/demo'}]};
  input('https://doi.org/10.1234/demo');
  enter();
  assert.equal(pending[2].label,'已显示的论文');
  assert.deepEqual(Array.from(pending[2].refs),['W123456']);
});

test('file grouping follows upload preview and mixing remote papers requires an explicit choice',async ()=>{
  const {ui,click,pending}=setup();
  ui.attach([new File(['a'],'paper.pdf'),new File(['b'],'table.csv'),new File(['c'],'figure.jpg')]);
  assert.equal(await ui.open({doi:'10.1234/demo'}),false);
  assert.match(ui.page(),/需分开复核/);
  click('send');
  assert.equal(pending[0].n,2);
  assert.equal(pending[0].files.length,3);
  assert.equal(pending[0].files[0].path,'paper.pdf');
  click('clear');
  await ui.open({doi:'10.1234/new'});
  click('send');
  assert.equal(pending[1].n,1);
  assert.equal(pending[1].files,undefined);
});

test('bad links, oversized requests, private credential patterns and unsupported files cannot open review',()=>{
  const {ui,input,enter,pending}=setup();
  for (const value of [
    'https://example.org/unknown','PMC1234 '+ '字'.repeat(501),
    'PMC1234 sk-'+'x'.repeat(20),Array.from({length:51},(_,i)=>'PMC'+(1000+i)).join(' ')
  ]) {
    input(value); enter(); assert.match(ui.page(),/role="alert"/);
  }
  ui.attach([new File(['a'],'note.exe')]);
  assert.match(ui.page(),/请选择 PDF/);
  assert.equal(pending.length,0);
});

test('the question limit counts code points rather than UTF-16 units',()=>{
  const {input,enter,pending}=setup();
  input('PMC1234 '+ '𠮷'.repeat(500));
  enter();
  assert.equal([...pending[0].reviewFocus].length,500);
});

test('latest result is linked only while current, and a new paper does not resubmit completed work',async ()=>{
  const {ui,S,input,enter,pending}=setup();
  input('PMC1234 核对百分比'); enter();
  S.reportId='first'; S.report={aiSummary:'<测试> 复算线索'};
  ui.completed(S.report);
  assert.match(ui.page(),/current-report/);
  assert.match(ui.page(),/&lt;测试/);
  S.reportId='second';
  assert.doesNotMatch(ui.page(),/current-report/);
  await ui.open({pmid:'5678',title:'下一篇'}); enter();
  assert.deepEqual(Array.from(pending[1].refs),['PMID:5678']);
  assert.equal(pending[1].reviewFocus,undefined);
});

test('copy uses clipboard, then manual copy if access unavailable, and rejects non-web links',async ()=>{
  const {ui,scope,copies,prompts}=setup();
  assert.equal(await ui.copyUrl('https://doi.org/10.1234/test'),true);
  assert.deepEqual(copies,['https://doi.org/10.1234/test']);
  scope.navigator.clipboard=null;
  assert.equal(await ui.copyUrl('https://openalex.org/W123456'),false);
  assert.deepEqual(prompts,['https://openalex.org/W123456']);
  assert.equal(await ui.copyUrl('file:///not-a-web-link'),false);
  assert.equal(prompts.length,1);
});
