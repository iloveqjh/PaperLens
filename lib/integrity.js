'use strict';
const textAudit = require('./textaudit');
const statReport = require('./stat');
const citationAudit = require('./citation');
const {compareCaptions} = require('./cross-captions');

function spot(site) {
  return `第 ${site.page} 页 · 提取行 ${site.line}`;
}

// Require all three on the same page, in one table: P header, explicit marker,
// and an unambiguous legend. A value on a rounding boundary is inconclusive.
function markedPValues(pages){
  const hits=[];
  for(let i=0;i<pages.length&&hits.length<30;i++){
    const lines=pages[i].split(/\r?\n/);
    let table='',header=false,rows=[];
    for(let j=0;j<lines.length&&hits.length<30;j++){
      const line=lines[j].trim();
      const heading=/^(?:Table|表)\s*(S?\d{1,3}[A-Za-z]?)(?=[\s.:：、]|$)/i.exec(line);
      if(heading||/^(?:Figure|图)\s*\d/i.test(line)){
        table=heading?.[1]||''; header=false; rows=[];continue;
      }
      if(!table)continue;
      if(/\bP[ -]?values?\b|P\s*值/i.test(line))header=true;
      if(!header)continue;
      const foot=/^([a-z]|[*†‡]{1,3})\s*[Pp]\s*(<=|<|≤)\s*(0?\.\d{1,5})[.。]?$/.exec(line);
      if(foot){
        const [,letter,op,limit]=foot;
        for(const row of rows){
          if(row.mark!==letter||hits.length>=30)continue;
          const half=Math.pow(10,-row.value.split('.')[1].length)/2;
          if(Number(row.value)-half<=Number(limit))continue;
          hits.push({page:i+1,line:row.line,table,value:row.value,letter,op,limit,foot:j+1});
        }
        rows=rows.filter(row=>row.mark!==letter);
        continue;
      }
      if(rows.length>=500)continue;
      for(const m of line.matchAll(/(?:^|\s)(0?\.\d{2,6})([a-z]|[*†‡]{1,3})(?=\s|$)/g)){
        if(/[<>≤≥]\s*$/.test(line.slice(Math.max(0,m.index-6),m.index)))continue;
        rows.push({value:m[1],mark:m[2],line:j+1});
        if(rows.length>=500)break;
      }
    }
  }
  return hits;
}

