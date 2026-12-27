'use strict';
const zlib = require('zlib');

const CP1252 = {
  0x80: '\u20AC', 0x82: '\u201A', 0x83: '\u0192', 0x84: '\u201E', 0x85: '\u2026', 0x86: '\u2020',
  0x87: '\u2021', 0x88: '\u02C6', 0x89: '\u2030', 0x8A: '\u0160', 0x8B: '\u2039', 0x8C: '\u0152',
  0x8E: '\u017D', 0x91: '\u2018', 0x92: '\u2019', 0x93: '\u201C', 0x94: '\u201D', 0x95: '\u2022',
  0x96: '\u2013', 0x97: '\u2014', 0x98: '\u02DC', 0x99: '\u2122', 0x9A: '\u0161', 0x9B: '\u203A',
  0x9C: '\u0153', 0x9E: '\u017E', 0x9F: '\u0178',
};

function decodeWinAnsi(bytes) {
  let s = '';
  for (const b of bytes) s += CP1252[b] || String.fromCharCode(b);
  return s;
}

function parseCMaps(texts) {
  const map1 = new Map(), map2 = new Map();
  for (const text of texts) {
    if (!/beginbfchar|beginbfrange/.test(text)) continue;
    const charRe = /beginbfchar([\s\S]*?)endbfchar/g;
    let m;
    while ((m = charRe.exec(text))) {
      const re = /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g;
      let r;
      while ((r = re.exec(m[1]))) {
        const src = r[1].toLowerCase(), dst = r[2];
        const uni = hexToUnicode(dst);
        if (src.length <= 2) map1.set(parseInt(src, 16), uni);
        else map2.set(parseInt(src, 16), uni);
      }
    }
    const rangeRe = /beginbfrange([\s\S]*?)endbfrange/g;
    while ((m = rangeRe.exec(text))) {
      const re = /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g;
      let r;
      while ((r = re.exec(m[1]))) {
        const lo = parseInt(r[1], 16), hi = parseInt(r[2], 16);
        let base = hexToUnicode(r[3]);
        const wide = r[1].length > 2;
        const map = wide ? map2 : map1;
        if (hi - lo > 65535) continue;
        for (let c = lo; c <= hi; c++) {
          if (!base) break;
          const last = base.charCodeAt(base.length - 1);
          map.set(c, base.slice(0, -1) + String.fromCharCode(last + (c - lo)));
        }
      }
    }
  }
  return { map1, map2 };
}

function hexToUnicode(hex) {
  let s = '';
  for (let i = 0; i + 3 < hex.length + 1; i += 4) {
    const part = hex.slice(i, i + 4);
    if (!part) break;
    s += String.fromCharCode(parseInt(part.padEnd(4, '0'), 16));
  }
  return s;
}

function decodeBytes(bytes, cmaps) {
  if (!bytes.length) return '';
  if (cmaps.map2.size) {
    let hit = 0;
    const pairs = Math.floor(bytes.length / 2);
    for (let i = 0; i < pairs * 2; i += 2) if (cmaps.map2.has((bytes[i] << 8) | bytes[i + 1])) hit++;
    if (pairs && hit / pairs >= 0.7) {
      let s = '';
      for (let i = 0; i + 1 < bytes.length; i += 2) {
        const code = (bytes[i] << 8) | bytes[i + 1];
        s += cmaps.map2.get(code) || decodeWinAnsi([bytes[i], bytes[i + 1]]);
      }
      return s;
    }
  }
  if (cmaps.map1.size) {
    let hit = 0;
    for (const b of bytes) if (cmaps.map1.has(b)) hit++;
    if (hit / bytes.length >= 0.5) {
      let s = '';
      for (const b of bytes) s += cmaps.map1.get(b) || decodeWinAnsi([b]);
      return s;
    }
  }
  return decodeWinAnsi(bytes);
}

