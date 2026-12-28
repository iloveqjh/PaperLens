'use strict';

const MAX_CORPUS = 2_000_000;
const MAX_BLOCKS = 20_000;
const MAX_SEEDS = 250_000;
const MAX_BUCKET = 18;
const MAX_PROBES = 100_000;
const MAX_CANDIDATES = 2000;
const MAX_EXTEND = 12_000_000;
const PREVIEW = 16;

const HEADINGS = {
  '摘要': '摘要|abstract|summary|概要|研究摘要',
  '引言': '引言|绪论|研究背景|背景|前言|introduction|background',
  '方法': '(?:材料与?|对象与?|资料与?|研究|实验|统计(?:学)?)?方法|方法与材料|实验设计|数据采集|数据分析|统计(?:学)?分析|(?:subjects? and |materials? and |patients? and |data and |experimental |online |research )?methods?|methodology|materials? (?:&|and) methods?|methods? and materials?|experimental (?:procedures?|design)|study design|statistical (?:analysis|analyses|methods?)|data (?:collection|analysis)',
  '结果': '研究结果|实验结果|结果(?:与讨论)?|结果与分析|results?(?: and discussion)?|findings',
  '讨论': '讨论|分析与讨论|discussion|limitations?|局限性',
  '结论': '结论(?:与展望)?|总结|conclusions?|concluding remarks',
  '参考文献': '参考文献|引用文献|文献目录|参考资料|references?(?: and notes)?|bibliography|literature cited|works cited',
  '声明': '致谢|基金项目|资助信息|作者贡献|利益冲突(?:声明)?|伦理(?:声明|审批)|数据可用性(?:声明)?|acknowledg(?:e)?ments?|funding|ethics(?: approval| statement)?|author contributions?|conflicts? of interest|competing interests?|data availability(?: statement)?|consent to participate|declarations?',
  '补充材料': '补充材料|附录|appendix(?: [a-z0-9])?|supplementary (?:information|material|materials)',
};
const HEADING_PATTERNS = Object.entries(HEADINGS).map(([k, v]) => [k, new RegExp('^(?:' + v + ')$', 'i')]);
const PREFIX = /^(?:(?:[0-9]+(?:\.[0-9]+)*|[一二三四五六七八九十]+|[IVXLCDM]+)[.\s、)）:：]+)/;
const VERSION = /预印(?:本|稿)|作者(?:接受稿|手稿)|已接受稿|pre[- ]?print|(?:bio|med)?rxiv|arxiv|author(?:'s)? (?:accepted )?manuscript|accepted manuscript|working paper|version of record/i;
const DOI_LABEL = /(?:^|\s)(?:doi\s*[:：]\s*|https?:\/\/(?:dx\.)?doi\.org\/)(10\.\d{4,9}\/[\w.()/-]+)/i;
const CITATION = /[\[【]\s*\d{1,4}(?:[\s,;，—–-]+\d{1,4})*\s*[\]】]|[(（][^()（）\n]{1,45}?(?:19|20)\d{2}[a-z]?[)）]|as (?:previously )?described|引自|摘自|转引|引用自|转载自|改编自|见文献|据文献|et al\./i;
const ROUTINE = /in accordance with (?:the )?(?:manufacturer|standard)|according to (?:the )?manufacturer|written informed consent|approved by the (?:ethics|institutional)|all statistical analyses|按(?:照)?(?:试剂盒|生产商|厂家).{0,40}说明书|所有(?:研究)?对象均签署|经.{0,60}伦理委员会批准|无利益冲突|所有作者均已阅读/i;
const QUOTE = /“([^“”]+)”|「([^「」]+)」|‘([^‘’]+)’|«([^«»]+)»|"([^"]+)"/g;

function canonical(line) {
  let s = '';
  for (const ch of line.normalize('NFKC').toLowerCase()) {
    if (/[\p{L}\p{N}]/u.test(ch)) s += ch;
  }
  return s;
}