function analyze(docs, ids) {
  const text = textAudit.auditDocs(docs);
  if (!ids) ids = text.items.map((i) => i.id);
  if (ids.length !== docs.length) throw new Error('材料编号与文件数量不匹配。');
  const names = {};
  text.items.forEach((item, i) => { names[item.id] = ids[i]; });
  const docsOut = [], hits = [];

  function push(kind, title, paper, location, detail, review, priority) {
    hits.push({
      id: 'I' + String(hits.length + 1).padStart(5, '0'), kind, title, paper,
      location, detail, review, priority, images: [],
    });
  }

  text.items.forEach((item, idx) => {
    const paper = ids[idx];
    const doc = Object.assign({}, item, { paper, checks: [], citations: null, read: 0 });
    docsOut.push(doc);
    if (!item.sha256) return;
    const source = docs[idx];
    const pages = source.pages;
    doc.read = pages.reduce((n, p) => n + p.trim().length, 0);
    if (!doc.read) return;
    const { checks, clipped } = statReport.scan(pages);
    doc.checks = checks;
    if (clipped) doc.warnings.push('每份材料最多核对 300 条 t 检验。');
    for (const check of checks) {
      if (Array.isArray(check.compatible) && check.compatible.length === 0) {
        push('统计报告', 't 值与报告的 p 值需要核对', paper, spot(check), check.detail,
          '回看排版和原始输出，检查自由度、检验方向、校正、置换或非标准统计方法。', true);
      }
    }
    for(const h of markedPValues(pages)){
      push('显著性标记','表 '+h.table+' 的数值与显著性脚注不一致',paper,
        spot(h)+' · 表 '+h.table+' · 脚注行 '+h.foot,
        '数值 '+h.value+' 标有 '+h.letter+'，表下注明 '+h.letter+' 表示 P '+h.op+' '+h.limit+'。'+h.value+' > '+h.limit+'，超出末位舍入误差。',
        '对照原版表头、单元格和上标，排除文字提取错列或排版误标。此线索不能判定原始数据有误。',true);
    }
    const format=source.fullText?.format;
    const where=point=>['XML','HTML'].includes(format)?format+' 提取行 '+point.line:spot(point);
    for(const h of compareCaptions(pages)){
      const section=h.citation&&h.one.section?'第 '+h.one.section+' 节 · ':'';
      const end=h.last?.line>h.one.line?'–'+h.last.line:'';
      const cite=h.citation&&h.citation.line!==h.one.line?' · 引用行 '+h.citation.line:'';
      push(h.kind,h.label+(h.citation?' 的正文与说明时点不同':' 的条件标签与图注需对照'),paper,
        section+where(h.one)+end+cite+' ↔ '+where(h.two)+' · '+h.label,h.detail,h.review,!!h.priority);
    }
    let refs;
    try {
      refs = citationAudit.scanPages(pages);
    } catch (e) {
      doc.warnings.push('引文检查未完成。' + String(e.message || e));
      return;
    }
    doc.citations = refs;
    if (refs.issues.length) doc.warnings.push(`有 ${refs.issues.length} 个引文条目无法完整解析。`);
    for (const row of refs.duplicate_references) {
      const loc = row.locations;
      push('引文条目', '不同参考条目出现同一 DOI', paper,
        loc.slice(0, 4).map(spot).join(' ↔ '), '重复标识为 ' + row.doi + '。',
        '核对条目边界、引用目的和题录。正文多次引用同一文献很常见，不能据此判定引用操纵。', false);
    }
  });

  for (const h of text.findings) {
    const a = h.left, b = h.right;
    const where = (s) => names[s.id] + ' · ' + spot(s) + ' · ' + s.section;
    const phrase = a.excerpt || b.excerpt;
    const detail=h.detail+(phrase?' 规范化定位片段为“'+phrase+'”。':'')+(h.reasons.length?' 需考虑'+h.reasons.join('、')+'。':'');
    const inCommonSection=!h.priority&&h.reasons.some(r=>['方法','声明','常用表述','引语','参考文献','代码','同一文件副本','同篇内复述'].includes(r));
    push('文字重合', (inCommonSection?'常见段落重合':h.kind)+' · '+h.chars+' 个规范化字符', names[a.id],
      where(a) + ' ↔ ' + where(b), detail, h.review, h.priority);
    Object.assign(hits.at(-1), {background:inCommonSection,relatedPaper:names[b.id],reasons:h.reasons});
  }
  hits.sort((a, b) => Number(!a.priority) - Number(!b.priority));
  const summary = {
    files: docsOut.length,
    readable: docsOut.filter((d) => d.read > 0).length,
    checks: docsOut.reduce((n, d) => n + d.checks.length, 0),
    t_flags: hits.filter((h) => h.kind === '统计报告').length,
    markerFlags: hits.filter((h) => h.kind === '显著性标记').length,
    captionFlags: hits.filter(h=>h.kind==='图表时点'||h.kind==='分图标签').length,
    t_unchecked: docsOut.reduce((n, d) => n + d.checks.filter((c) => c.compatible === null).length, 0),
    dois: docsOut.reduce((n, d) => n + (d.citations ? d.citations.summary.unique : 0), 0),
    duplicates: hits.filter((h) => h.kind === '引文条目').length,
    overlaps: text.findings.length, background:hits.filter(f=>f.background).length,
    priority: hits.filter((h) => h.priority).length,
  };
  return { version: '3.0', summary, documents: docsOut, findings: hits, text, warnings: text.warnings };
}

function coverage(doc) {
  if (!doc.read) return '无可读取的正文';
  const refs = doc.citations;
  const count = refs ? String(refs.summary.unique) + ' 个 DOI' : '引文未核对';
  return `提取 ${doc.read.toLocaleString('en-US')} 字符 · ${count} · 识别 ${doc.checks.length} 条 t 检验`;
}

module.exports = { analyze, coverage, markedPValues };