function parseLiteral(buf, start) {
  // buf[start] === '(' ; returns [bytes, nextIndex]
  const out = [];
  let depth = 1;
  let i = start + 1;
  while (i < buf.length && depth > 0) {
    let c = buf[i++];
    if (c === 0x5C) { // backslash
      if (i >= buf.length) break;
      const n = buf[i++];
      if (n === 0x6E) out.push(10);
      else if (n === 0x72) out.push(13);
      else if (n === 0x74) out.push(9);
      else if (n === 0x62) out.push(8);
      else if (n === 0x66) out.push(12);
      else if (n === 0x28) out.push(40);
      else if (n === 0x29) out.push(41);
      else if (n === 0x5C) out.push(92);
      else if (n === 0x0D) { if (buf[i] === 0x0A) i++; }
      else if (n === 0x0A) { /* line continuation */ }
      else if (n >= 0x30 && n <= 0x37) {
        let oct = n - 0x30;
        for (let k = 0; k < 2 && i < buf.length && buf[i] >= 0x30 && buf[i] <= 0x37; k++) {
          oct = oct * 8 + (buf[i++] - 0x30);
        }
        out.push(oct & 255);
      } else out.push(n);
    } else if (c === 0x28) {
      depth++; out.push(c);
    } else if (c === 0x29) {
      depth--;
      if (depth > 0) out.push(c);
    } else {
      out.push(c);
    }
  }
  return [Buffer.from(out), i];
}

function parseHexString(buf, start) {
  let i = start + 1, hex = '';
  while (i < buf.length && buf[i] !== 0x3E) {
    const c = buf[i++];
    if ((c >= 48 && c <= 57) || (c >= 65 && c <= 70) || (c >= 97 && c <= 102)) hex += String.fromCharCode(c);
  }
  if (hex.length % 2) hex += '0';
  return [Buffer.from(hex, 'hex'), i + 1];
}

