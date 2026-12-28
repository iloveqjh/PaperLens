'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {archiveRecord}=require('../lib/pmc-archive');
const {runSearch}=require('../lib/online');
const pmc='PMC355786',id=pmc+'.11',host='https://pmc-oa-opendata.s3.amazonaws.com/';
const prefix='s3://pmc-oa-opendata/'+id+'/'+id;
const manifest={pmcid:pmc,version:11,is_pmc_openaccess:true,title:'Synthetic paper',xml_url:prefix+'.xml',pdf_url:prefix+'.pdf'};
const xml='<article><front><article-id pub-id-type="pmcid">'+pmc+'</article-id><article-id pub-id-type="pmcid-ver">'+id+'</article-id></front>'+
  '<body><p>First and final paragraph.</p></body></article>';
function fake(data=manifest,body=xml){
  const urls=[];
  async function transport(raw,options){
    const url=String(raw);
    urls.push(url);
    if(url.startsWith('https://www.ebi.ac.uk/'))throw Error('unavailable');
    assert.equal(options.redirect,'error');
    if(url===host+'?list-type=2&prefix='+pmc+'.&delimiter=%2F')
      return new Response('<IsTruncated>false</IsTruncated><Prefix>'+id+'/</Prefix><Prefix>'+pmc+'.9/</Prefix><Prefix>PMC998.67/</Prefix>');
    if(url===host+id+'/'+id+'.json')return Response.json(data);
    if(url===host+id+'/'+id+'.xml')return new Response(body);
    return new Response(null,{status:302,headers:{location:'https://www.nature.com/test.pdf'}});
  }
  return {urls,transport};
}
test('明确的 PMC 编号在索引不可用时只读取同版本开放档案，版本按数字排序，不跟随重定向',async()=>{
  const q=fake();
  const v=await runSearch({refs:[pmc],fullText:true,allowExcerpts:true},()=>{},q);
  assert.equal(v._fullPaper.format,'XML');
  assert.match(v._fullPaper.text,/final paragraph/);
  assert.ok(v.items[0].origin.includes(id));
  assert.ok(q.urls.some(u=>u.endsWith(id+'.pdf')));
  assert.ok(q.urls.every(u=>u.startsWith(host)||u.startsWith('https://www.ebi.ac.uk/')));
});
test('档案身份、公开授权或版本不符时不提供任何全文',async()=>{
  for(const m of [{version:9},{pmcid:'PMC55'},{is_pmc_openaccess:false},{pdf_url:'https://example.org/x.pdf',xml_url:prefix+'.json'}]){
    assert.equal(await archiveRecord(pmc,fake({...manifest,...m})),null);
  }
  const q=fake();
  assert.equal(await archiveRecord(pmc+'?x',q),null);
  assert.equal(q.urls.length,0);
  const v=await runSearch({refs:[pmc],fullText:true,allowExcerpts:true},()=>{},fake(manifest,xml.replace(id,pmc+'.9')));
  assert.equal(v._fullPaper.text,'');
  assert.match(v._fullPaper.reason,/未取得/);
});
test('广场卡片经索引得到的 PMCID 在 XML 故障后也可核对档案，拒绝 DOI 冲突',async()=>{
  const doi='10.1234/demo',openalex='W123456';
  const discovery={lookup:async()=>[{openalex,doi,oa:true,title:'Synthetic paper'}]};
  for(const match of [true,false]){
    const q=fake({...manifest,doi:match?doi:'10.1234/conflict'});
    const transport=async(url,opts)=>{
      if(String(url).startsWith(host))return q.transport(url,opts);
      if(String(url).includes('/rest/search'))return Response.json({resultList:{result:[
        {pmcid:pmc,title:manifest.title,isOpenAccess:'Y',doi}
      ]}});
      return new Response(null,{status:404});
    };
    const v=await runSearch({refs:[openalex],fullText:true,allowExcerpts:true},()=>{},{transport,discovery});
    assert.equal(q.urls.some(url=>url.endsWith(id+'.xml')),match);
    if(match){
      assert.match(v._fullPaper.text,/final paragraph/);
      assert.match(v.items[0].origin,/PMC 开放档案/);
    }else assert.equal(v._fullPaper.text,'');
  }
});
test('档案不可读时整份回退到索引正文，保留更正通知',async()=>{
  const q=fake(manifest,xml.replace(id,pmc+'.9'));
  const transport=async(url,opts)=>{
    if(!String(url).startsWith('https://www.ebi.ac.uk/'))return q.transport(url,opts);
    if(String(url).endsWith('fullTextXML'))return new Response(xml.replace('First and final','Indexed version only'));
    return Response.json({resultList:{result:[{pmcid:pmc,title:'Synthetic paper',isOpenAccess:'Y',
      commentCorrectionList:{commentCorrection:[{type:'Erratum'}]}}]}});
  };
  const v=await runSearch({refs:[pmc],fullText:true,allowExcerpts:true},()=>{},{transport});
  assert.match(v._fullPaper.text,/Indexed version only/);
  assert.doesNotMatch(v._fullPaper.text,/First and final/);
  assert.match(v.items[0].origin,/Europe PMC/);
  assert.match(v.items[0].notices,/出版记录/);
});
test('中止并行档案与索引读取时主动取消，不触发未处理的异步拒绝',async()=>{
  const ac=new AbortController();
  const transport=async url=>{
    if(String(url).startsWith(host))ac.abort();
    else await new Promise(resolve=>setImmediate(resolve));
    ac.signal.throwIfAborted();
  };
  await assert.rejects(runSearch({refs:[pmc]},()=>{},{transport,signal:ac.signal}),{name:'AbortError'});
});
