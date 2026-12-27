'use strict';
const crypto = require('crypto');
const { Dec, toFraction, fractionSub, fractionMul, fractionStr } = require('./decimal');
const { CHECKS, Nearby } = require('./patterns');
const { parseWorkbook, parseDelimited } = require('./xlsx');

const NOTE = Object.assign({}, CHECKS, {
  '平移': '先排除基线扣除、传感器校正及同一组的派生列。核对两个标签是否声称独立测量。',
  '重复': '先核对共享对照、同一批样本重新绘图、重复导出、时间轴与技术重复。',
  '比例': '先排除单位转换、面积归一化、标准曲线和百分比换算。',
  '线性变换': '查明是否为标准曲线、校正或单位换算。两列的因果方向不能单靠拟合确定。',
  '等差': '先查时间、梯度、坐标轴和模拟值，孤立等差不升级。',
  '同尾': '检查保留位数、取整、计量步长和固定分母。数值尾数不等于仪器精度。',
  '公式引用': '先读公式。归一化、单位换算和统计汇总都可产生合法引用。检查该列是否被称为独立原测量。',
});

const NUM_RE = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[Ee][+-]?\d{1,3})?$/;

function colLetter(n) {
  let s = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function colIndex(letters) {
  let n = 0;
  for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
}

function parseNum(x) {
  if (typeof x !== 'string') return null;
  const t = x.trim();
  if (!t || t.length > 48 || !NUM_RE.test(t)) return null;
  try {
    const d = Dec.parse(t);
    if (!d) return null;
    if (Math.abs(d.adjusted()) > 60) return null;
    return d;
  } catch (_) { return null; }
}

function translateFormula(formula, originRow, originCol) {
  const targetRow = 400000, targetCol = 3406; // DZZ
  const dr = targetRow - originRow, dc = targetCol - originCol;
  return formula.replace(/(\$?)([A-Z]{1,3})(\$?)(\d+)/g, (m, absC, letters, absR, rowStr) => {
    let c = colIndex(letters), r = parseInt(rowStr, 10);
    if (!absC) c += dc;
    if (!absR) r += dr;
    if (c < 1 || r < 1) return m;
    return absC + colLetter(c) + absR + r;
  });
}

function loadSheets(file, info) {
  const ext = file.ext;
  if (ext === '.csv' || ext === '.tsv') {
    if (file.buffer.length > 35_000_000) throw new Error('表格超过 35 MB');
    let text = file.buffer.toString('utf8');
    if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
    if (text.includes('\u0000')) throw new Error('检测到二进制内容，请使用 UTF-8 CSV/TSV');
    return [{ title: '文本', rows: parseDelimited(text, ext === '.tsv' ? '\t' : ',') }];
  }
  const sheets = parseWorkbook(file.buffer);
  const out = [];
  for (const sh of sheets) {
    const maxRow = sh.rows.length;
    let maxCol = 0;
    for (const r of sh.rows) if (r && r.length > maxCol) maxCol = r.length;
    if (maxCol > 2500 || maxRow > 300000) {
      info.limits.push(sh.title + ' 超出行列上限');
      continue;
    }
    out.push(sh);
  }
  return out;
}

function inspectTables(files, add) {
  const info = { sheets: 0, values: 0, runs: 0, axis_like: 0, formulas: 0, limits: [], table_files: 0 };
  const signatures = new Map();
  const perKind = new Map();

  function emit(key, score, reason, refs, details) {
    perKind.set(key, (perKind.get(key) || 0) + 1);
    if (perKind.get(key) <= 80) {
      add({ kind: key, rank: score, fact: reason, check: NOTE[key], refs, detail: details });
    }
  }
  const near = new Nearby(emit, info);

  function run(seq, name, sheet, axis, k, start, head) {
    const n = seq.length;
    if (n < 6) return;
    info.runs++;
    const distinct = new Set(seq.map((v) => v.normalize().toString())).size;
    if (distinct < 5) return;
    const cell = (i) => (axis === '列' ? colLetter(k) + i : colLetter(i) + k);
    const loc = { file: name, sheet, area: cell(start) + ':' + cell(start + n - 1), label: head, axis };
    const diff = seq[1].sub(seq[0]);
    let arithmetic = true;
    for (let i = 1; i < n - 1; i++) if (!seq[i + 1].sub(seq[i]).eq(diff)) { arithmetic = false; break; }
    if (arithmetic) {
      info.axis_like++;
      if (n <= 60 && !diff.isInteger() && !/(?:time|dose|index|no\.?|编号|时间|浓度|梯度|min\b|wavelength|frequency)/i.test(head)) {
        emit('等差', 1, `${n} 个连续数，公差 ${diff.toString()}`, [loc], { n, A: seq.map((v) => v.toString()) });
      }
      return;
    }
    if (n >= 12 && n <= 3000) {
      const places = [];
      for (const v of seq) places.push(v.places());
      const bestP = mostCommonNumeric(places);
      const place = bestP.v, num = bestP.count;
      if (place >= 1 && place <= 6 && num === n) {
        const digits = [];
        for (const v of seq) digits.push(Number(v.absScaledInt(place) % 10n));
        const bestD = mostCommonNumeric(digits);
        const d = bestD.v, f = bestD.count;
        if (f / n >= 0.8) {
          const hist = {};
          const counts = new Map();
          for (const dg of digits) counts.set(dg, (counts.get(dg) || 0) + 1);
          for (const [k2, c] of counts) hist[String(k2)] = c;
          emit('同尾', 2, `${f}/${n} 个数的小数第 ${place} 位为 ${d}`, [loc], { n, histogram: hist, A: seq.map((v) => v.toString()) });
        }
      }
    }
    if (n > 150000) {
      info.limits.push(`${sheet} ${loc.area} 超过 150000 个连续值`);
      return;
    }
    near.add(loc, seq);

    let anchor = null;
    for (const x of seq) if (!x.eq(seq[0])) { anchor = x.sub(seq[0]); break; }
    if (!anchor || anchor.isZero()) return;
    const norm = [];
    for (const v of seq) {
      const ratio = v.sub(seq[0]).toNumber() / anchor.toNumber();
      const r = Math.round(ratio * 1e9) / 1e9;
      norm.push(String(r === 0 ? 0 : r));
    }
    const key = n + '|' + crypto.createHash('sha256').update(norm.join(',')).digest('hex').slice(0, 32);
    if (!signatures.has(key)) {
      signatures.set(key, { loc, seq, anchor });
      return;
    }
    const { loc: orig, seq: xs, anchor: den } = signatures.get(key);
    for (let i = 0; i < n; i++) {
      if (!xs[i].sub(xs[0]).mul(anchor).eq(seq[i].sub(seq[0]).mul(den))) return;
    }
    const offset = seq[0].sub(xs[0]);
    let kind;
    if (anchor.eq(den)) kind = offset.isZero() ? '重复' : '平移';
    else if (seq[0].mul(den).eq(xs[0].mul(anchor))) kind = '比例';
    else kind = '线性变换';
    const m = fractionDivSafe(toFraction(anchor), toFraction(den));
    const b = fractionSub(toFraction(seq[0]), fractionMul(m, toFraction(xs[0])));
    const why = {
      '重复': 'B = A',
      '平移': `B − A = ${offset.toString()}`,
      '比例': `B = (${fractionStr(m)}) × A`,
      '线性变换': `B = (${fractionStr(m)}) × A + (${fractionStr(b)})`,
    }[kind];
    let rank = (n < 8 || kind === '比例') ? 3 : 5;
    if (/(?:time\b|temp\b|nm\b|wavelength|wavenumbers?\b|δ\s*\(ppm\)|frequency|normalized|index|时间|序号|编号|浓度|温度|波长|频率|归一)/i.test(head + ' ' + orig.label)) rank = 1;
    let extra = '';
    if (kind === '重复' && isMonotone(seq)) {
      rank = 1; extra = '，单调序列，先查共用坐标';
    } else if (kind === '重复' && !(head && orig.label) && n >= 64) {
      rank = 2; extra = '，长列缺少标签，先核对数据布局';
    } else if (rank === 1) extra = '，表头提示坐标或派生量';
    emit(kind, rank, `${n}/${n} 对数据满足 ${why}${extra}`, [orig, loc], {
      n, A: xs.map((v) => v.toString()), B: seq.map((v) => v.toString()),
      slope: fractionStr(m), intercept: fractionStr(b),
    });
  }

  function handle(rows, name, title) {
    info.sheets++;
    const active = new Map();
    const heads = new Map();
    const form = new Map();
    let seen = 0;

    function end(j) {
      if (!active.has(j)) return;
      const { start, seq, h } = active.get(j);
      active.delete(j);
      run(seq, name, title, '列', j, start, h);
    }
    function stopFormula(j) {
      if (!form.has(j)) return;
      const f = form.get(j);
      form.delete(j);
      if (f.last - f.ini + 1 >= 5) {
        emit('公式引用', 2, `${f.last - f.ini + 1} 行沿用同一相对引用公式，未执行公式`,
          [{ file: name, sheet: title, area: `${colLetter(j)}${f.ini}:${colLetter(j)}${f.last}`, label: f.h, axis: '列' }],
          { first: f.first, last: f.final, n: f.last - f.ini + 1 });
      }
    }

    for (let i = 1; i <= rows.length; i++) {
      const row = rows[i - 1] || [];
      seen += row.length;
      if (seen > 1800000 || info.values >= 1200000 || row.length > 2500) {
        info.limits.push(title + ' 超出单页或批次数值上限');
        break;
      }
      let line = [];
      let h = '';
      const present = new Set();
      const formcols = new Set();
      const len = row.length;
      for (let j = 1; j <= len + 1; j++) {
        const v = j <= len ? row[j - 1] : null;
        const val = parseNum(v);
        if (val !== null) {
          present.add(j);
          info.values++;
          line.push(val);
          if (!active.has(j)) active.set(j, { start: i, seq: [], h: heads.get(j) || '' });
          active.get(j).seq.push(val);
        } else {
          if (line.length >= 6) run(line, name, title, '行', i, j - line.length, h);
          line = [];
          if (typeof v === 'string' && v.trim()) {
            if (v.startsWith('=')) {
              info.formulas++;
              if (v.length < 350 && /\$?[A-Z]{1,3}\$?\d+/.test(v)) {
                const posCol = j, posRow = i;
                let shape;
                try { shape = translateFormula(v, posRow, posCol); } catch (_) { shape = v; }
                if (form.has(j) && form.get(j).shape !== shape) stopFormula(j);
                if (!form.has(j)) form.set(j, { ini: i, last: i, shape, first: v, final: v, h: heads.get(j) || '' });
                const f = form.get(j);
                f.last = i; f.final = v;
                formcols.add(j);
              }
            } else {
              h = v.trim().slice(0, 100);
              heads.set(j, h);
            }
          }
        }
      }
      for (const j of [...active.keys()]) if (!present.has(j)) end(j);
      for (const j of [...form.keys()]) if (!formcols.has(j)) stopFormula(j);
    }
    for (const j of [...active.keys()]) end(j);
    for (const j of [...form.keys()]) stopFormula(j);
  }

  for (const file of files) {
    try {
      const pre = info.sheets;
      const sheets = loadSheets(file, info);
      for (const sh of sheets) {
        handle(sh.rows, file.name, sh.title);
        if (info.values >= 1200000) break;
      }
      info.table_files += info.sheets > pre ? 1 : 0;
    } catch (e) {
      info.limits.push(file.name + ' ' + String(e.message || e).slice(0, 250));
    }
    if (info.values >= 1200000) {
      info.limits.push('达到 120 万数值预算，余表未查');
      break;
    }
  }
  info.nearby_pairs = near.comparisons;
  info.nearby_positions = near.total;
  info.candidates = {};
  for (const [k, c] of perKind) info.candidates[k] = c;
  for (const [k, c] of perKind) if (c > 80) info.limits.push(`${k} 仅保留前 80/${c} 条`);
  return info;
}

function fractionDivSafe(a, b) {
  const num = a.num * b.den, den = a.den * b.num;
  const sign = den < 0n ? -1n : 1n;
  const absDen = den < 0n ? -den : den;
  let x = num < 0n ? -num : num, y = absDen;
  while (y) { const t = x % y; x = y; y = t; }
  const g = x || 1n;
  const n = (num / g) * sign, d = absDen / g;
  return { num: n, den: d };
}

function mostCommonNumeric(arr) {
  const m = new Map();
  let best = null;
  for (const v of arr) {
    const e = m.get(v);
    if (e) e.count++; else m.set(v, { v, count: 1 });
  }
  for (const e of m.values()) if (!best || e.count > best.count) best = e;
  return best;
}

function isMonotone(seq) {
  let up = true, down = true;
  for (let i = 1; i < seq.length; i++) {
    const c = seq[i].cmp(seq[i - 1]);
    if (c < 0) up = false;
    if (c > 0) down = false;
  }
  return up || down;
}

module.exports = { inspectTables, colLetter, colIndex, NOTE, parseNum };
