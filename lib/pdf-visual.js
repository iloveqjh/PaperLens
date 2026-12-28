'use strict';
// Screen embedded raster objects, not rendered text, axis labels or vectors.
// Bound work per document and retain only small normalized texture descriptors.
const NX=6,NY=4,S=48,W=NX*S,H=NY*S;
const MAX_PAGES=36,MAX_OBJECTS=24000,MAX_PANELS=40,MAX_PAIRS=120,MAX_PIXELS=22000000;

function boxes(page,remaining){
  const api=page.module,ptr=api.wasmExports.malloc(24),found=[];
  if(!ptr)throw Error();
  try{
    const count=page.getObjectCount();
    for(let i=0;i<count;i++){
      if(!remaining.objects){remaining.partial=true;break;}
      remaining.objects--;
      const id=api._FPDFPage_GetObject(page.pageIdx,i);
      if(api._FPDFPageObj_GetType(id)!==3)continue;
      if(!api._FPDFImageObj_GetImagePixelSize(id,ptr,ptr+4))continue;
      const [w,h]=new Uint32Array(api.HEAPU8.buffer,ptr,2);
      if(w<32||h<32)continue;
      if(w*h>4000000||found.length>=64){remaining.partial=true;continue;}
      if(!api._FPDFPageObj_GetMatrix(id,ptr))continue;
      const [dx,b,c,dy,x,y]=new Float32Array(api.HEAPU8.buffer,ptr,6);
      // Decode PDF axis reversals and quarter turns into the displayed orientation.
      // PDF coordinates start at bottom left, bitmap rows at top left.
      const normal=Math.abs(dx)>1&&Math.abs(dy)>1&&Math.abs(b)<.01&&Math.abs(c)<.01;
      const swap=Math.abs(b)>1&&Math.abs(c)>1&&Math.abs(dx)<.01&&Math.abs(dy)<.01;
      if(!(normal||swap)||!Number.isFinite(dx+dy+x+y+b+c)){remaining.partial=true;continue;}
      const u=swap?c:dx,v=swap?b:dy;
      const left=x+Math.min(0,u),bottom=y+Math.min(0,v);
      found.push({id,x:left,y:bottom,x2:left+Math.abs(u),y2:bottom+Math.abs(v),w,h,dx:Math.abs(u),dy:Math.abs(v),
        swap,flipX:swap?u>0:u<0,flipY:swap?v>0:v<0});
    }
    return found;
  }finally{api.wasmExports.free(ptr);}
}
function adjacent(a,b){
  if(a.swap||b.swap)return false;
  if(Math.abs(a.w*b.dx/(b.w*a.dx)-1)>.05||Math.abs(a.h*b.dy/(b.h*a.dy)-1)>.05)return false;
  const ox=Math.min(a.x2,b.x2)-Math.max(a.x,b.x),oy=Math.min(a.y2,b.y2)-Math.max(a.y,b.y);
  return (Math.abs(ox)<.7&&oy>2)||(Math.abs(oy)<.7&&ox>2);
}
function panels(objects){
  const pending=new Set(objects),out=[];
  for(const first of pending){
    const tiles=[first];pending.delete(first);
    for(const t of tiles)for(const next of pending)if(adjacent(t,next)){tiles.push(next);pending.delete(next);}
    const x=Math.min(...tiles.map(o=>o.x)),y=Math.min(...tiles.map(o=>o.y));
    const dx=Math.max(...tiles.map(o=>o.x2))-x,dy=Math.max(...tiles.map(o=>o.y2))-y;
    const fill=tiles.reduce((n,o)=>n+o.dx*o.dy,0)/(dx*dy);
    // Many PDF writers split one large photograph into touching rectangles.
    // Never assume a partially filled or overlapping group is a single panel.
    if(tiles.length>1&&(fill<.985||fill>1.04)){
      for(const tile of tiles)out.push({...tile,tiles:[tile]});
    }else out.push({x,y,dx,dy,tiles});
  }
  return out;
}

