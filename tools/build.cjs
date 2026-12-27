'use strict';
// Cross-platform release: only Web inputs enter dist. Never package a running instance.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
process.chdir(path.resolve(__dirname, '..'));
const required = [
  'server.js', 'package.json', 'package-lock.json', 'LICENSE', 'THIRD_PARTY.md',
  'lib/analyze.js', 'lib/accounts.js', 'lib/model.js', 'lib/quota.js',
  'admin/index.html', 'public/index.html', 'public/account.js', 'public/app.js',
  'public/cnki-feed.js', 'public/review-chat.js',
  'data/campuses.json', 'data/countries.json', 'data/pinyin.json', 'data/schools.json',
  'data/plaza.json', 'data/zh-titles.json', 'data/checklist.md', 'data/video-cases.md',
  'data/LICENSE-pypinyin.txt', 'tools/init-admin.cjs', 'tools/demo.cjs'
];
const files = new Set(required);
for (const folder of ['lib', 'admin', 'public']) {
  const dir = fs.lstatSync(folder);
  if (!dir.isDirectory()) throw Error('需要普通目录 ' + folder);
  for (const item of fs.readdirSync(folder, {withFileTypes: true})) {
    if (item.isFile() && /^[a-z0-9-]+\.(?:js|css|html|svg)$/i.test(item.name))
      files.add(folder + '/' + item.name);
  }
}
for (const file of files) {
  if (!fs.lstatSync(file).isFile() || fs.realpathSync(file) !== path.resolve(file))
    throw Error('只接受仓库内普通文件 ' + file);
  if (file.endsWith('.json')) JSON.parse(fs.readFileSync(file, 'utf8'));
  if (/\.[c]?js$/.test(file)) new vm.Script(fs.readFileSync(file,'utf8'), {filename:file});
}
for (const [name,version] of Object.entries(require('../package.json').dependencies)) {
  const installed = JSON.parse(fs.readFileSync('node_modules/'+name+'/package.json','utf8'));
  if (installed.version !== version) throw Error('请运行 npm ci --ignore-scripts');
}
for (const file of ['checklist.md', 'video-cases.md']) {
  if (!fs.readFileSync('data/' + file).equals(fs.readFileSync('skills/paper-data-audit/references/' + file)))
    throw Error('Web 与 Skill 的方法文件不同步 ' + file);
}
const {video, checklist} = require('../server').getBootstrap();
if (video.length !== 58 || checklist.length !== 16) throw Error('方法目录不完整');
console.log('Web 文件 ' + files.size + '，方法卡 ' + video.length + '，复核清单 ' + checklist.length);
if (process.argv.includes('--check')) process.exit(0);

// Create a new empty output every time. Do not replace a user's previous dist or private files.
fs.mkdirSync('dist', {recursive:true});
if (!fs.lstatSync('dist').isDirectory()) throw Error('dist 必须是普通目录');
const dest = fs.mkdtempSync(path.join('dist','paperlens-'));
for (const file of files) {
  const target = path.join(dest, file);
  fs.mkdirSync(path.dirname(target), {recursive:true});
  fs.copyFileSync(file, target, fs.constants.COPYFILE_EXCL);
}
console.log('已生成 Web 运行目录 ' + dest + '。进入目录后运行 npm ci --omit=dev --ignore-scripts 和 npm start。');
