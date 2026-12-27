'use strict';

const MAX_CHARS = 4_000_000;
const MAX_ENTRIES = 20_000;

const NAME = /^10\.\d{4,9}\/[-._;():+/A-Za-z0-9]+$/;
const HEADING = /^\s*#*\s*(?:\d+[.)、]?\s+)?(?:references(?:\s+cited)?|bibliography|works cited|literature cited|参考文献|参考资料|引用文献)\s*[:：]?\s*$/i;
const END = /^\s*#*\s*(?:\d+[.)、]?\s+)?(?:acknowledge?ments?|author contributions?|supplementary (?:information|materials?)|appendix(?: [a-z])?|funding|competing interests?|data availability|supporting information|致谢|附录|作者贡献|补充材料|利益冲突)\s*[:：]?\s*$/i;
const NUMBER = /^\s*(?:\[(\d{1,5})\]|【(\d{1,5})】|(\d{1,5})[、.)](?!\d)|[（(](\d{1,5})[)）])\s*/;
const LABEL = /(?<![\w./])doi\s*[:：]\s*/gid;
const TOKEN = new RegExp(
  '(?<markdown>\\[(?<label>[^\\]\\r\\n]{1,400})\\]\\((?<target>[^\\s]{1,1500})\\))' +
  '|(?<url>(?:[a-z][a-z+.-]{1,10}://|(?<![\\w.@/-])(?:[\\w-]{1,63}\\.){1,8}[a-z]{2,63}/)' +
  '[^\\s"\'<>\\[\\],，。；、【】“”‘’（）]*)' +
  '|(?<bare>(?<![a-z0-9_./@?&=\\-])10\\.[0-9]{1,14}/[^\\s"\'\\[\\],，。；、【】“”‘’（）]*)',
  'gid'
);
const YEAR = /(?:1\d{3}|2\d{3})/;

function trim(token) {
  let value = token.replace(/[.,;:。；]+$/, '');
  const open = (value.match(/\(/g) || []).length;
  const close = (value.match(/\)/g) || []).length;
  const extra = Math.min(value.length - value.replace(/\)+$/, '').length, Math.max(0, close - open));
  if (extra > 0) value = value.slice(0, -extra).replace(/[.,;:]+$/, '');
  return value;
}

function identifier(value) {
  let token = trim(value);
  if (!token.toLowerCase().startsWith('10.')) {
    let url;
    try { url = new URL(token.includes('://') ? token : 'https://' + token); }
    catch (_) { throw new Error('链接不是受支持的 DOI 解析器，未提取其中的编号。'); }
    const host = url.hostname.toLowerCase();
    if ((url.protocol !== 'https:' && url.protocol !== 'http:') ||
        (host !== 'doi.org' && host !== 'dx.doi.org') || !url.pathname.startsWith('/')) {
      throw new Error('链接不是受支持的 DOI 解析器，未提取其中的编号。');
    }
    try { token = decodeURIComponent(url.pathname.slice(1)); }
    catch (_) { throw new Error('编号不完整或超出常用 DOI 识别范围，请对照原件。'); }
  }
  const parts = token.split('/');
  if (!NAME.test(token) || token.length > 255 ||
      (token.match(/\(/g) || []).length !== (token.match(/\)/g) || []).length ||
      parts.some((k) => k === '' || k === '.' || k === '..') ||
      /10\.\d{4,9}\//.test(token.slice(3))) {
    throw new Error('编号不完整或超出常用 DOI 识别范围，请对照原件。');
  }
  return token.toLowerCase();
}

