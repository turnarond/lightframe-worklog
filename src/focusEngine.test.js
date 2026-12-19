'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createFocusEngine, FOCUS_DEFAULTS } = require('./focusEngine.mjs');

function harness() {
  let now = 0;
  const engine = createFocusEngine({ durations: FOCUS_DEFAULTS, now: () => now });
  return { engine, advance(ms) { now += ms; } };
}

test('开始专注 → 25 分钟结束进入短休并返回 focusCompleted', () => {
  const h = harness();
  h.engine.start({ taskId: 't1' });
  assert.equal(h.engine.snapshot().phase, 'focus');
  assert.equal(h.engine.snapshot().round, 1);
  h.advance(25 * 60000 - 1);
  assert.equal(h.engine.tick(), null);
  h.advance(1);
  const ev = h.engine.tick();
  assert.deepEqual(ev, { type: 'focusCompleted', taskId: 't1', durationMs: 25 * 60000 });
  assert.equal(h.engine.snapshot().phase, 'shortBreak');
});

test('第 4 个专注段结束后进入长休', () => {
  const h = harness();
  h.engine.start();
  for (let i = 0; i < 4; i++) {
    h.advance(25 * 60000);
    h.engine.tick();                 // 专注结束 → 休息
    h.advance(5 * 60000);
    h.engine.tick();                 // 休息结束 → 下一段专注
  }
  // 第 4 段专注结束后应处于长休（上一步 tick 后已进入长休）
  assert.equal(h.engine.snapshot().phase, 'longBreak');
});

test('暂停冻结剩余时间，恢复后继续', () => {
  const h = harness();
  h.engine.start();
  h.advance(10 * 60000);
  h.engine.pause();
  assert.equal(h.engine.snapshot().remainingMs, 15 * 60000);
  h.advance(5 * 60000);
  assert.equal(h.engine.snapshot().remainingMs, 15 * 60000, '暂停期间不走表');
  h.engine.resume();
  h.advance(15 * 60000);
  assert.equal(h.engine.tick().type, 'focusCompleted');
});

test('跳过专注段不记录完成，直接进入休息；停止回到 idle', () => {
  const h = harness();
  h.engine.start({ taskId: 't1' });
  h.advance(60000);
  h.engine.skip();
  assert.equal(h.engine.snapshot().phase, 'shortBreak');
  h.engine.stop();
  assert.equal(h.engine.snapshot().phase, 'idle');
  assert.equal(h.engine.snapshot().taskId, null);
});

test('时长非法时回退默认（1–120 分钟以外）', () => {
  const engine = createFocusEngine({ durations: { workMin: 0, shortBreakMin: 999 }, now: () => 0 });
  engine.start();
  assert.equal(engine.snapshot().totalMs, 25 * 60000, '0 → 回退默认 25 分钟');
});

test('恢复后的精确边界：未到点不触发', () => {
  const h = harness();
  h.engine.start();
  h.advance(10 * 60000);
  h.engine.pause();
  h.advance(5 * 60000);              // 暂停期间时钟流逝，恢复时必须重设 endsAt
  h.engine.resume();
  h.advance(14 * 60000);
  assert.equal(h.engine.tick(), null, '剩余 1 分钟时不得触发');
  h.advance(60000);
  assert.equal(h.engine.tick().type, 'focusCompleted');
});

test('第 4 段后的长休为 15 分钟', () => {
  const h = harness();
  h.engine.start({ taskId: 't1' });
  for (let i = 0; i < 4; i++) {
    h.advance(25 * 60000);
    h.engine.tick();
    if (i < 3) { h.advance(5 * 60000); h.engine.tick(); }
  }
  const snap = h.engine.snapshot();
  assert.equal(snap.phase, 'longBreak');
  assert.equal(snap.totalMs, 15 * 60000);
});

test('休息结束事件携带 taskId 与时长', () => {
  const h = harness();
  h.engine.start({ taskId: 't1' });
  h.advance(25 * 60000);
  h.engine.tick();
  h.advance(5 * 60000);
  assert.deepEqual(h.engine.tick(), { type: 'breakCompleted', taskId: 't1', durationMs: 5 * 60000 });
});

test('短休时长非法时也回退默认', () => {
  const engine = createFocusEngine({ durations: { shortBreakMin: 999 }, now: () => 0 });
  engine.start();
  engine.skip();
  assert.equal(engine.snapshot().totalMs, 5 * 60000);
});
