'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('./conflictStore.mjs');

const TASK_LOCAL = { id: 't1', title: '写周报', updatedAt: 100, deletedAt: null };

test('normalizeConflict: 生成稳定 id 并补默认值', () => {
  const e = C.normalizeConflict({
    type: 'tasks', key: 't1', title: '写周报', at: 200,
    local: TASK_LOCAL, remote: { id: 't1', title: '云端版', updatedAt: 300 }
  });
  assert.equal(e.id, 'tasks:t1:100');
  assert.equal(e.typeLabel, undefined); // 展示文案由 format 函数生成，不落库
  assert.equal(e.at, 200);
  assert.deepEqual(e.local, TASK_LOCAL);
  assert.equal(e.remote.title, '云端版');
});

test('normalizeConflict: title 缺省用类型名，at 缺省用当前时间', () => {
  const e = C.normalizeConflict({ type: 'daily_logs', key: '2026-12-10', local: { date: '2026-12-10', updatedAt: 5 } }, 999);
  assert.equal(e.title, '2026-12-10');
  assert.equal(e.at, 999);
  const p = C.normalizeConflict({ type: 'prefs', key: 'theme', local: { key: 'theme', value: 'warm', updatedAt: 7 } }, 999);
  assert.equal(p.title, 'theme');
});

test('normalizeConflict: 非法类型 / 缺 key / 缺 local 返回 null', () => {
  assert.equal(C.normalizeConflict({ type: 'other', key: 'x', local: TASK_LOCAL }, 1), null);
  assert.equal(C.normalizeConflict({ type: 'tasks', local: TASK_LOCAL }, 1), null);
  assert.equal(C.normalizeConflict({ type: 'tasks', key: 't1' }, 1), null);
  assert.equal(C.normalizeConflict(null, 1), null);
  // 快照主键必须与冲突 key 一致，防止恢复时写错行
  assert.equal(C.normalizeConflict({ type: 'tasks', key: 't1', local: { id: 'other', updatedAt: 1 } }, 1), null);
});

test('appendConflict: 同 id 去重并保留最新，按时间倒序，上限轮转', () => {
  const a = C.normalizeConflict({ type: 'tasks', key: 't1', at: 1, local: TASK_LOCAL }, 0);
  const a2 = C.normalizeConflict({ type: 'tasks', key: 't1', at: 2, local: TASK_LOCAL }, 0);
  let items = C.appendConflict([], a, 3);
  items = C.appendConflict(items, a2, 3);
  assert.equal(items.length, 1);
  assert.equal(items[0].at, 2);

  const b = C.normalizeConflict({ type: 'tasks', key: 't2', at: 3, local: { id: 't2', updatedAt: 1 } }, 0);
  const c = C.normalizeConflict({ type: 'tasks', key: 't3', at: 4, local: { id: 't3', updatedAt: 1 } }, 0);
  const d = C.normalizeConflict({ type: 'tasks', key: 't4', at: 5, local: { id: 't4', updatedAt: 1 } }, 0);
  items = C.appendConflict(items, b, 3);
  items = C.appendConflict(items, c, 3);
  items = C.appendConflict(items, d, 3);
  assert.deepEqual(items.map((x) => x.key), ['t4', 't3', 't2']);
});

test('removeConflict: 按 id 删除，未知 id 原样返回', () => {
  const a = C.normalizeConflict({ type: 'tasks', key: 't1', local: TASK_LOCAL }, 0);
  const items = C.appendConflict([], a);
  assert.equal(C.removeConflict(items, a.id).length, 0);
  assert.equal(C.removeConflict(items, 'nope').length, 1);
});

test('buildRestoredRow: 保留快照字段与删除态，只抬 updatedAt', () => {
  const deleted = { id: 't9', title: '旧任务', updatedAt: 1, deletedAt: 50 };
  const row = C.buildRestoredRow(deleted, 1234);
  assert.equal(row.updatedAt, 1234);
  assert.equal(row.deletedAt, 50);
  assert.equal(row.title, '旧任务');
  assert.equal(deleted.updatedAt, 1); // 不改入参
});

test('normalizeConflictFile: 过滤非法项并按上限截断', () => {
  const raw = {
    version: 1,
    items: [
      { type: 'tasks', key: 'a', local: { id: 'a', updatedAt: 1 } },
      { type: 'bad', key: 'x', local: {} },
      null
    ]
  };
  const out = C.normalizeConflictFile(raw, 1);
  assert.equal(out.version, 1);
  assert.equal(out.items.length, 1);
  assert.equal(C.normalizeConflictFile(null, 1).items.length, 0);
});

test('展示辅助：类型名、行摘要与远端删除', () => {
  assert.equal(C.conflictTypeLabel('tasks'), '任务');
  assert.equal(C.conflictTypeLabel('daily_logs'), '日报');
  assert.equal(C.conflictTypeLabel('prefs'), '偏好');
  assert.equal(C.rowSummary('tasks', { title: '写周报' }), '写周报');
  assert.equal(C.rowSummary('daily_logs', { date: '2026-12-10' }), '2026-12-10');
  assert.equal(C.rowSummary('prefs', { key: 'theme', value: 'warm' }), 'theme = warm');
  assert.equal(C.rowSummary('tasks', null), '远端已删除');
  assert.equal(C.rowSummary('tasks', { title: 'x', deletedAt: 5 }), '已删除');
});
