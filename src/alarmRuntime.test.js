'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createAlarmRuntime } = require('../main/alarmRuntime.mjs');

// overrides 可替换依赖（如 notify/alarmStore）；注意替换 now 后 advance 不再生效。
function harness(initial, overrides) {
  let now = 1000000;
  let alarms = initial || [];
  const notes = [];
  const broadcasts = [];
  const runtime = createAlarmRuntime(Object.assign({
    ipcMain: { handle: () => {} },
    alarmStore: {
      load: async () => ({ version: 1, alarms }),
      save: async (list) => { alarms = list; return list.length; }
    },
    notify: (title, body) => notes.push({ title, body }),
    broadcast: (ch, p) => broadcasts.push({ ch, p }),
    now: () => now,
    timers: { setInterval: () => 1, clearInterval: () => {} }
  }, overrides));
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
  h.advance(60000);
  await h.runtime.tick();
  assert.equal(h.notes.length, 1, '贪睡未到期不应再响');
  h.advance(4 * 60000);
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

test('通知失败：记录错误、不重试、不阻塞其它闹钟', async (t) => {
  t.mock.method(console, 'error', () => {});
  const attempts = [];
  const h = harness([
    { id: 'bad', message: '坏闹钟', at: 1000000 + 60000, advanceMin: 0, status: 'pending', snoozedUntil: 0, firedAt: 0, createdAt: 0 },
    { id: 'good', message: '好闹钟', at: 1000000 + 60000, advanceMin: 0, status: 'pending', snoozedUntil: 0, firedAt: 0, createdAt: 0 }
  ], {
    notify: (title, body) => {
      attempts.push(body);
      if (/坏闹钟/.test(body)) throw new Error('通知炸了');
    }
  });
  await h.runtime.start();
  h.advance(60000);
  await h.runtime.tick();
  assert.equal(attempts.length, 2, '两个到点闹钟都要处理');
  assert.ok(attempts.some((b) => /好闹钟/.test(b)), '另一个闹钟仍被通知');
  assert.equal(h.alarms().find((a) => a.id === 'bad').status, 'done', '失败者也标 done，避免重试');
  assert.equal(console.error.mock.calls.length, 1, '错误被记录一次');
  await h.runtime.tick();
  assert.equal(attempts.length, 2, '失败者不再重试');
});

test('重启后待触发保留', async () => {
  let stored = [{ id: 'p', message: '保留', at: 1000000 + 600000, advanceMin: 0, status: 'pending', snoozedUntil: 0, firedAt: 0, createdAt: 0 }];
  const store = {
    load: async () => ({ version: 1, alarms: stored }),
    save: async (list) => { stored = list; return list.length; }
  };
  const first = harness(stored, { alarmStore: store });
  await first.runtime.start();
  const second = harness(stored, { alarmStore: store });
  await second.runtime.start();
  const pending = second.runtime.state().pending;
  assert.equal(pending.length, 1);
  assert.equal(pending[0].id, 'p');
});

test('忽略：标 done、移出待触发、不再通知', async () => {
  const h = harness([{ id: 'd', message: '忽略我', at: 1000000 + 60000, advanceMin: 0, status: 'pending', snoozedUntil: 0, firedAt: 0, createdAt: 0 }]);
  await h.runtime.start();
  await h.runtime.dismiss('d');
  assert.equal(h.alarms().find((a) => a.id === 'd').status, 'done');
  assert.equal(h.runtime.state().pending.length, 0);
  h.advance(60000);
  await h.runtime.tick();
  assert.equal(h.notes.length, 0);
});
