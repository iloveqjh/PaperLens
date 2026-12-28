'use strict';
const crypto = require('crypto');
const { Dec } = require('./decimal');
const { inspectTables, colLetter, colIndex } = require('./tables');
const { parseWorkbook, parseDelimited } = require('./xlsx');
const { checks: imageChecks, preview: imagePreview, makeDemoTexture, sha256 } = require('./images');
const { extractPdfPages } = require('./pdf');
const { FULL_TEXT_BYTES, LIMIT: AI_LIMIT, redactStudyText } = require('./model');
const integrity = require('./integrity');
const {reviewNumbers}=require('./number-review');
const rating = require('./rating');

const TABLE = new Set(['.xlsx', '.xlsm', '.csv', '.tsv']);
const PIC = new Set(['.jpeg', '.jpg', '.png', '.webp']);
const TEXT = new Set(['.txt', '.md', '.markdown']);

function extOf(name) {
  const m = /\.[^.]+$/.exec(name || '');
  return m ? m[0].toLowerCase() : '';
}
function baseName(p) {
  return String(p || '').split(/[\\/]/).pop();
}
function dirName(p) {
  const s = String(p || '').replace(/\\/g, '/');
  const i = s.lastIndexOf('/');
  return i >= 0 ? s.slice(0, i) : '';
}
function nowIso() { return new Date().toISOString(); }

function relativeCell(ref, i) {
  const m = /^([A-Z]+)(\d+)/.exec(ref.area);
  let row = parseInt(m[2], 10), col = colIndex(m[1]);
  if (ref.axis === '列') row += i; else col += i;
  return colLetter(col) + row;
}

function discrepancy(hit) {
  const data = hit.detail;
  const i = data.exceptions[0] - 1;
  let a = relativeCell(hit.refs[0], i), b = relativeCell(hit.refs[1], i);
  const first = hit.refs[0], second = hit.refs[1];
  if (first.file !== second.file) {
    a = first.file + ' / ' + first.sheet + '!' + a;
    b = second.file + ' / ' + second.sheet + '!' + b;
  } else if (first.sheet !== second.sheet) {
    a = first.sheet + '!' + a; b = second.sheet + '!' + b;
  }
  const av = Dec.parse(data.A[i]), bv = Dec.parse(data.B[i]), offset = Dec.parse(data.delta);
  const prediction = av.add(offset);
  const diff = bv.sub(prediction);
  const title = `${b} ` + (diff.sign > 0 ? '多了 ' : '少了 ') + diff.abs().toString();
  const sign = offset.sign < 0 ? '−' : '+';
  const rule = /^A\d+$/.test(a) && /^B\d+$/.test(b) ? 'B = A' : '后者 = 前者';
  let detail = `${data.matched}/${data.n} 对满足 ${rule} ${sign} ${offset.abs().toFixedString()}。` +
    `按此关系，${a} 为 ${av.toString()}，${b} 应为 ${prediction.toString()}，实际为 ${bv.toString()}。`;
  if (data.exceptions.length > 1) detail += `共 ${data.exceptions.length} 个例外，以上显示首个。`;
  const sample = {
    from: a, to: b, value: av.toString(), expected: prediction.toString(),
    actual: bv.toString(), difference: (diff.sign > 0 ? '+' : '') + diff.toString(),
  };
  return [title, detail, sample];
}

function refLoc(ref) {
  let name = ref.member || ref.file;
  if ((ref.caption || '').startsWith('原 PDF 第 ')) name = ref.caption.split('。')[0] + ' · ' + name;
  if (ref.xywh) return name + ' · ' + ref.mode + ' [' + ref.xywh.join(', ') + ']';
  return name + ' · ' + ref.sheet + '!' + ref.area;
}

