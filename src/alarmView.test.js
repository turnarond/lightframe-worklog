'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createAlarmView } = require('./alarmView.mjs');

const NOW = new Date(2026, 11, 22, 9, 0).getTime();

const IDS = ['alarm-form', 'alarm-date', 'alarm-time', 'alarm-advance', 'alarm-message', 'alarm-add',
  'alarm-status', 'alarm-missed', 'alarm-missed-list', 'alarm-pending-list', 'alarm-history-list'];

function fakeNode(tag) {
  return {
    tagName: tag || '', textContent: '', hidden: false, value: '', className: '',
    children: [], listeners: {}, dataset: {},
    addEventListener(type, fn) { this.listeners[type] = fn; },
    appendChild(child) { this.children.push(child); return child; },
    replaceChildren(...nodes) { this.children = nodes; }
  };
}

// 递归拼接节点文本，断言列表项内容用。
function textOf(node) {
  if (!node) return '';
  return String(node.textContent || '') + (node.children || []).map(textOf).join(' ');
}

function harness(opts) {
  opts = opts || {};
  const D = {};
  IDS.forEach((id) => { D[id] = fakeNode(); });
  const handlers = {};
  const calls = [];
  const empty = () => ({ pending: [], history: [], missed: [] });
  const boom = async () => { throw new Error('IPC 失败'); };
  const bridge = opts.rejectAll ? {
    onState: () => {}, list: boom, add: boom, remove: boom, snooze: boom, resend: boom, dismiss: boom
  } : {
    onState: (cb) => { handlers.state = cb; },
    list: async () => empty(),
    add: async (input) => { calls.push(['add', input]); return empty(); },
    remove: async (id) => { calls.push(['remove', id]); return empty(); },
    snooze: async (id, minutes) => { calls.push(['snooze', id, minutes]); return empty(); },
    resend: async (id) => { calls.push(['resend', id]); return empty(); },
    dismiss: async (id) => { calls.push(['dismiss', id]); return empty(); }
  };
  const document = { getElementById: (id) => D[id], createElement: (tag) => fakeNode(tag) };
  const view = createAlarmView({ getD: () => D, bridge, document, now: () => NOW });
  return { view, D, handlers, calls };
}

function actionsOf(item) {
  return (item.children || []).find((c) => c.className === 'alarm-actions');
}

test('render: 待触发列表显示倒计时与贪睡/删除按钮', () => {
  const h = harness();
  h.view.render({
    pending: [{ id: 'p1', message: '抢票', at: NOW + 5 * 60000, advanceMin: 0, status: 'pending', snoozedUntil: 0 }],
    history: [], missed: []
  });
  const list = h.D['alarm-pending-list'];
  assert.equal(list.children.length, 1);
  const item = list.children[0];
  assert.match(textOf(item), /抢票/);
  assert.match(textOf(item), /5 分钟后/);
  const actions = actionsOf(item);
  assert.deepEqual(actions.children.map((b) => b.dataset.action), ['alarm-snooze', 'alarm-remove']);
  assert.equal(actions.children[0].dataset.id, 'p1');
});

test('render: 空态文案与错过区块隐藏', () => {
  const h = harness();
  h.view.render({ pending: [], history: [], missed: [] });
  assert.equal(h.D['alarm-pending-list'].children[0].textContent, '暂无待触发闹钟');
  assert.equal(h.D['alarm-history-list'].children[0].textContent, '暂无历史');
  assert.equal(h.D['alarm-missed'].hidden, true);
});

test('render: 错过项显示补发/忽略按钮并展开区块', () => {
  const h = harness();
  h.view.render({ pending: [], history: [], missed: [{ id: 'm1', message: '旧事', at: NOW - 120000 }] });
  assert.equal(h.D['alarm-missed'].hidden, false);
  const item = h.D['alarm-missed-list'].children[0];
  const actions = actionsOf(item);
  assert.deepEqual(actions.children.map((b) => b.dataset.action), ['alarm-resend', 'alarm-dismiss']);
  assert.equal(actions.children[0].dataset.id, 'm1');
});

