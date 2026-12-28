'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const zlib=require('node:zlib');
const {extractPdfPages}=require('../lib/pdf');
const {PDFiumLibrary}=require('@hyzyla/pdfium');
let library;
test.before(async()=>{library=await PDFiumLibrary.init();});
test.after(()=>{library.destroy();});
// Deliberately independent grayscale fixtures, read through the real PDFium path.
function texture(phase=1){
  return (x,y)=>124+31*Math.sin(.13*x+.33*phase*y)+23*Math.cos(.07*x-.09*phase*y)
    +24*Math.cos(.08*x+.02*y*Math.sin(.01*x))+18*Math.sin(.18*y+.019*x)+17*Math.sin(.063*x+.11*y);
}
function bitmap(fn,w=384,h=288){
  const data=Buffer.alloc(w*h);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++)data[y*w+x]=Math.round(Math.min(255,Math.max(0,fn(x,y))));
  return {data,w,h};
}
function pdf(pages){
  const objects=[null,'<< /Type /Catalog /Pages 2 0 R >>',''];
  const add=o=>objects.push(o)-1;
  const stream=(dict,s)=>add('<< '+dict+' /Length '+s.length+' >>\nstream\n'+s+'\nendstream');
  const ids=pages.map(group=>{
    const refs=[],draw=[];
    group.forEach(({data,w,h,matrix},i)=>{
      const id=stream('/Type /XObject /Subtype /Image /Width '+w+' /Height '+h+' /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode',zlib.deflateSync(data).toString('latin1'));
      refs.push('/I'+i+' '+id+' 0 R');
      draw.push('q '+(matrix||[w/2,0,0,h/2,10+i*300,40]).join(' ')+' cm /I'+i+' Do Q');
    });
    const content=stream('',draw.join('\n'));
    return add('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 720 720] /Resources << /XObject << '+refs.join(' ')+' >> >> /Contents '+content+' 0 R >>');
  });
  objects[2]='<< /Type /Pages /Count '+pages.length+' /Kids ['+ids.map(i=>i+' 0 R').join(' ')+'] >>';
  let s='%PDF-1.4\n',xref='xref\n0 '+objects.length+'\n0000000000 65535 f \n';
  objects.forEach((obj,i)=>{
    if(!i)return;
    xref+=String(s.length).padStart(10,'0')+' 00000 n \n';
    s+=i+' 0 obj\n'+obj+'\nendobj\n';
  });
  return Buffer.from(s+xref+'trailer\n<< /Size '+objects.length+' /Root 1 0 R >>\nstartxref\n'+s.length+'\n%%EOF\n','latin1');
}
async function review(groups){
  return (await extractPdfPages(pdf(groups),{library})).visual;
}
const f=texture(),base=bitmap(f);
for(const [name,second,expected,same] of [
  ['原始同页',base,/解码像素一致/,true],
  ['原始跨页',base,/跨页两处嵌入图像的解码像素一致/,false],
  ['水平镜像',bitmap((x,y)=>f(383-x,y)),/水平镜像/,true],
  ['垂直镜像',bitmap((x,y)=>f(x,287-y)),/垂直镜像/,false],
  ['顺时针翻转回正',bitmap((x,y)=>f(383-y,x),288,384),/顺时针旋转 90°/,true],
  ['逆时针翻转回正',bitmap((x,y)=>f(y,287-x),288,384),/逆时针旋转 90°/,false],
  ['半周',bitmap((x,y)=>f(383-x,287-y)),/旋转 180°/,true],
  ['整幅缩放及对比度变化',bitmap((x,y)=>f(x*2,y*2)*.75+17,192,144),/归一缩放/,true],
  ['非居中裁剪',bitmap((x,y)=>f(x+36,y+51),288,216),/裁剪对齐/,false],
  ['非等比裁剪',bitmap((x,y)=>f(x+20,y+51),320,180),/裁剪对齐/,true],
  ['裁剪后反向输入',bitmap((x,y)=>f(316-x,y+21),288,216),/水平镜像/,false],
  ['PDF 矩阵镜像',{...base,matrix:[-192,0,0,144,510,40]},/水平镜像/,true],
  ['PDF 矩阵旋转',{...base,matrix:[0,192,-144,0,510,40]},/顺时针旋转 90°/,true],
]){
  test('位图像素比对 · '+name,async()=>{
    const input=[base,second];
    if(name==='裁剪后反向输入')input.reverse();
    const v=await review(same?[input]:input.map(x=>[x]));
    assert.equal(v.pairs,1,JSON.stringify(v));
    assert.equal(v.hits.length,1,JSON.stringify(v));
    assert.match(v.hits[0].title,expected);
    assert.match(v.hits[0].location,same?/第 1 页.*↔ 第 1 页/:/第 2 页/);
    if(expected.source.includes('镜像')||expected.source.includes('裁剪')){
      assert.match(v.hits[0].detail,/前图窗口左 .*高频纹理相关/);
      assert.match(v.hits[0].review,/不能证明复用/);
    }
  });
}
test('单色、渐变、无关图像和同页重叠不报相似',async()=>{
  const flat=bitmap(()=>240),ramp=bitmap((x,y)=>x/4+y/4);
  for(const group of [[flat,flat],[ramp,ramp],[ramp,bitmap((x,y)=>(383-x)/4+y/4)],[base,bitmap(texture(5))],[base,{...base,matrix:[192,0,0,144,10,40]}]]){
    assert.deepEqual((await review([group])).hits,[]);
  }
});
test('图片数、候选数和配对预算有上限',async()=>{
  const v=await review(Array.from({length:20},()=>[base]));
  assert.ok(v.hits.length<=6&&v.pairs<=120&&v.checked<=40);
  assert.match(v.limits.join(' '),/预算/);
});


test('不同位图和互不相干的噪声不应匹配',async t=>{
  let seed=17291;
  const random=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)>>>24);
  const entries=Array.from({length:16},(_,i)=>[bitmap(random,288+i*6,240)]);
  const input=pdf(entries),start=performance.now();
  const {visual:v}=await extractPdfPages(input,{library});
  t.diagnostic('16 个独立噪声页 · 完成 '+v.pairs+' 对 · '+Math.round(performance.now()-start)+' ms');
  assert.deepEqual(v.hits,[]);
  assert.ok(v.pairs===120||v.limits.some(x=>x.includes('预算')));
});
test('保留固定格跨页比较',async()=>{
  let seed=277;
  const fn=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)>>>24);
  const a=bitmap(fn,288,192),b={...a,data:Buffer.from(a.data)};
  b.data[0]=b.data[0]^1;
  const v=await review([[a],[b]]);
  assert.match(v.hits[0]?.title||'',/跨页图块出现同位置纹理相似/);
});


test('随机像素纹理的非居中裁剪可被定位',async()=>{
  let seed=456;
  const src=bitmap(()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)>>>24),480,384);
  const cut=bitmap((x,y)=>src.data[(y+72)*480+x+40],360,288);
  const v=await review([[src],[cut]]);
  assert.equal(v.hits.length,1,JSON.stringify(v));
  assert.match(v.hits[0].detail,/前图窗口左 8、顶 18、宽 72、高 72 格/);
});
test('缩放、镜像和裁剪叠加后仍提供方向',async()=>{
  const cut=bitmap((x,y)=>f(329-1.5*x,20+1.5*y),192,144);
  const v=await review([[base],[cut]]);
  assert.match(v.hits[0]?.title||'',/水平镜像/);
  assert.match(v.hits[0].detail,/裁剪窗口/);
});
