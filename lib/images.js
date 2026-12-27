'use strict';
const crypto = require('crypto');
const { decodePNG, encodePNG, cropResize, jpegSize, webpSize } = require('./png');

const PIC_CHECK = '先查共享对照、原图与局部放大、同一视场多通道、示意图和标尺。核对原图标签与更正版本。';

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function imageMeta(name, buffer) {
  const ext = (name.match(/\.[^.]+$/) || [''])[0].toLowerCase();
  const base = { name, buffer, ext, digest: sha256(buffer) };
  if (ext === '.png') {
    const img = decodePNG(buffer);
    return Object.assign(base, {
      kind: 'png', width: img.width, height: img.height, rgb: img.rgb,
      pixelDigest: sha256(Buffer.from(img.rgb.buffer, img.rgb.byteOffset, img.rgb.byteLength)),
    });
  }
  if (ext === '.jpg' || ext === '.jpeg') {
    const dim = jpegSize(buffer);
    if (!dim) throw new Error('JPEG 尺寸无法读取');
    return Object.assign(base, { kind: 'jpeg', width: dim.width, height: dim.height });
  }
  if (ext === '.webp') {
    const dim = webpSize(buffer);
    if (!dim) throw new Error('WebP 尺寸无法读取');
    return Object.assign(base, { kind: 'webp', width: dim.width, height: dim.height });
  }
  throw new Error('暂不支持该图片格式');
}

function meanAbsDiff(a, b) {
  let sum = 0;
  const n = a.length;
  for (let i = 0; i < n; i++) sum += Math.abs(a[i] - b[i]);
  return sum / n;
}

function flippedEqual(a, b, w, h, horizontal) {
  if (horizontal) {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const pa = (y * w + x) * 3;
        const pb = (y * w + (w - 1 - x)) * 3;
        if (a[pa] !== b[pb] || a[pa + 1] !== b[pb + 1] || a[pa + 2] !== b[pb + 2]) return false;
      }
    }
    return true;
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const pa = (y * w + x) * 3;
      const pb = ((h - 1 - y) * w + x) * 3;
      if (a[pa] !== b[pb] || a[pa + 1] !== b[pb + 1] || a[pa + 2] !== b[pb + 2]) return false;
    }
  }
  return true;
}

function checks(entries, add) {
  const info = { images: 0, patches: 0, pairs: 0, limits: [], sizes: {}, candidates: 0 };
  const patches = [];
  const media = {};
  let totalPixels = 0;
  for (const file of entries) {
    try {
      if (file.buffer.length > 35_000_000) throw new Error('图片超过文件上限');
      const meta = imageMeta(file.name, file.buffer);
      if (meta.width * meta.height > 16_000_000) throw new Error('图片超过像素上限');
      if (totalPixels + meta.width * meta.height > 44_000_000) {
        info.limits.push('累计解码预算已满，余图未查');
        break;
      }
      totalPixels += meta.width * meta.height;
      info.images++;
      info.sizes[file.name] = [meta.width, meta.height];
      media[file.name] = meta;
      patches.push({
        meta,
        ref: { file: file.name, xywh: [0, 0, meta.width, meta.height], mode: '全图' },
      });
    } catch (e) {
      info.limits.push(file.name + ' ' + String(e.message || e).slice(0, 130));
    }
  }
  info.patches = patches.length;
  let n = 0;
  for (let i = 0; i < patches.length; i++) {
    for (let j = i + 1; j < patches.length; j++) {
      if (n >= 6000 || info.candidates >= 50) {
        info.limits.push('达到图像比较或命中预算，后续图对未查');
        break;
      }
      n++;
      const a = patches[i], b = patches[j];
      let result = null;
      if (a.meta.kind === 'png' && b.meta.kind === 'png') {
        if (a.meta.width === b.meta.width && a.meta.height === b.meta.height) {
          if (a.meta.pixelDigest === b.meta.pixelDigest) {
            result = { exact: true, fact: '解码后 RGB 逐像素一致', rank: 4,
              detail: { exact: true, points: [], matrix: [[1, 0, 0], [0, 1, 0]], inliers: 0, angle: 0, scale: 1 } };
          } else if (flippedEqual(a.meta.rgb, b.meta.rgb, a.meta.width, a.meta.height, true)) {
            result = { exact: false, fact: '解码后 RGB 逐像素一致（水平镜像）', rank: 3,
              detail: { exact: false, points: [], matrix: [[-1, 0, 0], [0, 1, 0]], inliers: 0, angle: 0, scale: 1, mirror: 'horizontal' } };
          } else if (flippedEqual(a.meta.rgb, b.meta.rgb, a.meta.width, a.meta.height, false)) {
            result = { exact: false, fact: '解码后 RGB 逐像素一致（垂直镜像）', rank: 3,
              detail: { exact: false, points: [], matrix: [[1, 0, 0], [0, -1, 0]], inliers: 0, angle: 0, scale: 1, mirror: 'vertical' } };
          } else {
            const mad = meanAbsDiff(a.meta.rgb, b.meta.rgb);
            if (mad <= 1.2) {
              result = { exact: false, fact: `同尺寸图像平均通道差 ${mad.toFixed(2)}，需核对是否重压缩或微调`, rank: 3,
                detail: { exact: false, points: [], matrix: [[1, 0, 0], [0, 1, 0]], inliers: 0, angle: 0, scale: 1, mean_abs_diff: Number(mad.toFixed(3)) } };
            }
          }
        }
      } else if (a.meta.digest === b.meta.digest) {
        result = { exact: false, fact: `文件字节与尺寸一致（${a.meta.kind.toUpperCase()} 未逐像素解码）`, rank: 3,
          detail: { exact: false, points: [], matrix: [[1, 0, 0], [0, 1, 0]], inliers: 0, angle: 0, scale: 1, byte_exact: true } };
      }
      if (!result) continue;
      info.candidates++;
      add({
        kind: '图片对齐', rank: result.rank, fact: result.fact,
        refs: [a.ref, b.ref], detail: result.detail, check: PIC_CHECK,
      });
    }
    if (n >= 6000 || info.candidates >= 50) break;
  }
  info.pairs = n;
  return { info, media };
}

function preview(meta, rect) {
  if (meta.kind === 'png') {
    const crop = cropResize({ width: meta.width, height: meta.height, rgb: meta.rgb }, rect, 640, 460);
    return 'data:image/png;base64,' + encodePNG(crop.width, crop.height, crop.rgb).toString('base64');
  }
  if (meta.buffer.length <= 3_000_000) {
    const mime = meta.kind === 'jpeg' ? 'image/jpeg' : 'image/webp';
    return `data:${mime};base64,` + meta.buffer.toString('base64');
  }
  return '';
}

// Deterministic synthetic texture used by the built-in demo (two identical copies).
function makeDemoTexture(width, height) {
  const rgb = new Uint8Array(width * height * 3);
  let seed = 483;
  function rand() {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dx = x - 220, dy = (y - 145) * 1.32;
      const phase = Math.hypot(dx, dy) + 32 * Math.sin(x / 58 + y / 90) + 16 * Math.sin(y / 36);
      const base = 25 + 194 * Math.pow((Math.cos(phase * 0.133) + 1) / 2, 3);
      let v = base + 22 * rand();
      v = Math.max(0, Math.min(255, Math.round(v)));
      const p = (y * width + x) * 3;
      rgb[p] = v; rgb[p + 1] = v; rgb[p + 2] = v;
    }
  }
  return encodePNG(width, height, rgb);
}

module.exports = { checks, preview, makeDemoTexture, sha256 };
