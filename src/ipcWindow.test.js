'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const IW = require('../main/ipc-window.mjs');

function harness(overrides) {
  const handlers = {};
  const calls = [];
  const win = {
    isDestroyed: () => false,
    hide: () => calls.push('hide'),
    getSize: () => [420, 560],
    setResizable: (v) => calls.push('resizable:' + v),
    setSize: (w, h) => calls.push('size:' + w + 'x' + h),
    setBounds: (b) => calls.push('bounds:' + JSON.stringify(b))
  };
  const opts = Object.assign({
    ipcMain: { handle: (name, fn) => { handlers[name] = fn; } },
    BrowserWindow: { fromWebContents: () => win },
    getMainWindow: () => win,
    showMainWindow: () => calls.push('show'),
    sendToMain: (ch, p) => calls.push('send:' + ch + ':' + p),
    getSettings: () => ({ widget: { rect: { x: 1, y: 2 } } }),
    getWorkArea: () => ({ width: 1920, height: 1080 }),
    persistSettings: () => calls.push('persist')
  }, overrides || {});
  IW.registerWindowIpc(opts);
  return { handlers, calls, win };
}

test('registerWindowIpc: 注册 6 个 handler', () => {
  const h = harness().handlers;
  assert.deepEqual(Object.keys(h).sort(), [
    'app:open-tab', 'widget:resetPosition', 'widget:setExpanded',
    'widget:setHeight', 'window:hide', 'window:show'
  ].sort());
});

test('window:hide: 隐藏当前窗口', () => {
  const { handlers, calls } = harness();
  assert.equal(handlers['window:hide']({ sender: {} }), true);
  assert.ok(calls.includes('hide'));
});

test('window:show: 显示主窗口', () => {
  const { handlers, calls } = harness();
  assert.equal(handlers['window:show'](), true);
  assert.ok(calls.includes('show'));
});

test('widget:setExpanded: 兼容空操作', () => {
  const { handlers } = harness();
  assert.equal(handlers['widget:setExpanded'](), true);
});

test('widget:setHeight: 钳制高度并绕过 resizable:false', () => {
  const { handlers, calls } = harness();
  assert.equal(handlers['widget:setHeight']({}, 2000), true);
  assert.deepEqual(calls, ['resizable:true', 'size:420x820', 'resizable:false']);
});

test('widget:resetPosition: 居中并清空 rect 持久化', () => {
  const settings = { widget: { rect: { x: 1, y: 2 } } };
  const { handlers } = harness({ getSettings: () => settings });
  assert.equal(handlers['widget:resetPosition'](), true);
  assert.equal(settings.widget.rect, null);
});

test('app:open-tab: 显示窗口并转发 tab', () => {
  const { handlers, calls } = harness();
  assert.equal(handlers['app:open-tab']({}, 'daily'), true);
  assert.deepEqual(calls, ['show', 'send:open-tab:daily']);
});

test('窗口销毁时 setHeight / resetPosition 返回 false', () => {
  const dead = { isDestroyed: () => true };
  const { handlers } = harness({ getMainWindow: () => dead });
  assert.equal(handlers['widget:setHeight']({}, 500), false);
  assert.equal(handlers['widget:resetPosition'](), false);
});
