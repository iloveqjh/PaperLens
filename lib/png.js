'use strict';
const zlib = require('zlib');

const SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

let CRC_TABLE = null;
function crc32(buf) {
  if (!CRC_TABLE) {
    CRC_TABLE = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
      CRC_TABLE[n] = c >>> 0;
    }
  }
  let c = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function decodePNG(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 8 || !buf.subarray(0, 8).equals(SIG)) throw new Error('不是有效的 PNG');
  let pos = 8;
  let ihdr = null, palette = null, idat = [];
  while (pos + 8 <= buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString('ascii', pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    pos += 12 + len;
    if (type === 'IHDR') {
      ihdr = {
        width: data.readUInt32BE(0), height: data.readUInt32BE(4),
        bitDepth: data[8], colorType: data[9], interlace: data[12],
      };
    } else if (type === 'PLTE') {
      palette = data;
    } else if (type === 'IDAT') {
      idat.push(data);
    } else if (type === 'IEND') break;
  }
  if (!ihdr) throw new Error('PNG 缺少 IHDR');
  const { width, height, bitDepth, colorType, interlace } = ihdr;
  if (!width || !height) throw new Error('PNG 尺寸无效');
  if (width * height > 16_000_000) throw new Error('图片超过像素上限');
  if (interlace !== 0) throw new Error('暂不支持隔行 PNG');
  if (bitDepth !== 8 && bitDepth !== 16) throw new Error('暂不支持该 PNG 位深');
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[colorType];
  if (!channels) throw new Error('不支持的 PNG 颜色类型');
  if (colorType === 3 && !palette) throw new Error('PNG 缺少调色板');
  const bytesPerSample = bitDepth / 8;
  const bpp = channels * bytesPerSample;
  const stride = width * bpp;
  const raw = zlib.inflateSync(Buffer.concat(idat),{maxOutputLength:(stride+1)*height});
  if (raw.length < (stride + 1) * height) throw new Error('PNG 数据不完整');
  const prev = new Uint8Array(stride);
  const cur = new Uint8Array(stride);
  const rgb = new Uint8Array(width * height * 3);
  let rp = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[rp++];
    for (let x = 0; x < stride; x++) {
      const v = raw[rp++];
      const a = x >= bpp ? cur[x - bpp] : 0;
      const b = prev[x];
      const c = x >= bpp ? prev[x - bpp] : 0;
      let out;
      switch (filter) {
        case 0: out = v; break;
        case 1: out = (v + a) & 255; break;
        case 2: out = (v + b) & 255; break;
        case 3: out = (v + ((a + b) >> 1)) & 255; break;
        case 4: out = (v + paeth(a, b, c)) & 255; break;
        default: throw new Error('PNG 行滤波类型无效');
      }
      cur[x] = out;
    }
    const base = y * width * 3;
    for (let x = 0; x < width; x++) {
      let r, g, bl;
      const p = x * bpp;
      if (colorType === 0 || colorType === 4) {
        r = g = bl = cur[p];
      } else if (colorType === 2 || colorType === 6) {
        r = cur[p]; g = cur[p + bytesPerSample]; bl = cur[p + 2 * bytesPerSample];
      } else {
        const idx = cur[p];
        r = palette[idx * 3] || 0; g = palette[idx * 3 + 1] || 0; bl = palette[idx * 3 + 2] || 0;
      }
      rgb[base + x * 3] = r; rgb[base + x * 3 + 1] = g; rgb[base + x * 3 + 2] = bl;
    }
    prev.set(cur);
  }
  return { width, height, rgb };
}

function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  data.copy(out, 8);
  const crc = crc32(out.subarray(4, 8 + data.length));
  out.writeUInt32BE(crc, 8 + data.length);
  return out;
}