test('render: 历史项只读时间，无操作按钮', () => {
  const h = harness();
  h.view.render({
    pending: [], missed: [],
    history: [{ id: 'd1', message: '完成的事', at: NOW - 3600000, firedAt: NOW - 3000000, status: 'done' }]
  });
  const item = h.D['alarm-history-list'].children[0];
  assert.match(textOf(item), /完成的事/);
  assert.equal(actionsOf(item), undefined);
});

test('init: 订阅 onState 并用 list 初始渲染', async () => {
  const h = harness();
  await h.view.init();
  assert.equal(typeof h.handlers.state, 'function', 'onState 应已订阅');
  h.handlers.state({
    pending: [{ id: 'p1', message: 'x', at: NOW + 60000, advanceMin: 0, snoozedUntil: 0 }],
    history: [], missed: []
  });
  assert.equal(h.D['alarm-pending-list'].children.length, 1);
});

test('init: 表单提交组合本地时间戳并调用 add', async () => {
  const h = harness();
  await h.view.init();
  h.D['alarm-date'].value = '2026-12-22';
  h.D['alarm-time'].value = '10:30';
  h.D['alarm-advance'].value = '15';
  h.D['alarm-message'].value = ' 抢票 ';
  await h.D['alarm-form'].listeners.submit({ preventDefault() {} });
  const add = h.calls.find((c) => c[0] === 'add');
  assert.deepEqual(add[1], {
    message: '抢票',
    at: new Date(2026, 11, 22, 10, 30).getTime(),
    advanceMin: 15
  });
});

test('init: 列表按钮按 data-id 分派补发/忽略/贪睡/删除', async () => {
  const h = harness();
  await h.view.init();
  h.view.render({
    pending: [{ id: 'p1', message: 'x', at: NOW + 60000, advanceMin: 0, snoozedUntil: 0 }],
    history: [],
    missed: [{ id: 'm1', message: 'y', at: NOW - 60000 }]
  });
  await h.D['alarm-missed-list'].listeners.click({ target: { dataset: { action: 'alarm-resend', id: 'm1' } } });
  await h.D['alarm-missed-list'].listeners.click({ target: { dataset: { action: 'alarm-dismiss', id: 'm1' } } });
  await h.D['alarm-pending-list'].listeners.click({ target: { dataset: { action: 'alarm-snooze', id: 'p1' } } });
  await h.D['alarm-pending-list'].listeners.click({ target: { dataset: { action: 'alarm-remove', id: 'p1' } } });
  assert.deepEqual(h.calls.map((c) => c[0]), ['resend', 'dismiss', 'snooze', 'remove']);
  assert.deepEqual(h.calls[2], ['snooze', 'p1', 5]);
});

test('render: 不依赖 getD 的命名属性，只经 document.getElementById 取元素', () => {
  const D = {};
  IDS.forEach((id) => { D[id] = fakeNode(); });
  const bridge = { onState: () => {}, list: async () => ({ pending: [], history: [], missed: [] }) };
  const document = { getElementById: (id) => D[id], createElement: (tag) => fakeNode(tag) };
  // 回归：getD 返回没有 id 键的对象（真实 document 的命名属性不可依赖）
  const view = createAlarmView({ getD: () => ({}), bridge, document, now: () => NOW });
  view.render({
    pending: [{ id: 'p1', message: '抢票', at: NOW + 60000, advanceMin: 0, snoozedUntil: 0 }],
    history: [], missed: []
  });
  assert.equal(D['alarm-pending-list'].children.length, 1);
  assert.match(textOf(D['alarm-pending-list'].children[0]), /抢票/);
});

test('init: IPC 拒绝时不抛出、记录警告并提示状态', async () => {
  const warnings = [];
  const origWarn = console.warn;
  console.warn = (...args) => warnings.push(args);
  try {
    const h = harness({ rejectAll: true });
    await assert.doesNotReject(() => h.view.init());
    assert.ok(warnings.length >= 1, '应记录 IPC 失败警告');
    assert.ok(h.D['alarm-status'].textContent.length > 0, '状态区应有失败提示');
  } finally {
    console.warn = origWarn;
  }
});
