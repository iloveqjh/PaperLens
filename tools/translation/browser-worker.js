import bundle from './weights.js';

// All model data comes from this directory. The page sends only text, never asset URLs.
const root=new URL('./',import.meta.url);
const tag='Xenova/opus-mt-en-zh';
let translator;
const send=(id,type,fields={})=>self.postMessage({id,type,...fields});

// Resume interrupted transfers in this worker. Only complete, decodable shards
// enter persistent storage. Cache API failures must not prevent translation.
async function inflate(data,part){
  if(data.length!==part.size)throw Error('size');
  const stream=new Response(data).body.pipeThrough(new DecompressionStream('gzip'));
  const bytes=new Uint8Array(await new Response(stream).arrayBuffer());
  if(bytes.length!==part.unpacked)throw Error('size');
  return bytes;
}
async function loadPart(part,cache,signal,report){
  const url=new URL(part.file,root).href;
  let reload=false,offset=0;
  if(cache){
    try{
      const hit=await cache.match(url);
      if(hit){
        const decoded=await inflate(new Uint8Array(await hit.arrayBuffer()),part);
        report(part.size);
        return decoded;
      }
    }catch{
      reload=true;
      await cache.delete(url).catch(()=>{});
    }
  }
  const buffer=new Uint8Array(part.size);
  for(let attempt=0;attempt<3;attempt++){
    if(signal.aborted)throw Error('cancelled');
    const ctrl=new AbortController();
    const abort=()=>ctrl.abort();
    signal.addEventListener('abort',abort,{once:true});
    let timer,retryAfter=0;
    const arm=()=>{clearTimeout(timer);timer=setTimeout(abort,25000);};
    try{
      arm();
      const r=await fetch(url,{mode:'same-origin',credentials:'omit',redirect:'error',signal:ctrl.signal,
        cache:reload?'reload':'default',headers:offset?{Range:'bytes='+offset+'-'}:{}});
      if(r.status===206&&offset){
        if(r.headers.get('Content-Range')!=='bytes '+offset+'-'+(part.size-1)+'/'+part.size){
          offset=0;throw Error('range');
        }
      }else if(r.status===200){
        offset=0; // Older servers may ignore Range. Never append a full file.
      }else{
        retryAfter=Math.min(10000,Number(r.headers.get('Retry-After'))*1000)||0;
        throw Error('http');
      }
      const reader=r.body.getReader();
      for(;;){
        const {value,done}=await reader.read();
        if(done)break;
        if(!value.length)continue;
        if(offset+value.length>part.size){offset=0;throw Error('size');}
        buffer.set(value,offset);offset+=value.length;
        arm();report(offset);
      }
      clearTimeout(timer);
      const bytes=await inflate(buffer,part);
      if(cache)await cache.put(url,new Response(buffer)).catch(()=>{});
      return bytes;
    }catch{
      abort();
      if(signal.aborted||attempt===2)throw Error('翻译文件下载中断，请检查网络后继续下载。');
      if(offset===part.size)offset=0;
      reload=true;
      report(offset,attempt+1);
      await new Promise(resolve=>setTimeout(resolve,Math.max(retryAfter,800*2**attempt)));
    }finally{
      clearTimeout(timer);
      signal.removeEventListener('abort',abort);
    }
  }
}

async function unpack(id){
  const total=bundle.parts.reduce((n,p)=>n+p.size,0);
  const loaded=bundle.parts.map(()=>0),destinations=bundle.parts.map(()=>[]);
  const controller=new AbortController(),files=new Map();
  let cache,index=0,last=0;
  try{cache=await self.caches?.open('paperlens-zh-'+bundle.revision);}catch{/* private browsing */}
  // Some shards are shared by the encoder and decoder. Place each directly
  // into its consumers to avoid keeping another 100+ MB of uncompressed data.
  for(const [key,file] of Object.entries(bundle.files)){
    const bytes=new Uint8Array(file.size);
    let offset=0;
    for(const i of file.parts){
      destinations[i].push({bytes,offset});
      offset+=bundle.parts[i].unpacked;
    }
    files.set(key,bytes);
  }
  async function load(){
    while(index<bundle.parts.length&&!controller.signal.aborted){
      const i=index++,part=bundle.parts[i];
      const bytes=await loadPart(part,cache,controller.signal,(size,retry)=>{
        loaded[i]=size;
        if(!retry&&size!==part.size&&Date.now()-last<300)return;
        last=Date.now();
        const count=loaded.reduce((n,s)=>n+s,0);
        send(id,'progress',{progress:Math.floor(90*count/total),loaded:count,total,retry});
      });
      for(const dest of destinations[i])dest.bytes.set(bytes,dest.offset);
    }
  }
  try{await Promise.all([load(),load()]);}
  catch(e){controller.abort();throw e;}
  send(id,'progress',{progress:92});
  if(self.crypto?.subtle)for(const [key,bytes] of files){
    const hash=await crypto.subtle.digest('SHA-256',bytes);
    const hex=Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('');
    if(hex!==bundle.files[key].sha256){
      if(cache)await Promise.all(bundle.files[key].parts.map(i=>cache.delete(new URL(bundle.parts[i].file,root).href).catch(()=>{})));
      throw Error('翻译文件校验失败，请重新下载。');
    }
  }
  return files;
}

