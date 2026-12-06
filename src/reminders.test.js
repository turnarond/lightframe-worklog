'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../main/reminders.mjs');

const task = (over) => Object.assign({
  id: 't', title: 'x', done: false, deletedAt: null, dueDate: '', priority: 'mid', completedOn: null
}, over || {});

test('shouldRemind: 时间窗外不提醒', () => {
  const r = R.shouldRemind({ hour: 16, dateStr: '2026-12-06', lastReminded: {}, tasks: [], log: null });
  assert.equal(r.remind, false);
});

test('shouldRemind: 22 点后不提醒', () => {
  const r = R.shouldRemind({ hour: 22, dateStr: '2026-12-06', lastReminded: {}, tasks: [], log: null });
  assert.equal(r.remind, false);
});

test('shouldRemind: 同一小时已提醒则不重复', () => {
  const r = R.shouldRemind({
    hour: 18, dateStr: '2026-12-06', lastReminded: { todoHour: '2026-12-06-18' }, tasks: [], log: null
  });
  assert.equal(r.remind, false);
});

test('shouldRemind: 日报空白时提醒', () => {
  const r = R.shouldRemind({ hour: 18, dateStr: '2026-12-06', lastReminded: {}, tasks: [], log: null });
  assert.equal(r.remind, true);
  assert.deepEqual(r.parts, ['日报还没写']);
});

test('shouldRemind: 有到期/逾期任务且日报已写仍提醒', () => {
  const tasks = [
    task({ dueDate: '2026-12-06', priority: 'high' }),
    task({ dueDate: '2026-12-05' }),
    task({ done: true, completedOn: '2026-12-06', dueDate: '2026-12-06' }),
    task({ deletedAt: '2026-12-06T00:00:00.000Z', dueDate: '2026-12-05' })
  ];
  const log = { progress: '写了', issues: '', plan: '' };
  const r = R.shouldRemind({ hour: 19, dateStr: '2026-12-06', lastReminded: {}, tasks, log });
  assert.equal(r.remind, true);
  assert.deepEqual(r.parts, ['今日到期 1 项（高优 1），逾期 1 项']);
});

test('shouldRemind: 日报已写且无待办不提醒', () => {
  const log = { progress: '写了', issues: '', plan: '' };
  const r = R.shouldRemind({ hour: 19, dateStr: '2026-12-06', lastReminded: {}, tasks: [], log });
  assert.equal(r.remind, false);
});

test('createReminders.check: 注入回调驱动提醒与持久化', () => {
  const settings = {};
  let notified = null;
  let persisted = 0;
  const reminders = R.createReminders({
    isReady: () => true,
    getSettings: () => settings,
    getTasks: () => [],
    getLogs: () => ({}),
    notify: (title, body) => { notified = { title, body }; },
    persistSettings: () => { persisted++; },
    now: () => new Date(2026, 11, 6, 18, 30, 0)
  });
  reminders.check();
  assert.equal(notified && notified.title, '每日待办提醒');
  assert.equal(notified && notified.body, '日报还没写');
  assert.equal(settings.lastReminded.todoHour, '2026-12-06-18');
  assert.equal(persisted, 1);
  reminders.check();
  assert.equal(persisted, 1, '同一小时不重复持久化');
});
