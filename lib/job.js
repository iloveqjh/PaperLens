'use strict';
const {Worker,isMainThread,parentPort,workerData}=require('node:worker_threads');
const {runAnalysis}=require('./analyze');
const {buildPptx}=require('./pptx');

if(!isMainThread) {
  const {kind,payload}=workerData;
  const send=(percent,text)=>parentPort.postMessage({percent,text});
  async function run(){
    if (kind==='slides')return buildPptx(payload).buffer;
    return runAnalysis(payload,send);
  }
  run().then(value=>parentPort.postMessage({value})).catch(e=>parentPort.postMessage({error:String(e.message||'材料处理未完成。').slice(0,180)}));
}
function job(kind,payload,emit,signal){
  return new Promise((resolve,reject)=>{
    signal.throwIfAborted();
    const child=new Worker(__filename,{workerData:{kind,payload},env:{},resourceLimits:{maxOldGenerationSizeMb:Number(process.env.PL_JOB_HEAP_MB||300)}});
    let ended=false;
    function over(error,value){
      if (ended)return;
      ended=true;clearTimeout(timer);signal.removeEventListener('abort',onAbort);
      child.terminate().catch(()=>{});
      if(error)return reject(error);
      if(kind==='local'&&payload.prepareVision===true)require('./vision-pages').hidePages(value);
      resolve(value);
    }
    const onAbort=()=>over(Error('任务已取消。'));
    const timer=setTimeout(()=>over(Error('材料处理超时，请减少文件数量或拆分大表。')),60000);
    signal.addEventListener('abort',onAbort,{once:true});
    child.on('message',msg=>{
      if(msg.error)over(Error(msg.error));
      else if(Object.hasOwn(msg,'value'))over(null,msg.value);
      else emit?.(msg.percent,msg.text);
    });
    child.on('error',()=>over(Error('材料超出处理能力，请减小单批文件的大小。')));
    child.on('exit',()=>over(Error('处理已中止，请拆分材料后重试。')));
  });
}
module.exports={job};
