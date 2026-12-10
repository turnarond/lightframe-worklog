'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('../main/tray.mjs');

test('buildTrayTemplate: 菜单项顺序与点击回调', () => {
  const calls = [];
  const template = T.buildTrayTemplate({
    onShow: () => calls.push('show'),
    onOpenTab: (tab) => calls.push('tab:' + tab),
    onQuit: () => calls.push('quit'),
    onQuickAdd: () => calls.push('quick')
  });
  assert.equal(template.length, 8);
  assert.equal(template[0].label, '快速记一条');
  assert.equal(template[1].label, '显示主窗口');
  assert.equal(template[2].type, 'separator');
  assert.equal(template[3].label, '今日任务');
  assert.equal(template[4].label, '今天日报');
  assert.equal(template[5].label, '本周周报');
  assert.equal(template[6].type, 'separator');
  assert.equal(template[7].label, '退出');

  template[0].click();
  template[1].click();
  template[3].click();
  template[4].click();
  template[5].click();
  template[7].click();
  assert.deepEqual(calls, ['quick', 'show', 'tab:task', 'tab:daily', 'tab:weekly', 'quit']);
});

test('createTray: click 在窗口可见时 focus，否则显示', () => {
  const handlers = {};
  const fakeTray = {
    setToolTip() {}, setContextMenu() {},
    on(evt, fn) { handlers[evt] = fn; }
  };
  let focused = 0;
  let shown = 0;
  T.createTray({
    Tray: function () { return fakeTray; },
    loadIcon: () => 'icon',
    getMainWindow: () => ({ isDestroyed: () => false, isVisible: () => true, focus: () => { focused++; }, hide() {} }),
    onShow: () => { shown++; },
    onOpenTab() {}, onQuit() {},
    buildMenu: () => ({}),
    onTrayError() {}
  });
  handlers.click();
  assert.equal(focused, 1);
  assert.equal(shown, 0);
});

test('createTray: double-click 在窗口可见时隐藏', () => {
  const handlers = {};
  const fakeTray = { setToolTip() {}, setContextMenu() {}, on(evt, fn) { handlers[evt] = fn; } };
  let hidden = 0;
  T.createTray({
    Tray: function () { return fakeTray; },
    loadIcon: () => 'icon',
    getMainWindow: () => ({ isDestroyed: () => false, isVisible: () => true, focus() {}, hide: () => { hidden++; } }),
    onShow() {}, onOpenTab() {}, onQuit() {},
    buildMenu: () => ({}),
    onTrayError() {}
  });
  handlers['double-click']();
  assert.equal(hidden, 1);
});

test('createTray: Tray 构造失败时回调错误且不抛', () => {
  let errMsg = null;
  assert.doesNotThrow(() => {
    T.createTray({
      Tray: function () { throw new Error('boom'); },
      loadIcon: () => 'icon',
      getMainWindow: () => null,
      onShow() {}, onOpenTab() {}, onQuit() {},
      buildMenu: () => ({}),
      onTrayError: (e) => { errMsg = e && e.message; }
    });
  });
  assert.equal(errMsg, 'boom');
});