function extractContentText(content, cmaps) {
  const text = content.toString('latin1');
  let out = '';
  let pending = [];
  let arrayStrings = null;
  let i = 0;
  const n = text.length;
  function flushNewline() {
    if (out && !out.endsWith('\n')) out += '\n';
  }
  function emitBytes(bytes) {
    const s = decodeBytes(bytes, cmaps);
    if (s) out += s;
  }
  while (i < n) {
    const ch = text[i];
    if (ch === '(') {
      const [bytes, next] = parseLiteral(content, i);
      if (arrayStrings) arrayStrings.push({ bytes });
      else pending.push(bytes);
      i = next;
      continue;
    }
    if (ch === '<' && text[i + 1] !== '<') {
      const [bytes, next] = parseHexString(content, i);
      if (arrayStrings) arrayStrings.push({ bytes });
      else pending.push(bytes);
      i = next;
      continue;
    }
    if (ch === '[') {
      arrayStrings = [];
      i++;
      continue;
    }
    if (ch === ']') {
      if (arrayStrings) {
        pending.push({ array: arrayStrings });
        arrayStrings = null;
      }
      i++;
      continue;
    }
    if (arrayStrings) {
      if (ch === '-' || (ch >= '0' && ch <= '9')) {
        const m = /^[-+]?\d*\.?\d+/.exec(text.slice(i));
        if (m) {
          arrayStrings.push({ num: parseFloat(m[0]) });
          i += m[0].length;
          continue;
        }
      }
      i++;
      continue;
    }
    if (/[A-Za-z'"*]/.test(ch)) {
      let j = i;
      while (j < n && /[A-Za-z*"']/.test(text[j])) j++;
      const op = text.slice(i, j);
      i = j;
      if (op === 'Tj' || op === "'" || op === '"') {
        if (op === "'" || op === '"') flushNewline();
        for (const p of pending) if (Buffer.isBuffer(p)) emitBytes(p);
        pending = [];
      } else if (op === 'TJ') {
        for (const p of pending) {
          if (Buffer.isBuffer(p)) emitBytes(p);
          else if (p && p.array) {
            for (const item of p.array) {
              if (item.bytes) emitBytes(item.bytes);
              else if (item.num !== undefined && item.num <= -180) out += ' ';
            }
          }
        }
        pending = [];
      } else if (op === 'Td' || op === 'TD' || op === 'Tm' || op === 'T*' || op === 'ET') {
        if (out && !out.endsWith('\n')) out += '\n';
      }
      continue;
    }
    i++;
  }
  return out;
}

function ascii85Decode(buf) {
  let s = buf.toString('latin1').replace(/\s+/g, '');
  if (s.startsWith('<~')) s = s.slice(2);
  const end = s.indexOf('~>');
  if (end >= 0) s = s.slice(0, end);
  const out = [];
  let group = [];
  for (const ch of s) {
    if (ch === 'z' && group.length === 0) { out.push(0, 0, 0, 0); continue; }
    const code = ch.charCodeAt(0) - 33;
    if (code < 0 || code > 84) continue;
    group.push(code);
    if (group.length === 5) {
      let v = 0;
      for (const g of group) v = v * 85 + g;
      out.push((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255);
      group = [];
    }
  }
  if (group.length) {
    const n = group.length;
    while (group.length < 5) group.push(84);
    let v = 0;
    for (const g of group) v = v * 85 + g;
    const bytes = [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
    for (let i = 0; i < n - 1; i++) out.push(bytes[i]);
  }
  return Buffer.from(out);
}

function decodeStream(rawData, dict) {
  const filters = [];
  const arr = /\/Filter\s*\[([^\]]*)\]/.exec(dict);
  if (arr) {
    for (const m of arr[1].matchAll(/\/([A-Za-z0-9]+)/g)) filters.push(m[1]);
  } else {
    const one = /\/Filter\s*\/([A-Za-z0-9]+)/.exec(dict);
    if (one) filters.push(one[1]);
  }
  let data = rawData;
  for (const f of filters) {
    if (f === 'ASCII85Decode') data = ascii85Decode(data);
    else if (f === 'ASCIIHexDecode') {
      let hex = data.toString('latin1').replace(/[^0-9a-fA-F]/g, '');
      if (hex.length % 2) hex += '0';
      data = Buffer.from(hex, 'hex');
    } else if (f === 'FlateDecode') {
      try { data = zlib.inflateSync(data,{maxOutputLength:24000000}); } catch (_) {
        try { data = zlib.inflateRawSync(data,{maxOutputLength:24000000}); } catch (_) { return null; }
      }
    } else {
      return null;
    }
  }
  return data;
}

function extractPdf(buffer) {
  const warnings = [];
  const raw = buffer.toString('latin1');
  if (!raw.slice(0, 1024).includes('%PDF')) throw new Error('不是有效的 PDF 文件');
  const streams = [];
  let pos = 0;
  while (pos < raw.length) {
    const s = raw.indexOf('stream', pos);
    if (s < 0) break;
    let dataStart = s + 6;
    if (raw[dataStart] === '\r' && raw[dataStart + 1] === '\n') dataStart += 2;
    else if (raw[dataStart] === '\n' || raw[dataStart] === '\r') dataStart += 1;
    const e = raw.indexOf('endstream', dataStart);
    if (e < 0) break;
    const dictStart = Math.max(0, s - 600);
    const dict = raw.slice(dictStart, s);
    const rawData = buffer.subarray(dataStart, e);
    pos = e + 9;
    if (/\/Subtype\s*\/Image|\/DCTDecode|\/JPXDecode|\/CCITTFaxDecode/.test(dict)) continue;
    let data = null;
    if (/\/Filter/.test(dict)) data = decodeStream(rawData, dict);
    else data = rawData;
    if (data) streams.push(data);
  }
  const cmapTexts = streams.filter((b) => /beginbfchar|beginbfrange/.test(b.toString('latin1'))).map((b) => b.toString('latin1'));
  const cmaps = parseCMaps(cmapTexts);
  let text = '';
  for (const st of streams) {
    const s = st.toString('latin1');
    if (!/\bTj\b|\bTJ\b|\)\s*'|\)\s*"/.test(s)) continue;
    text += extractContentText(st, cmaps);
  }
  text = text.replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (text.replace(/\s+/g, '').length < 20) {
    warnings.push('未从 PDF 提取到足够的文字层，可能为扫描件、加密或特殊编码；请改用 TXT/Markdown 或桌面版。');
    return { pages: [''], warnings };
  }
  warnings.push('网页版按 PDF 文字层整份提取，页码统一记为第 1 页，行号按提取文本计。');
  return { pages: [text], warnings };
}

module.exports = { extractPdf };
