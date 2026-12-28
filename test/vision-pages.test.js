'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {deflateSync}=require('node:zlib');
const {extractPdfPages}=require('../lib/pdf');
const {decodePNG}=require('../lib/png');
const {job}=require('../lib/job');
const {runSearch}=require('../lib/online');
const {runAnalysis}=require('../lib/analyze');
const {payload}=require('../lib/model');

const title='A reproducible example of figure selection in a cohort';
function stream(dict,data){
  return Buffer.concat([Buffer.from('<< '+dict+' /Length '+data.length+' >>\nstream\n'),data,Buffer.from('\nendstream')]);
}
function documentWithImages(kinds){
  const objects=['<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count '+kinds.length+' /Kids ['+kinds.map((_,i)=>(5+2*i)+' 0 R').join(' ')+'] >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  const pixels=Buffer.alloc(300*200*3);
  for(let i=0;i<pixels.length;i+=3)pixels[i]=255;
  objects.push(stream('/Type /XObject /Subtype /Image /Width 300 /Height 200 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode',deflateSync(pixels)));
  for(const [index,kind] of kinds.entries()){
    const page='<< /Type /Page /Parent 2 0 R /MediaBox [0 0 500 600] /Resources << /Font << /F 3 0 R >> /XObject << /A 4 0 R >> >> /Contents '+(6+2*index)+' 0 R >>';
    const text=(y,v)=>'BT /F 10 Tf 20 '+y+' Td ('+v+') Tj ET\n';
    let content=kind==='blank'||kind==='empty'?'':text(575,title);
    if(kind==='cover'){
      content+=text(555,'Introduction')+'q 30 0 0 20 10 8 cm /A Do Q\n';
      for(let i=0;i<28;i++)content+=text(530-i*16,'Figure 1 is discussed on the following page in this section of our study.');
    }
    if(kind==='tabular'){
      content+=text(522,'Table 3. Items by age')+text(489,'Group    Result')+text(424,'A 40 30')+text(391,'B 32 20');
      content+=text(320,'Table S5. Results')+text(260,'C 12 21')+text(226,'D 20 10');
    }
    if(kind==='figure'||kind==='blank')content+='q 360 0 0 240 60 180 cm /A Do Q\n';
    if(kind==='vector'){
      for(let i=0;i<20;i++)content+='0 0 1 rg '+(45+i*18)+' 190 12 '+(i*12+10)+' re f\n';
    }
    if(kind==='figure'||kind==='vector')content+=text(110,'Figure '+(index+1)+'. Matched cohort.');
    objects.push(page,stream('',Buffer.from(content)));
  }
  let offset=9,xref='xref\n0 '+(objects.length+1)+'\n0000000000 65535 f \n';
  const parts=[Buffer.from('%PDF-1.4\n')];
  for(const [i,obj] of objects.entries()){
    const chunk=Buffer.concat([Buffer.from((i+1)+' 0 obj\n'),Buffer.from(obj),Buffer.from('\nendobj\n')]);
    xref+=String(offset).padStart(10,'0')+' 00000 n \n';
    parts.push(chunk);offset+=chunk.length;
  }
  parts.push(Buffer.from(xref+'trailer\n<< /Size '+(objects.length+1)+' /Root 1 0 R >>\nstartxref\n'+offset+'\n%%EOF'));
  return Buffer.concat(parts);
}
const bytes=documentWithImages(['cover','figure','vector','text']);
const preview={source:'local',allowExcerpts:true,fullText:true,prepareVision:true,
  files:[{path:'test.pdf',data:bytes.toString('base64')}]};

function checkImages(images){
  assert.deepEqual(images.map(p=>p.page),[2,3]);
  const buffers=images.map(p=>Buffer.from(p.data,'base64'));
  assert.ok(buffers.reduce((sum,b)=>sum+b.length,0)<=1400*1024);
  for(const [i,image] of images.entries()){
    assert.equal(image.mime,'image/png');
    assert.deepEqual(Object.keys(image).sort(),['data','mime','page']);
    const {rgb,width,height}=decodePNG(buffers[i]);
    assert.ok(width<=1300&&height<=1300&&width>=600);
    if(i===0){
      const mid=3*(Math.floor(height/2)*width+Math.floor(width/2));
      assert.deepEqual([...rgb.slice(mid,mid+3)],[255,0,0]);
    }
  }
}
test('PDF 选有图页和矢量图页，跳过小徽标和纯文字，关闭时不产生图片',async()=>{
  const result=await extractPdfPages(bytes);
  assert.ok(!('visionPages' in result));
  const rich=await extractPdfPages(bytes,{prepareVision:true});
  assert.deepEqual(rich.pages,result.pages);
  checkImages(rich.visionPages);
  const many=await extractPdfPages(documentWithImages(Array(6).fill('figure')),{prepareVision:true});
  assert.deepEqual(many.visionPages.map(i=>i.page),[1,2,3,4,5,6]);
  assert.deepEqual(many.visionPages.inventory.map(i=>i.region),['图 1','图 2','图 3','图 4','图 5','图 6']);
  const tables=await extractPdfPages(documentWithImages(['tabular','text']),{prepareVision:true});
  assert.deepEqual(tables.visionPages.map(i=>i.page),[1]);
  assert.deepEqual(tables.visionPages.inventory,[{page:1,region:'表 3'},{page:1,region:'表 S5'}]);
});
test('上传预览的图片仅通过私有属性读取，进度、可序列化报告和主模型材料不含像素',async()=>{
  const progress=[];
  const view=await job('local',preview,(n,s)=>progress.push(s),AbortSignal.timeout(25000));
  checkImages(view._fullPaper.visionPages);
  assert.deepEqual(view._fullPaper.visionPages.inventory.map(t=>t.page),[2,3]);
  const main=payload({...view,allowExcerpts:true,fullText:true});
  assert.doesNotMatch(JSON.stringify({progress,view,main}),/visionPages|iVBORw0KGgo/);
  for(const option of [{prepareVision:false},{allowExcerpts:false},{fullText:false}]){
    const raw=await runAnalysis({...preview,...option},()=>{});
    assert.equal(raw._fullPaper?.visionPages,undefined);
  }
});
test('图文混排时保留后续扫描图页及标识，批次不会跨文档取图',async()=>{
  const view=await job('local',{...preview,files:[
    ...preview.files,{path:'other.pdf',data:documentWithImages(['cover','blank']).toString('base64')},
    {path:'text.txt',data:Buffer.from('Body text only').toString('base64')},
  ]},null,AbortSignal.timeout(25000));
  const byName=Object.fromEntries(view.items.map(p=>[p.title,view._fullPapers[p.paper]]));
  checkImages(byName['test.pdf'].visionPages);
  assert.match(byName['other.pdf'].text,/Introduction/);
  assert.deepEqual(byName['other.pdf'].imageOnly,[2]);
  assert.deepEqual(byName['other.pdf'].visionPages.map(p=>p.page),[2]);
  assert.equal(byName['text.txt'].visionPages,undefined);
  assert.doesNotMatch(JSON.stringify(view),/visionPages|iVBORw0KGgo/);
});
test('未启用图像、扫描首页、后续图页渲染不全时不接受全文',async()=>{
  for(const [types,prepareVision] of [
    [['cover','blank'],false],[['blank','cover'],true],[['cover','blank','empty'],true]
  ]){
    const files=[{path:'missing.pdf',data:documentWithImages(types).toString('base64')}];
    const view=await runAnalysis({...preview,files,prepareVision},()=>{});
    assert.equal(view._fullPaper.text,'');
    assert.equal(view._fullPaper.visionPages,undefined);
    assert.ok(view._fullPaper.reason);
  }
});
test('广场选择正式 PDF 并核对标题，同版全文和图页可用，主报告不含图片',async()=>{
  const pdfUrl='https://www.nature.com/test.pdf';
  const discovery={lookup:async()=>[{title,openalex:'W123456',oa:true,pdfUrl,htmlUrl:'https://www.nature.com/test.html'}]};
  const transport=async url=>{
    if(String(url).includes('ebi.ac.uk'))return Response.json({resultList:{result:[]}});
    assert.equal(String(url),pdfUrl);
    return new Response(bytes,{headers:{'content-type':'application/pdf'}});
  };
  const view=await runSearch({refs:['W123456'],fullText:true,allowExcerpts:true,prepareVision:true},
    ()=>{},{transport,discovery});
  assert.equal(view._fullPaper.format,'PDF');
  checkImages(view._fullPaper.visionPages);
  assert.doesNotMatch(JSON.stringify(view),/visionPages|iVBORw0KGgo/);
});