function finding(h, media, index) {
  let title = h.kind, detail = h.fact;
  const images = [], originals = [], extra = {}, evidence = [];
  const data = h.detail || {};
  const bag = media[h.paper] || {};
  const location = h.refs.map(refLoc).join(' ↔ ');
  evidence.push({ label: '定位', value: location });
  if (title === '局部恒差' && data.exceptions && data.exceptions.length) {
    const [t, d, sample] = discrepancy(h);
    title = t; detail = d; extra.sample = sample;
    evidence.push({ label: '连续数值对', value: `${data.n} 对` });
    evidence.push({ label: '满足共同关系', value: `${data.matched}/${data.n} 对` });
    evidence.push({ label: '共同关系', value: `B − A = ${data.delta}` });
    evidence.push({ label: '例外序号', value: data.exceptions.join(', ') });
    evidence.push({ label: '示例复算', value: `${sample.from} = ${sample.value} → ${sample.to} 预期 ${sample.expected}，实际 ${sample.actual}，差值 ${sample.difference}` });
  } else if (detail.includes('A') && detail.includes('B') && h.refs.length === 2) {
    detail += '。式中 A、B 分别指左、右两个范围。';
  }
  if (title === '图片对齐') {
    if (data.byte_exact) title='两个图像文件字节相同';
    else if (data.exact) title = '两处图像的像素完全相同';
    if (index < 100) {
      const seen = new Set();
      for (const ref of h.refs) {
        const meta = bag[ref.file];
        if (!meta) continue;
        try {
          const uri = imagePreview(meta, ref.xywh);
          if (uri) images.push(uri);
          if (!seen.has(ref.file)) {
            seen.add(ref.file);
            const whole = imagePreview(meta, [0, 0, meta.width, meta.height]);
            if (whole) originals.push({ label: ref.file + ' 原图', dataUrl: whole });
          }
        } catch (_) { /* preview is best effort */ }
      }
    }
    evidence.push({ label: '图像尺寸', value: h.refs.map((r) => `${r.file} ${r.xywh[2]}×${r.xywh[3]}`).join('；') });
    evidence.push({ label: '比对判定', value: data.byte_exact ? '文件字节相同，未经像素解码' : data.exact ? '解码后 RGB 逐像素一致' : detail });
    if (data.mean_abs_diff !== undefined) evidence.push({ label: '平均通道差', value: String(data.mean_abs_diff) });
    if (data.mirror) evidence.push({ label: '变换', value: data.mirror === 'horizontal' ? '水平镜像' : '垂直镜像' });
    if (data.byte_exact) evidence.push({ label: '文件指纹', value: '字节完全一致（未逐像素解码）' });
    for (const ref of h.refs) {
      if (ref.sha256) evidence.push({ label: 'SHA-256 · ' + ref.file, value: ref.sha256.slice(0, 24) + '…' });
    }
  } else if (['重复', '平移', '比例', '线性变换'].includes(title)) {
    evidence.push({ label: '连续数值对', value: `${data.n || 0} 对` });
    if (data.slope !== undefined) evidence.push({ label: '拟合关系', value: `B = (${data.slope}) × A + (${data.intercept})` });
    if (data.A && data.B) evidence.push({ label: '前 4 对数值', value: data.A.slice(0, 4).map((v, i) => `${v}→${data.B[i]}`).join('；') });
  } else if (title === '局部恒比') {
    evidence.push({ label: '共同比值', value: String(data.ratio) });
    evidence.push({ label: '满足对数', value: `${data.matched}/${data.denominator}` });
    if (data.exceptions && data.exceptions.length) evidence.push({ label: '例外序号', value: data.exceptions.join(', ') });
  } else if (title === '商值集中') {
    evidence.push({ label: '常见商（五位小数）', value: String(data.ratio_rounded) });
    evidence.push({ label: '出现次数', value: `${data.matched}/${data.denominator}` });
    if (data.exceptions && data.exceptions.length) evidence.push({ label: '未命中序号', value: data.exceptions.slice(0, 20).join(', ') });
  } else if (title === '同尾配对') {
    evidence.push({ label: '网格位数', value: `${data.places} 位小数` });
    evidence.push({ label: '小数部分相同', value: `${data.matched}/${data.denominator} 对，其中整数不同 ${data.different_integer} 对` });
  } else if (title === '同值异序') {
    evidence.push({ label: '数值个数', value: String(data.n || 0) });
    evidence.push({ label: '原序相同', value: `${data.equal || 0} 对` });
  } else if (title === '公式引用') {
    evidence.push({ label: '沿用行数', value: String(data.n || 0) });
    evidence.push({ label: '首个公式', value: String(data.first || '') });
    evidence.push({ label: '末个公式', value: String(data.last || '') });
  } else if (data.n) {
    evidence.push({ label: '数值个数', value: String(data.n) });
  }
  let advice = h.check || '';
  if (h.review && h.review.explanation) {
    const v = h.review;
    advice += '\n模型建议　' + v.explanation + '\n待核对　' + v.missing + '\n' + v.question;
  }
  return {
    id: h.id, title, kind: h.kind, paper: h.paper,
    location, detail, review: advice, priority: h.rank >= 3,
    images, originals, evidence, ...extra,
  };
}

function integrityEvidence(h) {
  const ev = [{ label: '定位', value: h.location || '' }];
  const detail = String(h.detail || '');
  if (h.kind === '统计报告') {
    const parts = detail.split('。').filter(Boolean);
    ev.push({ label: '原文报告', value: (parts[0] || detail) + '。' });
    ev.push({ label: '复算过程', value: parts.slice(1).join('。').trim() || detail });
    ev.push({ label: '判定', value: '按一般未校正 t 检验，单双侧均未对上' });
  } else if (h.kind === '文字重合') {
    const m = /连续重合 (\d+) 个规范化字符/.exec(h.title || '');
    if (m) ev.push({ label: '连续相同字符', value: `${m[1]} 个（规范化后）` });
    const ph = /定位短语为“([^”]+)”/.exec(detail);
    if (ph) ev.push({ label: '定位短语', value: ph[1] });
    const segs = String(h.location || '').split(' ↔ ');
    if (segs[0]) ev.push({ label: '位置 A', value: segs[0] });
    if (segs[1]) ev.push({ label: '位置 B', value: segs[1] });
    const rest = detail.split('”。').slice(1).join('”。').trim();
    if (rest) ev.push({ label: '背景提示', value: rest });
  } else if (h.kind === '引文条目') {
    const m = /重复标识为 ([^。]+)。/.exec(detail);
    if (m) ev.push({ label: '重复 DOI', value: m[1] });
    ev.push({ label: '出现位置', value: h.location || '' });
  } else {
    ev.push({ label: '说明', value: detail });
  }
  return ev;
}

function finalizeView(view, media) {
  for (const f of view.findings || []) {
    if (!f.evidence || !f.evidence.length) {
      f.evidence = ['统计报告', '文字重合', '引文条目'].includes(f.kind)
        ? integrityEvidence(f) : [{ label: '定位', value: f.location || '' }, { label: '说明', value: f.detail || '' }];
    }
    f.rating = rating.rateFinding(f);
  }
  for (const item of view.items || []) {
    item.rating = rating.ratePaper(view, item.paper);
    const bag = (media && media[item.paper]) || {};
    const gallery = [];
    for (const meta of Object.values(bag)) {
      if (gallery.length >= 6) break;
      try {
        const uri = imagePreview(meta, [0, 0, meta.width, meta.height]);
        if (uri && uri.length < 1_200_000) gallery.push({ name: meta.name, dataUrl: uri });
      } catch (_) { /* gallery is best effort */ }
    }
    item.gallery = gallery;
    item.links = item.links || [];
    item.figures = item.figures || [];
  }
  view.rating = rating.rateOverall(view);
  view.evidenceCount = (view.findings || []).reduce((n, f) => n + (f.evidence ? f.evidence.length : 0), 0);
  view.generatedAt = nowIso();
  return view;
}

