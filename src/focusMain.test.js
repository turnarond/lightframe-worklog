'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createFocus } = require('../main/focus.mjs');

function harness(overrides) {
  let now = 0;
  const broadcasts = [];
  const notes = [];
  const stored = [];
  const intervals = [];
  const cleared = [];
  const beeps = [];
  const settings = { focus: { workMin: 25, shortBreakMin: 5, longBreakMin: 15, longBreakEvery: 4, sound: true } };
  const focus = createFocus(Object.assign({
    getSettings: () => settings,
    focusStore: { append: async (s) => { stored.push(s); return 1; }, load: async () => ({ sessions: [] }) },
    notify: (title, body) => notes.push({ title, body }),
    broadcast: (ch, p) => broadcasts.push({ ch, p }),
    now: () => now,
    beep: () => beeps.push(now),
    timers: {
      setInterval: (fn) => { intervals.push(fn); return intervals.length; },
      clearInterval: (id) => { cleared.push(id); }
    }
  }, overrides || {}));
  return { focus, settings, advance(ms) { now += ms; }, broadcasts, notes, stored, intervals, cleared, beeps };
}

test('专注结束：记录会话、广播完成、通知并停在休息段', async () => {
  const h = harness();
  h.focus.start({ taskId: 't1' });
  h.advance(25 * 60000);
  h.focus.tick();
  await new Promise((r) => setImmediate(r));
  assert.equal(h.stored.length, 1);
  assert.equal(h.stored[0].taskId, 't1');
  assert.equal(h.stored[0].durationMs, 25 * 60000);
  const done = h.broadcasts.find((b) => b.ch === 'focus:completed');
  assert.ok(done, '必须广播 focus:completed');
  assert.ok(h.notes.some((n) => n.title.includes('专注')));
  const snap = h.focus.snapshot();
  assert.equal(snap.pausedPhase, 'shortBreak', '休息段自动暂停，等待用户继续');
  assert.equal(snap.phase, 'paused');
});

test('listSessions 返回存储中的会话', async () => {
  const sessions = [{ id: 'a', endedAt: 1, durationMs: 2 }];
  const focus = createFocus({
    getSettings: () => ({}),
    focusStore: { load: async () => ({ sessions }), append: async () => 1 },
    notify: () => {}, broadcast: () => {}, now: () => 0,
    timers: { setInterval: () => 1, clearInterval: () => {} }
  });
  assert.deepEqual(await focus.listSessions(), sessions);
});

test('专注完成广播在会话落盘之后（刷新不会读不到刚结束的会话）', async () => {
  let resolveAppend;
  const h = harness({
    focusStore: {
      append: () => new Promise((resolve) => { resolveAppend = resolve; }),
      load: async () => ({ sessions: [] })
    }
  });
  h.focus.start({ taskId: 't1' });
  h.advance(25 * 60000);
  h.focus.tick();
  assert.equal(h.broadcasts.some((b) => b.ch === 'focus:completed'), false,
    'append 未完成前不得广播 focus:completed');
  resolveAppend(1);
  await new Promise((r) => setImmediate(r));
  const done = h.broadcasts.filter((b) => b.ch === 'focus:completed');
  assert.equal(done.length, 1, 'append 完成后必须广播 focus:completed');
  assert.equal(done[0].p.taskId, 't1');
});

test('summary 汇总今日与本周专注时长', async () => {
  const now = new Date('2026-12-18T10:00:00').getTime();
  const today = new Date('2026-12-18T09:00:00').getTime();
  const week = new Date('2026-12-16T09:00:00').getTime();
  const old = new Date('2026-11-01T09:00:00').getTime();
  const focus = createFocus({
    getSettings: () => ({}),
    focusStore: { load: async () => ({ sessions: [
      { id: 'a', endedAt: today, durationMs: 1500000 },
      { id: 'b', endedAt: week, durationMs: 1500000 },
      { id: 'c', endedAt: old, durationMs: 1500000 }
    ] }) },
    notify: () => {}, broadcast: () => {}, now: () => now,
    timers: { setInterval: () => 1, clearInterval: () => {} }
  });
  const s = await focus.summary();
  assert.equal(s.todayMs, 1500000);
  assert.equal(s.weekMs, 3000000);
});

test('会话落盘失败：记录错误且计时状态不受影响', async () => {
  let now = 0;
  const errors = [];
  const originalError = console.error;
  console.error = (...args) => errors.push(args);
  try {
    const focus = createFocus({
      getSettings: () => ({ focus: { workMin: 25, shortBreakMin: 5, longBreakMin: 15, longBreakEvery: 4 } }),
      focusStore: { append: async () => { throw new Error('disk full'); }, load: async () => ({ sessions: [] }) },
      notify: () => {},
      broadcast: () => {},
      now: () => now,
      timers: { setInterval: () => 1, clearInterval: () => {} }
    });
    focus.start({ taskId: 't1' });
    now += 25 * 60000;
    focus.tick();
    await new Promise((r) => setImmediate(r));
    assert.equal(errors.length, 1, '落盘失败必须记录错误');
    assert.ok(String(errors[0][0]).includes('专注会话保存失败'));
    assert.equal(errors[0][1].message, 'disk full');
    const snap = focus.snapshot();
    assert.equal(snap.pausedPhase, 'shortBreak');
    assert.equal(snap.phase, 'paused');
  } finally {
    console.error = originalError;
  }
});

test('start: 空闲时按最新设置重建引擎时长，进行中的会话不受影响', () => {
  const h = harness();
  h.settings.focus.workMin = 50;
  h.focus.start({});
  assert.equal(h.focus.snapshot().totalMs, 50 * 60000);

  h.settings.focus.workMin = 10;
  h.focus.start({});
  assert.equal(h.focus.snapshot().totalMs, 50 * 60000, '进行中的会话不受影响');
  h.focus.stop();
});

test('pause 停止 1s interval，resume 重启', () => {
  const h = harness();
  h.focus.start({});
  assert.equal(h.intervals.length, 1);
  h.focus.pause();
  assert.deepEqual(h.cleared, [1]);
  h.focus.resume();
  assert.equal(h.intervals.length, 2);
  h.focus.stop();
});

test('专注结束停在休息段时同样停止 interval', () => {
  const h = harness();
  h.focus.start({});
  h.advance(25 * 60000);
  h.intervals[0]();
  assert.equal(h.focus.snapshot().phase, 'paused');
  assert.ok(h.cleared.length >= 1);
});

test('提示音：sound 为 true 时 beep，关闭后不 beep', () => {
  const h = harness();
  h.focus.start({});
  h.advance(25 * 60000);
  h.intervals[0]();
  assert.equal(h.beeps.length, 1);

  h.focus.stop();
  h.settings.focus.sound = false;
  h.focus.start({});
  h.advance(25 * 60000);
  h.intervals[h.intervals.length - 1]();
  assert.equal(h.beeps.length, 1);
});
