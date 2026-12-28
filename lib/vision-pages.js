'use strict';
// Inventory before rendering, so a resource limit never silently drops later pages.
// The worker owns every WASM handle. No annotation, form or attachment layer.
const {encodePNG,cropResize}=require('./png');
const {MAX_TARGETS,targets}=require('./vision-inventory');
const MAX_BYTES=9*1024*1024,MAX_PAGES=48,EDGE=1280;
// Leave room for the output bitmap, RGB conversion and text review on the
// small server. This is a best-effort guard, not a limit on PDFium's heap.
const RENDER_BUDGET=248*1024*1024;

function geometry(page,budget){
  const {originalWidth:w,originalHeight:h}=page.getOriginalSize();
  if(!(w>0&&h>0&&Number.isFinite(w+h)&&w/h>.32&&w/h<3))return;
  const api=page.module,ptr=api.wasmExports.malloc(16);
  if(!ptr)return;
  let area=0,pixels=0,paths=0,boxes=0;
  function inspect(count,get,depth){
    if(count<0||count>budget.objects||depth>3)return false;
    budget.objects-=count;
    for(let i=0;i<count;i++){
      const id=get(i),type=api._FPDFPageObj_GetType(id);
      if(type===2){paths+=Math.min(8,api._FPDFPath_CountSegments(id));continue;}
      const oldPixels=pixels,oldPaths=paths;
      if(type===5){
        if(!inspect(api._FPDFFormObj_CountObjects(id),j=>api._FPDFFormObj_GetObject(id,j),depth+1))return false;
      }else if(type===3){
        if(!api._FPDFImageObj_GetImagePixelSize(id,ptr,ptr+4))return false;
        const [x,y]=new Uint32Array(api.HEAPU8.buffer,ptr,2);
        pixels+=x*y;
        if(pixels>20_000_000)return false;
        if(x<32||y<32)continue;
      }else continue;
      // Nested form objects have their own coordinate system. Use their
      // enclosing box in page space only, and never add nested areas twice.
      if(depth||!api._FPDFPageObj_GetBounds(id,ptr,ptr+4,ptr+8,ptr+12))continue;
      const [l,b,r,t]=new Float32Array(api.HEAPU8.buffer,ptr,4);
      if(!Number.isFinite(l+b+r+t))continue;
      const size=Math.max(0,Math.min(w,r)-Math.max(0,l))*Math.max(0,Math.min(h,t)-Math.max(0,b));
      if(type===3||pixels>oldPixels||paths-oldPaths>=48){
        area+=size/(w*h);
        if(size>=w*h*.025)boxes++;
      }
    }
    return true;
  }
  try{
    if(!inspect(page.getObjectCount(),j=>api._FPDFPage_GetObject(page.pageIdx,j),0))return;
  }finally{api.wasmExports.free(ptr);}
  return {page,w,h,pixels,area,paths,boxes};
}

function render({page,w,h}){
  const scale=EDGE/Math.max(w,h);
  const width=Math.floor(w*scale),height=Math.floor(h*scale);
  const api=page.module,bmp=api._FPDFBitmap_Create(width,height,0);
  if(!bmp)return;
  try{
    api._FPDFBitmap_FillRect(bmp,0,0,width,height,0xffffffff);
    api._FPDF_RenderPageBitmap(bmp,page.pageIdx,0,0,width,height,0,0);
    const start=api._FPDFBitmap_GetBuffer(bmp),stride=api._FPDFBitmap_GetStride(bmp),src=api.HEAPU8;
    if(!start||stride<width*4||start+stride*height>src.length||api._FPDFBitmap_GetFormat(bmp)!==3)return;
    const rgb=Buffer.alloc(width*height*3);
    let n=0,ink=0;
    for(let y=0;y<height;y++){
      for(let i=start+y*stride,end=i+width*4;i<end;i+=4){
        rgb[n++]=src[i+2];rgb[n++]=src[i+1];rgb[n++]=src[i];
        if(src[i]<225||src[i+1]<225||src[i+2]<225)ink++;
      }
    }
    if(ink>width*height*.002)return {width,height,rgb};
  }finally{api._FPDFBitmap_Destroy(bmp);}
}

function compact(img,quota){
  let png=encodePNG(img.width,img.height,img.rgb);
  if(png.length<=quota)return png;
  const edge=Math.max(900,Math.floor(EDGE*Math.sqrt(quota/png.length)*.90));
  const reduced=cropResize(img,[0,0,img.width,img.height],edge,edge);
  return encodePNG(reduced.width,reduced.height,reduced.rgb);
}

function selectPages(handles,texts,visual){
  const priority=new Map();
  for(const hit of visual?.hits||[])for(const [,page] of hit.location.matchAll(/第 (\d+) 页/g)){
    priority.set(+page,(priority.get(+page)||0)+1);
  }
  const budget={objects:100000},candidates=[],selected=[],inventory=[];
  const stop=performance.now()+13000;
  for(let i=0;i<handles.length;i++){
    if(inventory.length>=MAX_TARGETS){
      inventory.push({page:i+1,region:'后续页面',reason:'超过图表清单上限，后续页面未覆盖'});
      break;
    }
    const page=i+1;
    let shape;
    if(budget.objects>0&&performance.now()<stop){
      try{shape=geometry(handles[i],budget);}catch{/* retain text-side inventory */}
    }
    const regions=targets(texts[i]||'',shape,priority.has(page));
    if(!shape&&!regions.length)regions.push('图表候选');
    if(!regions.length)continue;
    const tasks=regions.slice(0,MAX_TARGETS-inventory.length).map(region=>({page,region}));
    inventory.push(...tasks);
    if(!shape)for(const item of tasks)item.reason='页面结构或渲染资源受限';
    else candidates.push({...shape,index:i,tasks});
    if(tasks.length<regions.length){
      inventory.push({page,region:'其余图表',reason:'超过图表清单上限，余项未覆盖'});
      break;
    }
  }
  let left=MAX_BYTES;
  for(const [index,row] of candidates.entries()){
    const skip=why=>{for(const t of row.tasks)t.reason=why;};
    if(performance.now()>=stop){skip('图表渲染时间已用完');continue;}
    if(selected.length>=MAX_PAGES||left<1024){skip('图页缓存预算已用完');continue;}
    if(process.memoryUsage.rss()+4*row.pixels>RENDER_BUDGET){skip('渲染内存不足');continue;}
    try{
      const image=render(row);
      if(!image){skip('页面没有可读图像');continue;}
      const slots=Math.min(MAX_PAGES-selected.length,candidates.length-index);
      const png=compact(image,Math.min(700*1024,left/slots));
      if(png.length>Math.min(1400*1024,left)){skip('图片超过传输或缓存预算');continue;}
      selected.push({page:row.index+1,mime:'image/png',data:png.toString('base64')});
      left-=png.length;
    }catch{skip('页面渲染失败');}
  }
  // Enumerable so Worker.postMessage preserves it. The entire array remains
  // private until server-side consent and image transport checks have passed.
  selected.inventory=inventory;
  return selected;
}

// Worker messages use structured clone and require enumerable properties.
// As soon as a result reaches the main thread, omit pixels from JSON/spreads.
function hidePages(view){
  const docs=view._fullPaper?[view._fullPaper]:Object.values(view._fullPapers||{});
  for(const doc of docs){
    if(doc?.visionPages)Object.defineProperty(doc,'visionPages',{enumerable:false});
  }
  return view;
}
module.exports={selectPages,hidePages};
