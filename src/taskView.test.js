'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createTaskView } = require('./taskView.mjs');
const TM = require('./taskModel.js');
const Editor = require('./editor.js');

const TODAY = '2026-12-10';
const GROUP_DEFS = [
  { key: 'overdue', name: '逾期', dot: 'over' },
  { key: 'today', name: '今天', dot: 'today' },
  { key: 'upcoming', name: '即将到来', dot: 'soon' },
  { key: 'unscheduled', name: '未安排', dot: 'none' },
  { key: 'done', name: '已完成', dot: 'done' }
];

function fakeEl(tag) {
  const listeners = {};
  return {
    tag: tag || 'div',
    children: [],
    attrs: {},
    value: '',
    textContent: '',
    innerHTML: '',
    className: '',
    hidden: false,
    open: false,
    style: {},
    classList: { add() {}, toggle() {}, contains() { return false; } },
    appendChild(c) { this.children.push(c); return c; },
    setAttribute(k, v) { this.attrs[k] = v; },
    getAttribute(k) { return this.attrs[k] === undefined ? null : this.attrs[k]; },
    removeAttribute(k) { delete this.attrs[k]; },
    addEventListener(t, fn) { (listeners[t] = listeners[t] || []).push(fn); },
    dispatch(t, e) { (listeners[t] || []).forEach((fn) => fn(e || {})); },
    querySelectorAll() { return []; },
    focus() { this.focused = true; },
    select() {},
    setSelectionRange() {},
    remove() {}
  };
}

