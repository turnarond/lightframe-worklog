'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const B = require('./backupDisplay.mjs');

test('fmtBackupTime: 合法时间格式化，非法值回退字符串', () => {
  const s = B.fmtBackupTime('2026-12-07T10:30:00.000Z');
  assert.match(s, /\d{4}\/\d{1,2}\/\d{1,2}/);
  assert.equal(B.fmtBackupTime('bad-time'), 'Invalid Date');
});

test('backupStatusText: 自动备份开启与用量', () => {
  assert.equal(
    B.backupStatusText(true, 2048),
    '自动备份已开启 · 已用 2 KB · 保留最近 10 份 + 每日 7 份'
  );
  assert.equal(
    B.backupStatusText(false, 0),
    '自动备份已关闭 · 已用 0 KB · 保留最近 10 份 + 每日 7 份'
  );
});

test('backupItemMeta: 任务/日志统计与同步码标记', () => {
  assert.equal(
    B.backupItemMeta({ taskCount: 5, logDays: 3, hasSyncCode: true }),
    '任务 5 · 日志 3 天 · 含同步码'
  );
  assert.equal(
    B.backupItemMeta({ taskCount: 2, logDays: 1, hasSyncCode: false }),
    '任务 2 · 日志 1 天 · 脱敏'
  );
});

test('corruptKeys: 提取损坏文件名', () => {
  assert.deepEqual(
    B.corruptKeys({ tasks: { corrupt: true }, logs: { corrupt: false }, settings: { corrupt: true } }),
    ['tasks', 'settings']
  );
  assert.deepEqual(B.corruptKeys(null), []);
  assert.deepEqual(B.corruptKeys({}), []);
});

test('corruptText: 无损坏返回空，有损坏给提示', () => {
  assert.equal(B.corruptText([]), '');
  assert.equal(B.corruptText(['tasks', 'logs']), '损坏文件：tasks, logs；原文件未被覆盖。');
});
