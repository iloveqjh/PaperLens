'use strict';
const MiB = 1024 * 1024;
const minute = 60_000;

// Each key's window starts with its first request. Expiry follows insertion order.
function rate(max, period, message) {
  const counts = new Map();
  return (key, now, reject) => {
    for (const [id, row] of counts) {
      if (row.until > now) break;
      counts.delete(id);
    }
    let row = counts.get(key);
    if (!row) {
      if (counts.size >= 4096) reject(503, '当前访问人数较多，请稍后重试。', 10);
      row = {count: 0, until: now + period};
      counts.set(key, row);
    }
    if (row.count >= max) reject(429, message, Math.ceil((row.until - now) / 1000));
    row.count++;
  };
}

function createLimits(env = process.env, {clock = () => performance.now(), rss = process.memoryUsage.rss} = {}) {
  function setting(key, fallback, max = 100_000) {
    const n = Number(env[key] || fallback);
    if (!Number.isInteger(n) || n < 1 || n > max) throw Error(key + ' 应为 1 到 ' + max + ' 的整数。');
    return n;
  }
  const connections = setting('PL_MAX_CONNECTIONS', 128, 8192);
  const downloads = setting('PL_MAX_STATIC', 32, 8192);
  const uploads = setting('PL_MAX_UPLOADS', 2, 32);
  const authJobs = setting('PL_MAX_AUTH', 2, 32);
  const budget = setting('PL_BODY_BUDGET_MB', 48, 8192) * MiB;
  const memory = setting('PL_MAX_RSS_MB', 640) * MiB;
  const site = rate(setting('PL_RATE_TOTAL', 2400), minute, '本站请求过多，请稍后重试。');
  const address = rate(setting('PL_RATE_PER_IP', 480), minute, '访问过于频繁，请稍后重试。');
  const auth = rate(setting('PL_RATE_AUTH', 60), minute, '账户服务繁忙，请稍后重试。');
  const login = rate(setting('PL_RATE_LOGIN', 12), minute, '登录尝试过多，请稍后再试。');
  const register = rate(setting('PL_RATE_REGISTER', 5), 10 * minute, '注册尝试过多，请稍后再试。');
  let reserved = 0, streaming = 0, uploading = 0, signing = 0;

  function configure(server) {
    server.maxConnections = connections;
    server.maxRequestsPerSocket = 256;
    server.headersTimeout = 12_000;
    server.requestTimeout = 120_000;
    server.timeout = 90_000;
    server.keepAliveTimeout = 5_000;
  }

  function enter(req, res, ip, route) {
    const post = req.method === 'POST';
    function reject(status, message, retry) {
      if (post) res.shouldKeepAlive = false;
      if (retry) res.setHeader?.('Retry-After', String(retry));
      throw Object.assign(new Error(message), {status});
    }
    const now = clock();
    address(ip, now, reject);
    site('all', now, reject);

    const file = req.method === 'GET' && (route.startsWith('/zh/') || route === '/api/directory');
    const upload = post && (route === '/api/analyze' || route === '/api/report-pptx');
    const account = post && (route === '/api/login' || route === '/api/register');
    if (account) {
      (route === '/api/login' ? login : register)(ip, now, reject);
      auth('all', now, reject);
      if (signing >= authJobs) reject(503, '账户服务繁忙，请稍后重试。', 2);
    }
    if (file && streaming >= downloads) reject(503, '下载人数较多，请稍后重试。', 3);
    if (!post && !file) return;

    let bytes = 0;
    if (post) {
      // Match readBody's hard limits. Unfinished or chunked uploads reserve the full allowance.
      const max = route === '/api/analyze' ? 35 * MiB : route === '/api/report-pptx' ? 40 * MiB : 65_000;
      const length = req.headers['content-length'];
      if (length !== undefined && (!/^\d+$/.test(length) || req.headers['transfer-encoding'])) {
        reject(400, '请求长度无效，请重新提交。');
      }
      bytes = length === undefined ? max : Number(length);
      if (bytes > max || bytes > budget) reject(413, '请求过大，请减少文件或篇数。');
      if ((upload && uploading >= uploads) || reserved + bytes > budget) {
        reject(503, '正在处理其他材料，请稍后再提交。', 5);
      }
      // Soft admission check for buffers, decoded text and parsed JSON. Includes Node worker RSS.
      if (rss() + 4 * (reserved + bytes) > memory) reject(503, '服务内存紧张，请稍后再试。', 10);
    }

    reserved += bytes;
    if (file) streaming++;
    if (upload) uploading++;
    if (account) signing++;
    // A normal request 'close' can precede analysis. Hold its slot until the response is done.
    function release() {
      req.off('aborted', release);
      res.off('finish', release);
      res.off('close', release);
      reserved -= bytes;
      if (file) streaming--;
      if (upload) uploading--;
      if (account) signing--;
    }
    req.once('aborted', release);
    res.once('finish', release);
    res.once('close', release);
  }
  return {configure, enter};
}
module.exports = {createLimits};
