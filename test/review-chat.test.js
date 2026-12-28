'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createDesk,matchesPaper,reviewFocus}=require('../lib/paper-desk');
const p={title:'Synthetic Journal of Streaming Algorithms',doi:'10.7777/qa-a',url:'https://example.org/article',authors:'Tester'};
test('服务重启地址码稳定，敏感字段密文保存，按论文和账号检索，过期后不可查',t=>{
  let now=10000000000;
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'desk-check-'));
  let d=createDesk({dir,clock:()=>now});
  t.after(()=>{d.close();fs.rmSync(dir,{recursive:true,force:true});});
  const [{code}]=d.register([p]);
  const secret='sk-'+'synthetic'.repeat(3);
  const finish=d.start({code,account:'testUser',mode:'personal',ip:'192.0.2.34',focus:'人工检查的提问',keys:[secret]});
  finish({aiSummary:'秘密的模拟回复',items:[{aiReview:{scope:'方法存疑 '+secret}}],findings:[]},'complete');
  d.close();d=createDesk({dir,clock:()=>now});
  assert.equal(d.lookup(code.toLowerCase()).title,p.title);
  assert.equal(d.register([p])[0].code,code);
  const db=fs.readFileSync(path.join(dir,'paper-desk','reviews.db'));
  for(const s of ['192.0.2.34',secret,'人工检查的提问','秘密的模拟回复'])assert.ok(!db.includes(Buffer.from(s)));
  for(const query of ['testuser',code,'streaming','192.0.2.34']){
    const row=d.records({query});
    assert.equal(row.reviews,1);assert.equal(row.items[0].ip,undefined);assert.equal(row.items[0].request,undefined);
  }
  assert.equal(d.records({query:'192.0.2.33'}).reviews,0);
  const id=d.records({}).items[0].id;
  const detail=d.records({action:'detail',id});assert.equal(detail.ip,'192.0.2.34');
  assert.equal(detail.request,'人工检查的提问');assert.match(detail.answer,/秘密的模拟回复/);
  assert.ok(!JSON.stringify(detail).includes(secret));
  now+=30*86400000;
  assert.equal(d.records({}).reviews,0);assert.throws(()=>d.records({action:'detail',id}));
});
test('已删除记录不会因模型稍后完成而重新写回，异常搜索拒绝',()=>{
  const d=createDesk(),code=d.register([p])[0].code;
  try{
    const finish=d.start({account:'QA',ip:'::1',code,mode:'shared',keys:[]});
    const id=d.records({}).items[0].id;
    assert.ok(d.records({action:'delete',id}).deleted);
    finish(null,'cancelled');assert.equal(d.records({}).reviews,0);
    for(const bad of [{page:0},{page:'1'},{query:[]},{action:'edit'},{action:'delete',id:'bad'}])assert.throws(()=>d.records(bad));
  }finally{d.close();}
});
test('题名可以跨行，DOI 前缀不算同一论文，不能靠很短的常用词认定同文',()=>{
  assert.ok(matchesPaper({text:'1| Synthetic Journal of\n2| Streaming Algorithms'},p));
  assert.ok(!matchesPaper({text:'doi:10.7777/qa-abc'},p));
  assert.ok(!matchesPaper({text:'引言和结果'},{title:'引言'}));
  assert.throws(()=>reviewFocus('密钥：123456'));
  assert.equal(reviewFocus(''), '');
});