// These are short extracts for an explicitly authorised AI request. The worker
// cannot send closures/non-enumerable properties, so the HTTP layer detaches
// _reviewExcerpts before constructing the report or saving it to history.
function selectExcerpts(paper, focus = '') {
  const candidates = [], tables = new Map();
  const target = /(?:table|表)\s*(S?\d{1,3}[a-z]?)/i.exec(focus)?.[1]?.toLowerCase();
  const terms = (String(focus).toLowerCase().match(/[a-z]{3,24}|\d+\.\d+|[\u4e00-\u9fff]{2,8}/g)||[]).slice(0,12);
  const countRatio = /(?:\d+\s*(?:名|例|人|patients?|cases?|subjects?|participants?)?\s*[（(]\s*\d+(?:\.\d+)?\s*[%％]|\d+\s*\/\s*\d+\s*[（(])/i;
  const sample = /(?:\b[Nn]\s*[=:：]\s*\d+|\d+\s*(?:例|名|人|patients?|participants?|subjects?|cases?)|(?:enrolled|included|excluded|纳入|排除)\s*\d+)/i;
  const method = /(?:\bp\s*[<=≤≥>]\s*0?\.\d+|two[- ]sided|显著性|置信区间|adjusted for|propensity score|失访|双侧|缺失值|missing data)/i;
  const foot = /(?:^|[^\w])([a-z*†‡])\s*[pP]\s*(<=|<|≤)\s*(0?\.\d+)/g;
  const tag = /(?:^|[^\d.])([01]?\.\d{2,7})\s*([a-z*†‡])(?!\w)/g;
  function tidy(value) {
    return String(value??'').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\ufeff]/g,' ')
      .replace(/\s+/g,' ').trim().replace(/(?:https?:\/\/|www\.)\S+/gi,'[链接]')
      .replace(/\S{1,150}@[\w.-]+\.\w+/g,'[邮箱]').replace(/(?:\bBearer\s+|sk-)[\w.+/=:-]{6,}/gi,'[已隐藏]')
      .replace(/(?:[a-z]:[\\/]|\/(?:Users|home)\/)\S+/gi,'[路径]').replace(/\b\d{11,18}[Xx]?\b/g,'[编号]')
      .replace(/[A-Za-z0-9+/_=-]{48,}/g,'[已隐藏]');
  }
  function add(location,text,section,table='') {
    if (!text || candidates.length>=3500) return;
    const digits = text.match(/\d+(?:\.\d+)?/g)?.length || 0;
    const hasMethod = method.test(text);
    if (!digits && !(section==='方法' && hasMethod)) return;
    const fraction = countRatio.test(text), cohort = sample.test(text);
    if (!table && !hasMethod && !cohort && !fraction && !/[%％]|±|\d\.\d|[\d.]\s*[<>≤≥=]/.test(text)) return;
    let score = Math.min(digits,8) + (fraction?13:0) + (cohort?6:0) + (hasMethod?4:0);
    if (section==='结果') score+=6;
    if (section==='方法' && hasMethod) score+=7;
    if (section==='方法' && /(?:two[- ]sided|显著性|双侧|statistically significant)/i.test(text))score+=12;
    if (section==='引言'||section==='讨论') score-=9;
    if (table && target===table.toLowerCase()) score+=15;
    if (/统计|显著|[pP]\s*值/.test(focus) && hasMethod) score+=5;
    if (/人数|分母|比例|百分|样本/.test(focus) && (fraction||cohort)) score+=5;
    if (terms.some(t=>text.toLowerCase().includes(t))) score+=5;
    const hit={location,text,section,table,score};
    candidates.push(hit);
    if (table) {
      if (!tables.has(table)) tables.set(table,{header:hit,markers:[]});
      const info=tables.get(table);
      for(const m of text.matchAll(foot))info.markers.push({mark:m[1],op:m[2],limit:Number(m[3]),hit});
    }
  }

  // A PDF may split every word and every superscript onto separate lines.
  // Preserve extraction coordinates and paragraph boundaries, joining only
  // consecutive lines on the same page. Never infer a printed page number.
  const doc=paper._doc, pages=doc?.pages||[];
  const pdf=/\.pdf$/i.test(doc?.file)||paper.pdf;
  const format=pdf?'PDF':/\.html?$/i.test(doc?.file)?'HTML':paper.pmc?'XML':'文本';
  let section='', table='', chars=0, bibliography=false;
  for (let pi=0;pi<pages.length && chars<500000;pi++) {
    const page=String(pages[pi]).slice(0,500000-chars);
    chars+=page.length;
    const lines=page.split(/\r\n?|\n/);
    let text='', first=0, last=0;
    function flush(){
      if (!text) return;
      const where=format+(pdf||pages.length>1?' 第'+(pi+1)+'页':'')+' 提取行 '+first+(last>first?'–'+last:'');
      add(where+(section&&!table?' · '+section:''),text,section,table);
      text='';
    }
    for(let i=0;i<lines.length;i++) {
      if (/^(?:\s*\d+\s*\/\s*\d+\s*$|.*?(?:doi\.org\/|^doi:|corresponding author|通讯作者|^\s*ISSN\s))/i.test(lines[i])) continue;
      let row=tidy(lines[i]);
      if (!row) continue;
      if (/^(?:references|bibliography|参考文献|致谢|acknowledg[e]?ments?)\s*[:：]?$/i.test(row)) {
        flush();bibliography=true;continue;
      }
      const heading=/^(?:\d+[.\s、]*)?(results?|findings|methods?|materials and methods|statistical analysis|discussion|introduction|background|abstract|conclusions?|结果|研究结果|统计学方法|材料与方法|方法|讨论|引言|摘要|结论)(?:$|[:：])/i.exec(row);
      const title=/^(?:table|表)\s*(S?\d{1,3}[a-z]?)(?:[.:：、\s]|$)/i.exec(row);
      // Accepted manuscripts often place all tables after the bibliography.
      if (bibliography && !title) continue;
      bibliography=false;
      if (heading || title) {
        flush();
        table=title?.[1]||'';
        const name=heading?.[1]||'';
        section=table?'表'+table:/results?|findings|结果/i.test(name)?'结果':/methods?|analysis|方法/i.test(name)?'方法':
          /intro|background|引言/i.test(name)?'引言':/discussion|讨论/i.test(name)?'讨论':/abstract|摘要/i.test(name)?'摘要':'结论';
      }
      while(row) {
        if (text && text.length+row.length>470) flush();
        let end=row.length;
        if (end>470) {
          end=row.lastIndexOf(' ',470);
          if(end<270)end=470;
        }
        if (!text) first=i+1;
        last=i+1;
        text+=(text?' ':'')+row.slice(0,end);
        row=row.slice(end).trimStart();
        if (row || (text.length>275 && /[。.!?]$/.test(text))) flush();
      }
      if(table && /^(?:[a-z*†‡]\s*)?p\s*[<≤]\s*0?\.\d+/i.test(lines[i].trim())){
        flush();table='';section='';
      }
    }
    flush();
  }

  // Supplement text extracts with a few identifiable rows, headers and notes.
  // Exclude file/sheet names, formula strings and person-identifier columns.
  let room=2000000, sheetCount=0;
  for (const file of paper._files||[]) {
    if (!TABLE.has(file.ext)||file.buffer.length>room||sheetCount>=25) continue;
    room-=file.buffer.length;
    let sheets;
    try {
      sheets=/^\.xls/.test(file.ext)?parseWorkbook(file.buffer):
        [{rows:parseDelimited(file.buffer.toString('utf8'),file.ext==='.tsv'?'\t':',')}];
    } catch (_) { continue; } // The primary table reader reports parsing errors.
    const id=paper._tableNotes?/-XML-T(\d+)\.tsv$/i.exec(file.name)?.[1]:null;
    const note=paper._tableNotes?.[Number(id)-1];
    for (const {rows} of sheets) {
      if (++sheetCount>25)break;
      const label=id?'XML 表序 '+id:'工作表序 '+sheetCount;
      const key=id?'xml'+id:'sheet'+sheetCount;
      const skip=new Set();
      if (!id) (rows[0]||[]).slice(0,14).forEach((v,i)=>{
        if (/姓名|学号|身份证|邮箱|住址|电话|病历号|编号|(?:^|\W)(?:name|address|phone|email|id)(?:\W|$)/i.test(v))skip.add(i);
      });
      const cells=row=>(row||[]).slice(0,14).map((v,i)=>skip.has(i)||String(v).startsWith('=')?'[已隐藏]':tidy(v).slice(0,65)).join(' | ');
      const header=note?tidy([note.label,note.header].join(' ')):!id?cells(rows[0]):'';
      if(header)tables.set(key,{header:{location:label+(id?' 表头':' 首行'),text:header.slice(0,300)},markers:[]});
      if(note?.foot)add(label+' 脚注',tidy(note.foot).slice(0,290),'表注',key);
      const limit=Math.min(rows.length,300);
      for(let start=0;start<limit;) {
        let end=start, text='';
        do {
          const row=cells(rows[end]).slice(0,430);
          if(end>start && text.length+row.length>430)break;
          text+=(text?' / ':'')+row;
          end++;
        } while(end<limit && end-start<8);
        add(label+' 表体行 '+(start+1)+'–'+end,text,'数据表',key);
        start=end;
      }
    }
  }

  // A marker and a footnote can be on different pages. Rank both together,
  // leaving interpretation of superscripts and column alignment to the reader.
  for (const hit of candidates) {
    if(!hit.table)continue;
    const context=tables.get(hit.table);
    for(const m of hit.text.matchAll(tag)) {
      const ref=context.markers.find(x=>x.mark===m[2] && (x.op==='<'?Number(m[1])>=x.limit:Number(m[1])>x.limit));
      if(ref) { hit.score+=38;hit.note=ref.hit;break; }
      if(Number(m[1])>=0.05 && Number(m[1])<0.1) hit.score+=6;
    }
  }
  const chosen=[], seen=new Set(), groups=new Map();
  let remaining=6000;
  function take(piece){
    if(!piece||seen.has(piece.text)||chosen.length>=15||piece.text.length>remaining)return;
    chosen.push({location:piece.location,text:piece.text});
    seen.add(piece.text);remaining-=piece.text.length;
  }
  while(remaining>80 && chosen.length<15) {
    let best, high=0;
    for(const c of candidates) {
      if (seen.has(c.text)||c.text.length>remaining) continue;
      const score=c.score-7*(groups.get(c.table||c.section)||0);
      if(score>high){best=c;high=score;}
    }
    if (!best) break;
    const key=best.table||best.section;
    groups.set(key,(groups.get(key)||0)+1);
    take(best);
    take(best.note);
    take(tables.get(best.table)?.header);
  }
  return chosen;
}