function accumulate(api,box,t,sum,count){
  const bitmap=api._FPDFImageObj_GetBitmap(t.id);
  if(!bitmap)throw Error();
  try{
    const ptr=api._FPDFBitmap_GetBuffer(bitmap),stride=api._FPDFBitmap_GetStride(bitmap);
    const format=api._FPDFBitmap_GetFormat(bitmap),depth=[0,1,3,4,4][format],src=api.HEAPU8;
    if(!ptr||!depth||stride<t.w*depth||ptr+stride*t.h>src.length||
       api._FPDFBitmap_GetWidth(bitmap)!==t.w||api._FPDFBitmap_GetHeight(bitmap)!==t.h)throw Error();
    if(box.tiles.length===1){
      const hash=require('node:crypto').createHash('sha256');
      hash.update([t.w,t.h,format].join('/')+'|');
      for(let j=0;j<t.h;j++)hash.update(src.subarray(ptr+j*stride,ptr+j*stride+t.w*depth));
      box.pixels=hash.digest('hex');
    }
    const col=new Uint32Array(t.w);
    const hori=(i,width)=>Math.max(0,Math.min(W-1,Math.floor(W*(t.x-box.x+((t.flipX?width-1-i:i)+.5)*t.dx/width)/box.dx)));
    const vert=(j,height)=>W*Math.max(0,Math.min(H-1,Math.floor(H*(box.y+box.dy-t.y2+((t.flipY?height-1-j:j)+.5)*t.dy/height)/box.dy)));
    for(let i=0;i<t.w;i++)col[i]=t.swap?vert(i,t.w):hori(i,t.w);
    for(let j=0;j<t.h;j++){
      const offset=t.swap?hori(j,t.h):vert(j,t.h);
      for(let i=0,k=ptr+j*stride;i<t.w;i++,k+=depth){
        const index=offset+col[i];
        let gray=depth===1?src[k]:(29*src[k]+150*src[k+1]+77*src[k+2])/256;
        if(format===4)gray=255-(255-gray)*src[k+3]/255;
        sum[index]+=gray;count[index]++;
      }
    }
  }finally{api._FPDFBitmap_Destroy(bitmap);}
}

