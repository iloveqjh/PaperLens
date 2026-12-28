'use strict';
const {ModelError,LIMIT,FULL_REQUEST_BYTES,instruction,payload,reviewInput,readLimited,parse,includesKey,serviceError}=require('./model');
const {isIP}=require('node:net');
const {isPublic}=require('./outbound');

const paths={chat:'/chat/completions',responses:'/responses',anthropic:'/messages'};
const invalid=message=>new ModelError(message,400);

function endpoint({apiBase,model,protocol}){
  const url=new URL(apiBase);
  const path=url.pathname.replace(/\/+$/,'');
  const gemini=/\/models\/([^/]+):generateContent$/.exec(path);
  if(gemini){
    if(protocol!=='gemini'||gemini[1]!==model)throw invalid('完整接口地址中的模型与所选协议或模型不一致。');
    return apiBase;
  }
  for(const [kind,suffix] of Object.entries(paths)){
    if(path.endsWith(suffix)){
      if(kind!==protocol)throw invalid('接口地址与所选协议不一致。');
      return apiBase;
    }
  }
  if(protocol==='gemini'){
    if(/\/models\/|:generateContent$/i.test(path))throw invalid('请填写模型服务基址或完整的 generateContent 地址。');
    return url.origin+(path||'/v1beta')+(path.endsWith('/models')?'':'/models')+'/'+model+':generateContent';
  }
  return url.origin+(path||'/v1')+paths[protocol];
}