// A full-paper request and an excerpt request are mutually exclusive.
// Stop rather than making a truncated or abstract-only paper look complete.
function prepareFullPaper(item) {
  const doc=item._doc;
  const pages=(doc?.pages||[]).map((t,i)=>doc?.imageOnly?.includes(i+1)?'〔该页无文字层，必须查看图像记录，缺少转录时不得推断内容〕':t);
  const format=doc?.fullText?.format || extOf(doc?.file).slice(1).toUpperCase().replace(/^MARKDOWN$/,'MD');
  const pageCount=doc?.total_pages??pages.length;
  const fail=reason=>({text:'',format,pageCount,reason});
  if(!doc){
    if(item._files?.some(f=>TABLE.has(f.ext)||PIC.has(f.ext)))
      return fail('这组材料只有表格或图片，仅做规则检查。要用 AI 精读，请上传论文正文。');
    const detail=item.errors?.[0]?redactStudyText(item.errors[0]).slice(0,160):'';
    return fail(detail||(item.abstract?'仅取得题录和摘要，请上传可检索的完整 PDF。':'未取得正文，请提供带文字层的 PDF 或完整文字稿。'));
  }
  if(!pages.length||!pages.some(page=>page.trim()))return fail(doc.warnings?.[0]?redactStudyText(doc.warnings[0]).slice(0,160):'没有可读取的文字层。如为扫描件，请先识别文字。');
  if(pageCount!==pages.length)return fail('只读取了 '+pages.length+' 页，共 '+pageCount+' 页。请上传可检索的完整 PDF。');
  const empty=pages.findIndex(page=>!page.trim() || /^\s*(?:第\s*)?\d+(?:\s*\/\s*\d+|\s*页)?\s*$/.test(page));
  if(empty!==-1)return fail('第 '+(empty+1)+' 页没有正文文字，可能是空白页或仅含图像。请补充可读取的文字稿。');
  const limits=doc.fullText?.limits||doc.warnings||[];
  if(doc.fullText?.complete===false || limits.length)
    return fail(redactStudyText(limits[0]||'未能取得完整的可提取文字。').slice(0,160)+' 请上传可检索的完整 PDF 或文字稿。');
  if(!['PDF','HTML','XML','TXT','MD'].includes(format))return fail('当前格式不支持整篇文字复核。');
  if(pages.length===1 && /(?:^|\n)[ \t]*(?:abstract|摘要)[ \t]*(?:[:：]|\n)/i.test(pages[0]) &&
      !/(?:^|\n)\s*(?:\d+[.、\s]*)?(?:introduction|background|materials and methods|discussion|references|引言|绪论|材料与方法|讨论|参考文献)(?:[\s:：]|$)/i.test(pages[0]) &&
      !doc.fullText?.complete)
    return fail('只识别到摘要，无法确认已包含正文。请上传完整版本。');
  const numbered=[];
  let bytes=0;
  for (let i=0;i<pages.length;i++){
    const header=format==='PDF'?'[PDF 第 '+(i+1)+' 页]':'['+format+' 提取行]';
    const block=header+'\n'+redactStudyText(pages[i]).split(/\r\n?|\n/).map((row,j)=>(j+1)+'| '+row).join('\n');
    bytes+=Buffer.byteLength(block)+(i?1:0);
    if(bytes>FULL_TEXT_BYTES)return fail('含页码和行号的文字超过 '+FULL_TEXT_BYTES+' 字节，未截断提交。可使用「仅规则」检查。');
    numbered.push(block);
  }
  const full={text:numbered.join('\n'),format,pageCount,reason:''};
  if(doc.imageOnly?.length)full.imageOnly=doc.imageOnly;
  if(format==='PDF'&&(doc.visionPages?.length||doc.visionPages?.inventory?.length))full.visionPages=doc.visionPages;
  return full;
}