function heading(line) {
  if (line.length > 100) return null;
  let value = line.replace(/^[#* _\t：:]+|[#* _\t：:]+$/g, '');
  value = value.replace(PREFIX, '');
  for (const [section, pattern] of HEADING_PATTERNS) {
    if (pattern.test(value)) return section;
  }
  return /^#{1,6}\s+/.test(line) ? '正文' : null;
}

function bisectRight(arr, x) {
  let lo = 0, hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (x < arr[mid]) hi = mid; else lo = mid + 1;
  }
  return lo;
}

function makeBlock(item, page, section, raw, starts, lines) {
  const body = raw.join('');
  return {
    item, page, section, body, raw, starts, lines,
    locate(lo, hi) {
      const first = bisectRight(starts, lo) - 1;
      const last = bisectRight(starts, hi - 1) - 1;
      return {
        id: item.id, file: item.file, page, line: lines[first], end_line: lines[last],
        section, normalized_start: lo - starts[first] + 1, normalized_end: hi - starts[last], excerpt: '',
      };
    },
  };
}

function buildBlocks(item, pages) {
  const blocks = [];
  let section = '正文', fence = null, sectionLevel = 0;
  for (let pi = 0; pi < pages.length; pi++) {
    const page = pi + 1;
    const body = pages[pi];
    const lines = body.split(/\r\n|\n|\r/);
    lines.push('');
    let rows = [], marks = [], numbers = [], text = [], size = 0, label = '';
    for (let li = 0; li < lines.length; li++) {
      const number = li + 1;
      const raw = lines[li];
      let stripped = raw.trim();
      let head = null, inline = false;
      if (stripped.startsWith('```') || stripped.startsWith('~~~')) {
        if (fence === null) fence = stripped.slice(0, 3);
        else if (fence === stripped.slice(0, 3)) fence = null;
        stripped = '';
      }
      if (stripped && !fence) {
        head = heading(stripped);
        if (!head) {
          const cut = stripped.slice(0, 80);
          const colon = cut.search(/[:：]/);
          if (colon >= 0 && cut.slice(colon + 1).trim()) {
            head = heading(cut.slice(0, colon));
            inline = !!head;
          }
        }
        if (head) {
          const level = stripped.length - stripped.replace(/^#+/, '').length;
          if (!(head === '正文' && sectionLevel && level > sectionLevel)) {
            section = head; sectionLevel = level;
          }
        }
      }
      const kind = fence ? '代码' : stripped.startsWith('>') ? '引语' : section;
      if (rows.length && (!stripped || head || kind !== label)) {
        blocks.push(makeBlock(item, page, label, text, marks, numbers));
        rows = []; marks = []; numbers = []; text = []; size = 0;
      }
      if (!stripped || (head && !inline)) continue;
      const normalized = canonical(raw);
      if (!normalized) continue;
      label = kind;
      rows.push(raw);
      marks.push(size);
      numbers.push(number);
      text.push(normalized);
      size += normalized.length;
    }
  }
  return blocks;
}

function signals(item, pages) {
  const header = [];
  const lines = pages.length ? pages[0].split(/\r\n|\n|\r/) : [];
  for (const raw of lines) {
    if (['参考文献', '摘要', '引言', '方法', '结果', '讨论'].includes(heading(raw.trim()))) break;
    if (raw.trim()) header.push(raw.slice(0, 240));
    if (header.length === 6) break;
  }
  const top = header.join('\n');
  item.version_hint = VERSION.test(item.file.replace(/_/g, ' ')) || VERSION.test(top);
  const doi = DOI_LABEL.exec(top);
  item.doi_hint = doi && doi[1].length <= 150 ? doi[1].toLowerCase().replace(/[.,;]+$/, '') : '';
}

function context(block, start, length) {
  const first = bisectRight(block.starts, start) - 1;
  const last = bisectRight(block.starts, start + length - 1) - 1;
  const raw = block.raw.slice(first, last + 1).join('\n');
  if (block.section === '引语' || block.section === '代码') return [block.section];
  const hints = [];
  if (block.section === '方法' || block.section === '声明' || block.section === '参考文献') hints.push(block.section);
  const fragment = block.body.slice(start, start + length);
  QUOTE.lastIndex = 0;
  let m;
  while ((m = QUOTE.exec(raw))) {
    const quote = canonical(m[0]);
    if (fragment.includes(quote) || (quote.length >= 0.8 * length && quote.includes(fragment))) {
      hints.push('引语');
      break;
    }
  }
  if (raw.length < 3 * length && ROUTINE.test(raw)) hints.push('常用表述');
  if (CITATION.test(raw)) hints.push('引用线索');
  return hints;
}

function countOccurrences(hay, needle) {
  if (!needle) return 0;
  let count = 0, pos = 0;
  while ((pos = hay.indexOf(needle, pos)) >= 0) { count++; pos += 1; }
  return count;
}

function makeFinding(a, b, i, j, size) {
  const same = a.item.id === b.item.id;
  let hints = [];
  // Repetition in a single paper is common in structured abstracts, figure
  // captions and descriptions of outcomes. Retain the locations for review.
  if(same)hints.push('同篇内复述');
  if (!same) {
    if (a.item.sha256 === b.item.sha256) hints.push('同一文件副本');
    if (a.item.doi_hint && a.item.doi_hint === b.item.doi_hint) hints.push('首页 DOI 线索相同');
    if (a.item.version_hint || b.item.version_hint) hints.push('预印本或版本线索');
  }
  hints = hints.concat(context(a, i, size), context(b, j, size));
  const segment = a.body.slice(i, i + size);
  if (new Set(segment).size < 8) hints.push('字符种类少');
  else if (size > 96 && countOccurrences(segment, segment.slice(0, 16)) >= Math.max(3, Math.floor(size / 64))) {
    hints.push('同一短串反复出现');
  }
  hints = [...new Set(hints)];
  const priority = !hints.some((x) => x !== '引用线索');
  const review = [];
  if (hints.some((t) => ['预印本或版本线索', '同一文件副本', '首页 DOI 线索相同'].includes(t))) {
    review.push('先核对题名、作者、DOI、版本关联和期刊政策，确认是否为同一成果的不同版本。');
  }
  if (hints.some((t) => ['引语', '引用线索', '参考文献'].includes(t))) {
    review.push('回到原页核对引号、引注所指、页码和引用范围，确认是否只是书目或明示引语。');
  }
  if (hints.some((t) => ['方法', '声明', '常用表述', '代码'].includes(t))) {
    review.push('检查是否沿用标准方法、既有方案、通用声明或公开模板，并查找来源说明。');
  }
  review.push('查看两处上下文、段落用途和作者说明，不由文字相同推断数据来源、先后或责任。');
  const where = same ? '文内' : '跨文档';
  return {
    kind: where + '文字重合', chars: size, priority, reasons: hints,
    left: a.locate(i, i + size), right: b.locate(j, j + size),
    detail: `规范化后，两处连续 ${size} 个字符相同。`,
    review: review.join(''),
  };
}

function scanBlocks(blocks, minimum, warnings) {
  const width = 16, step = 12;
  const index = new Map();
  let dropped = 0, positions = 0, probes = 0, extended = 0;
  const found = [];
  outer:
  for (let k = 0; k < blocks.length; k++) {
    const body = blocks[k].body;
    for (let i = 0; i <= body.length - width; i += step) {
      const key = body.slice(i, i + width);
      let bucket = index.get(key);
      if (!bucket) { bucket = []; index.set(key, bucket); }
      if (bucket.length < MAX_BUCKET) { bucket.push([k, i]); positions++; }
      else dropped++;
      if (positions >= MAX_SEEDS) {
        warnings.push('索引位置达到上限，末尾部分可能漏检。');
        break outer;
      }
    }
  }
  if (dropped) warnings.push(`高频短串有 ${dropped} 个索引位置未保留，重复模板可能不完整。`);
  for (let k = 0; k < blocks.length; k++) {
    const b = blocks[k];
    const covered = new Map();
    for (let j = 0; j <= b.body.length - width; j++) {
      const bucket = index.get(b.body.slice(j, j + width));
      if (!bucket) continue;
      for (const [n, i] of bucket) {
        if (n > k || (n === k && j - i < minimum)) break;
        const diagonal = n + '|' + (j - i);
        if (j < (covered.has(diagonal) ? covered.get(diagonal) : -1)) continue;
        const a = blocks[n];
        probes++;
        if (probes > MAX_PROBES || extended >= MAX_EXTEND) {
          warnings.push('文字配对或扩展预算已用完，后续位置未全部核查。');
          return found;
        }
        const span = n === k ? j - i : Math.max(a.body.length, b.body.length);
        let left = 0;
        while (left < Math.min(i, j, span - width) && a.body[i - left - 1] === b.body[j - left - 1]) left++;
        let right = width;
        const end = Math.min(a.body.length - i, b.body.length - j, span - left);
        while (right < end && a.body[i + right] === b.body[j + right]) right++;
        const size = left + right;
        extended += size;
        covered.set(diagonal, j + right - width + 1);
        if (size < minimum) continue;
        const hit = makeFinding(a, b, i - left, j - left, size);
        found.push({ hit, a, b });
        if (found.length >= MAX_CANDIDATES) {
          warnings.push('达到候选数量上限，未继续枚举。');
          return found;
        }
      }
    }
  }
  return found;
}

function excerpt(block, where) {
  const row = bisectRight(block.lines, where.line) - 1;
  const text = (block.raw[row] || '').normalize('NFKC');
  let count = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (/[\p{L}\p{N}]/u.test(ch.toLowerCase())) count++;
    if (count >= where.normalized_start) {
      return text.slice(i, i + PREVIEW).split(/\s+/).join(' ');
    }
  }
  return '';
}

function auditDocs(docs, options = {}) {
  const minChars = options.minChars || 100;
  const maxHits = options.maxHits || 100;
  const warnings = [], items = [], blocks = [];
  let readChars = 0;
  docs.forEach((doc, idx) => {
    const number = idx + 1;
    const item = {
      id: 'T' + String(number).padStart(3, '0'), file: doc.file, sha256: doc.sha256 || '',
      pages: 0, total_pages: doc.total_pages || doc.pages.length, chars: 0, blocks: 0,
      warnings: [], version_hint: false, doi_hint: '',
    };
    items.push(item);
    const notes = item.warnings;
    for (const w of doc.warnings || []) notes.push(w);
    if (readChars >= MAX_CORPUS || blocks.length >= MAX_BLOCKS) {
      notes.push('批次文字或段落预算用完，未读取。');
      return;
    }
    if (!doc.sha256) {
      if (!notes.length) notes.push('文件读取失败，请确认格式、路径和访问权限。');
      return;
    }
    signals(item, doc.pages);
    const selected = [];
    for (const page of doc.pages) {
      const remaining = MAX_CORPUS - readChars;
      if (page.length > remaining) {
        notes.push('已到批次字符上限，后续文字未比较。');
        if (remaining > 0) { selected.push(page.slice(0, remaining)); readChars += remaining; }
        break;
      }
      selected.push(page);
      readChars += page.length;
    }
    item.pages = selected.length;
    for (const block of buildBlocks(item, selected)) {
      item.chars += block.body.length;
      if (block.body.length < minChars) continue;
      if (blocks.length >= MAX_BLOCKS) { notes.push('达到批次段落上限，后续未比较。'); break; }
      blocks.push(block);
      item.blocks++;
    }
    if (!item.blocks) notes.push('没有达到最短长度的可比文字段。');
  });
  const candidates = scanBlocks(blocks, minChars, warnings);
  candidates.sort((x, y) => (Number(!x.hit.priority) - Number(!y.hit.priority)) || (y.hit.chars - x.hit.chars));
  const findings = [];
  const excerptCount = {};
  const background = candidates.filter((c) => !c.hit.priority).length;
  for (const { hit, a, b } of candidates) {
    if (findings.length === maxHits) { warnings.push(`按复核顺序展示前 ${maxHits} 条，其余位置未列出。`); break; }
    hit.id = 'TX' + String(findings.length + 1).padStart(4, '0');
    for (const [label, block] of [['left', a], ['right', b]]) {
      const key = block.item.sha256;
      if ((excerptCount[key] || 0) < 2) {
        hit[label].excerpt = excerpt(block, hit[label]);
        excerptCount[key] = (excerptCount[key] || 0) + 1;
      }
    }
    findings.push(hit);
  }
  if (items.some((it) => it.warnings.length)) warnings.push('部分文件存在覆盖限制，请逐篇查看。');
  let summary;
  if (blocks.length < 2 && (!blocks.length || blocks[0].body.length < 2 * minChars)) {
    summary = '可比文字不足，尚不能判断。';
  } else if (!candidates.length) {
    summary = '在已比较文字中没有找到达到阈值的连续重合。';
  } else {
    summary = `找到 ${candidates.length} 处文字重合，其中 ${background} 处带有背景提示。本次列出 ${findings.length} 处。请逐条核对版本、出处和段落用途。`;
  }
  return {
    version: '1.0', items, findings, summary, warnings,
    limits: { min_chars: minChars, max_hits: maxHits, files: 50, blocks: MAX_BLOCKS },
    stats: { read_chars: readChars, blocks: blocks.length, candidates: candidates.length, background, priority: candidates.length - background },
  };
}

module.exports = { auditDocs };
