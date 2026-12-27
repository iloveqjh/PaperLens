'use strict';
const { Dec } = require('./decimal');

const LANCZOS = [
  0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313,
  -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6,
  1.5056327351493116e-7,
];

function logGamma(z) {
  if (z < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * z)) - logGamma(1 - z);
  z -= 1;
  let x = LANCZOS[0];
  for (let i = 1; i < 9; i++) x += LANCZOS[i] / (z + i);
  const t = z + 7.5;
  return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(x);
}

function safe(v) {
  if (Math.abs(v) < 1e-280) return v < 0 ? -1e-280 : 1e-280;
  return v;
}

function betaFraction(a, b, x) {
  let c = 1;
  let d = 1 / safe(1 - ((a + b) * x) / (a + 1));
  let f = d;
  for (let m = 1; m <= 500; m++) {
    const q = a + 2 * m;
    const terms = [(m * (b - m) * x) / ((q - 1) * q), (-(a + m) * (a + b + m) * x) / (q * (q + 1))];
    for (const term of terms) {
      d = 1 / safe(1 + term * d);
      c = safe(1 + term / c);
      const change = d * c;
      f *= change;
      if (Math.abs(change - 1) < 3e-14) return f;
    }
  }
  throw new Error('迭代未收敛，需另行复核');
}

function tTwoSided(t, df) {
  if (!(df > 0 && df <= 100000) || !(Math.abs(t) <= 10000)) throw new Error('t 或自由度超出支持范围');
  if (!t) return 1;
  const a = df / 2, b = 0.5;
  const x = df / (df + t * t), y = (t * t) / (df + t * t);
  const front = Math.exp(logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(y));
  const p = x < (a + 1) / (a + b + 2) ? (front * betaFraction(a, b, x)) / a : 1 - (front * betaFraction(b, a, y)) / b;
  return Math.max(0, Math.min(1, p));
}

const NUM_BOUNDS = /^[+-]?(?:\d{1,12}(?:\.\d{0,12})?|\.\d{1,12})$/;

function bounds(text) {
  if (!NUM_BOUNDS.test(text)) throw new Error('只支持普通十进制数，整数和小数部分各至多 12 位');
  const d = Dec.parse(text);
  if (!d || text.length > 28 || d.scale > 12) throw new Error('请输入有限小数，至多 12 位小数');
  const margin = new Dec(1, 5n, d.scale + 1);
  return [d.sub(margin), d.add(margin)];
}

function fmtG(x) {
  let s = x.toPrecision(7);
  if (s.includes('e')) {
    s = s.replace(/e([+-])(\d)$/, 'e$10$2');
  }
  return s;
}

function testT(t, df, sign, p) {
  const [ta, tb] = bounds(t);
  const [pa, pb] = bounds(p);
  const a = ta.toNumber(), b = tb.toNumber();
  let lower = pa.toNumber(), upper = pb.toNumber();
  const pDec = Dec.parse(p);
  if (pDec.cmp(Dec.zero()) < 0 || pDec.cmp(new Dec(1, 1n, 0)) > 0) {
    throw new Error('p 不在 [0, 1] 内，先回看原文');
  }
  const lo = tTwoSided(Math.max(Math.abs(a), Math.abs(b)), df);
  const hi = tTwoSided(a <= 0 && 0 <= b ? 0 : Math.min(Math.abs(a), Math.abs(b)), df);
  const tests = { '双侧': [lo, hi], '单侧较小尾': [lo / 2, hi / 2], '单侧较大尾': [1 - hi / 2, 1 - lo / 2] };
  if (sign === '<' || sign === '≤' || sign === '<=') { lower = 0; upper = pb.toNumber(); }
  else if (sign === '>' || sign === '≥' || sign === '>=') { lower = pa.toNumber(); upper = 1; }
  else if (sign !== '=') throw new Error('只支持等号或常见不等号');
  const fits = [];
  for (const [label, [x, y]] of Object.entries(tests)) {
    if (y + 1e-8 >= lower && x - 1e-8 <= upper) fits.push(label);
  }
  const detail = `t(${df}) = ${t}，p ${sign} ${p}。计入 t 的末位舍入，双侧 p 约在 ${fmtG(lo)}–${fmtG(hi)}。` +
    (fits.length ? `显示值与${fits.join('、')}相容。` : '按一般未校正 t 检验，单双侧均未对上。');
  return { compatible: fits, two_sided: [lo, hi], alternatives: tests, detail };
}

const FORM = /(?<![a-zA-Z0-9_])t\s*[(（]\s*(?<df>\d{1,6})\s*[)）]\s*[=＝]\s*(?<t>[-+−]?(?:\d{1,5}(?:\.\d{1,9})?|\.\d{1,9}))\s*[,，;；]\s*[pP]\s*(?<sign><=|>=|[<>=≤≥])\s*(?<p>(?:[01](?:\.\d{1,10})?|\.\d{1,10}))(?![a-zA-Z0-9_%×]|\.\d|\s*[×x]\s*10)/gi;

function scan(pages, limit = 300) {
  const checks = [];
  for (let pi = 0; pi < pages.length; pi++) {
    const page = pi + 1;
    const lines = pages[pi].split(/\r\n|\n|\r/);
    for (let li = 0; li < lines.length; li++) {
      const body = lines[li];
      FORM.lastIndex = 0;
      let m;
      while ((m = FORM.exec(body))) {
        if (checks.length >= limit) return { checks, clipped: true };
        try {
          const g = m.groups;
          const res = testT(g.t.replace('−', '-'), parseInt(g.df, 10), g.sign, g.p);
          checks.push(Object.assign({ page, line: li + 1, column: m.index + 1 }, res));
        } catch (e) {
          checks.push({ page, line: li + 1, column: m.index + 1, compatible: null, detail: e.message });
        }
      }
    }
  }
  return { checks, clipped: false };
}

module.exports = { scan, testT, tTwoSided, bounds };