function display(state, cfg, media) {
  const hits = state.hits, items = state.items;
  const num = items.reduce((n, p) => n + p.numbers.values, 0);
  const pairs = items.reduce((n, p) => n + p.pictures.pairs, 0);
  const priority = hits.filter((h) => h.rank >= 3).length;
  const records = [];
  const warnings = [...(state.gaps || [])];
  for (const p of items) {
    const nums = p.numbers, pics = p.pictures;
    const info = [p.journal, p.year, p.version, p.license, p.status,
      `${nums.values.toLocaleString('en-US')} 个数值 · ${pics.images} 张图 · ${pics.pairs.toLocaleString('en-US')} 对比对`];
    if (p.errors && p.errors.length && !p.pdf) info.push(p.errors.slice(0, 2).join('。').slice(0, 280));
    if (p.skipped && p.skipped.length) info.push(`另有 ${p.skipped.length} 个文件未解析`);
    const limits = nums.limits.concat(pics.limits);
    if (limits.length && !p.pdf && cfg.source !== 'demo') info.push(limits.slice(0,2).join(" · "));
    records.push({
      paper: p.paper, title: p.title, doi: p.doi || '', journal: p.journal || '',
      abstract: p.abstract || '', links: p._links || [], figures: p._figures || [],
      aiReason: p.aiReason || '', aiRecommended: !!p.aiRecommended, relation: p.relation || '',
      pmid: p.pmid || '', pmc: p.pmc || '', source: p.source || '',
      sourceId: p.source === 'MED' ? (p.pmid || p.id || '') : (p.id || ''),
      year:p.year || '', date:p.date || '', authors:p.authors || '', openalex:p.openalex || '',
      coverage:{values:nums.values, runs:nums.runs,images:pics.images,pairs:pics.pairs,tables:nums.table_files,
        textChars:0, dois:0, tests:0, formulae:nums.formulas,hasAbstract:!!p.abstract},
      limits:[...(p.errors||[]),...limits].slice(0,8), notices:p.status || '', origin:p.version || '',
      match:p.match || '', citedBy:p.citedBy, oa:!!p.oa,
      note: info.filter((e) => e !== undefined && e !== null && e !== '').join(' · '),
    });
  }
  let title, summary;
  if (cfg.source === 'demo') {
    title = '模拟样本 · 12 行数据与两张图';
    summary = '11 行符合 A − 2 = B。第 9 行相差 0.01，两张纹理图像素相同。';
  } else if (!items.length) {
    title = '没有找到匹配的论文';
    summary = '可缩短关键词、换用英文题名或直接导入本地表格与图片。';
  } else {
    const section = cfg.journal && cfg.journal !== 'all' && cfg.source === 'search' ? cfg.journal : '批量复核';
    title = items.length === 1 ? items[0].title : `${section} · ${items.length} 组材料`;
    summary = hits.length
      ? `共 ${hits.length} 条可查关系，其中 ${priority} 条建议先看。请结合定义、公式与图注判断。`
      : '本次可读取的材料中未检出候选关系。请核对检查范围和缺失的材料。';
    const uncovered = items.filter((p) => !(p._doc ||
      p.numbers.runs || p.numbers.formulas || p.pictures.pairs)).length;
    if (uncovered) warnings.push(`${uncovered} 组没有连续 6 个数值、公式或可比图对。请查看覆盖说明，或补充原始材料。`);
    if (uncovered === items.length) summary = '可用材料不足，尚不能判断。';
  }
  if (state.not_found && state.not_found.length) warnings.push(`未匹配 ${state.not_found.length} 个标识（${state.not_found.slice(0,5).join("、")}）。`);
  if (items.some((p) => p.manuscript)) warnings.push('内含开放作者稿，需与期刊终版核对。');
  if (hits.length > 250) warnings.push('线索按优先顺序仅保留前 250 条，分批分析可查看其余。');
  let order = hits;
  if (cfg.source === 'demo') {
    order = hits.slice().sort((a, b) => Number(a.kind !== '局部恒差') - Number(b.kind !== '局部恒差'));
  }
  const view={
    title, papers: items.length, values: num, pairs, hits: hits.length, priority,
    summary, model: state.review.mode, warning: warnings.filter(Boolean).join(' '),
    items: records, findings: order.slice(0, 250).map((v, j) => finding(v, media, j)),
    source: cfg.source,
  };
  if (cfg.allowExcerpts===true && cfg.source!=='demo' && items.length<=AI_LIMIT) {
    if(cfg.fullText===true){
      // Key by the resolved paper, never the original request index. Searches
      // can deduplicate references and uploads can regroup supporting files.
      if(items.length===1)view._fullPaper=prepareFullPaper(items[0]);
      else if(items.length>1)view._fullPapers=Object.fromEntries(items.map(p=>[p.paper,prepareFullPaper(p)]));
      if(require('node:worker_threads').isMainThread)require('./vision-pages').hidePages(view);
    }else view._reviewExcerpts=Object.fromEntries(items.map(p=>[p.paper,selectExcerpts(p,cfg.reviewFocus)]));
  }
  return view;
}