function extract(line, issue) {
  const hits = [];
  const seen = [];
  TOKEN.lastIndex = 0;
  let match;
  while ((match = TOKEN.exec(line))) {
    let token = match[0];
    const g = match.groups;
    if (g.bare === undefined && !/(?:doi[.。]|10\.\d{1,14}(?:\/|%2f))/i.test(token)) continue;
    let start = match.index;
    seen.push(start);
    try {
      let doi;
      if (g.markdown !== undefined) {
        token = g.target;
        start = match.indices.groups.target[0];
        doi = identifier(token);
        if (/10\.\d+\//i.test(g.label) && identifier(g.label) !== doi) {
          throw new Error('链接展示编号与目标编号不同，请核对原文。');
        }
      } else {
        doi = identifier(token);
      }
      const raw = trim(token).split(/[?#]/)[0];
      hits.push({ doi, column: start + 1, end_column: start + raw.length, raw });
    } catch (e) {
      issue('rejected', start + 1, e.message);
    }
  }
  LABEL.lastIndex = 0;
  let label;
  while ((label = LABEL.exec(line))) {
    if (!seen.includes(label.index + label[0].length)) {
      issue('missing', label.index + 1, 'DOI 标记后没有可直接读取的编号，可能换行或漏排。');
    }
  }
  return hits;
}

function explicitLine(line) {
  const fields = line.split('\t');
  if (fields.length !== 2 && fields.length !== 3) return null;
  const head = fields[0].trim().replace(/^doi\s*[:：]\s*/i, '');
  if (head && !/^(?:10\.\d+|(?:https?:\/\/)?(?:dx\.)?doi\.)/i.test(head)) return null;
  if (!head && !(fields.length === 3 && YEAR.test(fields[2].trim()) && fields[2].trim().match(/^\d{4}$/))) return null;
  return [head, fields[1].trim(), fields.length === 3 ? fields[2].trim() : ''];
}

function singleDoi(line) {
  if (line.length > 1500) return false;
  try {
    identifier(line.trim().replace(/^doi\s*[:：]\s*/i, ''));
    return true;
  } catch (_) { return false; }
}

function scanPages(pages) {
  const material = pages.map((text, i) => [i + 1, String(text)]);
  let size = 0;
  for (const [, t] of material) {
    size += t.length;
    if (size > MAX_CHARS) throw new Error('文本超过 400 万字符，请按章节拆分。');
  }
  const entries = [], issues = [], references = {};
  let bodyLines = 0, inRefs = false, current = null, gap = false, count = 0;
  let numberMap = {};

  for (const [page, text] of material) {
    const lines = text.split(/\r\n|\n|\r/);
    for (let li = 0; li < lines.length; li++) {
      const line = lines[li];
      const lineno = li + 1;
      if (entries.length + issues.length + Object.keys(references).length > MAX_ENTRIES) {
        throw new Error('引用位置和提示超过处理预算，请按章节拆分。');
      }
      if (!line.trim()) { gap = true; continue; }
      if (HEADING.test(line)) { inRefs = true; continue; }
      if (inRefs && END.test(line)) { inRefs = false; current = null; numberMap = {}; bodyLines++; continue; }
      if (/^\s*doi\t(?:title|标题|题名)(?:\t(?:year|年份))?\s*$/i.test(line)) continue;

      const issue = (kind, column, detail) => {
        const note = { kind, page, line: lineno, column, detail };
        if (current !== null && kind === 'missing') {
          if (!('marker' in references[current])) references[current].marker = note;
        } else {
          if (current !== null && kind === 'rejected') references[current].rejected = true;
          issues.push(note);
        }
      };

      const numbered = inRefs ? NUMBER.exec(line) : null;
      const row = explicitLine(line);
      const bare = !numbered ? singleDoi(line) : false;
      if (!inRefs && !row && !bare) bodyLines++;
      const section = inRefs ? 'reference' : row ? 'list' : 'body';
      if (inRefs) {
        let label = '';
        if (numbered) label = numbered.slice(1).find((v) => v !== undefined) || '';
        if (label && Object.prototype.hasOwnProperty.call(numberMap, label)) {
          current = numberMap[label];
        } else if (label || current === null ||
          (!references[current].label && (gap || row || (bare && references[current].standalone)))) {
          count++;
          current = count;
          references[current] = {
            page, line: lineno, column: line.length - line.trimStart().length + 1,
            label, standalone: !!(bare || row), count: 0,
          };
          if (label) numberMap[label] = current;
        }
      }
      gap = false;
      const given = {};
      if (row) {
        let [head, title, year] = row;
        if (!head) { issue('missing', 1, '清单 DOI 栏为空，保留为未核对项。'); continue; }
        if (title) {
          if (title.length > 1200) {
            issue('unsupported', line.split('\t')[0].length + 2, '题名超过 1,200 字符，未作题名比较。');
          } else {
            given.title = title.slice(0, 1200);
          }
        }
        if (year) {
          if (/^\d{4}$/.test(year)) given.year = parseInt(year, 10);
          else issue('unsupported', line.lastIndexOf('\t') + 2, '年份应是四位数，未作年份比较。');
        }
        line = line.split('\t')[0];
      }
      const hits = extract(line, issue);
      if (hits.length > 1 && Object.keys(given).length) {
        issue('unsupported', 1, '同一清单行包含多个编号，未将标题或年份关联到某一个编号。');
        for (const k of Object.keys(given)) delete given[k];
      }
      for (const hit of hits) {
        Object.assign(hit, { page, line: lineno, section, reference: inRefs ? current : null, given: Object.assign({}, given) });
        if (inRefs) {
          const ref = references[current];
          ref.count++;
          hit.reference_label = ref.label;
        }
        entries.push(hit);
      }
    }
  }
  if (!bodyLines && !Object.keys(references).length) {
    for (const h of entries) h.section = 'list';
  }
  for (const ref of Object.values(references)) {
    if (ref.count || ref.rejected) continue;
    if (ref.marker) issues.push(ref.marker);
    else if (ref.label) {
      issues.push({
        kind: 'missing', page: ref.page, line: ref.line, column: ref.column,
        detail: '参考条目 ' + ref.label + ' 未读到支持的 DOI，可能本来就没有 DOI。',
      });
    }
  }
  const grouped = new Map();
  for (const hit of entries) {
    if (!grouped.has(hit.doi)) grouped.set(hit.doi, []);
    grouped.get(hit.doi).push(hit);
  }
  const duplicates = [];
  for (const [doi, group] of grouped) {
    const uniqueRefs = new Map();
    for (const item of group) {
      if (item.reference !== null && !uniqueRefs.has(item.reference)) {
        uniqueRefs.set(item.reference, {
          page: item.page, line: item.line, column: item.column,
          reference: item.reference, reference_label: item.reference_label,
        });
      }
    }
    if (uniqueRefs.size > 1) duplicates.push({ doi, locations: [...uniqueRefs.values()] });
  }
  const summary = {
    mentions: entries.length, unique: grouped.size, duplicate_references: duplicates.length,
    repeated_mentions: [...grouped.values()].filter((g) => g.length > 1).length,
    missing: issues.filter((v) => v.kind === 'missing').length,
    rejected: issues.filter((v) => v.kind === 'rejected').length,
  };
  return { summary, entries, duplicate_references: duplicates, issues };
}

module.exports = { scanPages, identifier };
