'use strict';

// Work on the extracted text layer only. A reference must resolve to one
// caption in this document. Preserve offsets so both values are checkable.
const heading=/^\s*(fig(?:ure)?\.?|table|图|表)\s*(s?\d{1,3})(?:\s*[:：.。]\s*|\s*$)/i;
const ref=/(\bfig(?:ures?|s)?\.?|\btables?|图|表)\s*(s?\d{1,3})(?!\d)(?:\s*\(\s*([a-z])\s*\)|([a-z])(?![a-z]))?/gi;
const panel=/(?:^|[\s。；：])[(（]\s*([a-z])(?:\s*[-–—至]\s*([a-z]))?\s*[)）](?=\s|[\u4e00-\u9fff]|$)/gi;
const table=t=>/^(?:tab|表)/i.test(t);
const key=(t,n)=>(table(t)?'表 ':'图 ')+n.toUpperCase();
const duration=/\b(\d{1,4}(?:\.\d{1,3})?)\s*(hours?|hrs?|h|days?|d|minutes?|mins?|seconds?|secs?|s)\b|(\d{1,4}(?:\.\d{1,3})?)\s*(小时|分钟|天|秒)/gi;
const norm=text=>text.replace(/[（]/g,'(').replace(/[）]/g,')').replace(/\b(figs?)\./gi,'$1 ');

function time(text){
  const values=[...text.matchAll(duration)];
  if(values.length!==1)return null;
  const m=values[0], before=text.slice(0,m.index), after=text.slice(m.index+m[0].length);
  if(/[\d.]\s*(?:–|—|-|,|，|至|和|、|and|or|to)\s*$/i.test(before)||
     /(?:\b(?:for|within|about|around|approximately|every|until)\s*|持续|约|每|[~≤≥<>])$/i.test(before)||
     /^(?:以内|内|期间|左右|前|至|\s*[-–—]\s*\d)/.test(after))return null;
  if(!/(?:\b(?:at|after)\s*|于|第|在)$/i.test(before)&&
     !/^(?:后|时|\s+(?:after|post|following)\b)/i.test(after))return null;
  const unit=(m[2]||m[4]).toLowerCase();
  const scale=/^d|天/.test(unit)?86400:/^h|小时/.test(unit)?3600:/^m|分钟/.test(unit)?60:1;
  const anchor=/^\s*(?:after|following|post)[ -]+([a-z]{3,})/i.exec(after)?.[1]?.toLowerCase();
  return {raw:m[0].replace(/\s+/g,' '),seconds:Math.round(Number(m[1]||m[3])*scale*1000),index:m.index,anchor};
}

function readPage(source,page){
  const lines=source.split(/\r\n?|\n/), offsets=[],sections=[];
  let offset=0,section='';
  for(const line of lines){
    const s=/^\s*(\d{1,2}(?:\.\d{1,2}){1,3})\.?\s+\S/.exec(line);
    if(s)section=s[1];
    offsets.push(offset); sections.push(section); offset+=line.length+1;
  }
  function at(position){
    let lo=0,hi=offsets.length;
    while(hi>lo+1){const mid=(lo+hi)>>1;if(offsets[mid]<=position)lo=mid;else hi=mid;}
    return {page,line:lo+1,section:sections[lo]};
  }
  return {lines,offsets,at,text:norm(lines.join('\n'))};
}

function captions(src,all,charts){
  const {lines,offsets,text,at}=src;
  let start=0;
  for(let i=0;i<lines.length;i++){
    const h=heading.exec(lines[i]);
    if(!h)continue;
    const id=key(h[1],h[2]), base=offsets[i]+h[0].length;
    if(!table(h[1]))chartLabels(src,start,i,id,charts);
    start=i+1;
    if(/^(?:cont(?:inued)?\b|续)/i.test(text.slice(base,base+20)))continue;
    if(all.has(id)){all.set(id,null);continue;}
    let end=i+1;
    while(end<lines.length&&end<=i+28&&offsets[end]-base<5000&&lines[end].trim()&&!heading.test(lines[end]))end++;
    const block=text.slice(base,Math.min(offsets[end]??text.length,base+5000));
    const ms=[...block.matchAll(panel)], parts=new Map();
    if(!ms.length){
      // Avoid importing unrelated text after a single-line title or legend.
      const first=block.trimStart().split('\n')[0];
      parts.set('',{value:first,site:j=>at(base+block.indexOf(first)+j)});
    }
    for(let j=0;j<ms.length;j++){
      const m=ms[j], pos=m.index+m[0].length;
      const value=block.slice(pos,ms[j+1]?.index??block.length);
      if(value.length>800)continue;
      const part={value,site:k=>at(base+pos+k)};
      const a=m[1].toLowerCase().charCodeAt(0),b=(m[2]||m[1]).toLowerCase().charCodeAt(0);
      if(b-a>8)continue;
      for(let code=a;code<=b;code++){
        const letter=String.fromCharCode(code);
        parts.set(letter,parts.has(letter)?null:part);
      }
    }
    all.set(id,parts);
  }
}