function centered(input){
  let mean=0,square=0;
  for(let i=0;i<input.length;i++)mean+=input[i];
  mean/=input.length;
  for(let i=0;i<input.length;i++){input[i]-=mean;square+=input[i]*input[i];}
  const norm=Math.sqrt(square);
  if(norm)for(let i=0;i<input.length;i++)input[i]/=norm;
  return norm/Math.sqrt(input.length);
}
function describe(gray){
  const cells=[];
  for(let y=0;y<NY;y++)for(let x=0;x<NX;x++){
    const tone=new Float32Array(32*32),detail=new Float32Array(tone.length);
    let n=0,rough=0,ink=0;
    const bins=new Uint16Array(32);
    for(let j=8;j<S-8;j++)for(let i=8;i<S-8;i++){
      const k=(y*S+j)*W+x*S+i;
      const v=gray[k],d=v-(gray[k-2]+gray[k+2]+gray[k-W*2]+gray[k+W*2])/4;
      tone[n]=v;detail[n++]=d;
      if(Math.abs(d)>3)rough++;
      if(v>8&&v<244)ink++;
      bins[v>>3]++;
    }
    const textured=rough>n*.21&&ink>n*.45&&bins.filter(v=>v>6).length>=6&&centered(tone)>7&&centered(detail)>3;
    cells.push(textured?{tone,detail}:null);
  }
  return cells;
}
function correlate(a,b){
  let r=0;
  for(let i=0;i<a.length;i++)r+=a[i]*b[i];
  return r;
}
function compare(a,b){
  const match=[];
  let valid=0;
  for(let i=0;i<a.length;i++){
    if(!a[i]||!b[i])continue;
    const row=Math.floor(i/NX),other=[];
    for(let j=row*NX;j<(row+1)*NX;j++)if(j!==i&&b[j])other.push(j);
    if(other.length<2)continue;
    valid++;
    const r=correlate(a[i].tone,b[i].tone),d=correlate(a[i].detail,b[i].detail);
    if(r<.70||d<.35)continue;
    const shift=Math.max(...other.map(j=>correlate(a[i].detail,b[j].detail)));
    if(d-shift>.15)match.push({r,d,shift,row,col:i%NX});
  }
  return {valid,match};
}
function candidate(a,b){
  const {valid,match}=compare(a.cells,b.cells);
  if(match.length<5||match.length<valid*.55||new Set(match.map(v=>v.row)).size<2||
     new Set(match.map(v=>v.col)).size<3)return null;
  const avg=key=>(match.reduce((n,v)=>n+v[key],0)/match.length).toFixed(2);
  return {title:'跨页图块出现同位置纹理相似',
    location:a.location+' ↔ '+b.location,
    detail:'各图归一到 '+W+'×'+H+'，固定分 4 行 6 列，比较每格中心 32×32。可比较 '+valid+' 格中 '+match.length+
      ' 格灰度相关 ≥0.70、纹理相关 ≥0.35，且纹理相关比同排其他可用列最高值高出 0.15 以上。命中格平均灰度相关 '+avg('r')+
      '，平均纹理相关 '+avg('d')+'，错列最高值均值 '+avg('shift')+'。',
    review:'按 PDF 页码和左上角坐标核对原图、分组与共同对照。此筛查不能证明复用，相关系数不代表相同面积或造假概率。'};
}
const N=96,STRIDE=N+1;
const transforms=['保持方向','水平镜像','垂直镜像','旋转 180°','顺时针旋转 90°','逆时针旋转 90°','沿主对角线翻转','沿副对角线翻转'];
// Indices into the original grid for eight orientations of its displayed pixels.
function orient(raw,n,t){
  const out=new Float32Array(n*n);
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    let i=t<4?x:y,j=t<4?y:x;
    if(t===1||t===3||t===5||t===7)i=n-1-i;
    if(t===2||t===3||t===4||t===7)j=n-1-j;
    out[y*n+x]=raw[j*n+i];
  }
  return out;
}
// Average pixels in a square coordinate system. The old 6x4 test is kept
// separately: rotation by 90 degrees would transpose its non-square cells.
function square(sum,count){
  const integral=new Float32Array(STRIDE*STRIDE);
  let filled=0,busy=0,mid=0;
  const bins=new Uint16Array(32),row=new Float32Array(N);
  for(let y=0;y<N;y++){
    let line=0,prev=0;
    for(let x=0;x<N;x++){
      const k=2*y*W+3*x;
      let s=0,n=0;
      for(let j=k;j<k+3;j++){s+=sum[j]+sum[j+W];n+=count[j]+count[j+W];}
      const v=n?s/n:255;
      if(n)filled++;
      if(v>8&&v<246)mid++;
      if(x&&y&&Math.abs(v-prev)>3&&Math.abs(v-row[x])>3)busy++;
      bins[v>>3]++;
      prev=v;row[x]=v;line+=v;
      integral[(y+1)*STRIDE+x+1]=integral[y*STRIDE+x+1]+line;
    }
  }
  if(filled<N*N*.96||busy<N*N*.08||mid<N*N*.4||bins.filter(v=>v>35).length<5)return null;
  const grids={};
  for(const n of [8,16,24]){
    const sample=new Float32Array(n*n);
    sampleRect(integral,0,0,N,N,n,sample);
    if(centered(sample)<(n===24?2:.45))return null;
    grids[n]=transforms.map((_,t)=>orient(sample,n,t));
  }
  return {integral,grids};
}
function sampleRect(src,x,y,w,h,n,out){
  let i=0;
  for(let j=0,top=y;j<n;j++){
    const bottom=y+Math.round((j+1)*h/n),a=top*STRIDE,b=bottom*STRIDE;
    for(let k=0,left=x;k<n;k++){
      const right=x+Math.round((k+1)*w/n);
      out[i++]=(src[b+right]-src[b+left]-src[a+right]+src[a+left])/((right-left)*(bottom-top));
      left=right;
    }
    top=bottom;
  }
}
function coarse(large,small){
  const src=large.grid.integral,refs=small.grid.grids[8],out=new Float32Array(64);
  const ratio=small.ratio/large.ratio,inv=1/(small.ratio*large.ratio);
  const sizes=new Set();
  // Square fractions are independent of the original aspect ratio. Also
  // approximate the margins implied by the two displayed aspect ratios.
  for(let size=N;size>=N/2;size-=8){
    sizes.add(size*100+size);
    for(const aspect of [ratio,inv]){
      const w=aspect>1?size:Math.round(size*aspect/4)*4;
      const h=aspect<1?size:Math.round(size/aspect/4)*4;
      if(Math.min(w,h)>=48)sizes.add(w*100+h);
    }
  }
  let best=null,score=.54;
  for(const code of sizes){
    const w=Math.floor(code/100),h=code%100;
    for(let y=0;y<=N-h;y+=4)for(let x=0;x<=N-w;x+=4){
      sampleRect(src,x,y,w,h,8,out);
      if(centered(out)<.45)continue;
      for(let t=0;t<refs.length;t++){
        const r=correlate(out,refs[t]);
        if(r>score){
          score=r;best={x,y,w,h,t};
          if(r>.9999&&w===N&&h===N)return best;
        }
      }
    }
  }
  return best;
}
function refine(large,small,box){
  const src=large.grid.integral,ref=small.grid.grids[16][box.t],out=new Float32Array(256);
  let score=-1;
  function tryRect(x,y,w,h){
    if(x<0||y<0||w<45||h<45||x+w>N||y+h>N)return;
    sampleRect(src,x,y,w,h,16,out);
    if(centered(out)<.8)return;
    const r=correlate(out,ref);
    if(r>score){score=r;Object.assign(box,{x,y,w,h});}
  }
  tryRect(box.x,box.y,box.w,box.h);
  for(const step of [4,2,1]){
    for(const d of [-step,step]){
      const {x,y,w,h}=box;
      tryRect(x+d,y,w,h);tryRect(x,y+d,w,h);
      tryRect(x+d,y,w-d,h);tryRect(x,y+d,w,h-d);
      tryRect(x,y,w+d,h);tryRect(x,y,w,h+d);
    }
  }
  return score;
}
// The final test uses a separate 24x24 grid. Require local agreement across
// multiple quadrants and compare high-pass texture with one-cell displacements.
// A repeated edge, flat background or slowly varying gradient is insufficient.
function verify(large,small,box){
  const {x,y,w,h,t}=box,n=24,a=new Float32Array(n*n),b=small.grid.grids[n][t];
  sampleRect(large.grid.integral,x,y,w,h,n,a);
  if(centered(a)<2)return null;
  const tone=correlate(a,b);
  if(tone<.89)return null;
  let votes=0,runner=-1;
  const field=new Float32Array(400),shift=new Float32Array(400);
  function detail(src,k){return src[k]-(src[k-1]+src[k+1]+src[k-n]+src[k+n])*.25;}
  for(let j=2,i=0;j<n-2;j++)for(let k=2;k<n-2;k++)field[i++]=detail(a,j*n+k);
  if(centered(field)<.003)return null;
  let texture=0;
  for(const offset of [0,1,-1,n,-n]){
    for(let j=2,i=0;j<n-2;j++)for(let k=2;k<n-2;k++)shift[i++]=detail(b,j*n+k+offset);
    if(centered(shift)<.003)return null;
    const r=correlate(field,shift);
    if(!offset)texture=r;else runner=Math.max(runner,r);
  }
  if(texture<.74||texture-runner<.22)return null;
  for(let top=0;top<n;top+=12)for(let left=0;left<n;left+=12){
    const u=new Float32Array(144),v=new Float32Array(144);
    for(let j=0,i=0;j<12;j++)for(let k=0;k<12;k++){
      const p=(top+j)*n+left+k;
      u[i]=a[p];v[i++]=b[p];
    }
    if(centered(u)>.009&&centered(v)>.009&&correlate(u,v)>.82)votes++;
  }
  return votes>=3?{tone,texture,runner,votes}:null;
}
function transformed(a,b,stop){
  if(!a.grid||!b.grid)return null;
  for(const [large,small] of [[a,b],[b,a]]){
    if(performance.now()>stop)break;
    const box=coarse(large,small);
    if(!box||refine(large,small,box)<.8)continue;
    const metric=verify(large,small,box);
    if(!metric)continue;
    const {x,y,w,h,t}=box;
    const cropped=w<N-2||h<N-2;
    const where=cropped?'裁剪窗口':(w===N&&h===N?'全幅':'近全幅窗口');
    const mode=t?transforms[t]:(cropped?'裁剪对齐':'同向归一缩放');
    return {
      title:(large.page===small.page?'同页':'跨页')+'图块经'+mode+'后纹理相似',
      location:large.location+' ↔ '+small.location,
      detail:'后图'+transforms[t]+'，与前图'+where+'对照。以各图左上为原点，宽高各归一到 96 格，前图窗口左 '+x+'、顶 '+y+'、宽 '+w+'、高 '+h+
        ' 格。重采样为 24×24，灰度相关 '+metric.tone.toFixed(3)+'，高频纹理相关 '+metric.texture.toFixed(3)+
        '，横纵错开一格最高 '+metric.runner.toFixed(3)+'。4 个象限中 '+metric.votes+' 个灰度相关超过 0.82。筛选要求灰度 ≥0.89、纹理 ≥0.74、纹理较错位高 ≥0.22，且至少 3 个象限达标。',
      review:'从原 PDF 按显示方向提取两块位图，按上述窗口和方向叠合，对照分组、图注、共用底图和原文件。仅筛查亮度纹理，不能证明复用。相关系数不代表相同面积或造假概率。'
    };
  }
  return null;
}

