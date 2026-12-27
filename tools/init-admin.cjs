'use strict';
const { randomBytes } = require('node:crypto');
const { setInitial } = require('../lib/admin');
async function initialize() {
  if (!process.stdout.isTTY || !process.stdin.isTTY)
    throw Error('请在交互终端中初始化，避免初始密码写入构建日志。');
  if (!process.env.PL_ADMIN_DIR) throw Error('请先设置管理目录 PL_ADMIN_DIR。');
  const password = randomBytes(24).toString('base64url');
  await setInitial(process.env.PL_ADMIN_DIR, password);
  console.log('本次生成的初始密码仅显示一次，请妥善保存并在首次登录时更换。');
  console.log(password);
}
initialize().catch(err => { console.error(err.message); process.exitCode = 1; });