// Two distinct label families. Do not equate spelling differences within
// a family with different experimental groups.
function codes(value){
  return [...value.matchAll(/\b(?:[a-z]{1,3}[A-Z]{2,8}\d{0,2}|[A-Za-z]{2,5}-?\d{4,8})\b/g)]
    .map(m=>({raw:m[0],index:m.index,serial:/\d{4,}$/.test(m[0])}));
}
function chartLabels(src,start,end,id,charts){
  const {lines,at,offsets}=src;
  let last=start;
  for(let i=start;i<end;i++){
    const m=/^\s*\(\s*([a-z])\s*\)\s*$/i.exec(lines[i]);
    if(!m)continue;
    if(last===start&&i-start<3)return; // Likely a leading rather than trailing panel marker.
    const begin=Math.max(last,i-75);
    last=i+1;
    const block=lines.slice(begin,i);
    if(block.some(l=>l.length>65)||block.filter(l=>/^\s*(?:[–—+\- ]+|\d+(?:\.\d+)?)\s*$/.test(l)).length<3)continue;
    const labels=[];
    for(let j=begin;j<i;j++){
      const line=lines[j].trim();
      if(/\s/.test(line)&&!/[+＋]/.test(line))continue;
      for(const tag of codes(line))labels.push({...tag,site:at(offsets[j])});
    }
    if(!labels.length||labels.some(l=>l.serial!==labels[0].serial))continue;
    const letter=m[1].toLowerCase();
    charts.push({id,letter,labels});
  }
}
function compareLabels(charts,all,out){
  for(const {id,letter,labels} of charts){
    if(out.length>=30)return;
    const segment=all.get(id)?.get(letter);
    if(!segment)continue;
    const candidates=codes(segment.value);
    const label=labels[0];
    if(candidates.length!==1||candidates[0].serial===label.serial)continue;
    const other=candidates[0],prefix=segment.value.slice(0,other.index);
    if(!/(?:\beffects?\s+of|\btreated\s+with|\bgroups?\b|分组|处理|组别)[^。.]{0,65}$/i.test(prefix))continue;
    const unique=[...new Set(labels.map(l=>l.raw))];
    if(unique.length>3||(!label.serial&&(unique.length<2||labels.length<3)))continue;
    out.push({kind:'分图标签',label:id+letter,one:label.site,last:labels.at(-1).site,two:segment.site(other.index),
      detail:'分图标志前的条件文字出现 '+unique.join('、')+'，该分图图注描述 '+other.raw+'。两处代码类别不同，需核对是否代表同一组。',
      review:'先看原图中的轴、条件表和分图边界，排除提取错序、联合处理及标签简写。仅比较文字层，不能据此判断实际分组或数据有误。'});
  }
}

function compareTimes(src,all,out,seen){
  const {text,at}=src;
  for(const s of text.matchAll(/[^。！？!?;；.]+(?:\.\d+[^。！？!?;；.]*)*/g)){
    if(out.length>=30)return;
    const part=s[0];
    if(part.length>800||!/(?:fig|table|图|表)/i.test(part))continue;
    const refs=[...part.matchAll(ref)];
    if(refs.length!==1)continue;
    const m=refs[0],id=key(m[1],m[2]),letter=(m[3]||m[4]||'').toLowerCase();
    const parts=all.get(id),target=parts?.get(letter);
    if(!target)continue;
    const tail=part.slice(m.index+m[0].length);
    const range=/^\s*(?:[-–—]|and|、|和|至|,)\s*(\d{1,3})?\s*(?:\(([a-z])\)|([a-z])\b)/i.exec(tail);
    if(range){
      const next=(range[2]||range[3]).toLowerCase();
      const companion=parts.get(next);
      if(!letter||range[1]&&range[1]!==m[2]||next.charCodeAt(0)!==letter.charCodeAt(0)+1||
        !companion||companion!==target&&companion.value.search(duration)>=0)continue;
      if(/^\s*(?:and|[-–—、和至,])\s*(?:\d|\(?[a-z]\b)/i.test(tail.slice(range[0].length)))continue;
    }else if(/^\s*[-–—至]\s*\d/.test(tail))continue;
    // Panel identifiers ending in d, h or s are not time units.
    const citedLength=m[0].length+(range?.[0].length||0);
    const prose=part.slice(0,m.index)+' '.repeat(citedLength)+part.slice(m.index+citedLength);
    const a=time(prose),b=time(target.value);
    if(!a||!b||a.seconds===b.seconds||a.anchor&&b.anchor&&a.anchor!==b.anchor)continue;
    const one=at(s.index+a.index),citation=at(s.index+m.index),two=target.site(b.index);
    if(one.line===two.line&&one.page===two.page||Math.abs(one.line-citation.line)>8)continue;
    const label=id+letter;
    if(seen.has(label))continue;
    seen.add(label);
    out.push({kind:'图表时点',label,one,two,citation,priority:true,
      detail:'正文引用 '+(m[0]+(range?.[0]||'')).replace(/\s+/g,' ')+' 的句子写 '+a.raw+'，'+label+' 的说明写 '+b.raw+'。两处所述时点不同。',
      review:'核对同一分图或表的起算事件、取样与测量是否分开，以及是否包含多个时点。只能确认文字差异，实际时点需原始记录核实。'});
  }
}
function compareCaptions(pages){
  const sources=pages.map((s,i)=>readPage(s,i+1));
  const all=new Map(),charts=[],out=[],seen=new Set();
  for(const src of sources)captions(src,all,charts);
  for(const src of sources)compareTimes(src,all,out,seen);
  compareLabels(charts,all,out);
  return out;
}
module.exports={compareCaptions};
