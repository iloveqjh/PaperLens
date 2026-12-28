'use strict';
const zlib = require('zlib');
const { jpegSize } = require('./png');
const {visionSummary}=require('../public/reading');

const EMU = 914400;
const SLIDE_W = 12192000, SLIDE_H = 6858000;

let CRC_TABLE = null;
function crc32(buf) {
  if (!CRC_TABLE) {
    CRC_TABLE = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
      CRC_TABLE[n] = c >>> 0;
    }
  }
  let c = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

function makeZip(entries) {
  const parts = [], central = [];
  let offset = 0;
  const now = new Date();
  const dosTime = ((now.getHours() << 11) | (now.getMinutes() << 5) | Math.floor(now.getSeconds() / 2)) & 0xFFFF;
  const dosDate = (((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) & 0xFFFF;
  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8');
    const data = Buffer.isBuffer(e.data) ? e.data : Buffer.from(e.data, 'utf8');
    const comp = zlib.deflateRawSync(data, { level: 6 });
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(dosTime, 10);
    local.writeUInt16LE(dosDate, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(comp.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    parts.push(local, name, comp);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0);
    cen.writeUInt16LE(20, 4);
    cen.writeUInt16LE(20, 6);
    cen.writeUInt16LE(0x0800, 8);
    cen.writeUInt16LE(8, 10);
    cen.writeUInt16LE(dosTime, 12);
    cen.writeUInt16LE(dosDate, 14);
    cen.writeUInt32LE(crc, 16);
    cen.writeUInt32LE(comp.length, 20);
    cen.writeUInt32LE(data.length, 24);
    cen.writeUInt16LE(name.length, 28);
    cen.writeUInt16LE(0, 30);
    cen.writeUInt16LE(0, 32);
    cen.writeUInt16LE(0, 34);
    cen.writeUInt16LE(0, 36);
    cen.writeUInt32LE(0, 38);
    cen.writeUInt32LE(offset, 42);
    central.push(cen, name);
    offset += local.length + name.length + comp.length;
  }
  const cdBuf = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, cdBuf, eocd]);
}

function xml(s) {
  return String(s === undefined || s === null ? '' : s)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, ' ')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function cut(s, n) {
  s = String(s === undefined || s === null ? '' : s);
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
}
function inEmu(v) { return Math.round(v * EMU); }

const FONT = 'Microsoft YaHei';
const C = {
  bg: '101011', card: '1C1C1E', tile: '262628', ink: 'F5F5F6', soft: 'C6C6CB', muted: '99999F',
  edge: '343437', accent: 'F8F8F9', opp: '101011', high: 'FF8F8F', medium: 'F5C26B', low: '9AD7B0', info: '9FB8E8',
};

function runProps(size, bold, color) {
  return `<a:rPr lang="zh-CN" sz="${Math.round(size * 100)}"${bold ? ' b="1"' : ''} dirty="0"><a:solidFill><a:srgbClr val="${color}"/></a:solidFill><a:latin typeface="${FONT}"/><a:ea typeface="${FONT}"/><a:cs typeface="${FONT}"/></a:rPr>`;
}
function para(text, opts = {}) {
  const size = opts.size || 14;
  const color = opts.color || C.ink;
  const bold = !!opts.bold;
  const align = opts.align || 'l';
  const space = opts.spaceAfter !== undefined ? ` spcAft="${Math.round(opts.spaceAfter * 100)}"` : '';
  const line = opts.line ? ` lnSpc="0"` : '';
  const runs = String(text === undefined || text === null ? '' : text).split('\n').map((lineText) =>
    `<a:r>${runProps(size, bold, color)}<a:t>${xml(lineText)}</a:t></a:r>`).join('<a:br/>');
  return `<a:p><a:pPr algn="${align}"><a:lnSpc><a:spcPct val="104000"/></a:lnSpc></a:pPr>${runs}</a:p>`;
}

