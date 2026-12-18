'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createFocus } = require('../main/focus.mjs');

function harness() {
  let now = 0;
  const broadcasts = [];
  const notes = [];
  const stored = [];
  const intervals = [];
  const focus = createFocus({
    getSettings: () => ({ focus: { workMin: 25, shortBreakMin: 5, longBreakMin: 15, longBreakEvery: 4 } }),
    focusStore: { append: async (s) => { stored.push(s); return 1; }, load: async () => ({ sessions: [] }) },
    notify: (title, body) => notes.push({ title, body }),
    broadcast: (ch, p) => broadcasts.push({ ch, p }),
    now: () => now,
    timers: {
      setInterval: (fn) => { intervals.push(fn); return intervals.length; },
      clearInterval: () => {}
    }
  });
  return { focus, advance(ms) { now += ms; }, broadcasts, notes, stored, intervals };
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
