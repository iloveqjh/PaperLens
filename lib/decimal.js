'use strict';

// Exact fixed-point decimal built on BigInt. Preserves the written scale so
// values such as 2.13 and 0.55 round-trip and subtraction keeps the operands'
// maximum scale (like Python's Decimal).
const NUM_RE = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[Ee][+-]?\d{1,3})?$/;

function pow10(n) {
  return 10n ** BigInt(n);
}

class Dec {
  constructor(sign, digits, scale) {
    this.sign = digits === 0n ? 0 : sign;
    this.digits = digits < 0n ? -digits : digits;
    this.scale = scale;
  }

  static parse(text) {
    if (typeof text !== 'string' || text.length > 48 || !NUM_RE.test(text)) return null;
    let s = text.trim();
    let sign = 1;
    if (s[0] === '+' || s[0] === '-') {
      if (s[0] === '-') sign = -1;
      s = s.slice(1);
    }
    let exp = 0;
    const e = s.search(/[Ee]/);
    if (e >= 0) {
      exp = parseInt(s.slice(e + 1), 10);
      s = s.slice(0, e);
    }
    const dot = s.indexOf('.');
    let intPart = s, fracPart = '';
    if (dot >= 0) {
      intPart = s.slice(0, dot);
      fracPart = s.slice(dot + 1);
    }
    if (!intPart) intPart = '0';
    const raw = intPart + fracPart;
    if (raw.length > 400) return null;
    let digits = BigInt(raw || '0');
    let scale = fracPart.length - exp;
    if (scale < 0) {
      digits *= pow10(-scale);
      scale = 0;
    }
    if (digits > 0n) {
      // Python accepts up to 24 significant digits and |adjusted exponent| <= 60.
      const sig = raw.replace(/^0+/, '').replace(/0+$/, '');
      const sigLen = sig.length;
      if (sigLen > 24) return null;
      const adjusted = digits.toString().length - scale - 1;
      if (Math.abs(adjusted) > 60) return null;
    }
    return new Dec(sign, digits, scale);
  }

  static zero() {
    return new Dec(0, 0n, 0);
  }

  static fromInt(n) {
    return new Dec(n < 0 ? -1 : 1, BigInt(Math.abs(n)), 0);
  }

  clone() {
    return new Dec(this.sign, this.digits, this.scale);
  }

  isZero() {
    return this.digits === 0n;
  }

  isInteger() {
    if (this.scale === 0) return true;
    return this.digits % pow10(this.scale) === 0n;
  }

  neg() {
    return new Dec(-this.sign, this.digits, this.scale);
  }

  abs() {
    return new Dec(1, this.digits, this.scale);
  }

  normalize() {
    let d = this.digits, s = this.scale;
    while (s > 0 && d % 10n === 0n) {
      d /= 10n;
      s--;
    }
    if (d === 0n) s = 0;
    return new Dec(this.sign, d, s);
  }

  // -normalize().exponent, as used by the table checker.
  places() {
    return this.normalize().scale;
  }

  rescale(scale) {
    if (scale === this.scale) return this.clone();
    if (scale > this.scale) return new Dec(this.sign, this.digits * pow10(scale - this.scale), scale);
    throw new Error('rescale would lose digits');
  }

  add(other) {
    const scale = Math.max(this.scale, other.scale);
    const a = this.rescale(scale).digits * BigInt(this.sign);
    const b = other.rescale(scale).digits * BigInt(other.sign);
    const sum = a + b;
    return new Dec(sum < 0n ? -1 : 1, sum < 0n ? -sum : sum, scale);
  }

  sub(other) {
    return this.add(other.neg());
  }

  mul(other) {
    const prod = this.digits * other.digits;
    return new Dec(this.sign * other.sign, prod, this.scale + other.scale);
  }

  cmp(other) {
    const scale = Math.max(this.scale, other.scale);
    const a = this.rescale(scale).digits * BigInt(this.sign);
    const b = other.rescale(scale).digits * BigInt(other.sign);
    return a < b ? -1 : a > b ? 1 : 0;
  }

  eq(other) {
    return this.cmp(other) === 0;
  }

  // Round to `places` decimals using ROUND_HALF_UP (away from zero on ties).
  quantize(places) {
    if (places >= this.scale) {
      return new Dec(this.sign, this.digits * pow10(places - this.scale), places);
    }
    const drop = this.scale - places;
    const div = pow10(drop);
    let q = this.digits / div;
    const r = this.digits % div;
    if (r * 2n >= div) q += 1n;
    return new Dec(this.sign, q, places);
  }

  // Quotient rounded half-up to `places` decimals. Returns null for zero divisor.
  divRound(other, places) {
    if (other.isZero()) return null;
    const extra = places + 4;
    const num = this.digits * pow10(other.scale + extra);
    const den = other.digits * pow10(this.scale);
    let q = num / den;
    const r = num % den;
    if (r * 2n >= den) q += 1n;
    const sign = this.sign * other.sign;
    const d = new Dec(sign, q, extra);
    return d.quantize(places);
  }

  // Integer part of |this| * 10^places (floor).
  absScaledInt(places) {
    if (places >= this.scale) return this.digits * pow10(places - this.scale);
    return this.digits / pow10(this.scale - places);
  }

  adjusted() {
    if (this.digits === 0n) return 0;
    return this.digits.toString().length - this.scale - 1;
  }

  toNumber() {
    const s = this.toString();
    return Number(s);
  }

  toString() {
    const neg = this.sign < 0 ? '-' : '';
    let d = this.digits.toString();
    if (this.scale === 0) return neg + d;
    if (d.length <= this.scale) d = '0'.repeat(this.scale - d.length + 1) + d;
    const cut = d.length - this.scale;
    return neg + d.slice(0, cut) + '.' + d.slice(cut);
  }

  // Python format(value, 'f') for Decimal: fixed point with the stored scale.
  toFixedString() {
    return this.toString();
  }
}

function gcdBig(a, b) {
  a = a < 0n ? -a : a;
  b = b < 0n ? -b : b;
  while (b) {
    const t = a % b;
    a = b;
    b = t;
  }
  return a || 1n;
}

// Rational representation of a decimal as {num, den} BigInt.
function toFraction(d) {
  let num = d.digits * BigInt(d.sign);
  let den = pow10(d.scale);
  const g = gcdBig(num, den);
  return { num: num / g, den: den / g };
}

function fractionAdd(a, b) {
  const num = a.num * b.den + b.num * a.den;
  const den = a.den * b.den;
  const g = gcdBig(num, den);
  return { num: num / g, den: den / g };
}

function fractionMul(a, b) {
  const num = a.num * b.num;
  const den = a.den * b.den;
  const g = gcdBig(num, den);
  return { num: num / g, den: den / g };
}

function fractionDiv(a, b) {
  const num = a.num * b.den;
  const den = a.den * b.num;
  if (den < 0n) return { num: -num, den: -den };
  const g = gcdBig(num, den);
  return { num: num / g, den: den / g };
}

function fractionSub(a, b) {
  return fractionAdd(a, { num: -b.num, den: b.den });
}

function fractionStr(f) {
  if (f.den === 1n) return f.num.toString();
  return f.num.toString() + '/' + f.den.toString();
}

module.exports = { Dec, toFraction, fractionAdd, fractionSub, fractionMul, fractionDiv, fractionStr, gcdBig, pow10 };
