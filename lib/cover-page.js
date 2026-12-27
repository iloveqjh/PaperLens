'use strict';
// Run the PDF decoder in a disposable worker. No PDF bytes or extracted text are returned.
const {isMainThread,workerData,parentPort,Worker}=require('node:worker_threads');
const {encodePNG}=require('./png');
function verifiesPage(text,title,doi){
  const squeeze=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
  const content=squeeze(text),name=squeeze(title),id=squeeze(doi);
  if(id.length>=9&&content.includes(id))return true;
  if(name.length<14)return false;
  if(content.includes(name))return true;
  const chunks=name.match(/.{10}/gu)||[];
  return chunks.length>=4&&chunks.filter(s=>content.includes(s)).length>=chunks.length*.78;
}
async function image({bytes,title,doi}){
  const {PDFiumLibrary}=require('@hyzyla/pdfium');
  const lib=await PDFiumLibrary.init();
  let doc;
  try{
    doc=await lib.loadDocument(bytes);
    const first=doc.getPage(0);
    if(!verifiesPage(first.getText(),title,doi))return null;
    const {originalWidth:w,originalHeight:h}=first.getOriginalSize();
    if(!(w>0&&h>0&&w/h>=.4&&w/h<1.65))return null;
    const {width,height,data}=await first.render({scale:Math.min(510/w,715/h),colorSpace:'BGRA',renderFormFields:false});
    if(width*height>400000||data.length!==width*height*4)return null;
    const rgb=Buffer.alloc(width*height*3);
    let ink=0;
    for(let i=0,j=0;i<data.length;i+=4){
      rgb[j++]=data[i+2];rgb[j++]=data[i+1];rgb[j++]=data[i];
      if(data[i]<195||data[i+1]<195||data[i+2]<195)ink++;
    }
    if(ink<width*height*.006)return null;
    return encodePNG(width,height,rgb);
  }finally{doc?.destroy();lib.destroy();}
}
if(!isMainThread&&workerData?.coverPage)image(workerData).then(data=>parentPort.postMessage(data)).catch(()=>parentPort.postMessage(null));
function renderPage(bytes,paper){
  return new Promise(resolve=>{
    const instance=new Worker(__filename,{workerData:{coverPage:true,title:paper.title,doi:paper.doi,bytes},env:{},
      resourceLimits:{maxOldGenerationSizeMb:90},stdout:true,stderr:true});
    let stopped=false;
    function done(data){
      if(stopped)return;
      stopped=true;clearTimeout(timer);instance.terminate().catch(()=>{});resolve(data?Buffer.from(data):null);
    }
    const timer=setTimeout(()=>done(null),7500);
    instance.once('message',done);instance.once('error',()=>done(null));instance.once('exit',()=>done(null));
  });
}
module.exports={verifiesPage,renderPage};
