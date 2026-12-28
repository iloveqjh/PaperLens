'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {candidates,htmlBody,openArticle}=require('../lib/open-article');
const {runSearch,jatsToText,fetchFullText}=require('../lib/online');
const {createDiscovery,openRecord}=require('../lib/discover');
const doi='10.3748/wjg.123456';
const title='Prospective evaluation of a reproducible example cohort';
const target='https://www.wjgnet.com/1007-9327/full/v32/i48/123456.htm';
const table='<table><thead><tr><th>Group</th><th>P value</th></tr></thead>'+
  '<tbody><tr><td>Test A</td><td>0.054<sup>a</sup></td></tr></tbody>'+
  '<tfoot><tr><td colspan="2"><sup>a</sup>P &lt;0.05.</td></tr></tfoot></table>';
const html='<html><title>'+title+'</title><article><h1>'+title+'</h1>'+
  '<h2>Introduction</h2><p>Introductory remarks.</p>'+
  '<h2>Methods</h2><p>'+'Protocol and analytic methods for participants in both groups. '.repeat(30)+'</p>'+
  '<h2>Results</h2><p>Recurrence occurred in 119 patients (34.2%).</p>'+
  '<script>bogus results</script>'+table+'<h2>Discussion</h2><p>End of the study.</p></article></html>';
const xml='<article><front><article-title>'+title+'</article-title></front>'+
  '<body><sec><title>Results</title><p>A 347 patient cohort.</p>'+
  '<table-wrap><label>Table 2</label><caption>Study</caption>'+table+'</table-wrap>'+
  '<p>After analysis.</p></sec></body></article>';
const paper=()=>({doi,title,oa:true,_links:[],_files:[],files:{},errors:[]});
const reply=(s,type='text/html')=>new Response(s,{headers:{'Content-Type':type}});
const redirect=location=>new Response(null,{status:302,headers:{location}});

test('广场同 DOI 的 EPMC 失效地址不覆盖 OpenAlex 开放出版页，拒绝错误 DOI 和受限链接',async()=>{
  const ref='W123456';
  const broken='https://www.nature.com/broken.pdf';
  const denied='https://www.nature.com/private.pdf';
  const raw={id:ref,title,doi,open_access:{is_oa:true},locations:[
    {is_oa:false,pdf_url:denied},{is_oa:true,landing_page_url:target}]};
  const calls=[];
  const transport=async u=>{
    calls.push(String(u));
    if(String(u).includes('api.openalex.org')){
      assert.match(new URL(u).searchParams.get('select'),/\blocations\b/);
      return Response.json({results:[raw]});
    }
    if(String(u).includes('www.ebi.ac.uk'))return Response.json({resultList:{result:[{
      title,doi,isOpenAccess:'Y',fullTextUrlList:{fullTextUrl:[
        {availabilityCode:'OA',documentStyle:'pdf',url:broken},
        {availabilityCode:'SUB',documentStyle:'html',url:denied}]}
    }]}});
    if(String(u)===target)return reply(html.replace('</article>','<h2>References</h2><p>Last entry</p></article>'));
    return new Response(null,{status:403});
  };
  const discovery=createDiscovery({transport,env:{}});
  const view=await runSearch({refs:[ref],fullText:true,allowExcerpts:true,prepareVision:true},()=>{},{transport,discovery});
  assert.ok(calls.includes(broken)&&calls.includes(target)&&!calls.includes(denied));
  assert.equal(view.items[0].origin,'开放HTML');
  assert.match(view._fullPaper.text,/Last entry/);
  assert.equal(htmlBody(html.replace('<title>','<meta name="citation_doi" content="10.1234/wrong"><title>'),paper()),null);
});
test('arXiv 公开预印本按版本回退到有分节和引文的 HTML，不能把摘要页当全文',async()=>{
  const id='2405.19003v2';
  const record=openRecord({id:'W991234',doi:'10.48550/arXiv.2405.19003',title,open_access:{is_oa:true},
    primary_location:{is_oa:true,landing_page_url:'https://arxiv.org/abs/'+id}});
  const item={...record,errors:[],_links:[]};
  const calls=[];
  const doc=await openArticle(item,{fullText:true,transport:async u=>{
    calls.push(u);
    if(u.includes('/pdf/'))return new Response(null,{status:404});
    return reply(html.replace('Introduction','<span>1</span>Introduction')
      .replace('Methods','Setup').replace('Results','<span>3</span>Experiments').replace('Discussion','Summary')
      .replace('</article>','<h2>References</h2><p>Source 3.</p></article>'));
  }});
  assert.deepEqual(calls,['https://arxiv.org/pdf/'+id,'https://arxiv.org/html/'+id]);
  assert.equal(doc.fullText.complete,true);
  assert.match(item.version,/预印本/);
  assert.match(doc.pages[0],/Source 3/);
  assert.deepEqual(candidates({...item,oa:false}),[]);
  assert.deepEqual(candidates(item,{pdfOnly:true}),[]);
});
test('索引可保留多个 OA PDF，首次失败后按次序尝试，不访问非 OA 或额外站点',()=>{
  const {pmcSources}=require('../lib/discover');
  const addresses=['https://www.nature.com/one.pdf','https://www.science.org/two.pdf','https://example.org/three.pdf'];
  const links=pmcSources({fullTextUrlList:{fullTextUrl:addresses.map(url=>({url,documentStyle:'PDF',availabilityCode:'OA'}))}});
  assert.deepEqual(candidates({oa:true,...links},{pdfOnly:true}),addresses.slice(0,2));
});

