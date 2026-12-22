'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createCalendarView } = require('./calendarView.mjs');

function node() {
  const n = {
    className: '', textContent: '', hidden: false, children: [], style: {}, attrs: {},
    appendChild(c) { n.children.push(c); return c; },
    addEventListener() {},
    setAttribute(k, v) { n.attrs[k] = v; },
    getBoundingClientRect() { return { bottom: 100, top: 80, left: 20 }; }
  };
  n.classList = {
    add(c) { n.className = n.className ? n.className + ' ' + c : c; },
    toggle(c, force) {
      const has = n.className.split(/\s+/).indexOf(c) >= 0;
      const on = force === undefined ? !has : !!force;
      if (on && !has) n.className = n.className ? n.className + ' ' + c : c;
      if (!on && has) n.className = n.className.split(/\s+/).filter((x) => x && x !== c).join(' ');
    }
  };
  return n;
}

function make(opts) {
  const o = opts || {};
  const state = {
    calMonth: 12, calYear: 2026, weekAnchor: '2026-12-10', today: '2026-12-10',
    tasks: [], viewDay: '2026-12-10', tab: 'task',
    settings: { widget: { expanded: false }, holidays: { enabled: true, overrides: [] } }
  };
  const calls = [];
  const grid = node();
  const body = node();
  const view = createCalendarView({
    getState: () => state,
    D: { 'w-cal-grid': grid },
    TM: {
      monthGridMon: o.monthCells
        ? () => o.monthCells
        : () => [{ dateStr: '2026-12-01', day: 1, inMonth: true, isToday: false }],
      countsByDate: () => o.counts || {}
    },
    el: (tag, attrs) => {
      const n = node();
      if (attrs) Object.keys(attrs).forEach((k) => {
        if (k === 'class') n.className = attrs[k];
        else if (k === 'text') n.textContent = attrs[k];
        else n[k] = attrs[k];
      });
      return n;
    },
    clear: (n) => { n.children = []; },
    pad2: (n) => String(n).padStart(2, '0'),
    mmdd: (s) => String(s).slice(5),
    document: {
      body,
      addEventListener() {}, removeEventListener() {}
    },
    window: { innerHeight: 800, innerWidth: 600 },
    renderWidget: () => calls.push('renderWidget'),
    setViewDay: (d) => calls.push('viewDay:' + d),
    switchTab: (t) => calls.push('tab:' + t),
    openNewTask: (d) => calls.push('new:' + d)
  });
  return { view, state, calls, grid, body };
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

// 2026-10 官方数据：10-01 国庆假日、10-10 国庆调休上班、10-11 普通周末、10-14 普通工作日；
// 2026-09-27 为中秋假日（相邻月 muted 格）。
function holidayCells() {
  return [
    { dateStr: '2026-09-27', day: 27, inMonth: false, isToday: false },
    { dateStr: '2026-10-01', day: 1, inMonth: true, isToday: false },
    { dateStr: '2026-10-10', day: 10, inMonth: true, isToday: false },
    { dateStr: '2026-10-11', day: 11, inMonth: true, isToday: false },
    { dateStr: '2026-10-14', day: 14, inMonth: true, isToday: false }
  ];
}

test('renderWidgetCalendar: 迷你月历标记官方假日与调休（含相邻月 muted 格），且保留原文案', () => {
  const { view, state, grid } = make({ monthCells: holidayCells(), counts: { '2026-10-01': 2 } });
  state.settings.widget.expanded = true;
  state.calYear = 2026;
  state.calMonth = 10;
  view.renderWidgetCalendar();
  assert.equal(grid.children.length, 5);
  assert.match(grid.children[0].className, /\bmuted\b/);
  assert.match(grid.children[0].className, /\bis-holiday\b/);
  assert.match(grid.children[0].title, /休息日/);
  assert.match(grid.children[0].title, /双击新建任务/);
  assert.match(grid.children[0].attrs['aria-label'], /休息日/);
  assert.match(grid.children[0].attrs['aria-label'], /9月27日/);
  assert.match(grid.children[0].attrs['aria-label'], /双击新建任务/);
  assert.match(grid.children[1].className, /\bis-holiday\b/);
  assert.match(grid.children[1].title, /休息日/);
  assert.match(grid.children[1].attrs['aria-label'], /休息日/);
  assert.match(grid.children[1].attrs['aria-label'], /10月1日/);
  assert.match(grid.children[1].attrs['aria-label'], /2 项待办/);
  assert.match(grid.children[2].className, /\bis-makeup\b/);
  assert.match(grid.children[2].title, /调休上班日/);
  assert.match(grid.children[2].title, /双击新建任务/);
  assert.match(grid.children[2].attrs['aria-label'], /调休上班日/);
  assert.match(grid.children[2].attrs['aria-label'], /10月10日/);
  assert.doesNotMatch(grid.children[3].className, /is-holiday|is-makeup/);
  assert.doesNotMatch(grid.children[3].title, /休息日|调休上班日/);
  assert.match(grid.children[3].title, /双击新建任务/);
  assert.doesNotMatch(grid.children[3].attrs['aria-label'], /休息日|调休上班日/);
  assert.match(grid.children[3].attrs['aria-label'], /10月11日/);
  assert.doesNotMatch(grid.children[4].className, /is-holiday|is-makeup/);
  assert.doesNotMatch(grid.children[4].title, /休息日|调休上班日/);
  assert.doesNotMatch(grid.children[4].attrs['aria-label'], /休息日|调休上班日/);
  assert.match(grid.children[4].attrs['aria-label'], /10月14日/);
});

test('openDatePopover: 日期弹层标记官方假日与调休，且保留日期信息', () => {
  const { view, body } = make({ monthCells: holidayCells() });
  view.openDatePopover(node(), '2026-10-14', () => {});
  const pop = body.children[0];
  const grid = pop.children[2]; // head, week, grid, foot
  assert.equal(grid.children.length, 5);
  assert.match(grid.children[0].className, /\bis-holiday\b/);
  assert.match(grid.children[0].title, /休息日/);
  assert.match(grid.children[0].title, /单击选择/);
  assert.match(grid.children[0].attrs['aria-label'], /休息日/);
  assert.match(grid.children[0].attrs['aria-label'], /2026-09-27/);
  assert.match(grid.children[1].className, /\bis-holiday\b/);
  assert.match(grid.children[1].title, /休息日/);
  assert.match(grid.children[1].attrs['aria-label'], /休息日/);
  assert.match(grid.children[1].attrs['aria-label'], /2026-10-01/);
  assert.match(grid.children[2].className, /\bis-makeup\b/);
  assert.match(grid.children[2].title, /调休上班日/);
  assert.match(grid.children[2].attrs['aria-label'], /调休上班日/);
  assert.match(grid.children[2].attrs['aria-label'], /2026-10-10/);
  assert.doesNotMatch(grid.children[3].className, /is-holiday|is-makeup/);
  assert.doesNotMatch(grid.children[3].title, /休息日|调休上班日/);
  assert.match(grid.children[3].attrs['aria-label'], /2026-10-11/);
  assert.match(grid.children[4].className, /\bsel\b/);
  assert.doesNotMatch(grid.children[4].className, /is-holiday|is-makeup/);
  assert.doesNotMatch(grid.children[4].title, /休息日|调休上班日/);
  assert.match(grid.children[4].attrs['aria-label'], /2026-10-14/);
});
