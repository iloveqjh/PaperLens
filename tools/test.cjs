'use strict';
// Expand paths ourselves for cmd.exe, PowerShell and older Node 20 releases.
const fs = require('node:fs');
const {spawnSync} = require('node:child_process');
const files = fs.readdirSync('test').filter(x => x.endsWith('.test.js')).sort();
if (!files.length) throw Error('未找到 Web 测试');
const result = spawnSync(process.execPath, ['--test','--test-concurrency=4', ...files.map(x=>'test/'+x)], {stdio:'inherit'});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