function personalConfig(body){
  const protocol=body?.protocol??'chat';
  if(typeof protocol!=='string'||!['chat','responses','anthropic','gemini'].includes(protocol))throw invalid('请选择支持的个人模型协议。');
  const key=body?.key;
  if(typeof key!=='string'||!/^[!-~]{8,2048}$/.test(key))throw invalid('请填写 8–2048 个可见 ASCII 字符的个人 Key，不含空白。');
  let model=typeof body?.model==='string'?body.model.trim():'';
  if(!/^[A-Za-z0-9_.:+@~/-]{1,200}$/.test(model)||model.split('/').some(p=>!p||p==='.'||p==='..'))throw invalid('请填写有效的模型 ID，最多 200 个字符。');
  if(protocol==='gemini'){
    model=model.replace(/^models\//,'');
    if(!/^[A-Za-z0-9_.-]+$/.test(model))throw invalid('请填写单个 Gemini 模型 ID。');
  }
  const raw=typeof body?.apiBase==='string'?body.apiBase.trim():'';
  let url,decoded;
  try{url=new URL(raw);decoded=decodeURIComponent(raw);}catch{throw invalid('请填写完整的 HTTPS 接口地址。');}
  const host=url.hostname.replace(/^\[|\]$/g,'');
  if(raw.length>2048||!/^https:\/\/[^/]/i.test(raw)||/[\u0000-\u0020\u007f\\?#\s]/.test(decoded)||
     url.protocol!=='https:'||url.username||url.password||/^https:\/\/[^/]*@/i.test(raw)||
     (url.port&&Number(url.port)<1024)||
     (isIP(host)?!isPublic(host):!host.includes('.')||/\.(?:local|localhost|internal|home|lan|arpa)\.?$/i.test(host))){
    throw invalid('请使用公网 HTTPS 接口地址，不带账号、密码、查询或片段。');
  }
  const apiBase=url.href.replace(/\/+$/,'');
  const config={apiBase,model,protocol,key};
  const target=endpoint(config);
  if(decoded.includes(key)||target.includes(key)||model.includes(key))throw invalid('请只在个人 Key 输入框填写密钥。');
  return config;
}

function request(config,input,n){
  const {protocol,key,model}=config;
  const headers={'Content-Type':'application/json'};
  const user=JSON.stringify(input);
  const tokens=input.papers[0]?.fullText?5200:Math.max(2048,Math.min(4000,450+350*n));
  let data;
  if(protocol==='anthropic'){
    headers['x-api-key']=key;
    headers['anthropic-version']='2023-06-01';
    data={model,system:instruction,max_tokens:tokens,messages:[{role:'user',content:user}]};
  }else if(protocol==='gemini'){
    headers['x-goog-api-key']=key;
    data={systemInstruction:{parts:[{text:instruction}]},contents:[{role:'user',parts:[{text:user}]}],
      generationConfig:{maxOutputTokens:tokens,responseMimeType:'application/json'}};
  }else{
    headers.Authorization='Bearer '+key;
    data=protocol==='responses'?{model,instructions:instruction,input:user,max_output_tokens:tokens,store:false}:
      {model,messages:[{role:'system',content:instruction},{role:'user',content:user}],max_tokens:tokens,stream:false};
    // Keep reasoning from taking up the structured response budget on the
    // official preset. Do not send vendor-specific options to custom endpoints.
    if(protocol==='chat' && new URL(config.apiBase).origin==='https://api.deepseek.com' &&
      ['deepseek-flash','deepseek-v4-pro'].includes(model)){
      data.thinking={type:'disabled'};
      data.response_format={type:'json_object'};
    }
  }
  const body=JSON.stringify(data);
  const oversize=input.papers[0]?.fullText?Buffer.byteLength(body)>FULL_REQUEST_BYTES:body.length>26000;
  if(oversize||includesKey(input,key)||includesKey(data,key)||body.includes(key))throw invalid('材料无法安全提交，请减少所选篇数或移除敏感信息。');
  return {method:'POST',redirect:'error',headers,body};
}

function assistantText(protocol,data){
  if(data.error)throw Error();
  let text;
  switch(protocol){
    case 'chat': {
      const first=data.choices[0];
      if(first.finish_reason&&first.finish_reason!=='stop')throw Error();
      text=first.message.content;
      if(Array.isArray(text))text=text.filter(p=>p.type==='text').map(p=>p.text).join('');
      break;
    }
    case 'responses':
      if(data.status&&data.status!=='completed')throw Error();
      text=data.output_text??data.output.filter(o=>o.type==='message'&&(!o.role||o.role==='assistant'))
        .flatMap(o=>o.content).filter(p=>p.type==='output_text').map(p=>p.text).join('');
      break;
    case 'anthropic':
      if(data.stop_reason&& !['end_turn','stop_sequence'].includes(data.stop_reason))throw Error();
      text=data.content.filter(p=>p.type==='text').map(p=>p.text).join('');
      break;
    case 'gemini': {
      const candidate=data.candidates[0];
      if(candidate.finishReason&&candidate.finishReason!=='STOP')throw Error();
      text=candidate.content.parts.filter(p=>!p.thought&&typeof p.text==='string').map(p=>p.text).join('');
      break;
    }
  }
  if(typeof text!=='string'||!text.trim())throw Error();
  // Some compatible endpoints wrap a single JSON document in a Markdown code block.
  const fence=/^\x60{3}(?:json)?\s*([\s\S]+?)\s*\x60{3}$/i.exec(text.trim());
  return fence?fence[1]:text.trim();
}

// Build only from server-rendered PNGs. Reuse the same checked destination and
// provider protocol as the personal text call. No fallback to the shared key.
function imageSender(config,transport){
  const cfg=personalConfig(config),{key,protocol}=cfg;
  return async({images,instruction,prompt,signal})=>{
    const options=request(cfg,{papers:[{}]},1);
    const d=JSON.parse(options.body),parts=[];
    const text=t=>protocol==='gemini'?{text:t}:{type:protocol==='responses'?'input_text':'text',text:t};
    for(const im of images){
      parts.push(text('PDF 第 '+im.page+' 页'));
      const url='data:image/png;base64,'+im.data;
      parts.push(protocol==='anthropic'?{type:'image',source:{type:'base64',media_type:'image/png',data:im.data}}:
        protocol==='responses'?{type:'input_image',image_url:url}:
        protocol==='gemini'?{inline_data:{mime_type:'image/png',data:im.data}}:{type:'image_url',image_url:{url}});
    }
    parts.push(text(prompt));
    if(protocol==='anthropic'){d.system=instruction;d.messages[0].content=parts;}
    else if(protocol==='gemini'){d.systemInstruction.parts[0].text=instruction;d.contents[0].parts=parts;}
    else if(protocol==='responses'){d.instructions=instruction;d.input=[{role:'user',content:parts}];}
    else{d.messages[0].content=instruction;d.messages[1].content=parts;}
    options.body=JSON.stringify(d);options.signal=signal;
    if(includesKey(d,key)||Buffer.byteLength(options.body)>4500000)throw invalid('图页超出个人接口限额。');
    const res=await transport(endpoint(cfg),options);
    if(!res.ok){await res.body?.cancel().catch(()=>{});throw serviceError(res.status);}
    const raw=await readLimited(res,180000),data=JSON.parse(raw);
    if(raw.includes(key)||includesKey(data,key))throw Error();
    return assistantText(protocol,data);
  };
}

function createPersonalGateway({transport}={}){
  // Only the server supplies a transport with public-address checking and DNS pinning.
  // Never fall back to global fetch for a user-supplied endpoint.
  async function call(config,view,beforeSend,signal,verifySession,readImages){
    if(typeof transport!=='function')throw new ModelError('个人接口暂不可用。');
    const cfg=personalConfig(config);
    if(view?.webSearch)throw invalid('个人模型暂不支持额外联网检索。');
    if(!Array.isArray(view?.items)||!view.items.length||view.items.length>LIMIT)throw invalid('每次 AI 复核请选 1 至 10 篇。');
    const materials=payload(view);
    const input=reviewInput(view,materials);
    let options=request(cfg,input,materials.length);
    // beforeSend verifies the login. No second session check for a search request is needed here.
    signal?.throwIfAborted();
    await beforeSend(materials.length);
    signal?.throwIfAborted();
    if(view.fullText&&readImages){
      const v=await readImages();
      await verifySession?.();signal?.throwIfAborted();
      if(v.observations?.length){
        try{options=request(cfg,{...input,visionObservations:v.observations,visionChecks:v.calculations},materials.length);}
        catch{v.message+=' 图像记录仅单列展示，未进入个人模型的全文请求。';}
      }
    }
    const timeout=AbortSignal.timeout(120000);
    options.signal=signal?AbortSignal.any([signal,timeout]):timeout;
    let res;
    try{
      res=await transport(endpoint(cfg),options);
    }catch{
      throw new ModelError('个人模型连接未完成。请核对公网 HTTPS 地址和协议，系统未自动重试。',502);
    }
    if(!res?.ok){
      try{await res?.body?.cancel();}catch{}
      throw serviceError(res?.status);
    }
    try{
      const raw=await readLimited(res,180000);
      const data=JSON.parse(raw);
      if(raw.includes(cfg.key)||includesKey(data,cfg.key))throw Error();
      const text=assistantText(cfg.protocol,data);
      if(text.includes(cfg.key))throw Error();
      return parse(text,materials.map(p=>p.id),cfg.key,view.fullText===true,view._fullPaper);
    }catch{
      throw new ModelError('个人模型未返回可用的逐篇意见，请检查协议、模型和输出格式。',502);
    }
  }
  async function test(config,signal){
    return call(config,{source:'demo',items:[{paper:'P001',coverage:{values:12}}],
      findings:[{id:'E001',kind:'恒差',paper:'P001',detail:'模拟表中两列的六组数值相差相同。'}]},async()=>{},signal);
  }
  return {call,test};
}
module.exports={imageSender,personalConfig,createPersonalGateway};
