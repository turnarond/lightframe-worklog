'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createDailyView } = require('./dailyView.mjs');

function node() {
  return { hidden: false, textContent: '', value: '' };
}

function make() {
  const state = {
    today: '2026-12-10',
    tab: 'task',
    dailyDate: '2026-12-10',
    logs: {},
    tasks: [{ completedOn: '2026-12-10', deletedAt: null }, { completedOn: '2026-12-10', deletedAt: 1 }],
    settings: { widget: { expanded: false }, lastReminded: {} }
  };
  const D = { 'w-daily-nudge': node(), 'w-daily-nudge-text': node(), 'w-daily-progress': node() };
  const calls = [];
  let show = true;
  let promptInput = null;
  const daily = {
    renderDailySummary: () => calls.push('summary'),
    renderDaily: () => calls.push('daily'),
    scheduleDailySave: () => calls.push('schedule'),
    flushDailySave: () => calls.push('flush'),
    goDaily: (d) => calls.push('go:' + d),
    copyDaily: () => calls.push('copy'),
    saveInlineProgress: async (v) => { calls.push('saveInline:' + v); return true; }
  };
  const view = createDailyView({
    getState: () => state,
    D,
    daily,
    fitWidgetHeight: () => calls.push('fit'),
    shouldShowDailyPrompt: (input) => { promptInput = input; return show; },
    bridge: { dismissInlineNudge: (d) => { calls.push('dismiss:' + d); return Promise.resolve(); } },
    document: { body: { classList: { toggle: (c, v) => calls.push('class:' + c + ':' + v) } } },
    now: () => new Date(2026, 11, 10, 18, 0)
  });
  return {
    view, state, D, calls,
    setShow: (v) => { show = v; },
    getPromptInput: () => promptInput
  };
}

test('renderDailyNudge: 显示/隐藏，仅状态变化时重排高度', () => {
  const { view, D, calls, setShow, getPromptInput, state } = make();
  view.renderDailyNudge();
  assert.equal(D['w-daily-nudge'].hidden, false);
  assert.equal(D['w-daily-nudge-text'].textContent, '今天完成 1 件，写一句进展');
  assert.ok(calls.includes('class:has-daily-nudge:true'));
  assert.equal(calls.filter((c) => c === 'fit').length, 1);

  view.renderDailyNudge();
  assert.equal(calls.filter((c) => c === 'fit').length, 1, '状态未变不重复重排');

  setShow(false);
  view.renderDailyNudge();
  assert.equal(D['w-daily-nudge'].hidden, true);
  assert.ok(calls.includes('class:has-daily-nudge:false'));
  assert.equal(calls.filter((c) => c === 'fit').length, 2);

  state.settings.widget.expanded = true;
  view.renderDailyNudge();
  assert.equal(getPromptInput().expanded, true);
});

test('renderDailyNudge: 节假日隐藏日终条，开关关闭或周末时恢复', () => {
  const { view, state, D, calls } = make();
  const savedToday = state.today;
  state.settings.holidays = { enabled: true, overrides: [{ date: savedToday, type: 'holiday' }] };
  view.renderDailyNudge();
  assert.equal(D['w-daily-nudge'].hidden, true);
  assert.ok(calls.includes('class:has-daily-nudge:false'));

  state.settings.holidays = { enabled: false, overrides: [{ date: savedToday, type: 'holiday' }] };
  view.renderDailyNudge();
  assert.equal(D['w-daily-nudge'].hidden, false, '开关关闭恢复显示');
  assert.equal(D['w-daily-nudge-text'].textContent, '今天完成 1 件，写一句进展');

  state.today = '2026-12-12';
  state.settings.holidays = { enabled: true, overrides: [] };
  view.renderDailyNudge();
  assert.equal(D['w-daily-nudge'].hidden, false, '周末仍显示日终条');
});

test('saveInlineDaily: 空输入不保存，非空保存并清空', async () => {
  const { view, D, calls } = make();
  D['w-daily-progress'].value = '   ';
  await view.saveInlineDaily();
  assert.ok(!calls.some((c) => c.startsWith('saveInline')));

  D['w-daily-progress'].value = '今天完成了 X';
  await view.saveInlineDaily();
  assert.ok(calls.includes('saveInline:今天完成了 X'));
  assert.equal(D['w-daily-progress'].value, '');
});

test('onDailySaved: 只在日报 Tab 且停留今天时刷新日报视图', () => {
  const { view, state, calls } = make();
  view.onDailySaved();
  assert.ok(!calls.includes('daily'));

  state.tab = 'daily';
  state.dailyDate = state.today;
  view.onDailySaved();
  assert.ok(calls.includes('daily'));
});

test('dismissDailyNudge: 立即隐藏并走独立 IPC', async () => {
  const { view, state, calls } = make();
  view.dismissDailyNudge();
  assert.equal(state.settings.lastReminded.inlineDismissedDate, '2026-12-10');
  assert.ok(calls.includes('dismiss:2026-12-10'));
  await Promise.resolve();
});

test('日报包装函数透传给 daily 实例', () => {
  const { view, calls } = make();
  view.renderDailySummary();
  view.renderDaily();
  view.scheduleDailySave();
  view.flushDailySave();
  view.goDaily('2026-12-09');
  view.copyDaily();
  assert.deepEqual(calls, ['summary', 'daily', 'schedule', 'flush', 'go:2026-12-09', 'copy']);
});

test('dailyView: 缺少依赖时抛出明确错误', () => {
  assert.throws(() => createDailyView({}), /dailyView 缺少依赖: getState/);
});