function encodePNG(width, height, rgb) {
  const stride = width * 3;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    Buffer.from(rgb.buffer, rgb.byteOffset + y * stride, stride).copy(raw, y * (stride + 1) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const idat = zlib.deflateSync(raw, { level: 6 });
  return Buffer.concat([SIG, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
}

function cropResize(img, rect, maxW, maxH) {
  let [x, y, w, h] = rect;
  x = Math.max(0, Math.floor(x)); y = Math.max(0, Math.floor(y));
  w = Math.min(img.width - x, Math.floor(w)); h = Math.min(img.height - y, Math.floor(h));
  if (w <= 0 || h <= 0) throw new Error('裁剪范围无效');
  const scale = Math.min(1, maxW / w, maxH / h);
  const dw = Math.max(1, Math.floor(w * scale)), dh = Math.max(1, Math.floor(h * scale));
  const out = new Uint8Array(dw * dh * 3);
  if (dw === w && dh === h) {
    for (let row = 0; row < h; row++) {
      const src = ((y + row) * img.width + x) * 3;
      out.set(img.rgb.subarray(src, src + w * 3), row * w * 3);
    }
  } else {
    const sx = w / dw, sy = h / dh;
    for (let j = 0; j < dh; j++) {
      const y0 = Math.floor(j * sy), y1 = Math.min(h, Math.max(y0 + 1, Math.floor((j + 1) * sy)));
      for (let i = 0; i < dw; i++) {
        const x0 = Math.floor(i * sx), x1 = Math.min(w, Math.max(x0 + 1, Math.floor((i + 1) * sx)));
        let r = 0, g = 0, b = 0, n = 0;
        for (let yy = y0; yy < y1; yy++) {
          const srcRow = ((y + yy) * img.width + x) * 3;
          for (let xx = x0; xx < x1; xx++) {
            const p = srcRow + xx * 3;
            r += img.rgb[p]; g += img.rgb[p + 1]; b += img.rgb[p + 2]; n++;
          }
        }
        const p = (j * dw + i) * 3;
        out[p] = Math.round(r / n); out[p + 1] = Math.round(g / n); out[p + 2] = Math.round(b / n);
      }
    }
  }
  return { width: dw, height: dh, rgb: out };
}

function jpegSize(buf) {
  if (buf.length < 4 || buf[0] !== 0xFF || buf[1] !== 0xD8) return null;
  let p = 2;
  while (p + 4 <= buf.length) {
    if (buf[p] !== 0xFF) { p++; continue; }
    let marker = buf[p + 1];
    while (marker === 0xFF && p + 2 < buf.length) { p++; marker = buf[p + 1]; }
    if (marker === 0xD8 || marker === 0x01 || (marker >= 0xD0 && marker <= 0xD7)) { p += 2; continue; }
    if (marker === 0xD9 || marker === 0xDA) break;
    if (p + 4 > buf.length) break;
    const len = buf.readUInt16BE(p + 2);
    if (len < 2) break;
    if ((marker >= 0xC0 && marker <= 0xC3) || (marker >= 0xC5 && marker <= 0xC7) ||
        (marker >= 0xC9 && marker <= 0xCB) || (marker >= 0xCD && marker <= 0xCF)) {
      if (p + 9 > buf.length) break;
      return { height: buf.readUInt16BE(p + 5), width: buf.readUInt16BE(p + 7) };
    }
    p += 2 + len;
  }
  return null;
}

function webpSize(buf) {
  if (buf.length < 30 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WEBP') return null;
  const kind = buf.toString('ascii', 12, 16);
  if (kind === 'VP8X') {
    return {
      width: 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16)),
      height: 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16)),
    };
  }
  if (kind === 'VP8 ' && buf.length >= 30) {
    return { width: buf.readUInt16LE(26) & 0x3FFF, height: buf.readUInt16LE(28) & 0x3FFF };
  }
  if (kind === 'VP8L' && buf.length >= 25) {
    const b0 = buf[21], b1 = buf[22], b2 = buf[23], b3 = buf[24];
    const bits = b0 | (b1 << 8) | (b2 << 16) | (b3 << 24);
    return { width: (bits & 0x3FFF) + 1, height: ((bits >> 14) & 0x3FFF) + 1 };
  }
  return null;
}

module.exports = { decodePNG, encodePNG, cropResize, jpegSize, webpSize };
