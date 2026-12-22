'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createWidgetView } = require('./widgetView.mjs');
const TM = require('./taskModel.js');

function node() {
  return {
    hidden: false, textContent: '', className: '', children: [], attrs: {},
    appendChild(c) { this.children.push(c); return c; },
    setAttribute(k, v) { this.attrs[k] = v; },
    getAttribute(k) { return this.attrs[k] === undefined ? null : this.attrs[k]; },
    addEventListener() {}
  };
}

function make() {
  const state = {
    today: '2026-12-10',
    viewDay: '2026-12-10',
    weekAnchor: '2026-12-10',
    tasks: [{
      id: 't1', title: '写周报', category: '工作', priority: 'mid', dueDate: '2026-12-10',
      details: '· 要点', done: false, deletedAt: null
    }],
    addPriority: 'mid',
    settings: {
      widget: { expanded: false, opacity: 0.9, blur: 14, scale: 1 },
      lastCategory: '工作'
    }
  };
  const D = {};
  ['w-tlist', 'w-todayLabel', 'w-todayCount', 'w-dateBig', 'w-dateMeta', 'w-dateCount',
    'w-daytype', 'w-upcoming',
    'w-expand', 'w-cal', 'panel-cal-slot', 'w-body', 'w-panel', 'qa-date', 'task-editor']
    .forEach((id) => { D[id] = node(); });
  const calls = [];
  const view = createWidgetView({
    getState: () => state,
    D,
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
    TM: Object.assign({}, TM, { todayString: () => '2026-12-10' }),
    mmdd: (s) => String(s).slice(5),
    weekdayOf: () => '周四',
    openEditor: (id) => calls.push('edit:' + id),
    renderWidgetCalendar: () => calls.push('calendar'),
    renderDailyNudge: () => calls.push('nudge'),
    syncQuickDate: () => calls.push('syncDate'),
    bridge: {
      setHeight: (h) => calls.push('height:' + h),
      setWidgetExpanded: async (v) => calls.push('expanded:' + v)
    },
    apiCall: async (m) => calls.push('api:' + m),
    document: {
      documentElement: { style: { setProperty: (k, v) => calls.push('css:' + k + '=' + v) } },
      body: {
        classList: { toggle: (c, v) => calls.push('class:' + c + ':' + v) },
        style: { height: '' },
        scrollHeight: 500
      }
    }
  });
  return { view, state, D, calls };
}

test('renderWidgetToday: 今日任务、计数、日期抬头与空态', () => {
  const { view, state, D } = make();
  view.renderWidgetToday();
  assert.equal(D['w-tlist'].children.length, 1);
  assert.equal(D['w-todayLabel'].textContent, '今日任务');
  assert.equal(D['w-todayCount'].textContent, '(1)');
  assert.equal(D['w-dateBig'].textContent, '10');
  assert.equal(D['w-dateMeta'].textContent, '十二月 · 周四');
  assert.equal(D['w-dateCount'].textContent, '01 件');

  state.tasks = [];
  view.renderWidgetToday();
  assert.equal(D['w-tlist'].children[0].className, 'empty');
});

test('renderWidgetToday: 非今天显示日期标签', () => {
  const { view, state, D } = make();
  state.viewDay = '2026-12-09';
  view.renderWidgetToday();
  assert.equal(D['w-todayLabel'].textContent, '12-09 周四 任务');
});

test('renderWidgetToday: 假日显示休班标记', () => {
  const { view, state, D } = make();
  state.settings.holidays = { enabled: true, overrides: [{ date: '2026-12-10', type: 'holiday' }] };
  view.renderWidgetToday();
  assert.equal(D['w-daytype'].textContent, '休');
  assert.equal(D['w-daytype'].hidden, false);
});

test('renderWidgetToday: 普通日隐藏休班标记', () => {
  const { view, D } = make();
  view.renderWidgetToday();
  assert.equal(D['w-daytype'].textContent, '');
  assert.equal(D['w-daytype'].hidden, true);
});

test('renderWidgetToday: 明日为假日时显示节前提示', () => {
  const { view, state, D } = make();
  state.settings.holidays = { enabled: true, overrides: [{ date: '2026-12-11', type: 'holiday' }] };
  view.renderWidgetToday();
  assert.equal(D['w-upcoming'].textContent, '明天休');
  assert.equal(D['w-upcoming'].hidden, false);
});

test('renderWidgetToday: 休班标记跟随显示日、节前提示仍按今天计算', () => {
  const { view, state, D } = make();
  // today=2026-12-10 普通日；viewDay=2026-12-09 假日；明天 2026-12-11 假日。
  state.settings.holidays = {
    enabled: true,
    overrides: [
      { date: '2026-12-09', type: 'holiday' },
      { date: '2026-12-11', type: 'holiday' }
    ]
  };
  state.viewDay = '2026-12-09';
  view.renderWidgetToday();
  assert.equal(D['w-daytype'].textContent, '休');
  assert.equal(D['w-daytype'].hidden, false);
  // 提示基于 today（普通）与明天（假日），不受 viewDay 影响。
  assert.equal(D['w-upcoming'].textContent, '明天休');
  assert.equal(D['w-upcoming'].hidden, false);
});

test('renderWidget: 依次渲染月历、今日、日终条并适配高度', () => {
  const { view, calls } = make();
  view.renderWidget();
  assert.deepEqual(calls, ['calendar', 'nudge', 'height:500']);
});

test('applyWidgetStyle: 写入 CSS 变量与展开类', () => {
  const { view, state, D, calls } = make();
  state.settings.widget.expanded = true;
  view.applyWidgetStyle();
  assert.ok(calls.includes('css:--w-opacity=0.9'));
  assert.ok(calls.includes('css:--w-blur=14px'));
  assert.ok(calls.includes('css:--w-scale=1'));
  assert.ok(calls.includes('class:expanded:true'));
  assert.equal(D['w-expand'].attrs['aria-pressed'], 'true');
});

test('toggleExpand: 展开/收起搬移月历、同步日期并落盘', async () => {
  const { view, state, D, calls } = make();
  await view.toggleExpand();
  assert.equal(state.settings.widget.expanded, true);
  assert.equal(D['w-panel'].hidden, false);
  assert.equal(D['panel-cal-slot'].children.includes(D['w-cal']), true);
  assert.equal(D['qa-date'].value, '');
  assert.ok(calls.includes('expanded:true'));
  assert.ok(calls.includes('api:saveSettings'));

  D['w-cal'].value = '2026-12-08';
  await view.toggleExpand();
  assert.equal(state.settings.widget.expanded, false);
  assert.equal(D['w-body'].children.includes(D['w-cal']), true);
  assert.equal(state.weekAnchor, state.viewDay);
  assert.ok(calls.includes('syncDate'));
});

test('fitWidgetHeight: 量内容高度后恢复原样式并调用 setHeight', () => {
  const { view, calls } = make();
  view.fitWidgetHeight();
  assert.ok(calls.includes('height:500'));
});

test('openNewTask: 创建草稿、打开编辑器并标记新建', () => {
  const { view, state, D, calls } = make();
  view.openNewTask('2026-12-11');
  const draft = state.tasks[state.tasks.length - 1];
  assert.equal(draft.title, '');
  assert.equal(draft.dueDate, '2026-12-11');
  assert.equal(draft.category, '工作');
  assert.ok(calls.includes('edit:' + draft.id));
  assert.equal(D['task-editor'].attrs['data-new'], '1');
});
