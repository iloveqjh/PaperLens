'use strict';
const {test}=require('node:test');
const http=require('node:http');
const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs/promises');
const {ENDPOINT,MODEL}=require('../lib/model');
const {shared,personal,custom,reply,studies,doc,service}=require('./http-fixture.cjs');
const sample='study_id,measure\n1,7\n2,8\n3,9\n4,1\n5,6\n6,5\n7,22';
const files=n=>Array.from({length:n},(_,i)=>({path:'local/set'+i+'/my-private-name.csv',data:Buffer.from(sample).toString('base64')}));
const {preview,confirm,file,binding,docFile}=require('./single-pdf.test');
test('模型分片按字节区间返回，越界拒绝，常规页面不参与分片',async t=>{
  if(!require('node:fs').existsSync(path.join(__dirname,'../zh/model-14.bin'))){
    const {base}=await service(t);
    for(const route of ['/zh/model-14.bin','/zh/worker.js']){
      const r=await fetch(base+route,{headers:{Range:'bytes=32-'}});
      assert.equal(r.status,404);await r.arrayBuffer();
    }
    return;
  }
  const {base}=await service(t);
  const name='model-14.bin',data=await fs.readFile(path.join(__dirname,'../zh',name));
  const request=(range,route='/zh/'+name)=>fetch(base+route,{headers:{Range:'bytes='+range}});
  for(const [range,start,end] of [['32-',32,data.length],['-17',data.length-17,data.length],['35-60',35,61],['0-99999',0,data.length]]){
    const r=await request(range);
    assert.equal(r.status,206);assert.equal(r.headers.get('accept-ranges'),'bytes');
    assert.equal(r.headers.get('content-range'),'bytes '+start+'-'+(end-1)+'/'+data.length);
    assert.deepEqual(Buffer.from(await r.arrayBuffer()),data.subarray(start,end));
  }
  for(const range of ['64-56','-0',data.length+'-','2-5,10-12']){
    const r=await request(range);assert.equal(r.status,416);assert.equal(r.headers.get('content-range'),'bytes */'+data.length);
  }
  const js=await request('0-3','/zh/worker.js');assert.equal(js.status,200);await js.text();
});
test('显著性脚注只匹配同表和同页，不把舍入边界与不等式判为矛盾',()=>{
  const {markedPValues}=require('../lib/integrity');
  const header='Table 3 Outcomes\nGroup | P value\n';
  const checks=markedPValues([header+'group A 0.053a\ngroup B 0.050a\nC < 0.060a\nD 0.003a\naP < 0.05.']);
  assert.equal(checks.length,1);assert.equal(checks[0].value,'0.053');
  assert.equal(checks[0].table,'3');assert.equal(checks[0].line,3);
  assert.equal(markedPValues([header+'group A 0.067a','aP <0.05']).length,0);
  assert.equal(markedPValues([header+'group A 0.067a\nTable 4 other\nP value\naP <0.05']).length,0);
});
test('个人 API 使用独立配置，测试不会走共享线路，也不会重复使用旧客户端凭据',async t=>{
  const {post,base,calls}=await service(t);
  for(const body of [{mode:'personal',key:personal},{...custom,mode:'shared',key:''},{...custom,mode:'rules',key:''},{...custom,key:shared}]){
    assert.equal((await post('test-model',body)).status,400);
  }
  assert.equal(calls.length,0);
  assert.equal((await post('test-model',custom)).status,200);
  assert.equal(calls.length,1);
  assert.equal(calls[0].uri,'https://model.example.org/v1/chat/completions');
  assert.equal(calls[0].opts.headers.Authorization,'Bearer '+personal);
  assert.equal(JSON.parse(calls[0].opts.body).model,custom.model);
  assert.equal((await (await fetch(base+'/api/quota')).json()).data.used,0);
});
test('首次引导按账号保存，游客不可修改，重复完成不会写复核记录或调用模型',async t=>{
  const {base,post,cookie,calls}=await service(t);
  const me=async()=> (await (await fetch(base+'/api/me',{headers:{cookie}})).json()).data.user;
  assert.equal((await me()).guideDone,false);
  assert.equal((await post('guide/complete',{},'')).status,401);
  assert.equal((await me()).guideDone,false);
  for(let i=0;i<2;i++)assert.equal((await post('guide/complete',{})).status,200);
  assert.equal((await me()).guideDone,true);
  assert.deepEqual((await (await fetch(base+'/api/history',{headers:{cookie}})).json()).data,[]);
  assert.equal(calls.length,0);
});
test('无 Key 也能做规则、示例和 PPT。所有客户端资源与错误输出不含凭据',async t=>{
  const {post,review,calls,base}=await service(t,{env:{PL_SHARED_OFF:'1'}});
  const demo=(await post('analyze',{source:'demo',mode:'shared'})).result;
  assert.equal(demo.items.length,1);assert.equal(demo.debited,0);assert.equal(demo.findings[0].sample.difference,'+0.01');
  const ppt=await post('report-pptx',{result:demo});assert.equal(ppt.subarray(0,2).toString(),'PK');
  assert.equal((await post('analyze',{files:files(1),source:'local'})).status,400);
  assert.equal((await review('analyze',{mode:'shared',files:[file]})).status,503);
  for(const route of ['/','/app.js','/styles.css','/api/health','/api/quota','/api/bootstrap','/api/directory','/server.js','/lib/model.js','/.env']){
    const r=await fetch(base+route);const body=await r.text();assert.ok(!body.includes(shared));
    if(['/server.js','/lib/model.js','/.env'].includes(route))assert.equal(r.status,404);
  }
  assert.equal(calls.length,0);
});
test('模型拒绝、错误模型、非 JSON 不泄漏上游，不自动重试',async t=>{
  for(const bad of [()=>new Response(shared,{status:401}),()=>reply({model:'other',choices:[]}),()=>reply({model:MODEL,choices:[{message:{content:'hello'}}]})]){
    const {review,calls}=await service(t,{handle:bad});
    const result=(await review('analyze',{files:[file],mode:'shared'})).result;
    assert.ok(result.aiError&&!result.aiEnabled);assert.equal(result.debited,1);assert.equal(calls.length,1);
    assert.equal(result.quota.remaining,9);
  }
});
test('并发同一预览只能发起一次共享模型调用',async t=>{
  const {post,calls}=await service(t);
  const first=await post('analyze',preview);
  const res=await Promise.all([1,2].map(()=>post('analyze',{...binding,previewId:first.previewId,fullText:'confirm',allowExcerpts:true,mode:'shared'})));
  assert.equal(calls.length,1);
  assert.equal(res.filter(v=>v.result?.debited===1).length,1);
  assert.equal(res.filter(v=>v.type==='error'&&/已经使用/.test(v.message)).length,1);
});

