'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('./alarmEngine.mjs');

function alarm(over) {
  return Object.assign({ id: 'a', message: '抢票', at: 10000000, advanceMin: 5, status: 'pending', snoozedUntil: 0, firedAt: 0, createdAt: 0 }, over);
}

test('effectiveAt: 提前量优先，贪睡覆盖', () => {
  assert.equal(E.effectiveAt(alarm()), 10000000 - 5 * 60000);
  assert.equal(E.effectiveAt(alarm({ snoozedUntil: 10000020 })), 10000020);
});

test('dueAlarms / missedAlarms: 到点与 60 秒宽限', () => {
  const list = [alarm({ id: 'a', at: 1000000, advanceMin: 0 }), alarm({ id: 'b', at: 9000000, advanceMin: 0 })];
  assert.deepEqual(E.dueAlarms(list, 1000000).map((a) => a.id), ['a']);
  assert.deepEqual(E.missedAlarms(list, 1000000 + 30000).map((a) => a.id), []);
  assert.deepEqual(E.missedAlarms(list, 1000000 + 61000).map((a) => a.id), ['a']);
  assert.deepEqual(E.missedAlarms([alarm({ id: 'c', status: 'done' })], 99999999).map((a) => a.id), []);
});

test('dueAlarms: 只返回 pending，done/missed 即使到点也不返回', () => {
  const list = [
    alarm({ id: 'p', at: 100000, advanceMin: 0, status: 'pending' }),
    alarm({ id: 'd', at: 100000, advanceMin: 0, status: 'done' }),
    alarm({ id: 'm', at: 100000, advanceMin: 0, status: 'missed' }),
  ];
  assert.deepEqual(E.dueAlarms(list, 200000).map((a) => a.id), ['p']);
});

test('snooze: 不可变，默认 5 分钟，显式分钟生效', () => {
  const a = alarm();
  const b = E.snooze(a, 1000);
  assert.equal(a.snoozedUntil, 0);
  assert.equal(b.snoozedUntil, 1000 + 5 * 60000);
  assert.equal(E.snooze(a, 1000, 7).snoozedUntil, 1000 + 7 * 60000);
});

test('normalizeAlarms: 过滤非法、去重、按生效时间排序', () => {
  const raw = [alarm({ id: 'x', at: 3 }), alarm({ id: 'x', at: 5 }), null, alarm({ id: 'y', at: 0 }), alarm({ id: 'z', at: 1 })];
  const out = E.normalizeAlarms(raw);
  assert.deepEqual(out.map((a) => a.id), ['z', 'x']);
  assert.equal(out.find((a) => a.id === 'x').at, 5, '同 id 保留后者');
});

test('normalizeAlarms: 按生效时间排序而非 at', () => {
  // at 序：late(400000) < early(500000)；生效序：early(200000) < late(400000)，两者相反
  const raw = [alarm({ id: 'late', at: 400000, advanceMin: 0 }), alarm({ id: 'early', at: 500000, advanceMin: 5 })];
  assert.deepEqual(E.normalizeAlarms(raw).map((a) => a.id), ['early', 'late']);
});

test('格式化', () => {
  assert.equal(E.formatCountdown(125 * 60000), '2 小时 5 分钟后');
  assert.equal(E.formatCountdown(30000), '1 分钟后');
  const body = E.formatFireBody(alarm({ at: new Date(2026, 11, 22, 22, 0).getTime(), advanceMin: 5 }));
  assert.match(body, /5 分钟后（22:00）：抢票/);
});

test('formatFireBody: 传 now 用真实剩余时间，不传 now 沿用提前量', () => {
  const at = new Date(2026, 11, 22, 22, 0).getTime();
  const a = alarm({ at, advanceMin: 5 });
  assert.equal(E.formatFireBody(a, at - 10 * 60000), '10 分钟后（22:00）：抢票');
  assert.equal(E.formatFireBody(a, at), '现在（22:00）：抢票');
  assert.equal(E.formatFireBody(a, at + 61000), '现在（22:00）：抢票');
  assert.equal(E.formatFireBody(a), '5 分钟后（22:00）：抢票');
});
