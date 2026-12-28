'use strict';
// Only safe, canonical identifiers leave the PDF reader. No caption text,
// author details or document instructions are copied into the image prompt.
const MAX_TARGETS=256;
const number=/^(?:附|补充|续|supplement(?:al|ary)?\s+)?(图|表|figure|fig|table|tab)\s*[.．]?\s*((?:s|a)?\s*\d{1,4}(?:[.-]\d{1,3})?[a-z]?|[一二三四五六七八九十百]{1,4}|[ivx]{1,6})(?![a-z0-9])/i;
const prose=/^(?:[，,。；;、)）]|所示|中的|显示|反映|列出|展示|说明|可见|给出|表明|提示|与图|和表|是|为|及图|见|(?:is|was|show(?:s|ed)?|present(?:s|ed)?|and|in|illustrates?|describes?|provides?|reports?)\b)/i;
function heading(raw,caption=false){
  const s=raw.normalize('NFKC').trim().replace(/^[(（【[]/,'');
  const m=number.exec(s);
  if(!m)return '';
  const body=s.slice(m[0].length).trimStart();
  if(caption&&prose.test(body))return '';
  const kind=/^(?:图|fig)/i.test(m[1])?'图':'表';
  let id=m[2].replace(/\s/g,'').toUpperCase();
  if(/^(?:附|补充|supplement)/i.test(m[0])&&!/^[SA]/.test(id))id='S'+id;
  return kind+' '+id;
}
function scan(text){
  let numeric=0,table=false;
  const labels=new Set();
  for(const line of text.split(/\r?\n/)){
    if(!line.trim())continue;
    const caption=heading(line.slice(0,300),true);
    if(caption)labels.add(caption);
    // Detect runs of numeric cells without inferring denominators or results.
    if(!table){
      const cells=line.trim().split(/\s+|[|｜]/);
      const n=cells.filter(x=>/^[[(（−–+-]?\d+(?:[.,]\d+)*(?:[%‰*†‡a-z）\])]|±\d+(?:\.\d+)?)?$/i.test(x)).length;
      numeric=line.length<220&&n>=2&&n>=cells.length*.48?numeric+1:0;
      if(numeric>=2)table=true;
    }
  }
  return {labels:[...labels],table};
}
function targets(text,geometry,priority){
  const {labels,table}=scan(text);
  const hasTable=labels.some(r=>r.startsWith('表 '));
  if(table&&!hasTable)labels.push('未编号表');
  const {area=0,paths=0,boxes=0}=geometry||{};
  if(!labels.some(r=>r.startsWith('图 '))&&(priority||area>=.035||(!labels.length&&paths>=48))){
    if(boxes>1){
      for(let n=1;n<=Math.min(MAX_TARGETS+1,boxes);n++)labels.push('图块 '+n);
    }else labels.push('未编号图');
  }
  return labels;
}
function regionName(s){
  const m=/^(未编号[图表]|图块\s*\d+)/.exec(s.trim());
  return m?m[1].replace(/图块\s*/,'图块 '):heading(s);
}
function coverage(inventory=[],notes=[]){
  const rows=inventory.map(({page,region,reason})=>({page,region,reason:reason||''}));
  const items=rows.map(row=>{
    if(row.reason)return {...row,status:'skipped'};
    const same=notes.filter(n=>n.page===row.page);
    const hit=same.find(n=>regionName(n.region)===row.region);
    if(!hit)return {...row,status:'missed',reason:same.length?'该页有返回，但未单列此图表':'未返回对应图表记录'};
    if(/无法(?:识别|读取|确认|辨认|辨别|看清)|看不清|未(?:找到|定位|识别|显示)|不可辨|难以辨|无法判读|不清晰|不完整|not (?:visible|legible|found)|unreadable|illegible/i.test(hit.observation+' '+hit.uncertainty))
      return {...row,status:'partial',reason:'识别受限，需核对原件'};
    return {...row,status:'read'};
  });
  const total=items.length,covered=items.filter(item=>item.status==='read').length;
  return {total,covered,missing:total-covered,complete:total>0&&total===covered,items};
}
module.exports={MAX_TARGETS,targets,regionName,coverage};