test('OA 全文只使用服务器题录中的许可链接，未标开放不请求',async()=>{
  assert.deepEqual(candidates({oa:true,pdfUrl:'http://www.nature.com/b.pdf'}),[]);
  assert.deepEqual(candidates({oa:true,pdfUrl:'https://example.org/test.pdf'}),[]);
  assert.deepEqual(candidates({oa:true,pdfUrl:'https://www.nature.com/sample.pdf?token=demo'}),[]);
  assert.deepEqual(candidates({oa:true,pdfUrl:'https://www.nature.com/article.pdf'}),['https://www.nature.com/article.pdf']);
  const item={...paper(),oa:false,pdfUrl:'https://www.nature.com/article.pdf'};
  let calls=0;
  assert.equal(await fetchFullText(item,{transport:async()=>{calls++;}}),null);
  assert.equal(calls,0);
});
test('Europe PMC 结构化开放正文优先，保留原表标题、脚注与上标，未改动数值比较规则',async()=>{
  const item={...paper(),pmc:'PMC7583920',htmlUrl:target};
  const calls=[];
  const doc=await fetchFullText(item,{transport:async url=>{calls.push(String(url));return reply(xml,'application/xml');}});
  assert.equal(calls.length,1);
  assert.ok(calls[0].endsWith('/PMC7583920/fullTextXML'));
  assert.match(doc.pages[0],/347 patient cohort\.[\s\S]*Table 2 Study\nGroup \| P value\nTest A \| 0\.054a\naP <0\.05\.\nAfter analysis/);
  assert.match(item._files[0].buffer.toString(),/含标记/);
  assert.equal(item._tableNotes[0].header,'Group | P value');
  assert.equal(item._tableNotes[0].foot,'aP <0.05.');
  assert.throws(()=>jatsToText('<article><front><article-title>Just title</article-title></front><body/></article>'));
});
test('通过 DOI 打开可信期刊 HTML，保留原表文字，定位提取行并拒绝只有摘要的页面',async()=>{
  const calls=[];
  const transport=async(url,options)=>{
    calls.push(String(url));
    if(String(url).includes('www.ebi.ac.uk'))return Response.json({resultList:{result:[]}});
    assert.equal(options.redirect,'manual');
    return String(url).startsWith('https://doi.org/')?redirect(target):reply(html);
  };
  const discovery={lookup:async()=>[{...paper(),openalex:'W123456',abstract:'Short abstract'}]};
  const result=await runSearch({refs:['W123456'],allowExcerpts:true},()=>{},{transport,discovery});
  const [row]=result.items;
  assert.equal(row.origin,'开放HTML · 文字不完整');
  assert.equal(row.links[0].url,target);
  assert.equal(calls.length,3);
  assert.ok(row.coverage.textChars>1400);
  assert.match(row.note,/HTML 文本行定位/);
  assert.match(JSON.stringify(result._reviewExcerpts),/0\.054a/);
  const text=htmlBody(html,paper()).pages[0];
  assert.match(text,/119 patients.*\n〔表序 1，按原文出现顺序〕\nGroup \| P value\nTest A \| 0\.054a\naP <0\.05\./);
  assert.ok(!text.includes('bogus'));
  const chinese=html.replace('Introduction','引言').replace('Results','结果').replace('Discussion','讨论');
  assert.match(htmlBody(chinese,paper()).pages[0],/结果\nRecurrence/);
  assert.equal(htmlBody('<title>'+title+'</title>'+'short abstract '.repeat(200),paper()),null);
  assert.equal(htmlBody(html,{title:'Other research on a different topic',doi:'10.1234/other'}),null);
});
test('仅题录 XML 自动改读匹配的开放出版页；重定向到其他站点或过大正文不下载',async()=>{
  const item={...paper(),pmc:'PMC7583920',htmlUrl:target};
  const doc=await fetchFullText(item,{transport:async url=>String(url).endsWith('fullTextXML')?
    reply('<article><front><article-title>Title</article-title></front></article>','application/xml'):reply(html)});
  assert.equal(item.version,'开放HTML');
  assert.match(doc.pages[0],/119 patients/);
  for (const response of [redirect('https://example.org/not-an-approved-source'),
    new Response('too large',{headers:{'content-type':'text/html','content-length':'3000000'}})]){
    let calls=0;
    const row={...paper(),htmlUrl:target};
    const failed=await openArticle(row,{transport:async()=>{calls++;return response;}});
    assert.equal(failed,null);assert.equal(calls,1);assert.equal(row._links.length,0);
    assert.match(row.errors.join(' '),/上传/);
  }
});
test('通过 DOI 补齐索引缺失的 OA 状态，不能用另一个 DOI 的元数据替换正文',async()=>{
  const pm={doi,title,isOpenAccess:'N',abstractText:'Summary only'};
  const transport=async url=>String(url).includes('www.ebi.ac.uk')?
    Response.json({resultList:{result:[pm]}}):reply(html);
  let asked=false;
  const discovery={lookup:async ids=>{asked=ids[0]===doi;return [{...paper(),openalex:'W123456',pdfUrl:target}];}};
  const ok=await runSearch({refs:[doi]},()=>{},{transport,discovery});
  assert.equal(asked,true);
  assert.match(ok.items[0].origin,/HTML/);
  const other=await runSearch({refs:[doi]},()=>{},{transport,discovery:{lookup:async()=>[{...paper(),doi:'10.1234/other',pdfUrl:target}]}});
  assert.equal(other.items[0].origin,'仅题录与摘要');
  assert.equal(other.items[0].coverage.textChars,0);
});
test('取消后中止回退，不再对其他来源发起请求',async()=>{
  const ctrl=new AbortController();
  let calls=0;
  await assert.rejects(openArticle({...paper(),htmlUrl:target,pdfUrl:'https://www.nature.com/test.pdf'},
    {signal:ctrl.signal,transport:async()=>{calls++;ctrl.abort();throw new Error('cancel');}}),{name:'AbortError'});
  assert.equal(calls,1);
});
test('完整 XML 文字保留摘要、表头、所有表尾注、图注、正文脚注、无 DOI 的参考文献及文后附表',async()=>{
  const sample=xml.replace('</front>','<abstract><p>Study aim and hypothesis.</p></abstract></front>')
    .replace('</table-wrap>','<table-wrap-foot><fn><p>'+'note '.repeat(220)+'last foot.</p></fn></table-wrap-foot></table-wrap>')
    .replace('</body>','<fig><label>Figure 2</label><caption><p>Longitudinal response.</p></caption></fig></body>')
    .replace('</article>','<back><fn-group><fn><label>b</label><p>Other explanation.</p></fn></fn-group>'+
      '<ref-list><ref><label>1</label><mixed-citation>Lee 2020. A referenced paper without DOI.</mixed-citation></ref>'+
      '<ref><label>2.</label><element-citation><article-title>Second reference</article-title><source>Journal</source>'+
      '<ext-link xlink:href="https://doi.org/10.1234/abc">Article link</ext-link></element-citation></ref></ref-list></back>'+
      '<floats-group><table-wrap><label>Table 3</label>'+table+'</table-wrap></floats-group></article>');
  const doc=await fetchFullText({...paper(),pmc:'PMC7583920'},{fullText:true,transport:async()=>reply(sample,'application/xml')});
  assert.deepEqual(doc.fullText,{complete:true,format:'XML',version:'Europe PMC 开放全文 XML',limits:[]});
  assert.match(doc.pages[0],/Study aim[\s\S]*Table 2 Study[\s\S]*0\.054a[\s\S]*last foot\.[\s\S]*Figure 2[\s\S]*Longitudinal response\.[\s\S]*Other explanation\.[\s\S]*References\n\[1\] Lee 2020\. A referenced paper without DOI\.\n\[2\] Second reference Journal Article link 10\.1234\/abc[\s\S]*Table 3/);
});
test('完整 HTML 包括图注、脚注、研究摘要和参考文献，摘要页和正文不完整时不宣称已读全文',async()=>{
  const sample=html.replace('<h2>Introduction','<h2>Abstract</h2><p>Short summary here.</p><h2>Introduction')
    .replace('</article>','<figure><figcaption>Trajectory of outcomes</figcaption></figure>'+
      '<footer><p>Footnote of study.</p></footer><h2>References</h2><ol><li>Jones 2020. Results of a study.</li></ol></article>');
  const row={...paper(),htmlUrl:target};
  const doc=await openArticle(row,{fullText:true,transport:async()=>reply(sample)});
  assert.equal(doc.fullText.complete,true);
  assert.match(doc.pages[0],/Short summary here[\s\S]*0\.054a[\s\S]*Trajectory of outcomes[\s\S]*Footnote of study\.\nReferences\nJones 2020/);
  const incomplete=await openArticle({...paper(),htmlUrl:target},{fullText:true,transport:async()=>reply(html)});
  assert.equal(incomplete.fullText.complete,false);
  assert.match(incomplete.fullText.limits.join(' '),/参考文献/);
  const huge=htmlBody(sample.replace('End of the study.', 'x'.repeat(390000)),paper());
  assert.equal(huge.pages[0].length,380000);
  assert.match(huge.warnings.join(' '),/38 万/);
});
test('XML 截断、图片表、缺少引文条目时标注不完整并说明原因',async()=>{
  const sample=xml.replace('A 347 patient cohort.','x'.repeat(390000)+' <xref ref-type="bibr">1</xref>')
    .replace(table,'<graphic xlink:href="image"/>');
  const doc=await fetchFullText({...paper(),pmc:'PMC7583920',doi:''},{fullText:true,transport:async()=>reply(sample,'application/xml')});
  assert.equal(doc.fullText.complete,false);
  assert.equal(doc.pages[0].length,380000);
  assert.ok(['38 万','图像表格','参考文献'].every(s=>doc.fullText.limits.some(e=>e.includes(s))));
});
test('全文模式不把未开放的题录当作已读全文',async()=>{
  const transport=async()=>Response.json({resultList:{result:[]}});
  const discovery={lookup:async()=>[{...paper(),oa:false,openalex:'W123456',abstract:'Short abstract'}]};
  const view=await runSearch({refs:['W123456'],fullText:true},()=>{},{transport,discovery});
  assert.equal(view.items[0].coverage.textChars,0);
  assert.match(view.items[0].limits.join(' '),/未标注开放/);
});
test('整篇复核传递完整 XML 文字层，末行参考文献可送至模型，空正文不能用文后材料冒充',async()=>{
  const sample=xml.replace('</article>','<back><ref-list><ref>Final reference without DOI.</ref></ref-list></back></article>');
  const transport=async url=>String(url).endsWith('/fullTextXML')?reply(sample,'application/xml'):
    Response.json({resultList:{result:[{doi,title,isOpenAccess:'Y',pmcid:'PMC7583920'}]}});
  const view=await runSearch({refs:[doi],allowExcerpts:true,fullText:true},()=>{},{transport});
  assert.equal(view._fullPaper.format,'XML');
  const input=require('../lib/model').payload({...view,allowExcerpts:true,fullText:true})[0];
  assert.match(input.fullText,/Table 2 Study[\s\S]*0\.054a[\s\S]*aP <0\.05[\s\S]*Final reference without DOI/);
  assert.equal(input.excerpts,undefined);
  assert.throws(()=>jatsToText('<article><body><p/></body><back><ref-list><ref>Book.</ref></ref-list></back></article>'));
});
