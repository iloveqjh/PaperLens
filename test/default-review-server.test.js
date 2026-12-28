'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {service,custom}=require('./http-fixture.cjs');
const {preview,confirm,file,docFile,first}=require('./single-pdf.test');
const {instruction}=require('../lib/model');
for(const [label,p] of Object.entries({
  '地址码缺失':{paperCode:undefined},'未知码':{paperCode:'PL-ABCD-1111-2345'},'DOI 冒充地址码':{paperCode:first.doi},
  '未确认数据保存':{notice:undefined},'无文件':{files:[]},'多篇':{files:[file,file]},'二进制冒充 PDF':{files:[{path:'x.pdf',data:Buffer.alloc(60).toString('base64')}]},
  '其他扩展名':{files:[{...file,path:'file.xlsm'}]},'文件夹':{files:[{...file,path:'a/file.pdf'}]},'试图传入远程链接':{refs:['W1234']},
  '超长要求':{reviewFocus:'查'.repeat(21)},'非法要求':{reviewFocus:['bad']},'夹带换行':{reviewFocus:'标题\n表格'},
  '无法确认的调用':{allowExcerpts:'true'},'演示入口夹带上传':{source:'demo'},'过时客户端':{fullText:undefined},
  '自定义共享模型':{apiBase:custom.apiBase,model:'abc'},'绕过提取':{fullText:'confirm',mode:'shared'},
})){
  test(label+' 在读文或发送前拒绝',async t=>{
    const {post,calls,app}=await service(t);
    const r=await post('analyze',{...preview,...p});
    assert.equal(r.status,400);assert.equal(calls.length,0);assert.equal(app.reviewRecords({}).reviews,0);
  });
}
test('错传其他论文、论文题名只在第二页参考文献、没有正文均不会计费',async t=>{
  const {post,app,calls}=await service(t);
  const wrong=await post('analyze',{...preview,files:[docFile('10.1234/other')]});
  assert.equal(wrong.type,'error');assert.match(wrong.message,/不匹配/);
  assert.equal(calls.length,0);assert.equal(app.reviewRecords({}).reviews,0);
  const {matchesPaper}=require('../lib/paper-desk');
  assert.equal(matchesPaper({text:'[PDF 第 1 页]\n1| Another article\n[PDF 第 2 页]\n1| '+first.doi},first),false);
});
test('不可将同一预览换到另一地址码或另一账号，退出后作废',async t=>{
  const {post,base,calls}=await service(t);
  const id=(await post('analyze',preview)).previewId;
  const other=(await(await fetch(base+'/api/plaza')).json()).data.items[1].code;
  const body={...confirm,previewId:id};
  assert.equal((await post('analyze',{...body,paperCode:other})).type,'error');
  assert.equal((await post('analyze',body,'')).status,401);
  await post('logout',{});
  const signed=await post('login',{name:'测试学生',password:'Test only 123'},'');
  assert.equal((await post('analyze',body,signed.headers.get('set-cookie').split(';')[0])).type,'error');
  assert.equal(calls.length,0);
});
test('20 个 Unicode 字符允许、21 个拒绝，提示为数据，模型使用文字逻辑指令',async t=>{
  const {post,app,calls,cookie,base}=await service(t);
  const focus='检查文字逻辑'+'🔎'.repeat(14);
  const pre=await post('analyze',{...preview,reviewFocus:focus});
  assert.equal(pre.type,'full-preview');assert.equal(pre.pageCount,1);assert.ok(pre.chars>100);
  const req={...confirm,reviewFocus:focus,previewId:pre.previewId};
  assert.equal((await post('analyze',{...req,reviewFocus:focus+'1'})).status,400);
  assert.equal((await post('analyze',{...req,notice:false})).status,400);
  const {result}=await post('analyze',{...req,saveHistory:true});
  assert.equal(result.aiEnabled,true);assert.equal(result.debited,1);
  const ms=JSON.parse(calls[0].opts.body).messages;
  assert.equal(ms.length,2);assert.equal(ms[0].content,instruction);
  assert.match(instruction,/文字逻辑/);assert.equal(JSON.parse(ms[1].content).reviewFocus,focus);
  assert.doesNotMatch(JSON.stringify(result),/Synthetic test|_fullPaper|🔎|one\.pdf/);
  const hist=(await(await fetch(base+'/api/history',{headers:{cookie}})).json()).data;
  assert.equal(hist.length,1);assert.ok(hist[0].title.includes(first.title.slice(0,25)));
  assert.ok(!JSON.stringify(hist).includes(focus));
  const list=app.reviewRecords({});assert.equal(list.reviews,1);
  const r=app.reviewRecords({action:'detail',id:list.items[0].id});
  assert.equal(r.request,focus);assert.match(r.answer,/先读原文/);
  assert.equal((await post('reviews',{action:'list'})).status,404);
});
test('额度修改即时生效，强制停止共享，个人模式和共享分开记账',async t=>{
  const {calls,app,review,advance}=await service(t);
  const shared={mode:'shared',files:[file],saveHistory:false};
  await app.setLimit(1);
  assert.equal((await review('analyze',shared)).result.debited,1);
  advance(301);assert.equal((await review('analyze',shared)).status,429);
  assert.equal((await review('analyze',{files:[file],...custom})).result.debited,0);
  await app.setLimit(2);assert.equal((await review('analyze',shared)).result.debited,1);
  assert.equal(calls.length,3);
  const row=(await app.accountActivity({page:1})).items[0];
  assert.equal(row.today.shared,2);assert.equal(row.today.personal,1);assert.equal(row.historyCount,0);
  assert.equal(app.reviewRecords({group:true}).items[0].uses,3);
});
