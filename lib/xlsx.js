'use strict';
const zlib = require('zlib');

function decodeXml(s) {
  return String(s)
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'").replace(/&amp;/g, '&');
}

function readZip(buf) {
  // Locate End Of Central Directory.
  let eocd = -1;
  const min = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= min; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('不是有效的 XLSX 压缩包');
  const count = buf.readUInt16LE(eocd + 10);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  if (count > 6000) throw new Error('工作簿压缩包成员过多');
  const entries = new Map();
  let p = cdOffset;
  let totalUncompressed = 0;
  for (let n = 0; n < count; n++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw new Error('工作簿目录损坏');
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const uncompSize = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOffset = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    totalUncompressed += uncompSize;
    if (totalUncompressed > 150_000_000) throw new Error('工作簿展开超限');
    entries.set(name, { method, compSize, uncompSize, localOffset });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return {
    names: [...entries.keys()],
    has(name) { return entries.has(name); },
    read(name) {
      const e = entries.get(name);
      if (!e) return null;
      const lo = e.localOffset;
      if (lo + 30 > buf.length || buf.readUInt32LE(lo) !== 0x04034b50) throw new Error('工作簿条目损坏');
      const nameLen = buf.readUInt16LE(lo + 26);
      const extraLen = buf.readUInt16LE(lo + 28);
      const start = lo + 30 + nameLen + extraLen;
      const data = buf.subarray(start, start + e.compSize);
      if (e.method === 0) return Buffer.from(data);
      if (e.method === 8) return zlib.inflateRawSync(data,{maxOutputLength:Math.max(1,e.uncompSize)});
      throw new Error('不支持的工作簿压缩方式');
    },
  };
}

function colToIndex(letters) {
  let n = 0;
  for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
}

function parseAttrs(str) {
  const out = {};
  const re = /([\w:.-]+)\s*=\s*("([^"]*)"|'([^']*)')/g;
  let m;
  while ((m = re.exec(str))) out[m[1]] = decodeXml(m[3] !== undefined ? m[3] : m[4]);
  return out;
}

function textOf(xml) {
  let out = '';
  const re = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g;
  let m;
  while ((m = re.exec(xml))) out += decodeXml(m[1]);
  return out;
}

function parseStyles(xml) {
  const dateFmtIds = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 45, 46, 47, 50, 51, 52, 53, 54, 55, 56, 57, 58]);
  const custom = new Map();
  const nf = /<numFmt\b([^>]*)\/?>/g;
  let m;
  while ((m = nf.exec(xml))) {
    const a = parseAttrs(m[1]);
    if (a.numFmtId) custom.set(parseInt(a.numFmtId, 10), a.formatCode || '');
  }
  const xfs = [];
  const xfBlock = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(xml);
  if (xfBlock) {
    const xf = /<xf\b([^>]*?)(?:\/>|>[\s\S]*?<\/xf>)/g;
    while ((m = xf.exec(xfBlock[1]))) {
      const a = parseAttrs(m[1]);
      xfs.push(parseInt(a.numFmtId || '0', 10));
    }
  }
  return xfs.map((id) => {
    if (dateFmtIds.has(id)) return true;
    const code = custom.get(id);
    if (!code) return false;
    const cleaned = code.replace(/"[^"]*"/g, '').replace(/\[[^\]]*\]/g, '').replace(/\\./g, '');
    return /[ymdhs]/i.test(cleaned) && !/^[#0.,%]+$/.test(cleaned);
  });
}

function excelDate(serial) {
  const ms = Math.round((serial - 25569) * 86400 * 1000);
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return String(serial);
  return d.toISOString().slice(0, 10);
}

