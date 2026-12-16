'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createComposeView } = require('./composeView.mjs');

function node(tag) {
  return {
    tag: tag || 'div',
    children: [],
    attrs: {},
    value: '',
    textContent: '',
    className: '',
    title: '',
    hidden: false,
    appendChild(c) { this.children.push(c); return c; },
    setAttribute(k, v) { this.attrs[k] = v; },
    getAttribute(k) { return this.attrs[k]; },
    querySelectorAll() { return []; },
    addEventListener() {},
    focus() { this.focused = true; }
  };
}

function make() {
  const state = {
    settings: { categories: ['工作', '会议'], lastCategory: '工作', widget: { expanded: false } },
    addPriority: 'mid',
    viewDay: '2026-12-10',
    today: '2026-12-10',
    tasks: [],
    qaAttachments: []
  };
  const D = {
    'qa-category': node('select'),
    'qa-priority': node('div'),
    'qa-date': node('input'),
    'qa-parse': node('div'),
    'qa-title': node('input')
  };
  const calls = [];
  const created = [];
  const view = createComposeView({
    getState: () => state,
    D,
    TM: {
      createTask: (input) => { created.push(input); return Object.assign({ id: 'new' }, input); }
    },
    el: (tag, attrs) => Object.assign(node(tag), attrs || {}),
    clear: (n) => { n.children = []; },
    parseQuickInput: (text, opts) => require('./quickParse.mjs').parseQuickInput(text, Object.assign({ now: new Date(2026, 11, 10, 10, 0) }, opts)),
    appendPathsToDetails: (base, paths) => base + (paths || []).map((p) => '\n· ' + p).join(''),
    showToast: (m, k) => calls.push('toast:' + m + ':' + (k || '')),
    writeApi: async (m) => { calls.push('write:' + m); return true; },
    persistSettings: async () => { calls.push('persist'); },
    categoryFallback: (cats, fb) => (cats && cats[0]) || fb,
    markUsage: () => Promise.resolve(),
    refreshUsageSummaryIfOpen: () => {},
    renderTasks: () => calls.push('renderTasks'),
    renderWidget: () => calls.push('renderWidget'),
    paintQaDateTrigger: () => calls.push('paintDate'),
    document: { createElement: (t) => node(t) }
  });
  return { view, state, D, calls, created };
}

test('renderCategorySelect: 按分类重建并选中 lastCategory', () => {
  const { view, D } = make();
  view.renderCategorySelect();
  assert.equal(D['qa-category'].children.length, 2);
  assert.equal(D['qa-category'].children[1].value, '会议');
  assert.equal(D['qa-category'].value, '工作');
});

test('优先级按钮与点击更新', () => {
  const { view, state } = make();
  const buttons = [
    Object.assign(node('button'), { attrs: { 'data-p': 'high' } }),
    Object.assign(node('button'), { attrs: { 'data-p': 'mid' } })
  ];
  const target = node('div');
  target.querySelectorAll = () => buttons;
  state.addPriority = 'mid';
  // 用真实 D 节点替换
  const ctx = make();
  ctx.D['qa-priority'].querySelectorAll = () => buttons;
  ctx.view.renderPriorityButtons();
  assert.equal(buttons[1].attrs['aria-pressed'], 'true');
  assert.equal(buttons[0].attrs['aria-pressed'], 'false');
  ctx.view.onPriorityClick({ target: { closest: () => buttons[0] } });
  assert.equal(ctx.state.addPriority, 'high');
  assert.equal(buttons[0].attrs['aria-pressed'], 'true');
  void view;
});

test('syncQuickDate: 收起态写当前查看日并重绘触发器，展开态不动', () => {
  const { view, state, D, calls } = make();
  view.syncQuickDate();
  assert.equal(D['qa-date'].value, '2026-12-10');
  assert.deepEqual(calls, ['paintDate']);
  state.settings.widget.expanded = true;
  D['qa-date'].value = '';
  view.syncQuickDate();
  assert.equal(D['qa-date'].value, '');
});

test('renderQuickParse: token chip、附件 chip 与 hidden 判定', () => {
  const { view, state, D } = make();
  D['qa-title'].value = '明天 !高 #工作';
  state.qaAttachments = ['D:\\a\\b.txt'];
  view.renderQuickParse();
  assert.equal(D['qa-parse'].hidden, false);
  assert.equal(D['qa-parse'].children.length, 4); // 截止 / 分类 / 优先级 / 附件
  assert.equal(D['qa-parse'].children[3].title, 'D:\\a\\b.txt');

  D['qa-title'].value = '';
  state.qaAttachments = [];
  view.renderQuickParse();
  assert.equal(D['qa-parse'].hidden, true);
});

test('handleAdd: 解析值覆盖控件、写盘并复位', async () => {
  const { view, state, D, calls, created } = make();
  D['qa-title'].value = '明天 !高 #会议 开会';
  D['qa-category'].value = '工作';
  D['qa-date'].value = '2026-12-20';
  state.qaAttachments = ['D:\\x.txt'];

  await view.handleAdd({ preventDefault() {} });

  assert.equal(created.length, 1);
  assert.equal(created[0].title, '开会');
  assert.equal(created[0].category, '会议');
  assert.equal(created[0].priority, 'high');
  assert.equal(created[0].dueDate, '2026-12-11');
  assert.match(created[0].details, /D:\\x\.txt/);
  assert.equal(state.tasks.length, 1);
  assert.equal(state.settings.lastCategory, '会议');
  assert.equal(state.addPriority, 'mid');
  assert.equal(D['qa-title'].value, '');
  assert.equal(state.qaAttachments.length, 0);
  assert.ok(calls.includes('write:saveTasks'));
  assert.ok(calls.includes('persist'));
  assert.ok(calls.includes('renderTasks'));
  assert.ok(calls.includes('renderWidget'));
  assert.ok(calls.some((c) => c.indexOf('toast:已记下') === 0));
});

test('handleAdd: 空输入不创建任务', async () => {
  const { view, D, created } = make();
  D['qa-title'].value = '   ';
  await view.handleAdd({ preventDefault() {} });
  assert.equal(created.length, 0);
});
