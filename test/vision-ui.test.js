'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const js=fs.readFileSync(path.join(__dirname,'../public/review-chat.js'),'utf8');
function view(){
  const tasks=[];
  const context={personalKey:'',S:{mode:'shared',runMode:'shared'},setPage(){},render(){},clearTimeout(){},toast(){},
    startTask:(url,body,title)=>tasks.push({url,body,title}),Account:{user:()=>true},num:String,
    $:()=>null,esc:String,icon:()=>'',safeUrl:String,quotaDetail:()=>'',ipQuotaLabel:()=>''};
  const api=vm.runInNewContext(js+'\nReviewChat',context);
  api.open({code:'PL-1234-1234-1234',title:'Test article'});
  return {api,context,tasks,msg:{paperCode:'PL-1234-1234-1234',format:'PDF',papers:[{}],chars:421,previewId:'x',visionPages:[2]}};
}
test('单篇表单明示记录并需要同意，图页仅在共享已选择时提交',()=>{
  const {api,msg,tasks}=view();
  assert.match(api.page(),/最多 30 天/);assert.match(api.page(),/自带 API Key/);
  assert.throws(()=>api.continueReview(msg));
  api.edit({dataset:{desk:'consent'},type:'checkbox',checked:true});api.continueReview(msg);
  assert.equal(tasks[0].body.vision,true);assert.equal(tasks[0].url,'/api/analyze');
  assert.equal(tasks[0].body.files,undefined);
  api.revoke();assert.throws(()=>api.continueReview(msg));
});
test('地址码错配或多篇预览不自动提交，个人模型不接收共享图页',()=>{
  const {api,context,msg,tasks}=view();
  api.edit({dataset:{desk:'consent'},type:'checkbox',checked:true});
  assert.throws(()=>api.continueReview({...msg,paperCode:'PL-0000-1111-2222'}));
  assert.throws(()=>api.continueReview({...msg,papers:[{},{}]}));
  context.S.runMode='personal';context.personalKey={model:'example'};api.continueReview(msg);
  assert.equal(tasks[0].body.vision,undefined);assert.equal(tasks[0].body.model,'example');
});
