'use strict';
const crypto = require('crypto');
const { Dec } = require('./decimal');
const { inspectTables, colLetter, colIndex } = require('./tables');
const { checks: imageChecks, preview: imagePreview, makeDemoTexture, sha256 } = require('./images');
const { extractPdf } = require('./pdf');
const integrity = require('./integrity');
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
  return {
    title, papers: items.length, values: num, pairs, hits: hits.length, priority,
    summary, model: state.review.mode, warning: warnings.filter(Boolean).join(' '),
    items: records, findings: order.slice(0, 250).map((v, j) => finding(v, media, j)),
    source: cfg.source,
  };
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
  view.hits += hits.length;
  view.priority += s.priority;
  view.findings = view.findings.concat(hits)
    .sort((a, b) => Number(!a.priority) - Number(!b.priority)).slice(0, 250);
  view.summary = `可读正文 ${s.readable}/${s.files} 份。文字重合 ${s.overlaps} 处，` +
    `重复 DOI 条目 ${s.duplicates} 组，识别 ${s.checks} 条 t 检验，` +
    `${s.t_flags} 条需回看原文。各类线索共 ${view.hits} 条。`;
  if(s.background)view.summary+=' 其中 '+s.background+' 处属于常见段落重合，先核对通用写法。';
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

function localState(rawFiles, progress) {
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
  pdfs.forEach((p, i) => {
    const f = p.e;
    const doc = { file: f.name, pages: [''], sha256: f.sha256, warnings: [], total_pages: 1 };
    try {
      const res = extractPdf(f.buffer);
      doc.pages = res.pages;
      doc.warnings = res.warnings;
      doc.total_pages = Math.max(1, res.pages.length);
    } catch (err) {
      doc.sha256 = '';
      doc.warnings = [String(err.message || 'PDF 损坏、加密或格式不支持，未完成提取。').slice(0, 150)];
    }
    const title = pdfNameCount[f.name.toLowerCase()] > 1 ? p.gname + ' / ' + f.name : f.name;
    papers.push({
      title, journal: '本地', doi: '', pmc: '', status: '导入文字稿 · PDF 文字层，版本待核',
      files: {}, skipped: [], errors: [], _files: [], _doc: doc,
      pdf: { pages: doc.pages.length, warnings: doc.warnings },
    });
  });
  for (const p of texts) {
    const f = p.e;
    let pages = [''], sha = f.sha256, warnings = [];
    let body = f.buffer.toString('utf8');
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
  const cfg = {source:req.source};
  if (!['local','demo'].includes(cfg.source))throw new Error('不支持的材料来源。');
  const progress = (percent, text) => emit(percent, text);
  progress(4, cfg.source === 'demo' ? '准备示例材料' : '准备复核材料');
  const state = cfg.source === 'demo' ? makeDemoState(progress) : localState(req.files, progress);
  state.review = { mode: '规则复核' };
  progress(35, '核对表格、图像和文件校验值');
  const { media, docs } = scanItems(state, (i, n) => progress(35 + Math.floor((i * 30) / n), `逐组检查表格与图片 · ${i}/${n}`));
  progress(68, '整理单元格位置与图像坐标');

  progress(84, '生成复核结果');
  const view = display(state, cfg, media);
  if (docs.length) {
    progress(90, '比对正文、核对引文和统计量');
    try {
      const result = integrity.analyze(docs.map((d) => ({
        file: d.file, pages: d.pages, sha256: d.sha256, warnings: d.warnings || [], total_pages: d.total_pages,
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
