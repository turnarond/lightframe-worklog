'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createWeeklyView } = require('./weeklyView.mjs');

test('周报包装函数透传给 weekly 实例', () => {
  const calls = [];
  const weekly = {
    renderWeekly: () => calls.push('render'),
    scheduleWeeklyPlanSave: () => calls.push('schedule'),
    flushWeeklyPlan: () => calls.push('flush'),
    goWeek: (d) => calls.push('go:' + d),
    copyWeekly: () => calls.push('copy')
  };
  const view = createWeeklyView({ weekly });
  view.renderWeekly();
  view.scheduleWeeklyPlanSave();
  view.flushWeeklyPlan();
  view.goWeek(1);
  view.copyWeekly();
  assert.deepEqual(calls, ['render', 'schedule', 'flush', 'go:1', 'copy']);
});

test('weeklyView: 缺少依赖时抛出明确错误', () => {
  assert.throws(() => createWeeklyView({}), /weeklyView 缺少依赖: weekly/);
});
