'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createUsageView } = require('./usageView.mjs');

function make(summary) {
  const D = { 'usage-summary': { textContent: '' }, 'settings-modal': { hidden: false } };
  const calls = [];
  const view = createUsageView({
    getD: () => D,
    bridge: {
      getUsageSummary: async () => {
        calls.push('get');
        if (summary instanceof Error) throw summary;
        return summary;
      },
      focus: { getSummary: async () => ({ todayMs: 50 * 60000, weekMs: 150 * 60000 }) }
    }
  });
  return { view, D, calls };
}

const SUMMARY = {
  last7: { activeDays: 3, captures: 5, dailyCloses: 2 },
  last28: { activeDays: 9 }
};

test('renderUsageSummary: 有数据时格式化 7/28 天读数', async () => {
  const { view, D } = make(SUMMARY);
  await view.renderUsageSummary();
  assert.match(D['usage-summary'].textContent, /近 7 天使用 3 天/);
  assert.match(D['usage-summary'].textContent, /捕获 5 条/);
  assert.match(D['usage-summary'].textContent, /近 28 天使用 9 天/);
  assert.match(D['usage-summary'].textContent, /专注 今日 50 分钟 · 本周 150 分钟/);
});

test('renderUsageSummary: 无数据或异常时降级', async () => {
  const { view, D } = make(null);
  await view.renderUsageSummary();
  assert.equal(D['usage-summary'].textContent, '暂无使用记录');
  const err = make(new Error('boom'));
  await err.view.renderUsageSummary();
  assert.equal(err.D['usage-summary'].textContent, '暂无使用记录');
});

test('renderUsageSummary: bridge 缺少 focus 时不写专注段且不抛错', async () => {
  const D = { 'usage-summary': { textContent: '' }, 'settings-modal': { hidden: false } };
  const view = createUsageView({
    getD: () => D,
    bridge: { getUsageSummary: async () => SUMMARY }
  });
  await view.renderUsageSummary();
  assert.match(D['usage-summary'].textContent, /近 7 天使用 3 天/);
  assert.doesNotMatch(D['usage-summary'].textContent, /专注/);
});

test('renderUsageSummary: getSummary 拒绝时仍显示使用读数、不显示专注段', async () => {
  const D = { 'usage-summary': { textContent: '' }, 'settings-modal': { hidden: false } };
  const view = createUsageView({
    getD: () => D,
    bridge: {
      getUsageSummary: async () => SUMMARY,
      focus: { getSummary: async () => { throw new Error('ipc fail'); } }
    }
  });
  await view.renderUsageSummary();
  assert.match(D['usage-summary'].textContent, /近 7 天使用 3 天/);
  assert.doesNotMatch(D['usage-summary'].textContent, /专注/);
});

test('refreshUsageSummaryIfOpen: 只在设置弹窗打开时刷新', async () => {
  const { view, D, calls } = make(SUMMARY);
  D['settings-modal'].hidden = true;
  view.refreshUsageSummaryIfOpen();
  assert.equal(calls.length, 0);
  D['settings-modal'].hidden = false;
  view.refreshUsageSummaryIfOpen();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(calls.length, 1);
});
