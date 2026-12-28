'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {gzipSync}=require('node:zlib');
const {webcrypto,createHash}=require('node:crypto');
const read=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8');

// Run the actual worker loader in isolation. Only in-memory files and stubbed fetch.
function loader(fetch,bundle={},options={}){
  const self={postMessage(){},crypto:webcrypto,...options};
  const source=read('tools/translation/browser-worker.js').replace("import bundle from './weights.js';",'')
    .replace('import.meta.url',"'https://paper.test/zh/worker.js'");
  const instant=fn=>setTimeout(fn,0);
  return vm.runInNewContext(source+'\n;({loadPart,unpack})',{
    bundle,self,fetch,URL,AbortController,Response,DecompressionStream,Uint8Array,crypto:webcrypto,
    setTimeout:(fn,ms)=>ms<20000?instant(fn):setTimeout(fn,ms),clearTimeout,
  });
}
const text=Buffer.from('hello, paper!'),bin=gzipSync(text);
const part={file:'one.bin',size:bin.length,unpacked:text.length};

for(const partial of [true,false])test('翻译包断线后按字节续传，服务器返回 '+(partial?'206':'200 整片'),async()=>{
  const requests=[],reports=[];
  const {loadPart}=loader(async(url,opts)=>{
    requests.push(opts.headers.Range);
    if(requests.length===1)return new Response(bin.subarray(0,7));
    if(!partial)return new Response(bin);
    return new Response(bin.subarray(7),{status:206,headers:{'Content-Range':'bytes 7-'+(bin.length-1)+'/'+bin.length}});
  });
  const result=await loadPart(part,null,new AbortController().signal,(...r)=>reports.push(r));
  assert.deepEqual(Buffer.from(result),text);
  assert.deepEqual(requests,[undefined,'bytes=7-']);
  assert.deepEqual(reports[0],[7]);
  assert.ok(reports.some(([n,r])=>n===7&&r===1));
});

test('失败只重试两次，残片不进缓存，损坏的缓存会重新取回',async()=>{
  const data=new Map([['https://paper.test/zh/one.bin',Buffer.from('bad')]]);
  const cache={
    async match(k){if(data.has(k))return new Response(data.get(k));},
    async put(k,r){data.set(k,new Uint8Array(await r.arrayBuffer()));},
    async delete(k){data.delete(k);}
  };
  let calls=0;
  const {loadPart}=loader(async()=>++calls<=3?new Response(null,{status:503}):new Response(bin));
  const run=()=>loadPart(part,cache,new AbortController().signal,()=>{});
  await assert.rejects(run(),/下载中断/);
  assert.equal(calls,3);assert.equal(data.size,0);
  assert.deepEqual(Buffer.from(await run()),text);
  assert.deepEqual(Buffer.from(await run()),text);
  assert.equal(calls,4);
});

test('私密模式关闭缓存仍可加载，多文件共用分片能正确组装并校验',async()=>{
  const sha256=createHash('sha256').update(text).digest('hex');
  const manifest={parts:[part],files:{a:{parts:[0],size:text.length,sha256},b:{parts:[0],size:text.length,sha256}}};
  const {unpack}=loader(async()=>new Response(bin),manifest,{caches:{async open(){throw Error('no cache');}}});
  const files=await unpack(1);
  assert.deepEqual(Buffer.from(files.get('a')),text);assert.deepEqual(Buffer.from(files.get('b')),text);
  manifest.files.a.sha256='wrong';
  await assert.rejects(unpack(2),/校验失败/);
});

function panel(){
  const store=new Map(),timers=new Map(),workers=[];
  let time=0;
  const note={},start={},bar={};
  const document={querySelectorAll:()=>[],querySelector:s=>({
    '[data-translation-info]':note,'[data-action="enable-zh"]':start,'[data-zh-progress]':bar
  })[s]};
  const api=vm.runInNewContext(read('public/translate.js')+'\n;PaperZH',{
    document,PaperReading:{},S:{listing:{webTranslation:64}},
    storeLocal:{get:k=>store.get(k),put:(k,v)=>store.set(k,v),remove:k=>store.delete(k)},
    Worker:class{
      constructor(){workers.push(this);}
      postMessage(msg){this.id=msg.id;}
      terminate(){this.closed=true;}
    },
    setTimeout(fn,ms){timers.set(fn,time+ms);return fn;},clearTimeout:fn=>timers.delete(fn),toast(){}
  });
  api.refresh();
  return {api,note,start,bar,store,workers,
    tick(ms){
      time+=ms;
      for(const [fn,due] of timers)if(due<=time){timers.delete(fn);fn();}
    },
    message(data){
      const w=workers.at(-1);
      w.onmessage({data:{id:w.id,...data}});
    }};
}

test('慢网持续收到数据时，180 秒后仍在加载，结束后记录成功',async()=>{
  const x=panel(),job=x.api.enable();
  for(let n=1;n<=6;n++){
    x.tick(60000);
    x.message({type:'progress',loaded:n*10000000,total:63000000,progress:n*14});
    assert.ok(!x.workers[0].closed);
    assert.equal(x.bar.value,n*14);
    assert.match(x.note.textContent,/63\.0 MB/);
  }
  x.message({type:'ready'});await job;
  assert.equal(x.store.get('pl.local-zh.v1'),'1');assert.equal(x.bar.hidden,true);
});

test('无进展结束等待并允许重试，暂停后可重新启用',async()=>{
  const x=panel(),job=x.api.enable();
  x.tick(100001);await job;
  assert.equal(x.workers[0].closed,true);assert.match(x.note.textContent,/无进展/);
  assert.equal(x.start.hidden,false);assert.equal(x.start.disabled,false);
  const next=x.api.enable();
  x.message({type:'progress',loaded:1,total:100,progress:1});
  assert.equal(x.start.textContent,'暂停下载');
  await x.api.enable();await next;
  assert.match(x.note.textContent,/已暂停/);
  assert.equal(x.workers[1].closed,true);assert.equal(x.store.size,0);
  const final=x.api.enable();x.message({type:'ready'});await final;
  assert.equal(x.store.get('pl.local-zh.v1'),'1');
});