test('游客、退出登录和过期会话均不能进行复核、测试模型、关联查询或导出，既不发送上游也不扣费',async t=>{
  let work=0;
  const shouldNotRun=async()=>{work++;throw Error('Unexpected work');};
  const {base,post,folder,cookie,calls}=await service(t,{engine:{local:shouldNotRun,online:shouldNotRun}});
  const cases=[
    ['analyze',{source:'demo'}],
    ['analyze',{source:'local',files:files(1),mode:'rules'}],
    ['analyze',{source:'local',files:files(1),mode:'shared'}],
    ['search',{refs:['W12345'],mode:'rules'}],
    ['search',{refs:['W12345'],mode:'shared'}],
    ['search',{refs:['W12345'],...custom}],
    ['related',{paper:{title:'Synthetic reference'}}],
    ['test-model',{...custom}],
    ['report-pptx',{result:{title:'Example',items:[{paper:'P1',title:'Test'}],findings:[]}}]
  ];
  async function checkDenied(session){
    for(const [route,body] of cases){
      const response=await post(route,body,session);
      assert.equal(response.status,401,route);
      assert.equal(response.code,'login_required');
      assert.equal(response.result,undefined);
    }
  }
  await checkDenied(null);
  assert.equal((await post('logout',{})).status,200);
  await checkDenied(cookie);
  const login=await post('login',{name:'测试学生',password:'Test only 123'},null);
  const valid=login.headers.get('set-cookie').split(';')[0];
  const dir=path.join(folder,'accounts-v1');
  const file=path.join(dir,(await fs.readdir(dir))[0]);
  const row=JSON.parse(await fs.readFile(file,'utf8'));
  row.sessions[0].expires=Date.now()-1000;
  await fs.writeFile(file,JSON.stringify(row));
  await checkDenied(valid);
  assert.equal(calls.length,0);
  assert.equal(work,0);
  assert.equal((await (await fetch(base+'/api/quota')).json()).data.remaining,10);
  for(const route of ['plaza','directory','me','health'])assert.equal((await fetch(base+'/api/'+route)).status,200);
});

