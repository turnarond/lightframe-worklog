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
    onQuickAdd: () => calls.push('quick'),
    onOpenFocus: () => calls.push('focus'),
    onOpenAlarm: () => calls.push('alarm')
  });
  assert.equal(template.length, 10);
  assert.equal(template[0].label, '快速记一条');
  assert.equal(template[1].label, '显示主窗口');
  assert.equal(template[2].type, 'separator');
  assert.equal(template[3].label, '今日任务');
  assert.equal(template[4].label, '今天日报');
  assert.equal(template[5].label, '本周周报');
  assert.equal(template[6].label, '专注计时…');
  assert.equal(template[7].label, '闹钟…');
  assert.equal(template[8].type, 'separator');
  assert.equal(template[9].label, '退出');

  template[0].click();
  template[1].click();
  template[3].click();
  template[4].click();
  template[5].click();
  template[6].click();
  template[7].click();
  template[9].click();
  assert.deepEqual(calls, ['quick', 'show', 'tab:task', 'tab:daily', 'tab:weekly', 'focus', 'alarm', 'quit']);
});

test('buildTrayTemplate 支持动态今日数量与日报状态', () => {
  const items = T.buildTrayTemplate({
    onShow() {}, onOpenTab() {}, onQuit() {}, onQuickAdd() {},
    labels: { task: '今日任务（2）', daily: '今天日报（未写）' }
  });
  assert.equal(items[3].label, '今日任务（2）');
  assert.equal(items[4].label, '今天日报（未写）');
});

test('refreshTray 更新 tooltip 与菜单', () => {
  const calls = [];
  const tray = {
    setToolTip(v) { calls.push(['tooltip', v]); },
    setContextMenu(v) { calls.push(['menu', v]); }
  };
  T.refreshTray(tray, {
    tooltip: '光影工作志 · 今日 2 项 · 日报未写',
    labels: { task: '今日任务（2）', daily: '今天日报（未写）' },
    buildMenu(labels) { return labels; }
  });
  assert.deepEqual(calls, [
    ['tooltip', '光影工作志 · 今日 2 项 · 日报未写'],
    ['menu', { task: '今日任务（2）', daily: '今天日报（未写）' }]
  ]);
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
