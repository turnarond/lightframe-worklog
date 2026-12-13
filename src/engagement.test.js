const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('./engagement.mjs');

const today = '2026-12-12';
const at = (h, m) => new Date(2026, 11, 12, h, m, 0, 0);

test('computeTodayStatus: 统计到期、逾期、完成与日报空态', () => {
  const tasks = [
    { done: false, dueDate: today, completedOn: null },
    { done: false, dueDate: '2026-12-11', completedOn: null },
    { done: true, dueDate: '2026-12-12', completedOn: today },
    { done: false, dueDate: today, deletedAt: 123 }
  ];
  assert.deepEqual(E.computeTodayStatus(tasks, {}, today), {
    dueToday: 1, overdue: 1, dailyBlank: true, completedToday: 1
  });
});

test('formatTrayTooltip: 逾期、无逾期与日报已写分支', () => {
  const sync = { state: 'synced', pending: 0 };
  assert.equal(E.formatTrayTooltip({ dueToday: 2, overdue: 1, dailyBlank: true }, sync),
    '光影工作志 · 今日 2 项 · 逾期 1 项 · 日报未写');
  assert.equal(E.formatTrayTooltip({ dueToday: 2, overdue: 0, dailyBlank: true }, sync),
    '光影工作志 · 今日 2 项 · 日报未写');
  assert.equal(E.formatTrayTooltip({ dueToday: 2, overdue: 0, dailyBlank: false }, sync),
    '光影工作志 · 今日 2 项 · 日报已写');
  assert.equal(E.formatTrayTooltip({ dueToday: 0, overdue: 0, dailyBlank: false }, sync),
    '光影工作志 · 今日无待办 · 日报已写');
});

test('buildTrayLabels: 显示今日数量与日报状态', () => {
  assert.deepEqual(E.buildTrayLabels({ dueToday: 2, dailyBlank: true }), {
    task: '今日任务（2）', daily: '今天日报（未写）'
  });
  assert.deepEqual(E.buildTrayLabels({ dueToday: 2, dailyBlank: false }), {
    task: '今日任务（2）', daily: '今天日报（已写）'
  });
});

test('shouldSendDailyNudge: 17:29 不发，17:30 发一次，稍后最多一次', () => {
  const status = { dueToday: 1, overdue: 0, dailyBlank: true };
  assert.equal(E.shouldSendDailyNudge({ now: at(17, 29), lastReminded: {}, status }).send, false);
  assert.deepEqual(E.shouldSendDailyNudge({ now: at(17, 30), lastReminded: {}, status }), { send: true, kind: 'primary' });
  const first = { nudgeDate: today, nudgeCount: 1, snoozeUntil: new Date(2026, 11, 12, 18, 0).toISOString() };
  assert.equal(E.shouldSendDailyNudge({ now: at(17, 45), lastReminded: first, status }).send, false);
  assert.deepEqual(E.shouldSendDailyNudge({ now: at(18, 0), lastReminded: first, status }), { send: true, kind: 'snooze' });
  assert.equal(E.shouldSendDailyNudge({ now: at(18, 31), lastReminded: { ...first, nudgeCount: 2 }, status }).send, false);
  // 设计措辞：仅 nudgeCount === 1 时才补发 snooze
  assert.equal(E.shouldSendDailyNudge({ now: at(18, 0), lastReminded: { ...first, nudgeCount: 0 }, status }).send, false);
});

test('shouldSendDailyNudge: 22:00 后不发，无待办且日报已写不发', () => {
  const status = { dueToday: 0, overdue: 0, dailyBlank: false };
  assert.equal(E.shouldSendDailyNudge({ now: at(22, 0), lastReminded: {}, status }).send, false);
  assert.equal(E.shouldSendDailyNudge({ now: at(17, 30), lastReminded: {}, status }).send, false);
});

test('shouldShowDailyPrompt: 17:00 后、收起、日报为空且未隐藏才显示', () => {
  assert.equal(E.shouldShowDailyPrompt({ now: at(16, 59), today, progress: '', dismissedDate: '', expanded: false }), false);
  assert.equal(E.shouldShowDailyPrompt({ now: at(17, 0), today, progress: '', dismissedDate: '', expanded: false }), true);
  assert.equal(E.shouldShowDailyPrompt({ now: at(17, 0), today, progress: '', dismissedDate: today, expanded: false }), false);
  assert.equal(E.shouldShowDailyPrompt({ now: at(17, 0), today, progress: '已写', dismissedDate: '', expanded: false }), false);
  assert.equal(E.shouldShowDailyPrompt({ now: at(17, 0), today, progress: '', dismissedDate: '', expanded: true }), false);
});

test('summarizeUsage: 只算用户动作日，7/28 天窗口正确', () => {
  const days = {
    '2026-12-12': { captures: 2, completions: 1, dailyCloseAt: '2026-12-12T20:00:00.000Z' },
    '2026-12-11': { nudgesSent: 1 },
    '2026-12-05': { firstOpenAt: '2026-12-05T09:00:00.000Z' },
    '2026-11-20': { firstOpenAt: '2026-11-20T09:00:00.000Z' }
  };
  // 2026-12-11 只有 nudge 记录，不算活跃日
  assert.equal(E.summarizeUsage(days, today, 2).activeDays, 1);
  assert.deepEqual(E.summarizeUsage(days, today, 7), {
    activeDays: 1, captures: 2, completions: 1, dailyCloses: 1
  });
  assert.deepEqual(E.summarizeUsage(days, today, 28), {
    activeDays: 3, captures: 2, completions: 1, dailyCloses: 1
  });
});

test('summarizeUsage: 空数据与非对象输入返回零值', () => {
  const zero = { activeDays: 0, captures: 0, completions: 0, dailyCloses: 0 };
  assert.deepEqual(E.summarizeUsage({}, today, 7), zero);
  assert.deepEqual(E.summarizeUsage(null, today, 7), zero);
  assert.deepEqual(E.summarizeUsage('bad', today, 7), zero);
});
