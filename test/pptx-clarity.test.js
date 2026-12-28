'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {inflateRawSync}=require('node:zlib');
const {visionSummary}=require('../public/reading');
const {buildPptx}=require('../lib/pptx');

// Assert on visible slide content, so a caveat hidden in notes cannot pass.
function visible(item,findings=[]){
  const {buffer}=buildPptx({items:[{paper:'P001',title:'模拟材料',...item}],findings,hits:findings.length});
  const slides=[];
  for(let i=0;buffer.readUInt32LE(i)===0x04034b50;){
    const start=i+30+buffer.readUInt16LE(i+26),end=start+buffer.readUInt32LE(i+18);
    if(/^ppt\/slides\/slide\d+\.xml$/.test(buffer.toString('utf8',i+30,start)))
      slides.push(inflateRawSync(buffer.subarray(start,end)).toString());
    i=end;
  }
  return slides.join('\n');
}
test('页号和非空图像观察必须对应，输出不能声称已核实或已经交给正文模型',()=>{
  const vision={status:'ok',pages:[2,3],observations:[
    {page:2,region:'图一',observation:'  '},{page:3,region:'图二',observation:'疑似标记'},
    {page:8,region:'无关图',observation:'无关观察'}],message:'读图记录单列展示，没有送入正文模型。'};
  const report={vision,aiReview:{scope:'检查细节',alternative:'比例不同',question:'核对图注'}};
  assert.equal(visionSummary(vision).rows.length,1);
  const text=visible(report);
  assert.match(text,/已读第 3 页，观察待核实/);
  assert.match(text,/没有送入正文模型/);
  assert.doesNotMatch(text,/已读第 2|无关观察|已核实/);
  vision.observations=[];
  assert.equal(visionSummary(vision).rows.length,0);
  assert.match(visible(report),/没有可用图像记录/);
  assert.doesNotMatch(visible(report),/已读第/);
});
test('材料缺失时保留导出，区分未完成、未定位和部分定位',()=>{
  const text=visible({aiSkipped:'未取得完整正文。'});
  assert.match(text,/材料范围与补核清单/);assert.match(text,/未取得完整正文/);
  assert.doesNotMatch(text,/在已检查的范围内未发现/);
  const item={coverage:{textChars:90},aiFullText:{chars:90},aiReview:{requested:2,anchors:[]}};
  assert.match(visible(item),/未定位到原文引文/);
  item.aiReview.anchors.push({location:'提取行 3',quote:'仅有一段可定位引文'});
  assert.match(visible(item),/已定位 1\/2 处引文/);
});
test('常见重合只汇总一次，不占用其他线索的逐项复核位置',()=>{
  const items=Array.from({length:15},(_,i)=>({id:'B'+i,paper:'P001',kind:'文字重合',background:true,location:'第 '+(i+1)+' 页'}));
  const paper={coverage:{textChars:900}};
  const text=visible(paper,items);
  assert.match(text,/常见段落重合 15 处/);
  assert.doesNotMatch(text,/证据复核|本演示稿展示 0 条/);
  items.push({id:'N1',paper:'P001',kind:'数值复算',title:'检查分母',location:'表 1',detail:'核对组别'});
  const mixed=visible(paper,items);
  assert.equal(mixed.match(/证据复核/g)?.length,1);
  assert.match(mixed,/检查分母/);
});
test('附录展示全部方向、数字缺项、跨页定位及模型长文本末尾',()=>{
  const aiReview={scope:'说明'.repeat(1150)+'结论在此',alternative:'可能'.repeat(200)+'须保留的解释',question:'请求'.repeat(160)+'须保留的问题'};
  const verification={skill:{name:'paper-data-audit',version:'3.0',methods:58,axes:16},
    counts:{total:90,evaluated:81,unknown:9,conflicts:1,omitted:0},
    ledger:Array.from({length:90},(_,i)=>({page:2,line:i+1,label:i===89?'冲突项优先':'结果',observed:'13',computed:'12',status:i===89?'conflict':'pass'})),
    checks:Array.from({length:16},(_,i)=>({id:i+1,title:'方向'+(i+1),status:'待核原件',reason:'原因'+(i+1)})),
    cross:{pairs:[{pages:[1,8],lines:[4,11],left:'较早一处',right:'较晚一处',source:'模型定位',result:'比对意见'}]}};
  const vision={status:'failed',coverage:{total:2,covered:0,missing:2,items:[{page:1,region:'表3',status:'partial',reason:'无法判断坐标'}]}};
  const text=visible({aiReview,verification,vision,coverage:{textChars:10}});
  for(const expected of ['规则线索与模型建议分开统计','结论在此','须保留的解释','须保留的问题','方向16','原因16','未复算 9 项','冲突项优先','另有 30 条未列出','较早一处','较晚一处','第 8 页 · 11 行','比对意见','无法判断坐标','未覆盖或不完整 2 项']){
    assert.ok(text.includes(expected),expected);
  }
});
test('异常数据不重复展开，批量附录达到上限时必须显示省略提示',()=>{
  const malformed={counts:{unknown:[]},checks:[null,{},'坏记录'],cross:{pairs:[null,1,{pages:null,lines:{}}]},ledger:[null,{observed:[]}]};
  const text=visible({verification:malformed,aiReview:{scope:{},alternative:[[]],anchors:[null]}});
  assert.doesNotMatch(text,/\[object Object\]/);
  const items=Array.from({length:80},(_,i)=>({paper:'P'+i,title:'材料',verification:malformed}));
  const report=buildPptx({items,findings:[]});
  assert.ok(report.slides>170&&report.slides<205);
  assert.ok(report.buffer.length<1500000);
});
test('同页多项、跨过三页的观察逐条展示，遗漏与读图记录分开统计',()=>{
  const observations=Array.from({length:9},(_,i)=>({page:1+Math.floor(i/2),region:'图 '+(i+1),observation:'观察编号'+(i+1)}));
  const vision={status:'ok',pages:[1,2,3,4,5],observations,
    coverage:{total:10,covered:9,missing:1,items:[{page:5,region:'图 10',status:'missed',reason:'没有返回结果'}]}};
  const text=visible({vision});
  assert.equal(text.match(/观察编号\d/g).length,9);
  assert.equal(text.match(/图像助手     \/     P001/g).length,5);
  assert.match(text,/图表记录 9/);
  assert.match(text,/没有返回结果/);
  assert.match(text,/有清晰记录 9 \/ 10 项/);
});
