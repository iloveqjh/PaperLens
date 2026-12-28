'use strict';
// Used only in document workers. Reuse the bundled PDFium WASM engine used for covers.
// Page order follows the document tree, including blank and scanned pages.
async function extractPdfPages(buffer,{prepareVision=false,library}={}) {
  if (!buffer?.length || !Buffer.from(buffer.subarray(0,1024)).includes('%PDF-')) throw Error('没有找到有效的 PDF 文件头。');
  const {PDFiumLibrary}=require('@hyzyla/pdfium');
  const lib=library||await PDFiumLibrary.init();
  const handles=[];
  let doc;
  try{
    doc=await lib.loadDocument(buffer);
    const total_pages=doc.getPageCount(),pages=[],warnings=[];
    let left=400000,empty=0;
    for(let i=0;i<Math.min(total_pages,300)&&left>0;i++){
      const page=doc.getPage(i);
      handles.push(page);
      const text=page.getText().replace(/\r\n?/g,'\n').replace(/\0/g,'').replace(/\u00a0/g,' ').trim();
      if(!text)empty++;
      pages.push(text.slice(0,left));
      left-=text.length;
    }
    if(!pages.some(t=>t.length))warnings.push('没有可读取的 PDF 文字层。扫描件请先识别文字，或上传原始表格。');
    else if(empty)warnings.push('有 '+empty+' 页未提取到文字，未检查扫描图中的内容。');
    if(pages.length<total_pages||left<0)warnings.push('仅提取前 '+pages.length+' 页内至多 40 万字符，后续内容未覆盖。');
    let visual;
    try{visual=require('./pdf-visual').inspect(doc,handles);}
    catch{visual={checked:0,pairs:0,hits:[],limits:['嵌入图片筛查未完成。']};}
    const result={pages,warnings,total_pages,visual};
    if(prepareVision===true&&pages.length===total_pages&&left>=0&&pages[0]?.trim()&&Buffer.byteLength(pages.join('\n'))<=120000){
      // Image review is optional. A rendering failure must not discard usable text.
      try{result.visionPages=require('./vision-pages').selectPages(handles,pages,visual);}
      catch{result.visionPages=[];}
      if(empty&&result.visionPages.length&&pages.every((t,i)=>t.trim()||result.visionPages.some(im=>im.page===i+1))){
        result.imageOnly=pages.flatMap((t,i)=>t.trim()?[]:[i+1]);
        result.warnings=[];
      }
    }
    return result;
  }catch{
    throw Error('无法读取 PDF，请检查文件是否完整或加密。');
  }finally{
    for(const page of handles)page.module._FPDF_ClosePage(page.pageIdx);
    doc?.destroy();
    if(!library)lib.destroy();
  }
}
module.exports={extractPdfPages};