async function prepare(id){
  if(translator)return translator;
  if(typeof DecompressionStream==='undefined'||typeof WebAssembly==='undefined')throw Error('请用新版 Chrome 或 Edge 打开本地翻译。');
  send(id,'progress',{progress:0});
  const [{pipeline,env},files]=await Promise.all([import('./transformers.min.js'),unpack(id)]);
  send(id,'progress',{progress:95});
  env.allowRemoteModels=false;
  env.allowLocalModels=true;
  env.localModelPath=root.pathname;
  env.useBrowserCache=false;
  env.useCustomCache=true;
  env.customCache={
    async match(path){
      const key=String(path).split(tag+'/').pop();
      const data=files.get(key);
      if(data)return new Response(data,{headers:{'content-length':String(data.length)}});
    },
    async put(){}
  };
  const wasm=env.backends.onnx.wasm;
  wasm.numThreads=1;
  wasm.proxy=false;
  wasm.wasmPaths=root.href;
  wasm.wasmBinary=files.get('runtime');
  try{
    translator=await pipeline('translation',tag,{device:'wasm',dtype:'q8',local_files_only:true});
    send(id,'progress',{progress:100});
    return translator;
  }finally{
    files.clear();
    delete wasm.wasmBinary;
  }
}

// Restrict terminology fixes to an explicit source phrase and a known mistranslation.
function researchTerms(source,target){
  if(/\bdeep learning\b/i.test(source))target=target.replaceAll('深入学习','深度学习');
  if(/\bsystematic reviews?\b/i.test(source))target=target.replaceAll('系统审查','系统综述');
  if(/\bmedical images?\b/i.test(source))target=target.replaceAll('医学图像','医学影像');
  if(/^\s*the association (?:was|is)\b.*\bstatistically significant\b/i.test(source)){
    target=target.replace(/^该协会(?=在统计)/,'该关联');
  }
  return target.replace(/(\p{Script=Han}),(?=\p{Script=Han})/gu,'$1，')
    .replace(/(\p{Script=Han}):(?=\p{Script=Han})/gu,'$1：');
}

async function handle({id,type,text}){
  if(type==='warmup'){
    await prepare(id);
    send(id,'ready');
    return;
  }
  if(typeof text!=='string'||!text.trim())throw Error('请提供要翻译的英文。');
  if(text.length>4096)throw Error('句子过长，请拆分后再翻译。');
  const {tokenizer,model}=await prepare(id);
  const inputs=tokenizer(text.trim(),{truncation:false});
  const size=inputs.input_ids.dims.at(-1);
  if(size>512)throw Error('句子过长，请拆分后再翻译。');
  const limit=Math.min(510,Math.max(80,size*4));
  const output=await model.generate({...inputs,num_beams:1,do_sample:false,max_new_tokens:limit});
  if(output.dims.at(-1)>limit)throw Error('译文过长，请拆分原句后重试。');
  const result=tokenizer.batch_decode(output,{skip_special_tokens:true})[0]?.trim();
  if(!result)throw Error('本句未能生成译文。');
  send(id,'result',{text:researchTerms(text,result)});
}

// ONNX sessions are shared. Serial execution avoids reinitialization and concurrent decoder state.
let queue=Promise.resolve();
self.onmessage=({data})=>{
  queue=queue.then(()=>handle(data||{})).catch(e=>{
    const problem=String(e?.message||'');
    const error=/^(请提供|句子过长|译文过长|本句未能|翻译文件|请用新版)/.test(problem)
      ?problem:translator?'本地翻译失败，请重试。':'本地翻译引擎未能启动，请确认浏览器支持 WebAssembly。';
    send(data?.id,'error',{error});
  });
};
