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

test('createReminders: 09:00 无任务发晨间提醒一次并写 morningDate', () => {
  let current = new Date(2026, 11, 14, 9, 0);
  const settings = { lastReminded: {} };
  let morning = 0;
  const reminders = createReminders({
    isReady: () => true,
    getSettings: () => settings,
    getTasks: () => [],
    getLogs: () => ({}),
    notifyDaily: () => true,
    notifyMorning: () => { morning += 1; return true; },
    persistSettings: () => {},
    markUsage: () => {},
    now: () => current
  });

  reminders.check();
  assert.equal(morning, 1);
  assert.equal(settings.lastReminded.morningDate, '2026-12-14');
  current = new Date(2026, 11, 14, 9, 1);
  reminders.check();
  assert.equal(morning, 1);
});

test('createReminders: 晨间时间窗边界 08:59 不发 / 11:59 发 / 12:00 不发', () => {
  let current = new Date(2026, 11, 14, 8, 59);
  const settings = { lastReminded: {} };
  let morning = 0;
  const reminders = createReminders({
    isReady: () => true,
    getSettings: () => settings,
    getTasks: () => [],
    getLogs: () => ({}),
    notifyDaily: () => true,
    notifyMorning: () => { morning += 1; return true; },
    persistSettings: () => {},
    markUsage: () => {},
    now: () => current
  });

  reminders.check();
  assert.equal(morning, 0, '08:59 不在窗口内');

  current = new Date(2026, 11, 14, 11, 59);
  reminders.check();
  assert.equal(morning, 1, '11:59 仍在窗口内');

  current = new Date(2026, 11, 14, 12, 0);
  reminders.check();
  assert.equal(morning, 1, '12:00 窗口已关闭');
});

test('createReminders: 有今日任务时静默并写决策日期，随后删除任务也不再补发', () => {
  let current = new Date(2026, 11, 14, 9, 0);
  const settings = { lastReminded: {} };
  let morning = 0;
  let tasks = [{ done: false, dueDate: '2026-12-14' }];
  const reminders = createReminders({
    isReady: () => true,
    getSettings: () => settings,
    getTasks: () => tasks,
    getLogs: () => ({}),
    notifyDaily: () => true,
    notifyMorning: () => { morning += 1; return true; },
    persistSettings: () => {},
    markUsage: () => {},
    now: () => current
  });

  reminders.check();
  assert.equal(morning, 0);
  assert.equal(settings.lastReminded.morningDate, '2026-12-14');
  tasks = [];
  current = new Date(2026, 11, 14, 9, 5);
  reminders.check();
  assert.equal(morning, 0);
});

test('createReminders: 晨间通知失败不写状态，下轮可重试', () => {
  let current = new Date(2026, 11, 14, 9, 0);
  const settings = { lastReminded: {} };
  let calls = 0;
  let accept = false;
  const reminders = createReminders({
    isReady: () => true,
    getSettings: () => settings,
    getTasks: () => [],
    getLogs: () => ({}),
    notifyDaily: () => true,
    notifyMorning: () => { calls += 1; return accept; },
    persistSettings: () => {},
    markUsage: () => {},
    now: () => current
  });

  reminders.check();
  assert.equal(calls, 1);
  assert.equal(settings.lastReminded.morningDate, undefined);
  accept = true;
  current = new Date(2026, 11, 14, 9, 1);
  reminders.check();
  assert.equal(calls, 2);
  assert.equal(settings.lastReminded.morningDate, '2026-12-14');
});

test('createReminders: 关闭晨间提醒不影响 17:30 日终提醒', () => {
  let current = new Date(2026, 11, 14, 9, 0);
  const settings = { morningReminder: false, lastReminded: {} };
  let morning = 0;
  const daily = [];
  const reminders = createReminders({
    isReady: () => true,
    getSettings: () => settings,
    getTasks: () => [{ done: false, dueDate: '2026-12-14' }],
    getLogs: () => ({}),
    notifyDaily: (payload) => { daily.push(payload); return true; },
    notifyMorning: () => { morning += 1; return true; },
    persistSettings: () => {},
    markUsage: () => {},
    now: () => current
  });

  reminders.check();
  assert.equal(morning, 0);
  assert.equal(settings.lastReminded.morningDate, undefined);
  current = new Date(2026, 11, 14, 17, 30);
  reminders.check();
  assert.equal(daily.length, 1);
  assert.equal(daily[0].kind, 'primary');
  assert.equal(settings.lastReminded.nudgeDate, '2026-12-14');
});

test('createReminders: lastReminded 为 null/数组/原始值时替换为对象', () => {
  for (const bad of [null, [], 'bad']) {
    const current = new Date(2026, 11, 14, 9, 0);
    const settings = { lastReminded: bad };
    let morning = 0;
    const reminders = createReminders({
      isReady: () => true,
      getSettings: () => settings,
      getTasks: () => [],
      getLogs: () => ({}),
      notifyDaily: () => true,
      notifyMorning: () => { morning += 1; return true; },
      persistSettings: () => {},
      markUsage: () => {},
      now: () => current
    });
    reminders.check();
    assert.equal(morning, 1);
    assert.equal(typeof settings.lastReminded, 'object');
    assert.equal(Array.isArray(settings.lastReminded), false);
    assert.equal(settings.lastReminded.morningDate, '2026-12-14');
  }
});

