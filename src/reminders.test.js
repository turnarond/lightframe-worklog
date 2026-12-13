'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createReminders } = require('../main/reminders.mjs');

test('createReminders: 17:30 发一次主提醒，最多一次稍后', () => {
  let current = new Date(2026, 11, 12, 17, 30);
  const settings = { lastReminded: {} };
  const sent = [];
  const events = [];
  const reminders = createReminders({
    isReady: () => true,
    getSettings: () => settings,
    getTasks: () => [{ done: false, dueDate: '2026-12-12' }],
    getLogs: () => ({}),
    notifyDaily: (payload) => { sent.push(payload); return true; },
    persistSettings: () => {},
    markUsage: (type) => events.push(type),
    now: () => current
  });

  reminders.check();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].kind, 'primary');
  assert.equal(settings.lastReminded.nudgeCount, 1);

  sent[0].onSnooze(30);
  current = new Date(2026, 11, 12, 18, 0);
  reminders.check();
  assert.equal(sent.length, 2);
  assert.equal(sent[1].kind, 'snooze');
  assert.equal(settings.lastReminded.nudgeCount, 2);

  current = new Date(2026, 11, 12, 18, 31);
  reminders.check();
  assert.equal(sent.length, 2);
  assert.deepEqual(events, ['nudge-sent', 'nudge-snooze', 'nudge-sent']);
});

test('createReminders: 跨日主提醒重置计数，稍后每天最多一次', () => {
  let current = new Date(2026, 11, 12, 17, 30);
  const settings = { lastReminded: {} };
  const sent = [];
  const reminders = createReminders({
    isReady: () => true,
    getSettings: () => settings,
    getTasks: () => [],
    getLogs: () => ({}),
    notifyDaily: (payload) => { sent.push(payload); return true; },
    persistSettings: () => {},
    markUsage: () => {},
    now: () => current
  });

  reminders.check();
  assert.equal(sent[0].kind, 'primary');
  assert.equal(settings.lastReminded.nudgeCount, 1);
  sent[0].onSnooze(30);
  current = new Date(2026, 11, 12, 18, 0);
  reminders.check();
  assert.equal(sent[1].kind, 'snooze');
  assert.equal(settings.lastReminded.nudgeCount, 2);

  current = new Date(2026, 11, 13, 17, 30);
  reminders.check();
  assert.equal(sent.length, 3);
  assert.equal(sent[2].kind, 'primary');
  assert.equal(settings.lastReminded.nudgeCount, 1);
  assert.equal(settings.lastReminded.snoozeUntil, '');
  sent[2].onSnooze(30);
  current = new Date(2026, 11, 13, 18, 0);
  reminders.check();
  assert.equal(sent.length, 4);
  assert.equal(sent[3].kind, 'snooze');
  assert.equal(settings.lastReminded.nudgeCount, 2);

  current = new Date(2026, 11, 14, 17, 30);
  reminders.check();
  assert.equal(sent.length, 5);
  assert.equal(sent[4].kind, 'primary');
  assert.equal(settings.lastReminded.nudgeCount, 1);
  assert.equal(settings.lastReminded.snoozeUntil, '');
});

test('createReminders: notifyDaily 返回 false 时状态不推进且可重试', () => {
  const settings = { lastReminded: {} };
  const events = [];
  let accept = false;
  const reminders = createReminders({
    isReady: () => true,
    getSettings: () => settings,
    getTasks: () => [],
    getLogs: () => ({}),
    notifyDaily: () => accept,
    persistSettings: () => {},
    markUsage: (type) => events.push(type),
    now: () => new Date(2026, 11, 12, 17, 30)
  });

  reminders.check();
  assert.equal(settings.lastReminded.nudgeDate, undefined);
  assert.equal(settings.lastReminded.nudgeCount, undefined);
  assert.equal(settings.lastReminded.snoozeUntil, undefined);
  assert.deepEqual(events, []);

  accept = true;
  reminders.check();
  assert.equal(settings.lastReminded.nudgeDate, '2026-12-12');
  assert.equal(settings.lastReminded.nudgeCount, 1);
  assert.deepEqual(events, ['nudge-sent']);
});

test('createReminders: onSnooze 非法分钟数回落 30、钳制 1..120', () => {
  const current = new Date(2026, 11, 12, 17, 30);
  const settings = { lastReminded: {} };
  const sent = [];
  const reminders = createReminders({
    isReady: () => true,
    getSettings: () => settings,
    getTasks: () => [],
    getLogs: () => ({}),
    notifyDaily: (payload) => { sent.push(payload); return true; },
    persistSettings: () => {},
    markUsage: () => {},
    now: () => current
  });

  reminders.check();
  sent[0].onSnooze(NaN);
  assert.equal(settings.lastReminded.snoozeUntil, new Date(2026, 11, 12, 18, 0).toISOString());
  sent[0].onSnooze(999);
  assert.equal(settings.lastReminded.snoozeUntil, new Date(2026, 11, 12, 19, 30).toISOString());
  sent[0].onSnooze(-5);
  assert.equal(settings.lastReminded.snoozeUntil, new Date(2026, 11, 12, 17, 31).toISOString());
});

test('createReminders: 稍后按钮重读当前设置，避免旧引用丢 nudgeCount', () => {
  const current = new Date(2026, 11, 12, 17, 30);
  const settings = { lastReminded: {} };
  const sent = [];
  const reminders = createReminders({
    isReady: () => true,
    getSettings: () => settings,
    getTasks: () => [],
    getLogs: () => ({}),
    notifyDaily: (payload) => { sent.push(payload); return true; },
    persistSettings: () => {},
    markUsage: () => {},
    now: () => current
  });

  reminders.check();
  assert.equal(sent[0].kind, 'primary');
  const staleRef = settings.lastReminded;
  // 模拟独立 IPC 用新对象替换了 lastReminded（未改动 nudgeCount）
  settings.lastReminded = Object.assign({}, staleRef, { inlineDismissedDate: '2026-12-12' });

  sent[0].onSnooze(30);
  assert.equal(settings.lastReminded.snoozeUntil, new Date(2026, 11, 12, 18, 0).toISOString());
  assert.equal(settings.lastReminded.nudgeCount, 1);
  assert.equal(settings.lastReminded.inlineDismissedDate, '2026-12-12');
  assert.notEqual(settings.lastReminded, staleRef);
});

test('createReminders: 22 点后、日报已写且无待办时不发', () => {
  const settings = { lastReminded: {} };
  const sent = [];
  const reminders = createReminders({
    isReady: () => true,
    getSettings: () => settings,
    getTasks: () => [],
    getLogs: () => ({ '2026-12-12': { progress: '完成' } }),
    notifyDaily: (payload) => { sent.push(payload); return true; },
    persistSettings: () => {},
    markUsage: () => {},
    now: () => new Date(2026, 11, 12, 22, 0)
  });
  reminders.check();
  assert.equal(sent.length, 0);
});