class Slide {
  constructor() {
    this.shapes = [];
    this.rels = [{ id: 'rId1', type: 'slideLayout', target: '../slideLayouts/slideLayout1.xml' }];
    this.nextId = 2;
    this.images = [];
  }
  text(x, y, w, h, paras, opts = {}) {
    const id = this.nextId++;
    const body = paras.join('');
    const anchor = opts.anchor || 't';
    const ins = opts.ins !== undefined ? inEmu(opts.ins) : 0;
    this.shapes.push(`<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Text ${id}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${inEmu(x)}" y="${inEmu(y)}"/><a:ext cx="${inEmu(w)}" cy="${inEmu(h)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr><p:txBody><a:bodyPr wrap="square" lIns="${ins}" tIns="${ins}" rIns="${ins}" bIns="${ins}" anchor="${anchor}"><a:normAutofit/></a:bodyPr><a:lstStyle/>${body}</p:txBody></p:sp>`);
  }
  rect(x, y, w, h, fill, opts = {}) {
    const id = this.nextId++;
    const prst = opts.round ? 'roundRect' : 'rect';
    const adj = opts.round ? `<a:gd name="adj" fmla="val ${opts.round === true ? 14000 : opts.round}"/>` : '';
    const line = opts.stroke ? `<a:ln w="12700"><a:solidFill><a:srgbClr val="${opts.stroke}"/></a:solidFill></a:ln>` : '<a:ln><a:noFill/></a:ln>';
    let body = '';
    if (opts.paras && opts.paras.length) {
      const ins = inEmu(opts.ins !== undefined ? opts.ins : 0.16);
      body = `<p:txBody><a:bodyPr wrap="square" lIns="${ins}" tIns="${inEmu(opts.insY !== undefined ? opts.insY : 0.08)}" rIns="${ins}" bIns="${inEmu(opts.insY !== undefined ? opts.insY : 0.08)}" anchor="${opts.anchor || 'ctr'}"><a:normAutofit/></a:bodyPr><a:lstStyle/>${opts.paras.join('')}</p:txBody>`;
    } else {
      body = '<p:txBody><a:bodyPr/><a:lstStyle/><a:p/></p:txBody>';
    }
    this.shapes.push(`<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Shape ${id}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${inEmu(x)}" y="${inEmu(y)}"/><a:ext cx="${inEmu(w)}" cy="${inEmu(h)}"/></a:xfrm><a:prstGeom prst="${prst}"><a:avLst>${adj}</a:avLst></a:prstGeom><a:solidFill><a:srgbClr val="${fill}"/></a:solidFill>${line}</p:spPr>${body}</p:sp>`);
  }
  image(dataUrl, x, y, w, h) {
    const m = /^data:image\/(png|jpeg|jpg);base64,([A-Za-z0-9+/=\s]+)$/.exec(String(dataUrl || ''));
    if (!m) return false;
    const buf = Buffer.from(m[2], 'base64');
    if (buf.length < 100 || buf.length > 5_000_000) return false;
    let ext = m[1] === 'png' ? 'png' : 'jpeg';
    let dim = null;
    if (ext === 'png') {
      if (buf.length > 24 && buf.readUInt32BE(0) === 0x89504E47) dim = { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
    } else dim = jpegSize(buf);
    if (!dim || !dim.width || !dim.height) return false;
    const scale = Math.min(w / dim.width, h / dim.height);
    const dw = dim.width * scale, dh = dim.height * scale;
    const ox = x + (w - dw) / 2, oy = y + (h - dh) / 2;
    const idx = this.images.length + 1;
    const rid = 'rId' + (this.rels.length + 1);
    const file = `image${idx}.${ext}`;
    this.images.push({ file, buf });
    this.rels.push({ id: rid, type: 'image', target: '../media/' + file });
    const id = this.nextId++;
    this.shapes.push(`<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="Picture ${id}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="${inEmu(ox)}" y="${inEmu(oy)}"/><a:ext cx="${inEmu(dw)}" cy="${inEmu(dh)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`);
    return true;
  }
  toXml() {
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="${this.bg||C.bg}"/></a:solidFill><a:effectLst/></p:bgPr></p:bg><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>${this.shapes.join('')}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`;
  }
  relsXml() {
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${this.rels.map((r) => `<Relationship Id="${r.id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${r.type}" Target="${r.target}"/>`).join('')}</Relationships>`;
  }
}

const WHITE='FFFFFF',INK='17191E',MUTED='545E68',LIGHT='D8DDE4',BLUE='214CB7',PAPER='F9FAFC';
const XMLNS='xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const HEAD='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const RNS='http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
const RELS='http://schemas.openxmlformats.org/package/2006/relationships';
const GROUP='<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';
function relList(defs){
  return HEAD+'<Relationships xmlns="'+RELS+'">'+defs.map(([type,target],i)=>'<Relationship Id="rId'+(i+1)+'" Type="'+RNS+type+'" Target="'+target+'"/>').join('')+'</Relationships>';
}
function placeholder(type,index,text='',master=false){
  const pos=master?`<a:xfrm><a:off x="685800" y="${index===0?520000:4520000}"/><a:ext cx="5486400" cy="${index===0?3086100:3980000}"/></a:xfrm>`:'';
  return `<p:sp><p:nvSpPr><p:cNvPr id="${2+index}" name="${type}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="${type}" idx="${index}"/></p:nvPr></p:nvSpPr><p:spPr>${pos}</p:spPr><p:txBody><a:bodyPr/><a:lstStyle/>${text?text.split('\n').map(t=>para(t,{size:11,color:INK})).join(''):'<a:p/>'}</p:txBody></p:sp>`;
}
function notesXml(text){
  return HEAD+`<p:notes ${XMLNS}><p:cSld><p:spTree>${GROUP}${placeholder('sldImg',0)}${placeholder('body',1,String(text||'').slice(0,12000))}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:notes>`;
}
function notesMaster(){
  return HEAD+`<p:notesMaster ${XMLNS}><p:cSld><p:spTree>${GROUP}${placeholder('sldImg',0,'',true)}${placeholder('body',1,'',true)}</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:notesStyle><a:lvl1pPr><a:defRPr sz="1200"/></a:lvl1pPr></p:notesStyle></p:notesMaster>`;
}
function trimWidth(s,width){
  const t=String(s??'').replace(/\s+/g,' ').trim();let w=0,out='';
  for(const c of t){
    w+=c.codePointAt(0)>255?1:/[MW@]/.test(c)?.85:/[ .il',:!]/.test(c)?.3:.57;
    if(w>width)return out.trim()+'…';
    out+=c;
  }
  return out;
}
function overviewText(value,width,keepEnd=false){
  const text=String(value).replace(/\s+/g,' ').trim();
  if(trimWidth(text,width)===text)return text;
  // The text checks append alerts after their counts. Keep those sentences intact.
  const more=keepEnd?'完整摘要见本页备注。':'完整说明见本页备注。';
  const sentences=text.split(/(?<=[。！？])\s*/);
  let kept='';
  for(const part of keepEnd?sentences.reverse():sentences){
    const line=keepEnd?part+kept:kept+part;
    if(trimWidth(line+more,width)!==line+more)break;
    kept=line;
  }
  return kept+more;
}
function write(s,x,y,w,h,v,pt=16,color=INK,bold=false,align='l'){
  s.text(x,y,w,h,[para(String(v??''),{size:pt,bold,color,align})],{anchor:'ctr'});
}
function rule(s,y,col=LIGHT){s.rect(.68,y,11.96,.012,col);}
function page(slides,kicker,title,foot,notes=''){
  const slide=new Slide();slide.bg=WHITE;slide.notes=notes;slides.push(slide);
  write(slide,.68,.30,8,.30,'PaperLens     /     '+kicker,11,MUTED,true);
  write(slide,10.3,.30,2.33,.30,String(slides.length).padStart(2,'0'),11,MUTED,true,'r');
  write(slide,.66,.83,12,1.02,trimWidth(title,52),27,INK,true);
  rule(slide,1.98);rule(slide,6.83);
  write(slide,.68,6.92,11.95,.30,trimWidth(foot,79),11,MUTED);
  return slide;
}
function table(s,x,y,widths,rows,rowH,size=14,highlight=-1){
  const id=s.nextId++;
  const grid=widths.map(w=>'<a:gridCol w="'+inEmu(w)+'"/>').join('');
  const line='<a:lnB w="9000"><a:solidFill><a:srgbClr val="'+LIGHT+'"/></a:solidFill></a:lnB>';
  const content=rows.map((row,i)=>{
    const cells=row.map((v,j)=>{
      const fill=i===0?INK:i===highlight?'EBF1FF':i%2===1?WHITE:PAPER;
      const color=i===0?WHITE:i===highlight?BLUE:INK;
      const p=para(String(v??'—'),{size:i===0?Math.min(size,13):size,bold:i===0||j===0||i===highlight,color});
      return `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/>${p}</a:txBody><a:tcPr marL="125000" marR="80000" marT="25000" marB="25000" anchor="ctr">${line}<a:solidFill><a:srgbClr val="${fill}"/></a:solidFill></a:tcPr></a:tc>`;
    }).join('');
    return '<a:tr h="'+inEmu(rowH)+'">'+cells+'</a:tr>';
  }).join('');
  const w=widths.reduce((n,x)=>n+x,0);
  s.shapes.push(`<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id}" name="可编辑表格 ${id}"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="${inEmu(x)}" y="${inEmu(y)}"/><a:ext cx="${inEmu(w)}" cy="${inEmu(rows.length*rowH)}"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr firstRow="1" bandRow="0"><a:tableStyleId>{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}</a:tableStyleId></a:tblPr><a:tblGrid>${grid}</a:tblGrid>${content}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`);
}
function source(p){
  return p.doi?'https://doi.org/'+p.doi:p.pmc?'https://europepmc.org/articles/'+p.pmc:p.openalex?'https://openalex.org/'+p.openalex:p.pmid?'https://pubmed.ncbi.nlm.nih.gov/'+p.pmid+'/':p.title;
}
function paperNotes(p){
  return [val(p.paper,45)+'  '+val(p.title,720),[p.authors,p.journal,p.date||p.year].map(x=>val(x,500)).filter(Boolean).join(' · '),val(source(p),900),val(p.match,500),val(p.note,700),
    ...(Array.isArray(p.limits)?p.limits.slice(0,12):[p.limits]).map(x=>val(x,250)),
    ...[...rowsOf(p.links,12),...rowsOf(p.figures,12)].map(a=>val(a.label)+'  '+val(a.url,450)),
    ...(record(p.aiReview)?['模型给出的待验证建议',val(p.aiReview.scope,2400),val(p.aiReview.alternative,430),val(p.aiReview.question,350)]:[]),
    ...rowsOf(p.aiReview?.anchors,4).map(a=>val(a.location)+' · '+val(a.quote,450)),
    val(p.aiSkipped,500),...(visionSummary(p.vision)?.lines?.slice(0,2)||[]),
    p.audit?.sha256?'材料 SHA-256 '+val(p.audit.sha256,64):''].filter(Boolean).join('\n');
}
function actionFor(item,findings){
  const mine=findings.filter(f=>f.paper===item.paper||f.relatedPaper===item.paper);
  const c=item.coverage||{};
  if(mine.length&&mine.every(f=>f.background))return '核对语境';
  if(mine.length)return mine.some(f=>f.priority)?'优先复核':'核对线索';
  if(c.textChars||c.runs||c.pairs||c.formulae)return '补核原件';
  return item.doi||item.pmc||item.openalex?'补充全文':'补充材料';
}
function captionFor(p){
  const c=p.coverage||{};
  const v=visionSummary(p.vision);
  return [c.textChars?'正文':'',c.values?'表格':'',v?.rows.length?'图表记录 '+v.rows.length:c.images?'图片':p.vision?.status==='failed'?'看图失败':''].filter(Boolean).join('、')||(p.abstract?'题录、摘要':p.doi||p.openalex||p.pmc?'仅题录':'材料不足');
}
function textRow(s,n,label,value,y,height=.88){
  write(s,.68,y,.49,height,n,12,BLUE,true);
  write(s,1.34,y,2.15,height,label,15,INK,true);
  const text=String(value||'').replace(/\s+/g,' ').trim();
  const excerpt=trimWidth(text,64);
  const short=excerpt.endsWith('…')&&excerpt.indexOf('。')>=14?excerpt.slice(0,excerpt.lastIndexOf('。')+1):excerpt;
  write(s,3.47,y,9.16,height,short,15,INK);
}
// Bounded projections for the optional client-supplied review details.
const record=x=>x&&typeof x==='object'&&!Array.isArray(x);
const rowsOf=(xs,n)=>Array.isArray(xs)?xs.slice(0,n).filter(record):[];
const val=(x,n=180)=>typeof x==='string'?cut(x.slice(0,n+1),n).replace(/\s+/g,' ').trim():Number.isFinite(x)?String(x):'';
const count=x=>Number.isSafeInteger(x)&&x>=0?x:0;
const position=(p,l)=>'第 '+(count(p)||'?')+' 页'+(count(l)?' · '+l+' 行':'');
function detailSheet(slides,item){
  const v=visionSummary(item.vision),a=record(item.aiReview)?item.aiReview:null;
  const audit=item.verification,scope=item.vision?.coverage;
  const id=trimWidth(val(item.paper,45),22);
  const add=(name,title,foot,notes)=>page(slides,name+'     /     '+id,title,foot,notes);
  // A table fits six two-line rows. Keep the unabridged source cells in that slide's notes.
  function sheets(section,title,columns,widths,rows,total=rows.length,extra=''){
    const missing=Math.max(0,total-rows.length);
    for(let i=0;i<rows.length;i+=6){
      const group=rows.slice(i,i+6);
      const foot=[extra,missing?'另有 '+missing+' 条未列出。':'','长内容见本页备注。'].filter(Boolean).join('　');
      const s=add(section,title+(rows.length>6?'　'+(i+1)+'–'+(i+group.length):''),foot,
        [columns,...group].map(r=>r.join('　')).join('\n'));
      const short=group.map(r=>r.map((t,j)=>trimWidth(t,Math.floor((widths[j]-.28)*10.2))));
      table(s,.68,2.22,widths,[columns,...short],.62,12);
    }
  }
  if(v?.rows.length){
    for(let i=0;i<v.rows.length;i+=2){
      const group=v.rows.slice(i,i+2);
      const s=add('图像助手',v.title+(v.rows.length>2?'　'+(i+1)+'–'+(i+group.length)+' / '+v.rows.length:''),
        [trimWidth(v.model,18),trimWidth(v.message||v.note,39),'完整记录见本页备注。'].filter(Boolean).join('　'),
        [v.message,...group.map(r=>[r.location,r.observation,r.uncertainty].join('\n'))].join('\n\n'));
      group.forEach((r,j)=>{
        const y=2.12+j*2.33;
        write(s,.7,y,11.8,.38,trimWidth(r.location,55),14,BLUE,true);
        write(s,.7,y+.43,11.8,1.08,trimWidth(r.observation,136),15,INK);
        write(s,.7,y+1.54,11.8,.62,trimWidth('待核实　'+(r.uncertainty||'请检查原图和图注。'),110),13,MUTED);
        if(j+1<group.length)rule(s,y+2.23);
      });
    }
  }else if(v&&['failed','ok'].includes(item.vision.status)){
    const s=add('图像助手',v.title,'完整记录见本页备注。',paperNotes(item));
    textRow(s,'01','图像复核',v.message,2.88,1.34);
    if(item.aiSkipped)textRow(s,'02','文字复核',item.aiSkipped,4.44,1.34);
  }
  if(a){
    const anchors=rowsOf(a.anchors,4);
    const heading=item.aiFullText&&!anchors.length?'未定位到原文引文，模型建议待核实':'这篇论文还需要核实什么？';
    const foot='模型意见需回到原文验证。引文匹配不代表判断正确。';
    const fields=[['关注点',val(a.scope,2400)],['其他解释',val(a.alternative,430)],['下一步',val(a.question,350)]];
    if(fields.every(([,t])=>trimWidth(t,64)===t)){
      const s=add('模型建议',heading,foot,paperNotes(item));
      write(s,.7,2.14,11.91,.64,trimWidth(item.title,76),14,MUTED);
      fields.forEach(([label,t],i)=>{
        textRow(s,'0'+(i+1),label,t||'未提供',2.86+i*1.29,1.14);
        if(i<2)rule(s,4.06+i*1.29);
      });
    }else{
      const chunks=[];
      for(const [label,body] of fields){
        let rest=body||'未提供';
        while(rest){
          const prefix=trimWidth(rest,412);
          let end=prefix===rest?rest.length:prefix.length-1;
          if(end<rest.length){
            const stop=rest.slice(0,end).search(/[。！？][^。！？]*$/);
            if(stop>240)end=stop+1;
          }
          chunks.push([label,rest.slice(0,end)]);rest=rest.slice(end).trim();
        }
      }
      chunks.forEach(([label,body],i)=>{
        const s=add('模型建议',heading,foot,body);
        write(s,.72,2.12,11.8,.47,label+'　'+(i+1)+' / '+chunks.length,15,BLUE,true);
        write(s,.72,2.73,11.8,3.79,body,15,INK);
      });
    }
    if(anchors.length){
      const requested=count(a.requested);
      const matched=requested>anchors.length?'已定位 '+anchors.length+'/'+requested+' 处引文。':'引文已匹配提取文字。';
      const q=add('原文对照','回到原文核对这些位置',matched+'请核实上下文、单位和表格列。',paperNotes(item));
      anchors.forEach((row,i)=>{
        const top=2.12+1.16*i;
        write(q,.75,top,11.8,.3,trimWidth(val(row.location),60),12,MUTED);
        write(q,.75,top+.32,11.8,.72,trimWidth(val(row.quote,450),100),15,INK);
      });
    }
  }
  if(!record(audit)&&!record(scope))return;
  const n=audit?.counts,skill=audit?.skill;
  const checks=rowsOf(audit?.checks,16),cross=audit?.cross;
  const pairs=rowsOf(cross?.pairs,180),links=rowsOf(cross?.links,150);
  const title=record(skill)?[val(skill.name,35),val(skill.version,12),count(skill.methods)+' 种方法',count(skill.axes)+' 个方向'].join('　'):'检查范围与缺项';
  const s=add('复核覆盖',title,'已复算包括存在差异的项目。读图记录需核对原图，不能证明所有细节已读清。');
  const rows=[
    ['数值复算',record(n)?'记录 '+count(n.total)+' 项，已复算 '+count(n.evaluated)+' 项，差异 '+count(n.conflicts)+' 项，未复算 '+count(n.unknown)+' 项。'+(n.clipped?'录入或明细有截断。':''):'没有逐项复算记录。'],
    ['图表覆盖',record(scope)?'有清晰记录 '+count(scope.covered)+' / '+count(scope.total)+' 项，未覆盖或不完整 '+count(scope.missing)+' 项。':'没有逐图表覆盖记录。'],
    ['跨页对照','对照记录 '+pairs.length+' 组，跨页索引 '+links.length+' 项。索引仅表示多处提及。'],
    ['模型反馈',checks.filter(x=>x.status&&x.status!=='未反馈').length+' / '+(count(skill?.axes)||checks.length)+' 个方向有反馈。未反馈、材料不足均不能视为通过。']
  ];
  rows.forEach(([label,t],i)=>{textRow(s,'0'+(i+1),label,t,2.1+i*1.15,1.02);if(i<3)rule(s,3.18+i*1.15);});
  const misses=rowsOf(scope?.items,512).filter(x=>x.status!=='read').slice(0,48);
  sheets('图表覆盖','未读清或未取得的图表',['位置','图表','进度','原因'],[1.55,2.45,1.65,6.31],
    misses.map(x=>[position(x.page),val(x.region)||'整页',x.status==='partial'?'不完整':'未覆盖',val(x.reason)||'请核对原页']),count(scope?.missing));
  const ledger=rowsOf(audit?.ledger,5000);
  const rank=x=>x.status==='conflict'?0:x.status==='pass'?2:1;
  const chosen=ledger.sort((a,b)=>[0,2,1][rank(a)]-[0,2,1][rank(b)]).slice(0,60);
  sheets('数值复算','逐项复算与缺项',['页码与行号','指标','原文','复算','状态'],[2.12,3.02,2.6,2.88,1.34],
    chosen.map(x=>[position(x.page,x.line),[val(x.region,60),val(x.label)].filter(Boolean).join(' '),val(x.observed),val(x.computed)||val(x.detail)||'—',['差异','待补','相符'][rank(x)]]),
    Math.max(count(n?.total),ledger.length+count(n?.omitted)),'差异、已复算项优先。模型配对仅供核实，不计差异。');
  sheets('跨页对照','同一指标或表述在不同页如何出现？',['来源','第一处','第二处','核对意见'],[1.52,3.2,3.2,4.04],
    pairs.slice(0,30).map(x=>[val(x.source),...[0,1].map(i=>position(x.pages?.[i],x.lines?.[i])+' '+val(i?x.right:x.left)),val(x.result,210)]),pairs.length);
  if(!pairs.length)sheets('跨页索引','跨页提及的图表与主题',['图表或主题','页码及行号'],[3,8.96],
    links.slice(0,12).map(x=>[val(x.label),Array.isArray(x.locations)?x.locations.slice(0,25).map(r=>position(r?.[0],r?.[1]?.[0])).join('，'):'—']),links.length+count(cross?.more),'索引仅供定位，不代表矛盾。');
  sheets('模型反馈','各复核方向的依据与限制',['序号','方向','反馈','依据与限制'],[1,3.24,1.75,5.97],
    checks.map(x=>[val(x.id,6),val(x.title),val(x.status,15)||'未反馈',val(x.reason)||'未提供依据']));
}
function buildPptx(result){
  const slides=[],items=result.items||[],findings=result.findings||[];
  if(!items.length)throw Error('无报告记录。');
  const date=new Date(result.generatedAt||Date.now());
  const stamp=Number.isFinite(+date)?new Date(+date+28800000).toISOString().slice(0,10):'';
  const demo=result.source==='demo',online=items.some(p=>p.openalex||p.pmid||p.pmc||p.doi);
  const readable=items.filter(p=>p.coverage?.textChars).length;
  const tableFiles=items.reduce((n,p)=>n+(Number(p.coverage?.tables)||0),0);
  const groupCount=items.length;
  const qualified=items.filter(p=>p.coverage?.textChars||p.coverage?.runs||p.coverage?.pairs||p.coverage?.formulae).length;
  const background=findings.filter(f=>f.background);
  const limited=!qualified&&!findings.length&&!items.some(p=>count(p.verification?.counts?.evaluated)||visionSummary(p.vision)?.rows.length);
  const next=demo?'本报告演示核对步骤，所有数据与图片均为合成。':limited?'材料不足，无法判断。请补充可读原文或原始表格后再核对。':'本报告记录可复查的现象。判断原因还需要原文、图注或原始材料。';
  const overview=items.length===1?items[0].title:online?groupCount+' 篇论文的材料范围和复核顺序':groupCount+' 组材料的核对记录';
  const subtitle=demo?'一组数值中的例外与两张相同的纹理图':overview;
  {
    const s=new Slide();s.bg='101216';slides.push(s);
    s.notes=[result.title,result.summary,result.warning,result.model,next].filter(Boolean).join('\n');
    write(s,.71,.58,5.8,.48,'PaperLens',19,WHITE,true);
    write(s,9,.64,3.55,.34,stamp,13,'D7DBE2',false,'r');
    rule(s,1.32,'474B53');
    write(s,.67,2.06,11.96,1.18,demo?'论文复核示例':limited?'材料范围与补核清单':'论文复核报告',46,WHITE,true);
    write(s,.75,3.50,11.77,1.25,trimWidth(subtitle,72),21,'DCE0E7');
    rule(s,6.15,'474B53');
    write(s,.72,6.42,11.9,.52,demo?'合成样本    /    数值复算与图片比对':(online?'公开论文':'导入材料')+'    /    '+groupCount+' 组    /    '+(result.aiEnabled?'规则检查及 AI 建议':'规则检查'),13,'CBD1DC');
  }
  {
    const headline=background.length&&background.length===findings.length?'仅检出常见段落重合，需核对上下文':limited?'当前材料不足，需要补充原件':result.priority?result.priority+' 条线索建议优先复核':findings.length?'发现 '+(findings.length-background.length)+' 条待核线索':'规则检查未检出达到阈值的线索';
    const modelCount=items.filter(p=>record(p.aiReview)).length;
    const info='规则线索与模型建议分开统计。'+(modelCount?'模型已反馈 '+modelCount+' / '+groupCount+' 组，建议见后页。':'本次没有模型文字反馈。');
    const s=page(slides,'检查概览',headline,info,[result.summary,result.warning,result.model,result.aiError].filter(Boolean).join('\n'));
    const pdf=items.some(p=>p.audit?.format==='PDF'||p.aiFullText?.format==='PDF');
    const numeric=items.reduce((n,p)=>n+(Number(p.audit?.numeric??p.coverage?.numericChecks)||0),0);
    const pairs=(result.pairs||0)+items.reduce((n,p)=>n+(Number(p.coverage?.pdfImagePairs)||0),0);
    const stats=online||pdf&&!tableFiles&&!result.values?
      [[groupCount,online?'收录论文':'材料组'],[readable,'可读正文'],
        tableFiles?[tableFiles,'独立表格']:numeric?[numeric,'比例或区间复算（组）']:[pairs,'程序比对图对'],[result.hits||0,'复核线索']]:
      [[groupCount,'材料组'],[result.values||0,'独立表格数值'],[pairs,'程序比对图对'],[result.hits||0,'复核线索']];
    stats[3]=[findings.length-background.length,background.length?'规则线索（不含常见重合）':'规则线索'];
    for(let i=0;i<stats.length;i++){
      write(s,.70+i*3.04,2.28,2.9,.89,Number(stats[i][0]).toLocaleString('zh-CN'),37,i===3?BLUE:INK,true);
      write(s,.73+i*3.04,3.21,2.88,.46,stats[i][1],15,MUTED);
    }
    rule(s,3.98);
    write(s,.70,4.18,11.89,1.05,overviewText(result.summary||'核对范围见后页。',75,true),18,INK);
    const limit=demo?'两份纹理来自同一份合成素材。数值例外需结合原始公式和小数位解释。':result.warning||'本次只检查已提交且能够读取的材料，不含其他论文、补充材料或未公开数据。';
    const tableNote=pdf?'PDF 内的表格不计作独立表格。请对照原页确认列名和数值。':'';
    if(tableNote)s.notes+='\n'+tableNote;
    write(s,.70,5.49,11.89,.92,overviewText(tableNote+limit,100),14,MUTED);
  }
  for(let offset=0;offset<items.length;offset+=6){
    const group=items.slice(offset,offset+6);
    const s=page(slides,'逐篇范围',groupCount===1?'这次检查覆盖了哪些材料？':'已核对的材料与后续工作'+(items.length>6?'  ·  '+(offset+1)+'–'+(offset+group.length):''),
      '逐篇题名、来源和提取范围见本页备注。',group.map(paperNotes).join('\n\n'));
    const rows=[['编号','论文或材料','读取范围','线索','下一步']];
    for(const p of group){
      rows.push([p.paper,trimWidth(p.title,26),captionFor(p),findings.filter(f=>!f.background&&(f.paper===p.paper||f.relatedPaper===p.paper)).length,actionFor(p,findings)]);
    }
    table(s,.68,2.32,[1.13,5.56,2.14,1.07,2.06],rows,group.length<=3?.75:.565,group.length<=3?14:12);
    if(group.length<=3){
      const p=group[0], c=p.coverage||{};
      const detail=groupCount===1?[p.journal,p.date||p.year,c.textChars?Number(c.textChars).toLocaleString('zh-CN')+' 个正文字符':'',c.dois?c.dois+' 个引文 DOI':'',c.tables?c.tables+' 份表格':'',c.images?c.images+' 张图':'',c.pairs?c.pairs+' 个图像对':''].filter(Boolean).join('    /    '):'表中每行表示一篇论文或一组独立材料。';
      write(s,.72,5.57,11.73,.76,trimWidth(detail||p.note,68),15,MUTED);
    }
    const skipped=group.filter(p=>p.aiSkipped);
    if(skipped.length)write(s,.72,6.36,11.73,.38,trimWidth(skipped.map(p=>p.paper).join('、')+' 文字复核未完成。'+(skipped.length===1?skipped[0].aiSkipped:'原因见本页备注。'),61),12,MUTED);
  }
  const selected=[];
  const ordered=findings.filter(f=>!f.background);
  for(const priority of [true,false]){
    const part=ordered.filter(f=>!!f.priority===priority);
    for(const f of part)if(selected.length<12&&!selected.some(x=>x.paper===f.paper&&x.kind===f.kind))selected.push(f);
    for(const f of part)if(selected.length<12&&!selected.includes(f))selected.push(f);
  }
  for(const f of selected){
    const paper=items.find(p=>p.paper===f.paper)||items[0];
    const full=[f.id+' · '+f.title,f.location,f.detail,...(f.evidence||[]).map(e=>e.label+'    '+e.value),f.review,'',paperNotes(paper)].join('\n');
    const s=page(slides,'证据复核     /     '+f.paper+'    '+f.id,f.title,trimWidth(paper.paper+'    '+source(paper),76),full);
    const sample=f.sample;
    const original=(f.originals||[]).map(x=>({src:x.dataUrl,label:x.label}));
    const crop=(f.images||[]).map((url,i)=>({src:url,label:'比对区域 '+(i+1)}));
    const images=original.length>=2?original:crop;
    if(sample){
      write(s,.69,2.19,11.91,.67,trimWidth(f.detail,76),17,INK);
      table(s,.68,3.14,[2.38,2.48,2.56,2.22,2.32],[
        ['对照单元格','对照值','按共同关系推算','记录值 '+sample.to,'记录值与推算值之差'],
        [sample.from,sample.value,sample.expected,sample.actual,sample.difference]],.79,19,1);
      write(s,.70,4.99,11.85,.48,trimWidth(f.location,64),13,MUTED);
      write(s,.70,5.62,11.86,.88,trimWidth(f.review||'先核对原表、公式与数值精度，再判断差异的来源。',72),15,INK);
    }else if(images.length>=2){
      for(let i=0;i<2;i++){
        const x=.70+i*6.13;
        const ok=s.image(images[i].src,x,2.22,5.80,2.94);
        if(!ok)write(s,x,2.22,5.78,2.94,'请回到原文件查看',16,MUTED,false,'ctr');
        write(s,x,5.20,5.8,.44,trimWidth(images[i].label,26),13,MUTED,false,'ctr');
      }
      write(s,.7,5.77,11.88,.8,trimWidth(f.review||f.detail,76),15,INK);
    }else{
      textRow(s,'01','定位',f.location,2.13,1.27);rule(s,3.53);
      textRow(s,'02','观察',f.detail,3.64,1.24);rule(s,5.02);
      textRow(s,'03','核对方法',f.review||'请核对原文与原始记录。',5.18,1.32);
    }
  }
  if(background.length){
    const positions=background.map(f=>[f.paper,f.relatedPaper,f.id,f.location].filter(Boolean).join(' · '));
    const s=page(slides,'文字重合','常见段落重合 '+background.length+' 处，需先核对语境',
      '这类重合单独汇总，未计入逐篇待核线索。各处定位见详细报告。',positions.join('\n'));
    textRow(s,'01','定位示例',positions[0],2.17,1.26);rule(s,3.55);
    textRow(s,'02','核对上下文','先判断相同内容是否属于标准方法、规范表述或已标明来源的引文。',3.65,1.26);rule(s,5.03);
    textRow(s,'03','判断范围','不能仅凭段落重合认定数据有误。若重合涉及具体结果，请对照两处原文和引文来源。',5.13,1.26);
  }
  const sources=Array.isArray(result.knowledge?.sources)?result.knowledge.sources.filter(x=>typeof x?.title==='string'&&typeof x?.url==='string').slice(0,3):[];
  if(sources.length){
    const notes=sources.map(x=>'['+x.id+'] '+x.title+'\n'+x.url).join('\n\n');
    const s=page(slides,'联网方法资料','这些方法适用于本研究吗？','检索摘要只用于核对方法。请从演讲者备注打开来源，确认适用范围。',notes);
    sources.forEach((x,i)=>{
      textRow(s,x.id,trimWidth(String(x.host),19),trimWidth(x.title,76),2.17+i*1.48,1.26);
      if(i<sources.length-1)rule(s,3.55+i*1.48);
    });
  }
  // Bound the whole appendix, including reports generated from batched material.
  const appendLimit=176,limit=slides.length+appendLimit;
  for(const item of items){
    detailSheet(slides,item);
    if(slides.length>limit){
      slides.length=limit;
      const notice=page(slides,'导出范围','部分复核明细未列出','请查阅完整报告或按篇导出。');
      write(notice,.7,2.5,11.9,1.3,'附录超过 '+appendLimit+' 页。当前材料的后续内容和其余材料的明细未列出。',18);
      break;
    }
  }
  {
    const omitted=selected.length+background.length<result.hits;
    const s=page(slides,'后续工作','回到原件，逐条确认',result.model||'PaperLens    /    规则复核',
      [next,result.warning,result.aiSummary,result.aiError,omitted?'演示稿选取 '+selected.length+' 条。其余请查阅详细报告。':''].filter(Boolean).join('\n'));
    const steps=[
      ['核对版本',online?'打开 DOI 和出版方记录，查看勘误、撤稿通知及补充材料。':'保留原始文件和版本。按报告的位置复算，并复核导入时的列顺序和数字格式。'],
      ['排除其他解释',findings.some(f=>f.kind==='图片对齐')?'查看原图、图注和共同对照。核对两幅图是否原本就应来自同一张底图。':findings.some(f=>f.kind==='文字重合')?'区分通用方法、正确标注的引用和实质性重合。保留上下文，再对照引文。':'核对单位、分母、四舍五入和分析方法，标出仍缺少的数据。'],
      ['记录结论',limited?next:omitted?'本演示稿展示 '+selected.length+' 条线索，其他线索请查看详细报告。逐项标明已解释、待补材料或需要复算。':'将每条线索标为已解释、待补材料或需要复算。保留证据与反证，避免推断动机。']
    ];
    for(let i=0;i<3;i++){textRow(s,'0'+(i+1),steps[i][0],steps[i][1],2.17+i*1.48,1.26);if(i<2)rule(s,3.55+i*1.48);}
  }
  // Package XML parts
  const entries = [];
  const mediaEntries = [];
  let mediaCount = 0;
  const slideOverrides = [];
  entries.push({name:'ppt/notesMasters/notesMaster1.xml',data:notesMaster()});
  entries.push({name:'ppt/notesMasters/_rels/notesMaster1.xml.rels',data:relList([['theme','../theme/theme2.xml']])});
  slideOverrides.push('<Override PartName="/ppt/notesMasters/notesMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesMaster+xml"/>');
  slides.forEach((s, i) => {
    const n=i+1;
    s.rels.push({id:'rId'+(s.rels.length+1),type:'notesSlide',target:'../notesSlides/notesSlide'+n+'.xml'});
    entries.push({name:'ppt/notesSlides/notesSlide'+n+'.xml',data:notesXml(s.notes)});
    entries.push({name:'ppt/notesSlides/_rels/notesSlide'+n+'.xml.rels',data:relList([['notesMaster','../notesMasters/notesMaster1.xml'],['slide','../slides/slide'+n+'.xml']])});
    slideOverrides.push('<Override PartName="/ppt/notesSlides/notesSlide'+n+'.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesSlide+xml"/>');
    entries.push({ name: `ppt/slides/slide${i + 1}.xml`, data: s.toXml() });
    entries.push({ name: `ppt/slides/_rels/slide${i + 1}.xml.rels`, data: s.relsXml() });
    slideOverrides.push(`<Override PartName="/ppt/slides/slide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`);
    s.images.forEach((img, j) => {
      // Unique media names per slide.
      const ext = img.file.split('.').pop();
      const unique = `image${i + 1}_${j + 1}.${ext}`;
      s.rels.forEach((r) => { if (r.target === '../media/' + img.file) r.target = '../media/' + unique; });
      mediaEntries.push({ name: 'ppt/media/' + unique, data: img.buf });
      mediaCount++;
    });
  });
  // Rebuild slide rels after media renames.
  slides.forEach((s, i) => {
    entries[entries.findIndex((e) => e.name === `ppt/slides/_rels/slide${i + 1}.xml.rels`)].data = s.relsXml();
  });

  entries.push({
    name: '[Content_Types].xml',
    data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/><Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/><Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/><Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/><Override PartName="/ppt/theme/theme2.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>${slideOverrides.join('')}</Types>`,
  });
  entries.push({
    name: '_rels/.rels',
    data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>`,
  });
  entries.push({
    name: 'docProps/core.xml',
    data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${xml(cut(result.title || 'PaperLens 复核报告', 120))}</dc:title><dc:creator>PaperLens</dc:creator><cp:lastModifiedBy>PaperLens</cp:lastModifiedBy><dcterms:created xsi:type="dcterms:W3CDTF">${new Date().toISOString().slice(0, 19) + 'Z'}</dcterms:created></cp:coreProperties>`,
  });
  entries.push({
    name: 'docProps/app.xml',
    data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"><Application>PaperLens</Application><Slides>${slides.length}</Slides><PresentationFormat>On-screen Show (16:9)</PresentationFormat></Properties>`,
  });

  // Presentation
  const presRels = ['<Relationship Id="rId1" Type="'+RNS+'notesMaster" Target="notesMasters/notesMaster1.xml"/>'];
  slides.forEach((_, i) => presRels.push(`<Relationship Id="rId${i + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${i + 1}.xml"/>`));
  presRels.push(`<Relationship Id="rId${slides.length + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>`);
  presRels.push(`<Relationship Id="rId${slides.length + 3}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="theme/theme1.xml"/>`);
  entries.push({
    name: 'ppt/presentation.xml',
    data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" saveSubsetFonts="1"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId${slides.length + 2}"/></p:sldMasterIdLst><p:notesMasterIdLst><p:notesMasterId r:id="rId1"/></p:notesMasterIdLst><p:sldIdLst>${slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 2}"/>`).join('')}</p:sldIdLst><p:sldSz cx="${SLIDE_W}" cy="${SLIDE_H}"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`,
  });
  entries.push({
    name: 'ppt/_rels/presentation.xml.rels',
    data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${presRels.join('')}</Relationships>`,
  });

  const emptyTree = '<p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr></p:spTree></p:cSld>';
  const defRPr = '<a:defRPr sz="1800" kern="1200"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/><a:ea typeface="+mn-ea"/><a:cs typeface="+mn-cs"/></a:defRPr>';
  entries.push({
    name: 'ppt/slideMasters/slideMaster1.xml',
    data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sldMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">${emptyTree}<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle><a:lvl1pPr algn="l" defTabSz="914400" rtl="0" eaLnBrk="1" latinLnBrk="0" hangingPunct="1"><a:defRPr sz="3200" kern="1200"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mj-lt"/><a:ea typeface="+mj-ea"/><a:cs typeface="+mj-cs"/></a:defRPr></a:lvl1pPr></p:titleStyle><p:bodyStyle><a:lvl1pPr algn="l" defTabSz="914400" rtl="0" eaLnBrk="1" latinLnBrk="0" hangingPunct="1">${defRPr}</a:lvl1pPr></p:bodyStyle><p:otherStyle><a:lvl1pPr algn="l" defTabSz="914400" rtl="0" eaLnBrk="1" latinLnBrk="0" hangingPunct="1">${defRPr}</a:lvl1pPr></p:otherStyle></p:txStyles></p:sldMaster>`,
  });
  entries.push({
    name: 'ppt/slideMasters/_rels/slideMaster1.xml.rels',
    data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/></Relationships>`,
  });
  entries.push({
    name: 'ppt/slideLayouts/slideLayout1.xml',
    data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sldLayout xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" type="blank" preserve="1">${emptyTree.replace('<p:cSld>', '<p:cSld name="Blank">')}<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`,
  });
  entries.push({
    name: 'ppt/slideLayouts/_rels/slideLayout1.xml.rels',
    data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/></Relationships>`,
  });
  const clr = (name, val) => `<a:${name}><a:srgbClr val="${val}"/></a:${name}>`;
  entries.push({
    name: 'ppt/theme/theme1.xml',
    data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="PaperLens"><a:themeElements><a:clrScheme name="PaperLens">${clr('dk1', '101011')}${clr('lt1', 'F5F5F6')}${clr('dk2', '1C1C1E')}${clr('lt2', 'C6C6CB')}${clr('accent1', 'F8F8F9')}${clr('accent2', 'F5C26B')}${clr('accent3', '9AD7B0')}${clr('accent4', 'FF8F8F')}${clr('accent5', '9FB8E8')}${clr('accent6', 'C6A0F6')}${clr('hlink', '6EA8FE')}${clr('folHlink', 'B197FC')}</a:clrScheme><a:fontScheme name="PaperLens"><a:majorFont><a:latin typeface="Microsoft YaHei"/><a:ea typeface="Microsoft YaHei"/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Microsoft YaHei"/><a:ea typeface="Microsoft YaHei"/><a:cs typeface=""/></a:minorFont></a:fontScheme><a:fmtScheme name="PaperLens"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:gradFill rotWithShape="1"><a:gsLst><a:gs pos="0"><a:schemeClr val="phClr"><a:lumMod val="110000"/><a:satMod val="105000"/><a:tint val="67000"/></a:schemeClr></a:gs><a:gs pos="100000"><a:schemeClr val="phClr"><a:lumMod val="95000"/><a:satMod val="105000"/></a:schemeClr></a:gs></a:gsLst><a:lin ang="5400000" scaled="0"/></a:gradFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst><a:lnStyleLst><a:ln w="9525" cap="flat" cmpd="sng" algn="ctr"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:prstDash val="solid"/></a:ln><a:ln w="25400" cap="flat" cmpd="sng" algn="ctr"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:prstDash val="solid"/></a:ln><a:ln w="38100" cap="flat" cmpd="sng" algn="ctr"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:prstDash val="solid"/></a:ln></a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:gradFill rotWithShape="1"><a:gsLst><a:gs pos="0"><a:schemeClr val="phClr"><a:lumMod val="110000"/><a:satMod val="105000"/><a:tint val="67000"/></a:schemeClr></a:gs><a:gs pos="100000"><a:schemeClr val="phClr"><a:lumMod val="95000"/><a:satMod val="105000"/></a:schemeClr></a:gs></a:gsLst><a:lin ang="5400000" scaled="0"/></a:gradFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`,
  });

  // Desktop PowerPoint expects a separate theme part for the notes master.
  entries.push({name:'ppt/theme/theme2.xml',data:entries.find(e=>e.name==='ppt/theme/theme1.xml').data});
  entries.push(...mediaEntries);
  return { buffer: makeZip(entries), slides: slides.length, media: mediaCount };
}

module.exports = { buildPptx, makeZip };
