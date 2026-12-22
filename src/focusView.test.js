'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createFocusView } = require('./focusView.mjs');

const IDS = ['focus-phase', 'focus-time', 'focus-task', 'focus-start', 'focus-pause',
  'focus-resume', 'focus-skip', 'focus-stop', 'focus-dots'];

function fakeNode() {
  return {
    textContent: '', hidden: false, disabled: false, className: '', value: '', selectedIndex: -1,
    children: [], options: [], listeners: {},
    addEventListener(type, fn) { this.listeners[type] = fn; },
    appendChild(child) { this.children.push(child); this.options.push(child); }
  };
}

function buildD(ids) {
  const D = {};
  ids.forEach((id) => { D[id] = fakeNode(); });
  return D;
}

async function fire(node, type) {
  assert.equal(typeof node.listeners[type], 'function', '按钮未绑定 ' + type);
  await node.listeners[type]();
}

function harness() {
  const D = buildD(IDS);
  const handlers = {};
  const bridge = {
    onState: (cb) => { handlers.state = cb; },
    getState: async () => ({ phase: 'focus', taskId: 't1', taskTitle: '写计划', round: 2, remainingMs: 65000, totalMs: 1500000 }),
    start: async () => ({}), pause: async () => ({}), resume: async () => ({}),
    skip: async () => ({}), stop: async () => ({}), listTasks: async () => []
  };
  const view = createFocusView({ getD: () => D, bridge, document: { getElementById: (id) => D[id] } });
  return { view, D, bridge, handlers };
}

// init 用：可记录桥接调用；rejectAll 时所有 IPC 均拒绝；withSelect=false 时页面没有任务下拉。
function initHarness(opts) {
  opts = opts || {};
  const ids = opts.withSelect === false ? IDS : IDS.concat('focus-task-select');
  const D = buildD(ids);
  const calls = [];
  const handlers = {};
  const state = { phase: 'idle', taskId: null, taskTitle: '', round: 1, remainingMs: 1500000, totalMs: 1500000 };
  const boom = async () => { throw new Error('IPC 失败'); };
  const bridge = opts.rejectAll ? {
    onState: () => {}, getState: boom, listTasks: boom, start: boom, pause: boom,
    resume: boom, skip: boom, stop: boom
  } : {
    onState: (cb) => { calls.push(['onState']); handlers.state = cb; },
    getState: async () => state,
    listTasks: async () => opts.tasks || [],
    start: async (o) => { calls.push(['start', o]); return state; },
    pause: async () => { calls.push(['pause']); return state; },
    resume: async () => { calls.push(['resume']); return state; },
    skip: async () => { calls.push(['skip']); return state; },
    stop: async () => { calls.push(['stop']); return state; }
  };
  const document = {
    getElementById: (id) => D[id],
    createElement: () => fakeNode()
  };
  const view = createFocusView({ getD: () => D, bridge, document });
  return { view, D, calls, handlers };
}

test('render: 阶段、倒计时、任务名与轮次圆点', () => {
  const h = harness();
  h.view.render({ phase: 'focus', taskId: 't1', taskTitle: '写计划', round: 2, remainingMs: 65000, totalMs: 1500000 });
  assert.equal(h.D['focus-phase'].textContent, '专注');
  assert.equal(h.D['focus-time'].textContent, '01:05');
  assert.equal(h.D['focus-task'].textContent, '写计划');
  assert.equal((h.D['focus-dots'].textContent.match(/●/g) || []).length, 2);
});

test('render: 真实 document 形状（仅 getElementById）也能渲染', () => {
  const D = buildD(IDS);
  const realDoc = { getElementById: (id) => D[id] };
  const view = createFocusView({ getD: () => realDoc, bridge: {}, document: realDoc });
  view.render({ phase: 'focus', taskId: 't1', taskTitle: '写计划', round: 1, remainingMs: 65000, totalMs: 1500000 });
  assert.equal(D['focus-phase'].textContent, '专注');
  assert.equal(D['focus-time'].textContent, '01:05');
  assert.equal(D['focus-task'].textContent, '写计划');
});

test('render: 暂停态显示继续按钮', () => {
  const h = harness();
  h.view.render({ phase: 'paused', pausedPhase: 'shortBreak', round: 1, remainingMs: 300000, totalMs: 300000 });
  assert.equal(h.D['focus-phase'].textContent, '短休（已暂停）');
  assert.equal(h.D['focus-resume'].hidden, false);
  assert.equal(h.D['focus-pause'].hidden, true);
});

test('init: 订阅状态、填充任务下拉并绑定按钮', async () => {
  const h = initHarness({ tasks: [{ id: 't1', title: '写计划' }, { id: 't2', title: '写代码' }] });
  await h.view.init();
  assert.equal(typeof h.handlers.state, 'function', 'onState 应已订阅');
  h.handlers.state({ phase: 'focus', round: 1, remainingMs: 65000, totalMs: 1500000 });
  assert.equal(h.D['focus-time'].textContent, '01:05');
  assert.equal(h.D['focus-task-select'].children.length, 2);
  assert.equal(h.D['focus-task-select'].children[0].value, 't1');
  assert.equal(h.D['focus-task-select'].children[0].textContent, '写计划');

  h.D['focus-task-select'].value = 't2';
  h.D['focus-task-select'].selectedIndex = 1;
  await fire(h.D['focus-pause'], 'click');
  assert.equal(h.calls.filter((c) => c[0] === 'pause').length, 1);
  assert.equal(h.calls.filter((c) => c[0] === 'resume').length, 0);

  await fire(h.D['focus-start'], 'click');
  const start = h.calls.find((c) => c[0] === 'start');
  assert.deepEqual(start[1], { taskId: 't2', taskTitle: '写代码' });
});

test('init: 初始状态立即渲染，skip/stop 各自绑定', async () => {
  const h = initHarness({ tasks: [] });
  await h.view.init();
  assert.equal(h.D['focus-phase'].textContent, '待开始', 'getState 初始渲染');
  assert.equal(h.D['focus-time'].textContent, '25:00');
  await fire(h.D['focus-skip'], 'click');
  await fire(h.D['focus-stop'], 'click');
  assert.equal(h.calls.filter((c) => c[0] === 'skip').length, 1);
  assert.equal(h.calls.filter((c) => c[0] === 'stop').length, 1);
});

test('init: 任务下拉缺失时不崩溃', async () => {
  const h = initHarness({ withSelect: false, tasks: [{ id: 't1', title: '写计划' }] });
  await h.view.init();
});

test('init: IPC 拒绝时不抛出且记录警告', async () => {
  const h = initHarness({ rejectAll: true });
  const warnings = [];
  const origWarn = console.warn;
  console.warn = (...args) => { warnings.push(args); };
  try {
    await assert.doesNotReject(() => h.view.init());
    for (const id of ['focus-pause', 'focus-resume', 'focus-skip', 'focus-stop', 'focus-start']) {
      await assert.doesNotReject(() => fire(h.D[id], 'click'));
    }
  } finally {
    console.warn = origWarn;
  }
  assert.ok(warnings.length >= 2, '应记录 IPC 失败警告，实际 ' + warnings.length);
});
