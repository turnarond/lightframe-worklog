'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const CP = require('./commandPalette.mjs');

const TASKS = [
  { id: 't1', title: '写周报', category: '工作', details: '本周进展', done: false, deletedAt: null },
  { id: 't2', title: '预定会议室', category: '会议', details: '', done: true, deletedAt: null },
  { id: 't3', title: '已删除任务', category: '工作', details: '', done: false, deletedAt: 123 }
];

test('buildCommands: 固定动作 + 未删除任务', () => {
  const cmds = CP.buildCommands({ tasks: TASKS });
  const ids = cmds.map((c) => c.id);
  assert.ok(ids.includes('tab:task'));
  assert.ok(ids.includes('tab:daily'));
  assert.ok(ids.includes('tab:weekly'));
  assert.ok(ids.includes('today'));
  assert.ok(ids.includes('settings'));
  assert.ok(ids.includes('task:t1'));
  assert.ok(ids.includes('task:t2'));
  assert.ok(!ids.includes('task:t3'));
  assert.deepEqual(cmds.find((c) => c.id === 'task:t1').action, { type: 'task', id: 't1' });
});

test('buildCommands: 含「打开闹钟」命令并可检索', () => {
  const cmds = CP.buildCommands({});
  const alarm = cmds.find((c) => c.id === 'open-alarm');
  assert.ok(alarm, '必须提供打开闹钟命令');
  assert.equal(alarm.label, '打开闹钟');
  assert.deepEqual(alarm.action, { type: 'alarm' });
  assert.deepEqual(CP.rankCommands('闹钟', cmds).map((c) => c.id), ['open-alarm']);
});

test('rankCommands: 空查询返回前 N 条', () => {
  const cmds = CP.buildCommands({ tasks: TASKS });
  assert.equal(CP.rankCommands('', cmds, 3).length, 3);
  assert.equal(CP.rankCommands('   ', cmds, 2).length, 2);
});

test('rankCommands: 标题前缀优先于关键词命中', () => {
  const cmds = [
    { id: 'a', label: '日报', keywords: 'xxx' },
    { id: 'b', label: '其他', keywords: '日报' }
  ];
  assert.deepEqual(CP.rankCommands('日报', cmds).map((c) => c.id), ['a', 'b']);
});

test('rankCommands: 大小写不敏感、无命中为空、遵守上限', () => {
  const cmds = CP.buildCommands({ tasks: TASKS });
  assert.deepEqual(CP.rankCommands('设置', cmds).map((c) => c.id), ['settings']);
  assert.deepEqual(CP.rankCommands('SETTINGS', cmds).map((c) => c.id), ['settings']);
  assert.deepEqual(CP.rankCommands('zzz', cmds), []);
  assert.equal(CP.rankCommands('任务', cmds, 1).length, 1);
});

test('rankCommands: 标题命中始终优先于关键词命中（即使位置更靠后）', () => {
  const cmds = [
    { id: 'kw', label: 'aaaa', keywords: '目标' },
    { id: 'label', label: 'x'.repeat(60) + '目标', keywords: '' }
  ];
  assert.deepEqual(CP.rankCommands('目标', cmds).map((c) => c.id), ['label', 'kw']);
});
