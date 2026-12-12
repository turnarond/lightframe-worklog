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
