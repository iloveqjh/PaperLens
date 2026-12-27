'use strict';
const { Dec, toFraction, fractionDiv, fractionStr } = require('./decimal');

const CHECKS = {
  '商值集中': '固定显示五位小数的探索性对照。先验原始商是否相等，再查共同分母、标化和单位，勿称严格恒比。',
  '局部恒差': '要求回到完整范围复算，标出每处例外。先排查基线、坐标、重复绘图和共同对照。',
  '局部恒比': '比值只统计 A 非零的位置。先查单位、归一化、分母、定标系数和文件版本。',
  '同尾配对': '按原坐标核对存储值和显示精度，区分整个数相等、整数不同和补零。检查分度与共同分母。',
  '同值异序': '核对样本 ID、分组、排序与重复值的重数。不要靠重排制造逐行一致。',
};

const AXIS = /(?:time\b|seconds?\b|wavelength|index|dose\b|normalized|时间|序号|浓度|归一|温度|波长|频率|坐标)/i;

function monotone(seq) {
  let up = true, down = true;
  for (let i = 1; i < seq.length; i++) {
    const c = seq[i].cmp(seq[i - 1]);
    if (c < 0) up = false;
    if (c > 0) down = false;
  }
  return up || down;
}

function multisetEqual(a, b) {
  const m = new Map();
  for (const v of a) { const k = v.normalize().toString(); m.set(k, (m.get(k) || 0) + 1); }
  for (const v of b) {
    const k = v.normalize().toString();
    const c = m.get(k);
    if (!c) return false;
    if (c === 1) m.delete(k); else m.set(k, c - 1);
  }
  return m.size === 0;
}

function mostCommon(items) {
  // items: array of [key, value]; returns [value, count] using first-seen tie order.
  const counts = new Map();
  for (const [k, v] of items) {
    const e = counts.get(k);
    if (e) e.count++; else counts.set(k, { v, count: 1 });
  }
  let best = null;
  for (const e of counts.values()) if (!best || e.count > best.count) best = e;
  return best;
}

