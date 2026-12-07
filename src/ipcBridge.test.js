'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const B = require('./ipcBridge.mjs');

function harness(bridge, toasts) {
  return B.createIpcBridge({
    bridge: bridge,
    showToast: (msg, kind) => { toasts.push({ msg, kind }); },
    API_LABEL: { loadTasks: '读取任务', saveTasks: '保存任务' },
    createWriter: null,
    consoleError: () => {}
  });
}

test('apiCall: 方法缺失返回 fallback', async () => {
  const toasts = [];
  const api = harness({}, toasts);
  assert.equal(await api.apiCall('loadTasks', 'FB'), 'FB');
  assert.equal(toasts.length, 0);
});

test('apiCall: 正常返回并透传参数', async () => {
  const toasts = [];
  const api = harness({ loadTasks: async (a, b) => a + b }, toasts);
  assert.equal(await api.apiCall('loadTasks', 'FB', 2, 3), 5);
  assert.equal(toasts.length, 0);
});

test('apiCall: undefined 返回回退值', async () => {
  const api = harness({ loadTasks: async () => undefined }, []);
  assert.equal(await api.apiCall('loadTasks', 'FB'), 'FB');
});

test('apiCall: 调用失败返回 fallback 并提示', async () => {
  const toasts = [];
  const api = harness({ loadTasks: async () => { throw new Error('boom'); } }, toasts);
  assert.equal(await api.apiCall('loadTasks', 'FB'), 'FB');
  assert.equal(toasts.length, 1);
  assert.equal(toasts[0].kind, 'error');
  assert.match(toasts[0].msg, /读取任务失败/);
});

test('apiCall: 无标签时用「操作」', async () => {
  const toasts = [];
  const api = harness({ unknown: async () => { throw new Error('x'); } }, toasts);
  await api.apiCall('unknown', null);
  assert.match(toasts[0].msg, /操作失败/);
});

test('copyText: 不支持时提示', async () => {
  const toasts = [];
  const api = harness({}, toasts);
  await api.copyText('abc');
  assert.equal(toasts.length, 1);
  assert.match(toasts[0].msg, /不支持复制/);
});

test('copyText: 正常复制并提示', async () => {
  const toasts = [];
  let copied = null;
  const api = harness({ copyText: async (t) => { copied = t; } }, toasts);
  await api.copyText('abc', '已记下');
  assert.equal(copied, 'abc');
  assert.equal(toasts[0].msg, '已记下');
  assert.equal(toasts[0].kind, 'ok');
});

test('copyText: 失败时提示', async () => {
  const toasts = [];
  const api = harness({ copyText: async () => { throw new Error('x'); } }, toasts);
  await api.copyText('abc');
  assert.equal(toasts[0].kind, 'error');
});