function emptyStats() {
  return { values: 0, runs: 0, axis_like: 0, formulas: 0, limits: [], table_files: 0, sheets: 0, candidates: {} };
}
function emptyPics() {
  return { images: 0, patches: 0, pairs: 0, limits: [], sizes: {}, candidates: 0 };
}

function scanItems(state, progress) {
  const hits = [];
  const media = {};
  const docs = [];
  state.items.forEach((entry, idx) => {
    const key = 'P' + String(idx + 1).padStart(3, '0');
    entry.paper = key;
    const bag = {};
    media[key] = bag;
    const add = (hit) => {
      for (const ref of hit.refs) {
        const f = entry.files[ref.file];
        if (f) {
          ref.sha256 = f.sha256;
          if (f.member) ref.member = f.member;
          if (f.caption) ref.caption = f.caption;
        }
      }
      hit.paper = key;
      hit.id = 'E' + String(hits.length + 1).padStart(5, '0');
      hits.push(hit);
    };
    const tableFiles = (entry._files || []).filter((f) => TABLE.has(extOf(f.name)));
    const picFiles = (entry._files || []).filter((f) => PIC.has(extOf(f.name)));
    entry.numbers = tableFiles.length ? inspectTables(tableFiles, add) : emptyStats();
    if (picFiles.length) {
      const { info, media: picMedia } = imageChecks(picFiles, add);
      entry.pictures = info;
      Object.assign(bag, picMedia);
    } else {
      entry.pictures = emptyPics();
    }
    if (entry._doc) docs.push({ paper: key, ...entry._doc });
    if (progress) progress(idx + 1, state.items.length);
  });
  hits.sort((a, b) => (b.rank - a.rank) ||
    ((b.detail && b.detail.inliers) || 0) - ((a.detail && a.detail.inliers) || 0) ||
    ((b.detail && b.detail.n) || 0) - ((a.detail && a.detail.n) || 0));
  state.hits = hits;
  state.version = '2.2.0';
  state.scan_time = nowIso();
  return { hits, media, docs };
}

function broadenView(view, result, state) {
  const s = result.summary;
  const hits = result.findings;
  const extra=[];
  for(const entry of state.items){
    const source=entry._doc;
    if(!source?.pages?.length)continue;
    const record=view.items.find(r=>r.paper===entry.paper);
    if(!record)continue;
    const visual=source.visual, safePages=source.pages.map(redactStudyText), numbers=reviewNumbers(safePages);
    if(view._fullPaper && state.items.length===1){
      record.verification=require('./skill-engine').build(safePages,numbers);
    }
    record.audit={numeric:numbers.evaluated??numbers.checked,format:source.fullText?.format||extOf(source.file).slice(1).toUpperCase(),
      pages:source.total_pages,sha256:source.sha256,
      visual:visual?{checked:visual.checked,pairs:visual.pairs,limits:visual.limits}:null};
    record.coverage.numericChecks=numbers.evaluated??numbers.checked;
    if(visual){
      record.coverage.pdfImagePairs=visual.pairs;
      record.note+=' · PDF 位图 '+visual.checked+' 块，图块比对 '+visual.pairs+' 对';
    }
    record.note+=' · 逐项复算 '+(numbers.evaluated??numbers.checked)+' 组';
    function add(kind,hit,priority){
      extra.push({id:'R'+String(extra.length+1).padStart(5,'0'),paper:entry.paper,kind,
        title:hit.title,location:hit.location,detail:hit.detail,review:hit.review,priority,images:[]});
    }
    for(const hit of numbers.hits)add('数值复算',hit,!/截断/.test(hit.title));
    for(const hit of visual?.hits||[])add('图块对照',hit,true);
  }
  hits.push(...extra);
  s.priority+=extra.filter(h=>h.priority).length;
  view.hits += hits.length;
  view.priority += s.priority;
  view.findings = view.findings.concat(hits)
    .sort((a, b) => Number(!a.priority) - Number(!b.priority)).slice(0, 250);
  view.summary = `可读正文 ${s.readable}/${s.files} 份。文字重合 ${s.overlaps} 处，` +
    `重复 DOI 条目 ${s.duplicates} 组，识别 ${s.checks} 条 t 检验，` +
    `${s.t_flags} 条需回看原文。各类线索共 ${view.hits} 条。`;
  if(s.background)view.summary+=' 其中 '+s.background+' 处属于常见段落重合，先核对通用写法。';
  if(s.markerFlags)view.summary+=' '+s.markerFlags+' 条显著性标记待复核。';
  if (s.t_unchecked) view.summary += ` 其中 ${s.t_unchecked} 条统计式未能计算。`;
  if (view.hits > 250 && !view.warning.includes('250')) view.warning += ' 窗口显示前 250 条。';
  view.warning += ' 正文只在本批可读文本内比对。';
  view.textSummary = s;
  for (const doc of result.documents) {
    const record = view.items.find((r) => r.paper === doc.paper);
    if (!record) continue;
    Object.assign(record.coverage, {textChars:doc.read || 0,dois:doc.citations?.summary?.unique || 0,tests:doc.checks.length});
    record.note += ' · ' + integrity.coverage(doc);
    if (doc.warnings && doc.warnings.length) record.note += ' · ' + doc.warnings.slice(0, 3).join(' ');
  }
  return result;
}

