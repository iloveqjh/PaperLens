'use strict';
// Read-only migration history. No image, outbound request or startup action.
const fs=require('node:fs'),path=require('node:path');
const empty={state:'idle',first:'not-tested',second:'not-tested',profile:'normal'};
const outcomes=['not-tested','passed','partial','mismatch','unsupported','unconfirmed','timeout','network','model',
  'invalid-json','no-page','missing-fields','empty','length','malformed','redacted','size','blocked'];
const allowed=v=>typeof v==='string'&&(outcomes.includes(v)||/^http-[1-5]\d\d$/.test(v));
function load(file){
  if(!file||!fs.existsSync(file))return {...empty};
  try{
    const {state,first,second,profile}=JSON.parse(fs.readFileSync(file,'utf8'));
    if(['done','skipped'].includes(state)&&allowed(first)&&allowed(second)&&['normal','compact'].includes(profile)){
      const limited=first==='timeout'||first==='http-413';
      return {state,first,second,profile:limited?'compact':profile};
    }
  }catch{}
  return {...empty,state:'interrupted'};
}
function createCheck(env){
  const dir=env.PL_ADMIN_DIR;
  const status=load(dir&&path.join(dir,'vision-check-254.json'));
  return {status:()=>({...status}),profile:()=>status.profile};
}
module.exports={createCheck};
