'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { applyDayRollover } = require('./dayRollover.mjs');

test('applyDayRollover: 同一天不动作', async () => {
  const state = { today: '2026-12-12', dailyDate: '2026-12-12', viewDay: '2026-12-12' };
  let flushed = 0;
  const changed = await applyDayRollover({
    today: '2026-12-12', state, flushDailySave: async () => { flushed++; }
  });
  assert.equal(changed, false);
  assert.equal(flushed, 0);
});

test('applyDayRollover: 先 flush 旧今天再滚动 dailyDate/today/viewDay', async () => {
  const state = { today: '2026-12-12', dailyDate: '2026-12-12', viewDay: '2026-12-12' };
  const seen = [];
  const changed = await applyDayRollover({
    today: '2026-12-13',
    state,
    flushDailySave: async () => {
      seen.push(state.today + '/' + state.dailyDate);
      await new Promise((r) => setImmediate(r));
      seen.push(state.today + '/' + state.dailyDate);
    }
  });
  assert.equal(changed, true);
  assert.deepEqual(seen, ['2026-12-12/2026-12-12', '2026-12-12/2026-12-12'], 'flush 期间仍是旧日期');
  assert.equal(state.today, '2026-12-13');
  assert.equal(state.dailyDate, '2026-12-13');
  assert.equal(state.viewDay, '2026-12-13');
});

test('applyDayRollover: 日报停在别的日期时不动 dailyDate 也不 flush', async () => {
  const state = { today: '2026-12-12', dailyDate: '2026-12-03', viewDay: '2026-12-05' };
  let flushed = 0;
  const changed = await applyDayRollover({
    today: '2026-12-13', state, flushDailySave: async () => { flushed++; }
  });
  assert.equal(changed, true);
  assert.equal(flushed, 0);
  assert.equal(state.dailyDate, '2026-12-03');
  assert.equal(state.viewDay, '2026-12-05', '手动选中的日期不跟随');
  assert.equal(state.today, '2026-12-13');
});

test('applyDayRollover: flush 失败时 today 与 dailyDate 保持旧值', async () => {
  const state = { today: '2026-12-12', dailyDate: '2026-12-12', viewDay: '2026-12-12' };
  await assert.rejects(
    () => applyDayRollover({
      today: '2026-12-13',
      state,
      flushDailySave: async () => { throw new Error('write failed'); }
    }),
    /write failed/
  );
  assert.equal(state.today, '2026-12-12');
  assert.equal(state.dailyDate, '2026-12-12');
});