function makeDemoState(progress) {
  const rows = [];
  const values = [213, 247, 226, 268, 231, 285, 262, 279, 254, 239, 283, 217];
  for (let i = 1; i <= 12; i++) {
    const v = values[i - 1];
    const a = (v / 100).toFixed(2);
    const b = ((v - 200 + (i === 9 ? 1 : 0)) / 100).toFixed(2);
    rows.push(`${a},${b}`);
  }
  const csv = Buffer.from(rows.join('\n') + '\n', 'utf8');
  const pngA = makeDemoTexture(540, 330);
  const pngB = makeDemoTexture(540, 330);
  if (progress) progress(12, '准备示例表与合成纹理');
  const files = {};
  const fileList = [];
  for (const [name, buffer] of [['示例表.csv', csv], ['纹理 A.png', pngA], ['纹理 B.png', pngB]]) {
    files[name] = { sha256: sha256(buffer), bytes: buffer.length, url: '', caption: '' };
    fileList.push({ name, ext: extOf(name), buffer });
  }
  const item = {
    title: '示例表与两张纹理图', journal: '模拟样本', doi: '', pmc: '',
    status: '已知答案的合成样本，仅供体验', files, skipped: [], errors: [],
    _files: fileList,
  };
  return {
    time: nowIso(), query: '本机示例 · 12 行数值与两份相同的合成纹理',
    items: [item], gaps: [], batch: 'demo',
  };
}