function make() {
  const state = {
    tasks: [{
      id: 't1', title: '写周报', category: '工作', priority: 'mid', dueDate: TODAY,
      details: '', done: false, createdAt: '2026-12-01T00:00:00Z', completedAt: null,
      completedOn: null, updatedAt: 1, deletedAt: null
    }],
    settings: { categories: ['工作', '会议'], widget: { expanded: false } },
    today: TODAY,
    viewDay: TODAY,
    tab: 'task',
    doneGroupOpen: false
  };
  const D = {};
  ['task-groups', 'task-editor', 'te-category', 'te-title', 'te-priority', 'te-date', 'te-details']
    .forEach((id) => { D[id] = fakeEl(id); });
  const calls = [];
  const toasts = [];
  const view = createTaskView({
    getState: () => state,
    D,
    TM: Object.assign({}, TM, { todayString: () => TODAY }),
    el: (tag, attrs, children) => {
      const n = fakeEl(tag);
      if (attrs) {
        Object.keys(attrs).forEach((k) => {
          if (k === 'class') n.className = attrs[k];
          else if (k === 'text') n.textContent = attrs[k];
          else n[k] = attrs[k];
        });
      }
      (children || []).forEach((c) => n.appendChild(c));
      return n;
    },
    clear: (n) => { n.children = []; },
    findIndex: (id) => state.tasks.findIndex((t) => t.id === id),
    GROUP_DEFS,
    createDateTrigger: (getVal, setVal, opts) => {
      const b = fakeEl('button');
      b._getVal = getVal; b._setVal = setVal; b._opts = opts; b._paint = () => {};
      return b;
    },
    paintTeDateTrigger: () => calls.push('paintTe'),
    renderHeader: () => calls.push('header'),
    renderFilterBar: () => calls.push('filter'),
    renderDailySummary: () => calls.push('daily'),
    renderWeekly: () => calls.push('weekly'),
    renderWidget: () => calls.push('widget'),
    writeApi: async (m) => { calls.push('write:' + m); return true; },
    showToast: (msg, kind, action) => { toasts.push({ msg, kind, action }); return true; },
    markUsage: () => Promise.resolve(),
    refreshUsageSummaryIfOpen: () => {},
    Editor,
    renderMarkdown: (s) => '<b>' + s + '</b>'
  });
  return { view, state, D, calls, toasts };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

test('renderTasks: 分组渲染，空列表给空态', () => {
  const { view, state, D } = make();
  view.renderTasks();
  assert.equal(D['task-groups'].children.length, 1);
  assert.equal(D['task-groups'].children[0].className, 'group');
  state.tasks = [];
  view.renderTasks();
  assert.equal(D['task-groups'].children.length, 1);
  assert.equal(D['task-groups'].children[0].className, 'empty');
});

test('buildTaskRow: 行结构、行内控件与日期回调', () => {
  const { view } = make();
  const row = view.buildTaskRow({
    id: 't1', title: '写周报', category: '工作', priority: 'mid', dueDate: TODAY,
    details: '· 第一行\n· 第二行', done: false, deletedAt: null
  });
  assert.equal(row.attrs['data-id'], 't1');
  const labels = row.children.map((c) => c.attrs && c.attrs['aria-label']).filter(Boolean);
  assert.ok(labels.includes('删除任务'));
  assert.ok(labels.includes('编辑任务详情'));
  const body = row.children[1];
  assert.equal(body.children[0].textContent, '写周报');
  assert.equal(body.children[1].innerHTML, '<b>第一行</b>');
});

test('toggleTask: 完成写 completedOn 并落盘', async () => {
  const { view, state, D, calls } = make();
  view.toggleTask('t1');
  assert.equal(state.tasks[0].done, true);
  assert.equal(state.tasks[0].completedOn, TODAY);
  assert.ok(D['task-groups'].children.length > 0);
  assert.ok(calls.includes('widget'));
  await tick();
  assert.ok(calls.includes('write:saveTasks'));
});

test('deleteTask: 软删后可撤销', async () => {
  const { view, state, toasts } = make();
  view.deleteTask('t1');
  assert.ok(state.tasks[0].deletedAt);
  await tick();
  assert.equal(toasts.length, 1);
  assert.equal(toasts[0].action.label, '撤销');
  toasts[0].action.run();
  await tick();
  assert.equal(state.tasks[0].deletedAt, null);
});

test('openEditor / closeEditor: 填充字段并丢弃空的草稿', () => {
  const { view, state, D } = make();
  view.openEditor('t1');
  assert.equal(D['te-title'].value, '写周报');
  assert.equal(D['te-details'].value, '· ');
  assert.equal(D['task-editor'].hidden, false);
  assert.equal(D['task-editor'].attrs['data-editing'], 't1');

  state.tasks.push({ id: 'new1', title: '', category: '工作', updatedAt: 2, deletedAt: null });
  D['task-editor'].attrs['data-new'] = '1';
  D['task-editor'].attrs['data-editing'] = 'new1';
  view.closeEditor();
  assert.equal(state.tasks.some((t) => t.id === 'new1'), false);
  assert.equal(D['task-editor'].hidden, true);
});

test('saveEditor: 空标题拒绝，正常保存写盘', async () => {
  const { view, state, D, toasts } = make();
  view.openEditor('t1');
  D['te-title'].value = '   ';
  await view.saveEditor();
  assert.equal(toasts[0].msg, '标题不能为空');

  D['te-title'].value = '改后';
  D['te-category'].value = '会议';
  D['te-priority'].value = 'high';
  D['te-date'].value = '2026-12-12';
  D['te-details'].value = '· 要点';
  await view.saveEditor();
  const t = state.tasks.find((x) => x.id === 't1');
  assert.equal(t.title, '改后');
  assert.equal(t.category, '会议');
  assert.equal(t.priority, 'high');
  assert.equal(t.dueDate, '2026-12-12');
  assert.equal(t.details, '· 要点');
  assert.ok(toasts.some((x) => x.msg === '已保存'));
});

test('onDetailsKeydown: 回车自动加圆点', () => {
  const { view, D } = make();
  D['te-details'].value = 'abc';
  D['te-details'].selectionStart = 3;
  view.onDetailsKeydown({ key: 'Enter', preventDefault() {} });
  assert.equal(D['te-details'].value, 'abc\n· ');
});

test('taskView: 缺少依赖时抛出明确错误', () => {
  assert.throws(() => createTaskView({}), /taskView 缺少依赖: getState/);
});
