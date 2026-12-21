'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { buildFocusSection, formatFocusSection } = require('./focusStats.mjs');

function at(day, hour) { return new Date(2026, 11, day, hour || 9).getTime(); } // 2026-12-14 为周一

test('只统计本周（周一起始）内的会话', () => {
  const s = buildFocusSection([
    { taskId: 'a', taskTitle: '写代码', endedAt: at(14), durationMs: 1500000 }, // 周一
    { taskId: 'a', taskTitle: '写代码', endedAt: at(20), durationMs: 900000 },  // 周日
    { taskId: 'b', taskTitle: '旧', endedAt: at(13), durationMs: 600000 },      // 上周日
    { taskId: 'b', taskTitle: '未来', endedAt: at(21), durationMs: 600000 }    // 下周一
  ], '2026-12-14');
  assert.equal(s.totalMs, 2400000);
  assert.deepEqual(s.byDay.map((ms) => Math.round(ms / 60000)), [25, 0, 0, 0, 0, 0, 15]);
});

test('按任务聚合：未绑定归「未关联任务」，标题用最新快照，Top5 截断', () => {
  const rows = [];
  for (let i = 0; i < 6; i++) rows.push({ taskId: 't' + i, taskTitle: '任务' + i, endedAt: at(15), durationMs: (i + 1) * 60000 });
  rows.push({ taskId: 't0', taskTitle: '任务0-改名', endedAt: at(16), durationMs: 240000 });
  rows.push({ taskId: null, taskTitle: '', endedAt: at(16), durationMs: 200000 });
  const s = buildFocusSection(rows, '2026-12-14');
  assert.equal(s.byTask.length, 5);
  assert.equal(s.byTask[0].title, '任务5');
  assert.equal(s.byTask.find((t) => t.key === 't0').title, '任务0-改名');
  assert.equal(s.byTask.some((t) => t.title === '未关联任务'), true);
});

test('空数据与格式化', () => {
  const empty = buildFocusSection([], '2026-12-14');
  assert.deepEqual(empty, { totalMs: 0, byDay: [0, 0, 0, 0, 0, 0, 0], byTask: [] });
  assert.equal(formatFocusSection(empty), '');
  const text = formatFocusSection(buildFocusSection([
    { taskId: 'a', taskTitle: '写代码', endedAt: at(14), durationMs: 1500000 },
    { taskId: null, taskTitle: '', endedAt: at(15), durationMs: 30000 }
  ], '2026-12-14'));
  assert.match(text, /专注 26 分钟/);
  assert.match(text, /一 25′/);
  assert.match(text, /未关联任务/);
  assert.doesNotMatch(text, /二 0′/, '零值日不显示');
});

test('不足 1 分钟显示 <1 分钟', () => {
  const text = formatFocusSection(buildFocusSection([
    { taskId: 'a', taskTitle: 'x', endedAt: at(14), durationMs: 30000 }
  ], '2026-12-14'));
  assert.match(text, /专注 <1 分钟/);
});
