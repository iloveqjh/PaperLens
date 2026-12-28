'use strict';
// This local test is armed explicitly by the operator, never by an HTTP request.
// The receipt stores a few enums only. Restarting cannot replay the request.
const fs=require('node:fs');
const path=require('node:path');
const {randomInt}=require('node:crypto');
const {encodePNG}=require('./png');
const {inspect}=require('./vision');
const glyphs=[
  '01110 10001 10001 10001 10001 10001 01110',
  '00100 01100 00100 00100 00100 00100 01110',
  '01110 10001 00001 00010 00100 01000 11111',
  '11110 00001 00001 01110 00001 00001 11110',
  '00010 00110 01010 10010 11111 00010 00010',
  '11111 10000 10000 11110 00001 10001 01110',
  '01110 10000 10000 11110 10001 10001 01110',
  '11111 00001 00010 00100 00100 01000 01000',
  '01110 10001 10001 01110 10001 10001 01110',
  '01110 10001 10001 01111 00001 00001 01110'
];
function card(digits){
  const scale=14,w=(digits.length*7+2)*scale,h=11*scale;
  const rgb=Buffer.alloc(w*h*3,255);
  for(let i=0;i<digits.length;i++){
    const rows=glyphs[+digits[i]].split(' ');
    for(let y=0;y<7;y++)for(let x=0;x<5;x++)if(rows[y][x]==='1'){
      for(let j=0;j<scale;j++){
        const offset=(((y+2)*scale+j)*w+(7*i+x+2)*scale)*3;
        rgb.fill(12,offset,offset+scale*3);
      }
    }
  }
  return encodePNG(w,h,rgb).toString('base64');
}
async function verify(mode,options){
  const values=[String(randomInt(1000,10000)),String(randomInt(1000,10000))];
  if(values[0]===values[1])values[1]=String(1000+(+values[1]-999)%9000);
  const images=values.map((s,i)=>({page:i+1,mime:'image/png',data:card(s)}));
  const result=await inspect({...options,mode,probe:true,images});
  if(result.code!=='passed')return result.code;
  return values.every((v,i)=>result.notes.some(n=>n.page===i+1&&n.observation===v))?'passed':'mismatch';
}
const codes=['passed','unsupported','mismatch','unavailable','unconfirmed','not-tested'];
const off={state:'disabled',model:'',primary:'not-tested',fallback:'not-tested'};
function readReceipt(file){
  if(!file||!fs.existsSync(file))return {...off};
  try{
    const {primary,fallback}=JSON.parse(fs.readFileSync(file,'utf8'));
    if(codes.includes(primary)&&codes.includes(fallback)){
      const model=primary==='passed'?'native':fallback==='passed'?'qwen':'';
      return {state:model?'ready':'failed',model,primary,fallback};
    }
  }catch{}
  return {...off,state:'failed'};
}
function createRuntime(env,transport){
  const dir=env.PL_ADMIN_DIR,config=env.PL_VISION_MODE;
  const receipt=dir&&path.join(dir,'vision-probe-253.json');
  let state=readReceipt(receipt);
  if(config||!env.QINIU_API_KEY){
    state=env.QINIU_API_KEY&&['native','qwen'].includes(config)?{...off,state:'ready',model:config}:{...off};
  }
  function active(){return env.PL_SHARED_OFF!=='1'&&!!env.QINIU_API_KEY;}
  async function start(signal){
    if(!dir||state.state==='testing')return;
    const flag=path.join(dir,'vision-probe-253.request');
    try{
      if(!fs.existsSync(flag)||fs.readFileSync(flag,'utf8').trim()!=='2.5.3')return;
      fs.unlinkSync(flag);
    }catch{return;}
    if(config||!active()||signal?.aborted)return;
    state={...off,state:'testing'};
    const options={key:env.QINIU_API_KEY.trim(),transport,signal};
    try{
      fs.writeFileSync(receipt,'{}',{mode:0o600,flush:true});
      const primary=await verify('native',options);
      // Never retry a timeout, rate limit or denied key as another paid request.
      const fallback=active()&&!signal?.aborted&&['unsupported','unconfirmed','mismatch'].includes(primary)?
        await verify('qwen',options):'not-tested';
      fs.writeFileSync(receipt,JSON.stringify({primary,fallback}),{mode:0o600,flush:true});
      state=readReceipt(receipt);
    }catch{state={...off,state:'failed'};}
  }
  return {start,mode:()=>active()?state.model:'',status:()=>active()?{...state}:{...off}};
}
module.exports={createRuntime,card,verify};
