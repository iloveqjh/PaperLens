'use strict';
const {spawn}=require('node:child_process');
const {createInterface}=require('node:readline');
const path=require('node:path');
const fs=require('node:fs');
const dictionary=require('../data/zh-titles.json');

// A single local CPU translator. This module has no model API, provider key or outbound connection.
function localEngine(env){
  const file=env.PL_TRANSLATOR_PATH,python=env.PL_PYTHON||'python';
  if(!file||!path.isAbsolute(file)||!fs.existsSync(file))return null;
  let child=null,nextId=1,idle;
  const jobs=new Map();
  const stop=()=>{
    clearTimeout(idle);
    if(child){child.kill();child=null;}
    for(const {timer,reject} of jobs.values()){clearTimeout(timer);reject(Error('本地翻译暂不可用'));}
    jobs.clear();
  };
  const rest=()=>{if(!jobs.size){clearTimeout(idle);idle=setTimeout(stop,90000);idle.unref();}};
  function start(){
    const safeEnv={};
    for(const k of ['SystemRoot','WINDIR','PATH','TEMP','TMP','LANG','LC_ALL','SystemDrive','PROCESSOR_ARCHITECTURE']){
      if(process.env[k])safeEnv[k]=process.env[k];
    }
    const proc=spawn(python,['-I','-B','-S','-u',file],{windowsHide:true,env:safeEnv,stdio:['pipe','pipe','ignore'],cwd:path.dirname(file)});
    child=proc;
    const onError=()=>{if(proc===child)stop();};
    proc.once('error',onError);proc.once('exit',onError);proc.stdin.on('error',onError);
    createInterface({input:proc.stdout}).on('line',line=>{
      if(proc!==child)return;
      let msg;try{msg=JSON.parse(line);}catch{stop();return;}
      const call=jobs.get(msg.id);
      if(!call)return;
      clearTimeout(call.timer);jobs.delete(msg.id);
      if(msg.ok&&Array.isArray(msg.texts)&&msg.texts.length===call.n&&msg.texts.every(x=>typeof x==='string'&&x.length<5000))call.resolve(msg.texts);
      else call.reject(Error('翻译未完成'));
      rest();
    });
  }
  async function run(texts){
    if(!texts.length)return [];
    if(jobs.size>=8)throw Error('当前翻译请求较多');
    clearTimeout(idle);if(!child)start();
    return new Promise((resolve,reject)=>{
      const id=nextId++;
      const timer=setTimeout(stop,26000);
      jobs.set(id,{resolve,reject,timer,n:texts.length});
      child.stdin.write(JSON.stringify({id,texts})+'\n');
    });
  }
  return {run,stop};
}
const english=t=>typeof t==='string'&&/[A-Za-z]{3}/.test(t)&&!/[\u4e00-\u9fff]{4}/.test(t);
const {safe:acceptable,split,join}=require('../public/reading');
function createTranslations(env={},engine=localEngine(env)){
  const known=new Map(),cache=new Map();
  let pausedUntil=0;
  const ready=()=>!!engine&&pausedUntil<=Date.now();
  function attach(data){
    if(!data?.items)return data;
    const items=data.items.map(p=>{
      if(!/^W\d{1,16}$/.test(p.ref))return p;
      if(known.size>=4200)known.delete(known.keys().next().value);
      known.set(p.ref,{title:p.title,abstract:p.abstract});
      const row=dictionary[p.ref];
      const titleZh=row?.source===p.title?row.zh:cache.get(p.title);
      return titleZh?{...p,titleZh}:p;
    });
    return {...data,items,localTranslation:ready()};
  }
  async function translate(ids,part){
    if(!Array.isArray(ids)||!['title','abstract'].includes(part)||!ids.length||ids.length>(part==='title'?12:1)||!ids.every(id=>typeof id==='string'&&known.has(id)))throw Error('题录已更新，请刷新列表。');
    const result={},todo=[];
    for(const ref of new Set(ids)){
      const t=known.get(ref)[part];if(!english(t))continue;
      const row=dictionary[ref];
      if(part==='title'&&row?.source===t)result[ref]=row.zh;
      else if(cache.has(t))result[ref]=cache.get(t);
      else todo.push({ref,t});
    }
    if(todo.length&&ready()){
      let out;
      try{
        if(part==='abstract'){
          // Leave any sentence with an altered number in the source language.
          const source=todo[0].t;
          const sentences=split(source);
          const units=sentences.length<=32?sentences:[{text:source,source}];
          const translated=await engine.run(units.map(s=>s.text));
          out=[join(units,translated)];
        }else out=await engine.run(todo.map(x=>x.t));
      }
      catch{pausedUntil=Date.now()+30000;throw Error('本地翻译服务暂时繁忙，保留原文。');}
      for(let i=0;i<todo.length;i++){
        const {ref,t}=todo[i],zh=out[i]?.trim();
        if(!acceptable(t,zh))continue;
        result[ref]=zh;
        if(cache.size>=3200)cache.delete(cache.keys().next().value);cache.set(t,zh);
      }
    }
    return {result,ready:ready()};
  }
  return {attach,translate,stop:()=>engine?.stop()};
}
module.exports={localEngine,createTranslations,acceptable};