async function localState(rawFiles, progress, prepareVision=false) {
  if (!Array.isArray(rawFiles) || !rawFiles.length) throw new Error('请选择表格、图片、PDF 或材料文件夹。');
  if(rawFiles.length>100)throw new Error('一次最多上传 100 个文件。');
  const names=new Set();
  let bytes=0;
  const entries = [];
  for (const f of rawFiles) {
    const rel = String(f.path || f.name || '').replace(/\\/g, '/').replace(/^\/+/, '');
    if (!rel || rel.split('/').some((s) => s === '..' || s === '')) throw new Error('文件路径不受支持，请重新选择。');
    if(rel.length>500 || /[\u0000-\u001f]/.test(rel)|| names.has(rel)) throw new Error('同一路径的文件请只上传一次，并确认文件名有效。');
    names.add(rel);
    if(typeof f.data!=='string' || !f.data.length || (f.data.length%4) || /[^A-Za-z0-9+/=]/.test(f.data)) throw new Error('文件内容为空或格式不完整。');
    const name = baseName(rel);
    let buffer;
    try { buffer = Buffer.from(String(f.data || ''), 'base64'); } catch (_) { throw new Error('文件内容无法解码，请重新选择。'); }
    bytes+=buffer.length;
    if (bytes>25*1024*1024) throw new Error('文件合计超过 25 MB，请分批导入。');
    entries.push({ rel, name, ext: extOf(name), buffer, bytes: buffer.length, sha256: sha256(buffer) });
  }
  entries.sort((a, b) => a.rel.localeCompare(b.rel, 'zh-Hans-CN'));
  const groups = new Map();
  const pdfs = [], texts = [];
  let deeper = 0, unsupported = 0;
  for (const e of entries) {
    const segs = e.rel.split('/').filter(Boolean);
    let root = '', sub = '';
    if (segs.length === 1) { root = ''; sub = ''; }
    else if (segs.length === 2) { root = segs[0]; sub = ''; }
    else if (segs.length === 3) { root = segs[0]; sub = segs[1]; }
    else { deeper++; continue; }
    const key = root + (sub ? '/' + sub : '');
    const gname = sub || root || '本地材料';
    if (e.ext === '.pdf') { pdfs.push({ e, gname }); continue; }
    if (TEXT.has(e.ext)) { texts.push({ e, gname }); continue; }
    if (!groups.has(key)) groups.set(key, { name: gname, files: [] });
    groups.get(key).files.push(e);
  }
  if (texts.length + pdfs.length > 50) throw new Error('同一批最多比较 50 份 PDF 和文字稿，请分批导入。');

  const papers = [];
  const keys = [...groups.keys()].sort((a, b) => (a === '' ? -1 : b === '' ? 1 : a.localeCompare(b, 'zh-Hans-CN')));
  for (const key of keys) {
    const g = groups.get(key);
    const supported = g.files.filter((f) => TABLE.has(f.ext) || PIC.has(f.ext));
    if (!supported.length) { unsupported += g.files.length; continue; }
    const files = {}, fileList = [], skipped = [];
    for (const f of g.files) {
      if (!TABLE.has(f.ext) && !PIC.has(f.ext)) { skipped.push(f.name); continue; }
      if (f.bytes > 35_000_000 || fileList.length >= 256) {
        skipped.push(f.name + '（文件大于 35 MB 或本组已达 256 个文件）'); continue;
      }
      files[f.name] = { sha256: f.sha256, bytes: f.bytes, url: '', caption: '' };
      fileList.push({ name: f.name, ext: f.ext, buffer: f.buffer });
    }
    const title = supported.length === 1 ? supported[0].name : (g.name || '本地材料');
    papers.push({
      title, journal: '本地', doi: '', pmc: '', status: '本地输入，待核版本', files,
      skipped, errors: [], _files: fileList,
    });
  }
  const pdfNameCount = {};
  for (const p of pdfs) { const k = p.e.name.toLowerCase(); pdfNameCount[k] = (pdfNameCount[k] || 0) + 1; }
  // One library per batch, with page and document handles released between
  // PDFs. Repeated WASM initialization can otherwise retain multiple heaps.
  const library=pdfs.length>1?await require('@hyzyla/pdfium').PDFiumLibrary.init():null;
  const render=prepareVision===true&&papers.length+pdfs.length+texts.length<=AI_LIMIT;
  try{
    for (const p of pdfs) {
      const f = p.e;
      const doc = { file: f.name, pages: [''], sha256: f.sha256, warnings: [], total_pages: 1 };
      try {
        const res = await extractPdfPages(f.buffer,{library,prepareVision:render});
        if((res.visionPages?.length||res.visionPages?.inventory?.length))doc.visionPages=res.visionPages;
        doc.pages = res.pages;
        if(res.imageOnly?.length)doc.imageOnly=res.imageOnly;
        doc.visual = res.visual;
        doc.warnings = res.warnings;
        doc.total_pages = res.total_pages;
      } catch (err) {
        doc.sha256 = '';
        doc.warnings = [String(err.message || 'PDF 损坏、加密或格式不支持，未完成提取。').slice(0, 150)];
      }
      const title = pdfNameCount[f.name.toLowerCase()] > 1 ? p.gname + ' / ' + f.name : f.name;
      papers.push({
        title, journal: '本地', doi: '', pmc: '', status: '导入文字稿 · PDF 文字层，版本待核',
        files: {}, skipped: [], errors: [], _files: [], _doc: doc,
        pdf: { pages: doc.total_pages, warnings: doc.warnings },
      });
    }
  }finally{library?.destroy();}
  for (const p of texts) {
    const f = p.e;
    let pages = [''], sha = f.sha256, warnings = [];
    let body = f.buffer.toString('utf8');
    if (/^\s*仅题录，未包含论文全文。/.test(body)) {
      papers.push({
        title: f.name, journal: '本地', doi: '', pmc: '', status: '仅题录',
        files: {}, skipped: [], errors: ['仅题录，未包含论文全文。请上传可检索的完整 PDF。'], _files: [],
      });
      continue;
    }
    if (body.includes('\u0000')) {
      sha = ''; warnings.push('检测到二进制内容，请使用 UTF-8 纯文本。');
    } else {
      if (body.charCodeAt(0) === 0xFEFF) body = body.slice(1);
      if (body.length > 400_000) { body = body.slice(0, 400_000); warnings.push('只读取前 400000 个字符。'); }
      pages = [body];
    }
    papers.push({
      title: f.name, journal: '本地', doi: '', pmc: '', status: '本地文字稿 · 版本待核',
      files: {}, skipped: [], errors: [], _files: [],
      _doc: { file: f.name, pages, sha256: sha, warnings, total_pages: 1 },
    });
  }
  if (!papers.length) throw new Error('未找到支持的材料。可导入 PDF、TXT、Markdown、XLSX、XLSM、CSV、TSV 或独立图片。');
  if (papers.length > 100) throw new Error('一次最多检查 100 组材料，请分批导入。每份 PDF 单独计算。');
  const gaps = [];
  if (deeper) gaps.push(`${deeper} 个较深目录未展开，可单独导入。`);
  if (unsupported) gaps.push(`${unsupported} 个不支持的文件未纳入。`);
  if (progress) progress(1, `读取 ${papers.length} 组材料`);
  return {
    time: nowIso(),
    query: '本地导入 · 表图按所在目录分组，每份 PDF 和文字稿另作一组。' + gaps.join(''),
    gaps, items: papers,
  };
}

async function runAnalysis(req, emit) {
  const cfg = {source:req.source,allowExcerpts:req.allowExcerpts===true,fullText:req.fullText===true,reviewFocus:req.reviewFocus};
  if (!['local','demo'].includes(cfg.source))throw new Error('不支持的材料来源。');
  const progress = (percent, text) => emit(percent, text);
  progress(4, cfg.source === 'demo' ? '准备示例材料' : '准备复核材料');
  const state = cfg.source === 'demo' ? makeDemoState(progress) :
    await localState(req.files, progress,req.prepareVision===true&&cfg.fullText&&cfg.allowExcerpts);
  state.review = { mode: '规则复核' };
  progress(35, '核对表格、图像和文件校验值');
  const { media, docs } = scanItems(state, (i, n) => progress(35 + Math.floor((i * 30) / n), `逐组检查表格与图片 · ${i}/${n}`));
  progress(68, '整理单元格位置与图像坐标');

  progress(84, '生成复核结果');
  const view = display(state, cfg, media);
  if (docs.length) {
    progress(90, '复算数值，交叉核对正文、图注、表格和引文');
    try {
      const result = integrity.analyze(docs.map((d) => ({
        file: d.file, pages: d.pages, sha256: d.sha256, warnings: d.warnings || [], total_pages: d.total_pages,fullText:d.fullText,
      })), docs.map((d) => d.paper));
      broadenView(view, result, state);
    } catch (e) {
      view.warning += ' 正文复核未完成。' + String(e.message || e).slice(0, 200);
    }
  }
  finalizeView(view, media);
  progress(100, '复核完成');
  return view;
}

module.exports = { runAnalysis, makeDemoState, localState, scanItems, display, finding, discrepancy, finalizeView, integrityEvidence, broadenView };
