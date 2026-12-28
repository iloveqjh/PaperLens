'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {personalConfig,createPersonalGateway}=require('../lib/personal');
const {createGateway,MODEL,ENDPOINT,ModelError}=require('../lib/model');

const base={apiBase:'https://model.example.org',model:'model-v1',key:'demo_abc.123-+/=:!~'};
const view={source:'search',items:[{paper:'P001',title:'复核示例',abstract:'数据样本'}],
  reviewFocus:'核对分母 https://example.org/mail',findings:[]};
const answer={summary:'请先看原表',papers:[{id:'P001',scope:'表一',alternative:'分组可能不同',question:'两列是否同一组？'}]};
const success=JSON.stringify(answer);
const response=data=>new Response(JSON.stringify(data));
const chat=text=>response({choices:[{message:{content:text}}]});
const badConfig=e=>e instanceof ModelError&&e.status===400;
const noop=async()=>{};

for(const [protocol,path,auth,getInput,reply] of [
  ['chat','/v1/chat/completions','Authorization',b=>b.messages[1].content,
    text=>({choices:[{message:{content:text},finish_reason:'stop'}]})],
  ['responses','/v1/responses','Authorization',b=>b.input,
    text=>({status:'completed',output:[{type:'reasoning'},{type:'message',role:'assistant',content:[{type:'output_text',text}]}]})],
  ['anthropic','/v1/messages','x-api-key',b=>b.messages[0].content,
    text=>({content:[{type:'thinking',thinking:'内部内容'},{type:'text',text}],stop_reason:'end_turn'})],
  ['gemini','/v1beta/models/model-v1:generateContent','x-goog-api-key',b=>b.contents[0].parts[0].text,
    text=>({candidates:[{finishReason:'STOP',content:{parts:[{thought:true,text:'内部内容'},{text}]}}]})]
]){
  test('个人 '+protocol+' 使用指定模型、认证头、完整端点和统一复核格式',async()=>{
    for(const apiBase of [base.apiBase,base.apiBase+path+'/',base.apiBase+path.split('/').slice(0,2).join('/')]){
      const config=personalConfig({...base,protocol,apiBase});
      const events=[];
      const gateway=createPersonalGateway({transport:async(url,options)=>{
        events.push('send');
        assert.equal(url,base.apiBase+path);
        assert.equal(options.method,'POST');assert.equal(options.redirect,'error');
        assert.ok(options.signal instanceof AbortSignal);
        assert.equal(options.headers[auth],(auth==='Authorization'?'Bearer ':'')+base.key);
        assert.equal(Object.values(options.headers).filter(x=>x.includes(base.key)).length,1);
        assert.ok(!url.includes(base.key)&&!options.body.includes(base.key));
        const data=JSON.parse(options.body);
        if(protocol!=='gemini')assert.equal(data.model,base.model);
        if(protocol==='anthropic')assert.equal(options.headers['anthropic-version'],'2023-06-01');
        if(protocol==='responses')assert.equal(data.store,false);
        assert.ok(!data.tools&&!data.thinking);
        const input=JSON.parse(getInput(data));
        assert.equal(input.papers[0].id,'P001');assert.equal(input.reviewFocus,'核对分母 [链接]');
        return response(reply(success));
      }});
      const result=await gateway.call(config,view,async count=>events.push(count));
      assert.deepEqual(events,[1,'send']);assert.equal(result.summary,answer.summary);
      assert.equal(result.byId.get('P001').scope,'表一');
      assert.deepEqual(Object.keys(result).sort(),['byId','summary']);
    }
  });
}
test('地址与模型均须显式填写，个人模式缺省协议为 chat，支持自定义路径和常用模型 ID',async()=>{
  assert.equal(personalConfig(base).protocol,'chat');
  for(const [apiBase,model,url] of [
    ['https://api.deepseek.com','deepseek-flash','https://api.deepseek.com/v1/chat/completions'],
    ['https://proxy.example.org:8443/api/v1/','org/model-2.5:free','https://proxy.example.org:8443/api/v1/chat/completions']
  ]){
    const mock=createPersonalGateway({transport:async(u,o)=>{
      assert.equal(u,url);assert.equal(JSON.parse(o.body).model,model);
      assert.equal(JSON.parse(o.body).thinking?.type,apiBase==='https://api.deepseek.com'?'disabled':undefined);
      return chat('\x60\x60\x60json\n'+success+'\n\x60\x60\x60');
    }});
    await mock.test({...base,apiBase,model});
  }
  const endpoint='https://model.example.org/v1beta/models/model-v1:generateContent';
  assert.equal(personalConfig({...base,protocol:'gemini',apiBase:endpoint,model:'models/model-v1'}).model,'model-v1');
  assert.throws(()=>personalConfig({...base,protocol:'gemini',apiBase:endpoint,model:'other'}),badConfig);
  assert.throws(()=>personalConfig({...base,protocol:'anthropic',apiBase:endpoint}),badConfig);
});
test('地址、模型、协议或 Key 有误时拒绝，缺少安全传输时不会回退到 fetch',async()=>{
  for(const apiBase of [undefined,'','http://model.example.org','https://u:p@model.example.org',
    'https://model.example.org?q=test','https://model.example.org#','https://model.example.org:81',
    'https://localhost','https://127.0.0.1','https://[::1]','https://10.1.1.2','https://model.example.org\\bad',
    'https://model.example.org/v1/messages','https://model.example.org/'+encodeURIComponent(base.key),
    base.apiBase+'/'+'x'.repeat(2048)])assert.throws(()=>personalConfig({...base,apiBase}),badConfig);
  for(const model of [undefined,'','model\n2','../other','bad?key=','x'.repeat(201)])assert.throws(()=>personalConfig({...base,model}),badConfig);
  for(const key of ['','short','wrong\nkey','密钥不应有空格','bad password','z'.repeat(2049)])assert.throws(()=>personalConfig({...base,key}),badConfig);
  assert.equal(personalConfig({...base,key:'x'.repeat(2048)}).key.length,2048);
  assert.throws(()=>personalConfig({...base,protocol:'other'}),badConfig);
  await assert.rejects(createPersonalGateway().test(base),ModelError);
});
test('额外联网、材料含个人密钥、批量超限、未登录和已取消请求均不发送',async()=>{
  const gateway=createPersonalGateway({transport:async()=>assert.fail('不应外呼')});
  let count=0;const before=()=>count++;
  for(const opts of [{webSearch:true},{reviewFocus:base.key},{items:[]},{items:Array(11).fill(view.items[0])}])
    await assert.rejects(gateway.call(base,{...view,...opts},before),badConfig);
  assert.equal(count,0);
  await assert.rejects(gateway.call(base,view,()=>{throw Error('登录已失效');}),/登录已失效/);
  await assert.rejects(gateway.call(base,view,before,AbortSignal.abort()),{name:'AbortError'});
  assert.equal(count,0);
});
test('拒绝超长响应、错误篇号、明文或 JSON 转义的 Key 和上游错误，不重试或转述原文',async()=>{
  const marker='private-upstream-reply';
  const withKey=JSON.stringify({...answer,summary:base.key});
  for(const responseOf of [
    ()=>chat('x'.repeat(180001)),()=>chat(success.replace('P001','P999')),
    ()=>chat(withKey),()=>chat(withKey.replace('demo','\\u0064emo')),
    ()=>response({choices:[{message:{content:success}}],extra:base.key}),
    ()=>new Response(marker+base.key,{status:401}),()=>new Response(marker,{status:302}),
    ()=>{throw Error(marker+base.key);},()=>chat(marker),
  ]){
    let sent=0;
    const gateway=createPersonalGateway({transport:async()=>{sent++;return responseOf();}});
    await assert.rejects(gateway.call(base,view,noop),e=>e instanceof ModelError&&e.status===502&&
      !e.message.includes(base.key)&&!e.message.includes(marker));
    assert.equal(sent,1);
  }
});
test('共享调用仍固定模型和地址，保留严格模型检查',async()=>{
  const shared='sk-'+'mock-shared-only'.repeat(2);
  const gateway=createGateway({transport:async(url,options)=>{
    assert.equal(url,ENDPOINT);assert.equal(JSON.parse(options.body).model,MODEL);
    return response({model:'other',choices:[{message:{content:success}}]});
  }});
  await assert.rejects(gateway.call(shared,view,noop),/模型与指定版本不一致/);
});