function inspect(doc,pages){
  const result={checked:0,pairs:0,hits:[],limits:[]},seen=[];
  const remaining={objects:MAX_OBJECTS,pixels:MAX_PIXELS,partial:false};
  const sum=new Float32Array(W*H),count=new Uint32Array(W*H),gray=new Uint8Array(W*H);
  const stop=performance.now()+1600;
  const limit=Math.min(pages.length,MAX_PAGES);
  if(limit<doc.getPageCount())result.limits.push('嵌入图片仅筛查前 '+limit+' 页。');
  try{
    outer:for(let i=0;i<limit;i++){
      const page=pages[i],api=page.module;
      const {originalHeight:h}=page.getOriginalSize();
      for(const box of panels(boxes(page,remaining))){
        if(seen.length>=MAX_PANELS||result.pairs>=MAX_PAIRS||performance.now()>stop){
          remaining.partial=true;break outer;
        }
        const first=box.tiles[0];
        const dw=box.dx*(first.swap?first.h:first.w)/first.dx,dh=box.dy*(first.swap?first.w:first.h)/first.dy;
        if(box.dx<50||box.dy<50||Math.min(dw,dh)<N)continue;
        const size=box.tiles.reduce((n,t)=>n+t.w*t.h,0);
        if(size>remaining.pixels){remaining.partial=true;continue;}
        remaining.pixels-=size;
        sum.fill(0);count.fill(0);
        try{for(const tile of box.tiles)accumulate(api,box,tile,sum,count);}
        catch{remaining.partial=true;continue;}
        for(let k=0;k<gray.length;k++)gray[k]=count[k]?Math.round(sum[k]/count[k]):255;
        const cells=dw>=W&&dh>=H?describe(gray):null;
        const location='第 '+(i+1)+' 页（距左 '+Math.round(box.x)+'、距顶 '+Math.round(h-box.y-box.dy)+'，'+
          Math.round(box.dx)+'×'+Math.round(box.dy)+' 点）';
        const textured=cells&&cells.filter(Boolean).length>=5;
        const grid=square(sum,count);
        let exact=false;
        if(box.pixels&&(grid||textured)){
          const hist=new Uint32Array(64);
          for(let k=0;k<gray.length;k++)if(count[k])hist[gray[k]>>2]++;
          exact=hist.filter(c=>c>=24).length>=8;
        }
        if(!textured&&!grid&&!exact)continue;
        const current={box,exact,cells:textured?cells:null,grid,location,page:i,ratio:box.dx/box.dy};
        for(const other of seen){
          const a=other.box,prev=a.tiles[0],same=i===other.page;
          if(same&&a.x+a.dx>box.x&&box.x+box.dx>a.x&&a.y+a.dy>box.y&&box.y+box.dy>a.y)continue;
          const legacy=!same&&current.cells&&other.cells&&Math.abs(Math.log(current.ratio/other.ratio))<=.09;
          const raw=other.exact&&exact;
          if(!legacy&&!raw&&!(other.grid&&grid))continue;
          if(result.pairs>=MAX_PAIRS||performance.now()>stop){remaining.partial=true;break;}
          result.pairs++;
          let hit;
          if(raw&&a.pixels===box.pixels&&first.swap===prev.swap&&first.flipX===prev.flipX&&first.flipY===prev.flipY){
            hit={
              title:(same?'同页':'跨页')+'两处嵌入图像的解码像素一致',
              location:other.location+' ↔ '+location,
              detail:'两处均为 '+first.w+'×'+first.h+' 像素。解码位图尺寸、格式与逐行像素的 SHA-256 一致，摘要前 16 位为 '+box.pixels.slice(0,16)+'。',
              review:'对照两处图注、组别和原始文件，核实是否为已说明的共用对照、示意底图或分层叠加。此处仅确认嵌入位图相同，无法推定原因。'
            };
          }else{
            hit=(legacy&&candidate(other,current))||transformed(other,current,stop);
          }
          if(hit&&result.hits.length<6)result.hits.push(hit);
          else if(hit)remaining.truncated=true;
        }
        seen.push(current);result.checked++;
      }
    }
  }catch{remaining.partial=true;}
  if(remaining.partial||performance.now()>stop)result.limits.push('部分嵌入图未解码或超过筛查预算。');
  if(remaining.truncated)result.limits.push('仅展示前 6 对候选图块。');
  result.limits.push('同页分离位图和跨页位图筛查，每边至少 50 点、96 像素。对纹理充分的图块试配镜像、直角旋转、缩放和每边保留约一半以上的矩形裁剪。未覆盖矢量、任意角度、重叠图层、所有裁剪或组合图内部子图。');
  return result;
}
module.exports={inspect};
