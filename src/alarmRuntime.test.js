'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createAlarmRuntime } = require('../main/alarmRuntime.mjs');

function harness(initial) {
  let now = 1000000;
  let alarms = initial || [];
  const notes = [];
  const broadcasts = [];
  const runtime = createAlarmRuntime({
    ipcMain: { handle: () => {} },
    alarmStore: {
      load: async () => ({ version: 1, alarms }),
      save: async (list) => { alarms = list; return list.length; }
    },
    notify: (title, body) => notes.push({ title, body }),
    broadcast: (ch, p) => broadcasts.push({ ch, p }),
    now: () => now,
    timers: { setInterval: () => 1, clearInterval: () => {} }
  });
  return { runtime, notes, broadcasts, advance(ms) { now += ms; }, alarms: () => alarms };
}

test('到点只通知一次并标 done', async () => {
  const h = harness([{ id: 'a', message: '抢票', at: 1000000 + 60000, advanceMin: 0, status: 'pending', snoozedUntil: 0, firedAt: 0, createdAt: 0 }]);
  await h.runtime.start();
  h.advance(60000);
  await h.runtime.tick();
  await h.runtime.tick();
  assert.equal(h.notes.length, 1);
  assert.match(h.notes[0].body, /抢票/);
  assert.equal(h.alarms().find((a) => a.id === 'a').status, 'done');
});

test('贪睡后再次到点', async () => {
  const h = harness([{ id: 'a', message: '抢票', at: 1000000 + 60000, advanceMin: 0, status: 'pending', snoozedUntil: 0, firedAt: 0, createdAt: 0 }]);
  await h.runtime.start();
  h.advance(60000);
  await h.runtime.tick();
  await h.runtime.snooze('a', 5);
  h.advance(5 * 60000);
  await h.runtime.tick();
  assert.equal(h.notes.length, 2);
});

test('启动时标记错过的闹钟，可补发/忽略', async () => {
  const h = harness([{ id: 'm', message: '旧事', at: 1000000 - 120000, advanceMin: 0, status: 'pending', snoozedUntil: 0, firedAt: 0, createdAt: 0 }]);
  await h.runtime.start();
  assert.equal(h.alarms().find((a) => a.id === 'm').status, 'missed');
  await h.runtime.resend('m');
  assert.equal(h.notes.length, 1);
  assert.equal(h.alarms().find((a) => a.id === 'm').status, 'done');
});

test('添加：过去时间拒绝；有效输入入列', async () => {
  const h = harness([]);
  await h.runtime.start();
  await assert.rejects(() => h.runtime.add({ message: 'x', at: 1000000 - 1, advanceMin: 0 }), /过去/);
  await h.runtime.add({ message: '抢票', at: 1000000 + 3600000, advanceMin: 5 });
  assert.equal(h.alarms().length, 1);
  assert.equal(h.alarms()[0].advanceMin, 5);
});
