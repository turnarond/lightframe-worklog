'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createCalendarView } = require('./calendarView.mjs');

function make() {
  const state = {
    calMonth: 12, calYear: 2026, weekAnchor: '2026-12-10', today: '2026-12-10',
    tasks: [], viewDay: '2026-12-10', tab: 'task',
    settings: { widget: { expanded: false } }
  };
  const calls = [];
  const view = createCalendarView({
    getState: () => state,
    D: {},
    TM: {
      monthGridMon: () => [{ dateStr: '2026-12-01', day: 1, inMonth: true, isToday: false }],
      countsByDate: () => ({})
    },
    el: () => ({ appendChild() {}, addEventListener() {}, classList: { add() {}, toggle() {} }, setAttribute() {}, style: {} }),
    clear: () => {},
    pad2: (n) => String(n).padStart(2, '0'),
    mmdd: (s) => String(s).slice(5),
    document: {
      body: { appendChild() {} },
      addEventListener() {}, removeEventListener() {}
    },
    window: { innerHeight: 800, innerWidth: 600 },
    renderWidget: () => calls.push('renderWidget'),
    setViewDay: (d) => calls.push('viewDay:' + d),
    switchTab: (t) => calls.push('tab:' + t),
    openNewTask: (d) => calls.push('new:' + d)
  });
  return { view, state, calls };
}

test('weekDates: 周一起始，跨月/跨年正确', () => {
  const { view } = make();
  assert.deepEqual(view.weekDates('2026-12-10'), [
    '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13'
  ]);
  assert.deepEqual(view.weekDates('2026-01-01'), [
    '2025-12-29', '2025-12-30', '2025-12-31', '2026-01-01', '2026-01-02', '2026-01-03', '2026-01-04'
  ]);
});

test('shiftMonth: 跨年回绕并触发挂件重渲染', () => {
  const { view, state, calls } = make();
  state.calMonth = 1;
  state.calYear = 2026;
  view.shiftMonth(-1);
  assert.equal(state.calMonth, 12);
  assert.equal(state.calYear, 2025);
  view.shiftMonth(1);
  assert.equal(state.calMonth, 1);
  assert.equal(state.calYear, 2026);
  assert.deepEqual(calls, ['renderWidget', 'renderWidget']);
});

test('shiftWeek: 以周一为锚点前后移动一周', () => {
  const { view, state, calls } = make();
  view.shiftWeek(1);
  assert.equal(state.weekAnchor, '2026-12-14');
  view.shiftWeek(-2);
  assert.equal(state.weekAnchor, '2026-11-30');
  assert.equal(calls.length, 2);
});

test('onWidgetDayClick: 更新年月、筛选日期，展开态回任务 Tab', () => {
  const { view, state, calls } = make();
  state.settings.widget.expanded = true;
  state.tab = 'daily';
  view.onWidgetDayClick('2026-11-05');
  assert.equal(state.calYear, 2026);
  assert.equal(state.calMonth, 11);
  assert.deepEqual(calls, ['viewDay:2026-11-05', 'tab:task']);

  calls.length = 0;
  state.settings.widget.expanded = false;
  view.onWidgetDayClick('2026-11-06');
  assert.deepEqual(calls, ['viewDay:2026-11-06']);
});

test('monthCellsMonFirst: 优先用周一网格，缺失时回退', () => {
  const { view } = make();
  assert.equal(view.monthCellsMonFirst(2026, 12).length, 1);
});

test('calendarView: 缺少依赖时抛出明确错误', () => {
  assert.throws(() => createCalendarView({}), /calendarView 缺少依赖: getState/);
});
