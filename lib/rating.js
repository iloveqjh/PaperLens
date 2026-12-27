'use strict';

// Transparent, rule-based attention ratings. They describe how strongly the
// objective checks flag a clue for human follow-up, not misconduct probability.
function rateFinding(h) {
  const kind = h.kind || '';
  if(h.background)return {level:'info',label:'常见重合',score:0};
  const text = String(h.title || '') + ' ' + String(h.detail || '');
  let level = 'low', label = '低关注', score = 30;
  if (kind === '局部恒差' || kind === '重复' || kind === '平移' || kind === '线性变换') {
    level = 'high'; label = '高关注'; score = 85;
  } else if (kind === '图片对齐') {
    if (/像素完全相同|逐像素一致/.test(text)) { level = 'high'; label = '高关注'; score = 90; }
    else { level = 'medium'; label = '中关注'; score = 65; }
  } else if (kind === '统计报告') {
    level = 'high'; label = '高关注'; score = 88;
  } else if (kind === '文字重合') {
    if (h.priority) { level = 'medium'; label = '中关注'; score = 62; }
    else { level = 'low'; label = '低关注'; score = 35; }
  } else if (kind === '引文条目') {
    level = 'low'; label = '低关注'; score = 30;
  } else if (kind === '局部恒比' || kind === '商值集中' || kind === '同尾配对' || kind === '同值异序') {
    level = 'medium'; label = '中关注'; score = 60;
  } else if (kind === '等差' || kind === '同尾') {
    level = 'info'; label = '提示'; score = 20;
  } else if (kind === '公式引用') {
    level = 'info'; label = '提示'; score = 25;
  }
  if (h.priority && (level === 'low' || level === 'info')) { level = 'medium'; label = '中关注'; score = 55; }
  return { level, label, score };
}

function hasContent(i) {
  const c=i?.coverage||{};
  return !!(c.textChars || c.pairs || c.runs || c.formulae);
}
function rateOverall(view) {
  const findings = view.findings || [];
  const counts = { high: 0, medium: 0, low: 0, info: 0 };
  for (const f of findings) {
    const lv = (f.rating && f.rating.level) || rateFinding(f).level;
    counts[lv] = (counts[lv] || 0) + 1;
  }
  const priority = view.priority || 0;
  const hits = view.hits || 0;
  const hasMaterial = (view.items||[]).some(hasContent);
  let grade, label, tone, score;
  if(hits>0&&counts.info===findings.length&&findings.every(f=>f.background)){
    grade='C';label='仅有常见段落重合';tone='info';
  }else if (counts.high >= 1 || priority >= 2) {
    grade = 'A'; label = '重点复核'; tone = 'high';
  } else if (priority === 1 || counts.medium >= 2) {
    grade = 'B'; label = '建议复核'; tone = 'medium';
  } else if (hits > 0) {
    grade = 'C'; label = '低关注'; tone = 'low';
  } else {
    grade = 'D'; label = hasMaterial ? '未检出明显线索' : '材料不足'; tone = 'info';
  }
  score = Math.min(100, counts.high * 35 + counts.medium * 15 + counts.low * 5 + counts.info * 2 + Math.min(10, priority * 3));
  if (grade === 'D') score = hasMaterial ? 8 : 0;
  const reasons = [];
  if (counts.high) reasons.push(`${counts.high} 条高关注线索`);
  if (counts.medium) reasons.push(`${counts.medium} 条中关注线索`);
  if (counts.low) reasons.push(`${counts.low} 条低关注线索`);
  if (counts.info) reasons.push(`${counts.info} 条提示`);
  if (priority) reasons.push(`${priority} 条进入优先复核`);
  if (!reasons.length) reasons.push(hasMaterial ? '已完成所列规则检查，未发现达到阈值的线索' : '可用材料不足，尚不能判断');
  return {
    grade, label, tone, score, counts, reasons,
    note: '优先顺序只用于安排复核。线索需要结合原文和实验设计判断。',
  };
}

function ratePaper(view, paper) {
  const mine = (view.findings || []).filter((f) => f.paper === paper||f.relatedPaper===paper);
  if (!mine.length) {
    const item = (view.items || []).find((i) => i.paper === paper);
    const has = hasContent(item);
    return { grade: has ? 'C' : 'D', label: has ? '未检出明显线索' : '材料不足', tone: 'info', count: 0 };
  }
  if(mine.every(f=>f.background))return {grade:'C',label:'常见重合',tone:'info',count:mine.length};
  const counts = { high: 0, medium: 0, low: 0, info: 0 };
  for (const f of mine) {
    const lv = (f.rating && f.rating.level) || rateFinding(f).level;
    counts[lv] = (counts[lv] || 0) + 1;
  }
  const priority = mine.filter((f) => f.priority).length;
  if (counts.high >= 1 || priority >= 2) return { grade: 'A', label: '重点复核', tone: 'high', count: mine.length };
  if (priority === 1 || counts.medium >= 2) return { grade: 'B', label: '建议复核', tone: 'medium', count: mine.length };
  if (mine.length) return { grade: 'C', label: '低关注', tone: 'low', count: mine.length };
  return { grade: 'D', label: '材料不足', tone: 'info', count: 0 };
}

module.exports = { rateFinding, rateOverall, ratePaper };