function parseWorkbook(buf) {
  const zip = readZip(buf);
  const wbName = zip.has('xl/workbook.xml') ? 'xl/workbook.xml' : zip.names.find((n) => /(^|\/)workbook\.xml$/i.test(n));
  if (!wbName) throw new Error('缺少工作簿定义');
  const wbXml = zip.read(wbName).toString('utf8');
  const baseDir = wbName.includes('/') ? wbName.slice(0, wbName.lastIndexOf('/') + 1) : '';
  const relsName = baseDir + '_rels/' + wbName.slice(wbName.lastIndexOf('/') + 1) + '.rels';
  const rels = new Map();
  if (zip.has(relsName)) {
    const relXml = zip.read(relsName).toString('utf8');
    const re = /<Relationship\b([^>]*)\/?>/g;
    let m;
    while ((m = re.exec(relXml))) {
      const a = parseAttrs(m[1]);
      if (a.Id && a.Target) rels.set(a.Id, a.Target);
    }
  }
  let shared = [];
  const ssName = zip.names.find((n) => /(^|\/)sharedStrings\.xml$/i.test(n));
  if (ssName) {
    const ssXml = zip.read(ssName).toString('utf8');
    const re = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
    let m;
    while ((m = re.exec(ssXml))) shared.push(textOf(m[1]));
  }
  let dateStyles = [];
  const stName = zip.names.find((n) => /(^|\/)styles\.xml$/i.test(n));
  if (stName) {
    try { dateStyles = parseStyles(zip.read(stName).toString('utf8')); } catch (_) { dateStyles = []; }
  }
  const sheets = [];
  const sRe = /<sheet\b([^>]*?)\/?>/g;
  let sm;
  while ((sm = sRe.exec(wbXml))) {
    const a = parseAttrs(sm[1]);
    const rid = a['r:id'] || a.id || '';
    let target = rels.get(rid) || '';
    if (!target) {
      const idx = sheets.length + 1;
      target = 'worksheets/sheet' + idx + '.xml';
    }
    if (target.startsWith('/')) target = target.slice(1);
    else if (!target.startsWith('xl/')) target = baseDir + target.replace(/^\.\//, '');
    if (!zip.has(target)) continue;
    const xml = zip.read(target).toString('utf8');
    const rows = parseSheet(xml, shared, dateStyles);
    sheets.push({ title: a.name || ('Sheet' + (sheets.length + 1)), rows });
  }
  return sheets;
}

function parseSheet(xml, shared, dateStyles) {
  const dataBlock = /<sheetData\b[^>]*>([\s\S]*?)<\/sheetData>/.exec(xml);
  if (!dataBlock) return [];
  const body = dataBlock[1];
  const rows = [];
  const rowRe = /<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g;
  let rm;
  let lastRow = 0;
  while ((rm = rowRe.exec(body))) {
    const ra = parseAttrs(rm[1]);
    const rowNum = parseInt(ra.r || String(lastRow + 1), 10);
    while (rows.length < rowNum - 1) rows.push([]);
    const cellsXml = rm[2] || '';
    const row = [];
    const cellRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
    let cm;
    let lastCol = 0;
    while ((cm = cellRe.exec(cellsXml))) {
      const ca = parseAttrs(cm[1]);
      const inner = cm[2] || '';
      const ref = ca.r || '';
      const letters = (ref.match(/^[A-Za-z]+/) || [''])[0];
      const col = letters ? colToIndex(letters) : lastCol + 1;
      lastCol = col;
      const type = ca.t || '';
      const fMatch = /<f\b[^>]*>([\s\S]*?)<\/f>/.exec(inner);
      const vMatch = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(inner);
      let value;
      if (fMatch && fMatch[1].trim()) {
        value = '=' + decodeXml(fMatch[1]);
      } else if (type === 's') {
        const idx = vMatch ? parseInt(vMatch[1], 10) : -1;
        value = idx >= 0 && idx < shared.length ? shared[idx] : '';
      } else if (type === 'inlineStr') {
        const isMatch = /<is\b[^>]*>([\s\S]*?)<\/is>/.exec(inner);
        value = isMatch ? textOf(isMatch[1]) : '';
      } else if (type === 'str') {
        value = vMatch ? decodeXml(vMatch[1]) : '';
      } else if (type === 'b') {
        value = vMatch && vMatch[1].trim() === '1' ? 'TRUE' : 'FALSE';
      } else if (type === 'e') {
        value = vMatch ? decodeXml(vMatch[1]) : '#ERR';
      } else {
        if (vMatch) {
          const raw = decodeXml(vMatch[1]).trim();
          const styleIdx = parseInt(ca.s || '0', 10);
          if (dateStyles[styleIdx] && /^-?\d+(?:\.\d+)?$/.test(raw)) {
            value = excelDate(Number(raw));
          } else {
            value = raw;
          }
        } else {
          value = null;
        }
      }
      while (row.length < col - 1) row.push(null);
      row[col - 1] = value;
      if (value !== null && value !== '') {
        // Track for sparse rows.
      }
    }
    rows[rowNum - 1] = row;
    lastRow = rowNum;
  }
  return rows;
}

function parseDelimited(text, delimiter) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  let i = 0;
  const n = text.length;
  let fieldStarted = false;
  while (i < n) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 2; continue; }
        inQuotes = false; i++; continue;
      }
      field += ch; i++; continue;
    }
    if (ch === '"' && field === '' && !fieldStarted) {
      inQuotes = true; fieldStarted = true; i++; continue;
    }
    if (ch === delimiter) {
      row.push(field); field = ''; fieldStarted = false; i++; continue;
    }
    if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = ''; fieldStarted = false;
      rows.push(row); row = []; i++; continue;
    }
    field += ch; fieldStarted = true; i++;
  }
  if (inQuotes) throw new Error('CSV 引号未闭合');
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  // Drop a single trailing empty row created by a final newline.
  if (rows.length && rows[rows.length - 1].length === 1 && rows[rows.length - 1][0] === '') {
    // csv.reader would not yield an extra row after a trailing newline; our
    // loop already avoids that, so this only removes a real blank last line.
  }
  return rows;
}

module.exports = { parseWorkbook, parseDelimited, decodeXml };