function signal(a, b) {
  const n = a.length;
  const diffs = [];
  for (let i = 0; i < n; i++) {
    const d = b[i].sub(a[i]);
    diffs.push([d.toString(), d]);
  }
  const best = mostCommon(diffs);
  const offset = best.v, hit = best.count;
  if (hit === n) return null;
  if (hit * 10 >= 9 * n && hit >= 8) {
    const exc = [];
    for (let i = 0; i < n; i++) if (!b[i].sub(a[i]).eq(offset)) exc.push(i + 1);
    return ['局部恒差', `${hit}/${n} 对满足 B − A = ${offset.toString()}`, {
      delta: offset.toString(), exceptions: exc, matched: hit, denominator: n,
    }];
  }
  if (multisetEqual(a, b)) {
    let equal = 0;
    for (let i = 0; i < n; i++) if (a[i].eq(b[i])) equal++;
    return ['同值异序', `${n} 个值及其重数一致，原序不同`, { equal }];
  }
  const valid = [];
  for (let i = 0; i < n; i++) if (!a[i].isZero()) valid.push([i + 1, a[i], b[i]]);
  const m = valid.length;
  if (m >= 6) {
    const distinctX = new Set(valid.map((v) => v[1].normalize().toString())).size;
    if (distinctX >= 5) {
      let vote = 0, den = null, num = null;
      for (const [, x, y] of valid) {
        if (vote === 0) { den = x; num = y; vote = 1; }
        else if (num.mul(x).eq(den.mul(y))) vote++;
        else vote--;
      }
      const exc = [];
      for (const [idx, x, y] of valid) if (!num.mul(x).eq(den.mul(y))) exc.push(idx);
      let zeroOk = true;
      for (let i = 0; i < n; i++) if (a[i].isZero() && !b[i].isZero()) { zeroOk = false; break; }
      if (!exc.length && zeroOk) return null;
      if (m >= 9 && !num.isZero() && (m - exc.length) * 10 >= 9 * m) {
        const coef = fractionStr(fractionDiv(toFraction(num), toFraction(den)));
        const zeroA = [];
        for (let i = 0; i < n; i++) if (a[i].isZero()) zeroA.push(i + 1);
        return ['局部恒比', `${m - exc.length}/${m} 对非零分母满足 B/A = ${coef}，另有 ${n - m} 对 A 为零`, {
          ratio: coef, exceptions: exc, matched: m - exc.length, denominator: m, zero_a: zeroA,
        }];
      }
      if (m >= 6 && m <= 240) {
        const shown = [];
        for (const [idx, x, y] of valid) {
          const q = y.divRound(x, 5);
          if (q) shown.push([idx, q]);
        }
        const bestQ = mostCommon(shown.map(([idx, q]) => [q.toString(), q]));
        const numer = bestQ.count, value = bestQ.v;
        const absVal = value.abs().toNumber();
        if (numer >= 6 && numer * 5 >= 4 * m && absVal >= 0.01 && absVal <= 100) {
          const excluded = [];
          for (const [idx, q] of shown) if (!q.eq(value)) excluded.push(idx);
          const zeroA = [];
          for (let i = 0; i < n; i++) if (a[i].isZero()) zeroA.push(i + 1);
          return ['商值集中', `${numer}/${m} 对非零分母的 B/A 四舍五入到五位小数后为 ${value.toString()}，未据此判定精确相等`, {
            ratio_rounded: value.toString(), ratio_places: 5, exceptions: excluded, denominator: m,
            matched: numer, zero_a: zeroA,
          }];
        }
      }
    }
  }
  if (n < 10) return null;
  let d = 0;
  for (const v of a.concat(b)) d = Math.max(d, v.places());
  if (!(d >= 1 && d <= 8)) return null;
  const scale = 10n ** BigInt(d);
  const ax = [], bx = [];
  for (const v of a) ax.push(v.absScaledInt(d) % scale);
  for (const v of b) bx.push(v.absScaledInt(d) % scale);
  if (Math.min(new Set(ax.map(String)).size, new Set(bx.map(String)).size) < 4) return null;
  const exc = [];
  for (let i = 0; i < n; i++) if (ax[i] !== bx[i]) exc.push(i + 1);
  let distinct = 0, same = 0;
  for (let i = 0; i < n; i++) {
    if (a[i].eq(b[i])) same++;
    if (ax[i] === bx[i]) {
      const xi = a[i].absScaledInt(0), yi = b[i].absScaledInt(0);
      if (xi !== yi) distinct++;
    }
  }
  if (exc.length * 10 <= n && distinct >= 5) {
    return ['同尾配对', `${n - exc.length}/${n} 对在 ${d} 位小数网格上小数部分相同，其中 ${distinct} 对整数部分不同，${same} 对整值相等`, {
      places: d, exceptions: exc, matched: n - exc.length, denominator: n, equal: same, different_integer: distinct,
    }];
  }
  return null;
}

class Nearby {
  constructor(emit, info) {
    this.rows = new Map();
    this.emit = emit;
    this.info = info;
    this.total = 0;
    this.comparisons = 0;
    this.limited = false;
  }

  add(loc, seq) {
    const n = seq.length;
    if (n < 6 || n > 1200 || monotone(seq) || this.limited) return;
    const key = loc.axis + '|' + n;
    let recent = this.rows.get(key);
    if (!recent) { recent = []; this.rows.set(key, recent); }
    for (const [prev, old] of recent) {
      if (this.total + n > 1500000) {
        this.info.limits.push('局部配对达到 150 万位置预算，精确全段检索另计');
        this.limited = true;
        return;
      }
      this.total += n;
      this.comparisons++;
      const hit = signal(old, seq);
      if (!hit) continue;
      let [name, fact, data] = hit;
      let rank = (name === '同值异序' || name === '同尾配对' || name === '商值集中') ? 2 : 3;
      if (AXIS.test(prev.label + ' ' + loc.label)) rank = 1;
      const exc = data.exceptions || [];
      if (exc.length) {
        fact += '。段内例外序号 ' + exc.slice(0, 8).join(', ') + (exc.length > 8 ? ' 等' : '');
      }
      this.emit(name, rank, fact, [prev, loc], Object.assign({
        n, A: old.map((v) => v.toString()), B: seq.map((v) => v.toString()),
      }, data));
    }
    recent.push([loc, seq]);
    if (recent.length > 5) recent.shift();
  }
}

module.exports = { CHECKS, Nearby, signal, monotone };
