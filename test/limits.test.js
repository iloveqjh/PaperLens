'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {EventEmitter} = require('node:events');
const {createLimits} = require('../lib/limits');
const MiB = 1024 * 1024;

function setup(env = {}) {
  let now = 0, used = 80;
  const limits = createLimits(env, {clock: () => now, rss: () => used * MiB});
  function start(route, headers = {}, ip = 'reader', method = 'POST') {
    const req = Object.assign(new EventEmitter(), {headers, method});
    const res = new EventEmitter();
    res.setHeader = (name, value) => { res[name] = value; };
    try {
      assert.equal(limits.enter(req, res, ip, route), undefined);
    } catch (err) {
      if (err.status === 429 || err.status === 503) assert.ok(Number(res['Retry-After']) > 0);
      if (method === 'POST') assert.equal(res.shouldKeepAlive, false);
      throw err;
    }
    return {req, res, finish: () => res.emit('finish')};
  }
  const get = (route, ip) => start(route, {}, ip, 'GET');
  return {start, get, tick: ms => { now += ms; }, memory: mb => { used = mb; }};
}
const analyze = '/api/analyze', slides = '/api/report-pptx';
const size = n => ({'content-length': String(n * MiB)});

test('单机连接和超时参数在启动阶段检查', () => {
  const server = {};
  createLimits({}).configure(server);
  assert.deepEqual(server, {
    maxConnections: 128, maxRequestsPerSocket: 256, headersTimeout: 12000,
    requestTimeout: 120000, timeout: 90000, keepAliveTimeout: 5000
  });
  createLimits({PL_MAX_CONNECTIONS: '64'}).configure(server);
  assert.equal(server.maxConnections, 64);
  for (const val of ['0', '-2', 'abc', '0.5', '33']) {
    assert.throws(() => createLimits({PL_MAX_UPLOADS: val}), /PL_MAX_UPLOADS/);
  }
});

test('请求体长度校验与接口上限一致，拒绝后不占用名额', () => {
  const {start} = setup();
  for (const length of ['-1', '1e3', '1.2', '']) {
    assert.throws(() => start(slides, {'content-length': length}), {status: 400});
  }
  assert.throws(() => start(slides, {...size(1), 'transfer-encoding': 'chunked'}), {status: 400});
  assert.throws(() => start(analyze, size(36)), {status: 413});
  assert.throws(() => start(slides, size(41)), {status: 413});
  assert.throws(() => start('/api/search', {'content-length': '65001'}), {status: 413});
  start(analyze, size(35)).finish();
  start(slides, size(40)).finish();
  start('/api/search', {'content-length': '65000'}).finish();
});

test('无长度和 chunked 在读取前按路由上限计入 48 MiB 预算，跨 IP 合计', () => {
  const {start} = setup();
  const first = start(analyze, {'transfer-encoding': 'chunked'});
  assert.throws(() => start(slides, size(14), 'second'), {status: 503});
  start(slides, size(13), 'second').finish();
  first.req.emit('aborted');
  const second = start(slides);
  assert.throws(() => start(analyze, size(9)), {status: 503});
  start(analyze, size(8)).finish();
  second.res.emit('close');
  start(slides).finish();
  assert.throws(() => setup({PL_BODY_BUDGET_MB: '32'}).start(analyze), {status: 413});
});

test('上传名额保留至响应完成，断开或完成重复通知只释放一次', () => {
  const {start} = setup({PL_MAX_UPLOADS: '1'});
  for (const ended of ['abort', 'finish', 'close']) {
    const {req, res} = start(analyze, size(1));
    req.emit('close');
    assert.throws(() => start(slides, size(1)), {status: 503});
    if (ended === 'abort') req.emit('aborted');
    else res.emit(ended);
    const next = start(slides, size(1));
    req.emit('aborted');
    res.emit('finish');
    res.emit('close');
    assert.throws(() => start(analyze, size(1)), {status: 503});
    next.finish();
  }
});

test('内存压力下暂停接收 JSON，保留浏览，恢复后可再上传', () => {
  const {start, get, memory} = setup({PL_MAX_RSS_MB: '256'});
  memory(130);
  assert.throws(() => start(analyze, size(35)), {status: 503});
  memory(260);
  assert.throws(() => start('/api/search'), {status: 503});
  get('/api/plaza').finish();
  get('/zh/worker.js').finish();
  memory(80);
  start(analyze, size(35)).finish();
});

test('允许 26 个语言包分片并行及批量浏览，静态下载并发独立计算', () => {
  const {get, start} = setup();
  const files = Array.from({length: 32}, (_, i) => get('/zh/' + i + '.bin'));
  assert.throws(() => get('/api/directory'), {status: 503});
  start('/zh/intro.js', {}, 'reader', 'HEAD').finish();
  for (let i = 0; i < 300; i++) get('/campus/' + i + '.png').finish();
  files.pop().res.emit('close');
  get('/api/directory').finish();
  files.forEach(file => file.finish());
  const limited = setup({PL_MAX_STATIC: '1'});
  limited.get('/zh/worker.js');
  assert.throws(() => limited.get('/zh/first.bin', 'other'), {status: 503});
});

test('同 IP 登录注册尝试分别计时，过期可重试，其他访问不受影响', () => {
  const {start, tick, get} = setup();
  const reg = '/api/register', login = '/api/login';
  for (let i = 0; i < 5; i++) start(reg).finish();
  for (let i = 0; i < 12; i++) start(login).finish();
  assert.throws(() => start(reg), {status: 429});
  assert.throws(() => start(login), {status: 429});
  start(reg, {}, 'other').finish();
  start('/api/logout').finish();
  start('/api/history/clear').finish();
  get('/api/plaza').finish();
  tick(60_000);
  start(login).finish();
  assert.throws(() => start(reg), {status: 429});
  tick(540_000);
  start(reg).finish();
});

test('注册登录共享全站并发与频率上限，退出不占登录名额', () => {
  const {start, tick} = setup({PL_MAX_AUTH: '1', PL_RATE_AUTH: '3'});
  const pending = start('/api/register');
  assert.throws(() => start('/api/login', {}, 'other'), {status: 503});
  start('/api/logout').finish();
  pending.finish();
  start('/api/login', {}, 'other').finish();
  assert.throws(() => start('/api/register', {}, 'third'), {status: 429});
  tick(60_000);
  start('/api/login').finish();
});

test('全站与单 IP 分开限频，每个实例独立', () => {
  const {get, tick} = setup({PL_RATE_PER_IP: '2', PL_RATE_TOTAL: '3'});
  get('/').finish();
  get('/app.js').finish();
  assert.throws(() => get('/api/plaza'), {status: 429});
  get('/api/plaza', 'other').finish();
  assert.throws(() => get('/api/plaza', 'third'), {status: 429});
  tick(60_000);
  get('/api/plaza').finish();
  setup().get('/api/plaza').finish();
});