test('createReminders: 今日为节假日时晨间与日终跳过，且不写 lastReminded', () => {
  let current = new Date(2026, 11, 14, 9, 0);
  const settings = {
    lastReminded: {},
    holidays: { enabled: true, overrides: [{ date: '2026-12-14', type: 'holiday' }] }
  };
  let morning = 0;
  const daily = [];
  let persisted = 0;
  const reminders = createReminders({
    isReady: () => true,
    getSettings: () => settings,
    getTasks: () => [],
    getLogs: () => ({}),
    notifyDaily: (payload) => { daily.push(payload); return true; },
    notifyMorning: () => { morning += 1; return true; },
    persistSettings: () => { persisted += 1; },
    markUsage: () => {},
    now: () => current
  });

  reminders.check();
  assert.equal(morning, 0, '假日不发晨间提醒');
  current = new Date(2026, 11, 14, 17, 30);
  reminders.check();
  assert.equal(daily.length, 0, '假日不发日终提醒');
  assert.deepEqual(settings.lastReminded, {});
  assert.equal(persisted, 0, '假日不落盘 lastReminded');
});

test('createReminders: 调休上班、周末与节假日开关关闭时保持原逻辑', () => {
  const cases = [
    { name: '调休上班', at: new Date(2026, 11, 14, 9, 0), holidays: { enabled: true, overrides: [{ date: '2026-12-14', type: 'makeup' }] } },
    { name: '周末', at: new Date(2026, 11, 12, 9, 0), holidays: { enabled: true, overrides: [] } },
    { name: '开关关闭', at: new Date(2026, 11, 14, 9, 0), holidays: { enabled: false, overrides: [{ date: '2026-12-14', type: 'holiday' }] } }
  ];
  for (const c of cases) {
    let current = c.at;
    const settings = { lastReminded: {}, holidays: c.holidays };
    let morning = 0;
    let daily = 0;
    const reminders = createReminders({
      isReady: () => true,
      getSettings: () => settings,
      getTasks: () => [],
      getLogs: () => ({}),
      notifyDaily: () => { daily += 1; return true; },
      notifyMorning: () => { morning += 1; return true; },
      persistSettings: () => {},
      markUsage: () => {},
      now: () => current
    });
    reminders.check();
    assert.equal(morning, 1, c.name + '：晨间照常');
    current = new Date(c.at.getFullYear(), c.at.getMonth(), c.at.getDate(), 17, 30);
    reminders.check();
    assert.equal(daily, 1, c.name + '：日终照常');
  }
});

test('createReminders: 稍后（snooze）到点当天为节假日时不触发', () => {
  const current = new Date(2026, 11, 15, 18, 0);
  const snoozeUntil = new Date(2026, 11, 15, 17, 59).toISOString();
  const settings = {
    lastReminded: { nudgeDate: '2026-12-15', nudgeCount: 1, snoozeUntil: snoozeUntil },
    holidays: { enabled: true, overrides: [{ date: '2026-12-15', type: 'holiday' }] }
  };
  let daily = 0;
  const reminders = createReminders({
    isReady: () => true,
    getSettings: () => settings,
    getTasks: () => [],
    getLogs: () => ({}),
    notifyDaily: () => { daily += 1; return true; },
    persistSettings: () => {},
    markUsage: () => {},
    now: () => current
  });

  reminders.check();
  assert.equal(daily, 0, '假日跳过 snooze 提醒');
  assert.equal(settings.lastReminded.snoozeUntil, snoozeUntil, '不写 lastReminded');
});

test('createReminders: 晨间提醒跨日重置，且与日终字段互不覆盖', () => {
  let current = new Date(2026, 11, 14, 9, 0);
  const settings = { lastReminded: {} };
  let morning = 0;
  const daily = [];
  const reminders = createReminders({
    isReady: () => true,
    getSettings: () => settings,
    getTasks: () => [],
    getLogs: () => ({}),
    notifyDaily: (payload) => { daily.push(payload); return true; },
    notifyMorning: () => { morning += 1; return true; },
    persistSettings: () => {},
    markUsage: () => {},
    now: () => current
  });

  reminders.check();
  assert.equal(morning, 1);
  current = new Date(2026, 11, 14, 17, 30);
  reminders.check();
  assert.equal(daily.length, 1);
  assert.equal(settings.lastReminded.nudgeDate, '2026-12-14');
  assert.equal(settings.lastReminded.morningDate, '2026-12-14');
  current = new Date(2026, 11, 15, 9, 0);
  reminders.check();
  assert.equal(morning, 2);
  assert.equal(settings.lastReminded.morningDate, '2026-12-15');
});