test('即使未配置账号目录也不会开放复核，游客无需上传请求正文即可收到登录提示',async t=>{
  const {base,calls}=await service(t,{env:{PL_ACCOUNT_DIR:undefined}});
  const status=await new Promise((resolve,reject)=>{
    const req=http.request(base+'/api/analyze',{method:'POST',headers:{'Content-Type':'application/json','Content-Length':2_000_000}},res=>{
      res.resume();
      resolve(res.statusCode);
    });
    req.on('error',reject);
    req.setTimeout(3000,()=>req.destroy(Error('Waiting for upload before checking login')));
    req.flushHeaders();
  });
  assert.equal(status,401);
  assert.equal(calls.length,0);
});

test('联网查方法须显式选择一次，使用同一个 Key，按实际篇数扣一次，报告列出可核来源',async t=>{
  const privateText='私人材料的特殊字符串';
  const {post,review,calls}=await service(t,{handle:(uri,opts)=>{
    assert.equal(opts.redirect,'error');
    assert.equal(opts.headers.Authorization,'Bearer '+shared);
    if(uri==='https://api.qnaigc.com/v1/search/web'){
      const arg=JSON.parse(opts.body);
      assert.equal(arg.search_type,'web');assert.ok(arg.query.includes('CONSORT'));
      assert.ok(!opts.body.includes(privateText)&&!opts.body.includes('set0')&&!opts.body.includes('student'));
      return reply({success:true,data:{results:[
        {title:'无效网址',url:'javascript:void(0)',content:'无效'},
        {title:'其他站点',url:'https://example.org/',content:'其他'},
        {title:'模拟指南',url:'https://www.equator-network.org/example/?track=example',content:'模拟方法指导。'},
        {title:'重复来源',url:'https://www.equator-network.org/example/',content:'重复'}
      ]}});
    }
    assert.equal(uri,ENDPOINT);
    const arg=JSON.parse(opts.body);
    assert.equal(arg.model,MODEL);
    const data=JSON.parse(arg.messages[1].content);
    assert.equal(data.references.length,1);assert.equal(data.references[0].id,'S1');
    assert.equal(data.references[0].snippet,'模拟方法指导。');
    const papers=data.papers.map(p=>({id:p.id,scope:'分组',alternative:'不同分析集',question:'请确认分母'}));
    return reply({model:MODEL,choices:[{message:{content:JSON.stringify({summary:'查看流程 [S1]',papers})}}]});
  }});
  const b={mode:'shared',files:[file],source:'local',webSearch:true,reviewFocus:privateText+' 样本流向'};
  assert.equal((await post('analyze',{...b,webSearch:'1'})).status,400);
  assert.equal((await post('analyze',{...b,mode:'rules'})).status,400);
  assert.equal((await post('analyze',b,'')).status,401);
  assert.equal(calls.length,0);
  const {result}=await review('analyze',b);
  assert.equal(result.debited,1);assert.equal(result.quota.remaining,9);
  assert.equal(result.knowledge.sources[0].url,'https://www.equator-network.org/example/');
  assert.equal(result.knowledge.sources[0].snippet,undefined);
  assert.equal(result.aiEnabled,true);assert.equal(calls.length,2);
  assert.equal(calls.filter(c=>c.uri===ENDPOINT).length,1);
  assert.equal((await post('report-pptx',{result})).subarray(0,2).toString(),'PK');
  assert.equal((await review('analyze',b)).status,429);assert.equal(calls.length,2);
});
test('个人模型不会携带私人密钥调用共享搜索，禁用搜索后可单独复核',async t=>{
  const {post,review,calls}=await service(t,{handle:(uri,opts)=>{
    assert.equal(opts.headers.Authorization,'Bearer '+personal);
    if(uri.endsWith('/search/web'))return new Response('secret:'+personal,{status:403});
    const data=JSON.parse(JSON.parse(opts.body).messages[1].content);
    assert.equal(data.references,undefined);
    const papers=data.papers.map(p=>({id:p.id,scope:'待复核',alternative:'缺信息',question:'核对位置'}));
    return reply({model:MODEL,choices:[{message:{content:JSON.stringify({summary:'无检索信息',papers})}}]});
  }});
  assert.equal((await post('analyze',{files:[file],...custom,webSearch:true})).status,400);
  assert.equal(calls.length,0);
  const {result}=await review('analyze',{files:[file],...custom});
  assert.equal(result.debited,0);assert.equal(result.aiEnabled,true);assert.equal(calls.length,1);
  assert.match(result.model,/vendor\/lite/);
  assert.equal(calls[0].uri,'https://model.example.org/v1/chat/completions');
  assert.equal(result.knowledge,undefined);
});
