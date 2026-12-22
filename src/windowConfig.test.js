'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const W = require('../main/window.mjs');

test('WIDGET_SIZE: 收起与展开尺寸', () => {
  assert.deepEqual(W.WIDGET_SIZE.collapsed, { width: 420, height: 560 });
  assert.deepEqual(W.WIDGET_SIZE.expanded, { width: 420, height: 820 });
});

test('buildMainWindowOptions: 默认收起尺寸与挂件行为', () => {
  const o = W.buildMainWindowOptions({ iconPath: 'ICON', preloadPath: 'PRELOAD', settings: null });
  assert.equal(o.width, 420);
  assert.equal(o.height, 560);
  assert.equal(o.minWidth, 360);
  assert.equal(o.minHeight, 420);
  assert.equal(o.transparent, true);
  assert.equal(o.frame, false);
  assert.equal(o.skipTaskbar, true);
  assert.equal(o.resizable, false);
  assert.equal(o.icon, 'ICON');
  assert.equal(o.webPreferences.preload, 'PRELOAD');
});

test('buildMainWindowOptions: 展开态使用展开尺寸', () => {
  const o = W.buildMainWindowOptions({
    iconPath: 'ICON', preloadPath: 'PRELOAD',
    settings: { widget: { expanded: true } }
  });
  assert.equal(o.height, 820);
});

test('buildMainWindowOptions: webPreferences 安全配置锁定', () => {
  const o = W.buildMainWindowOptions({ iconPath: 'I', preloadPath: 'P', settings: null });
  assert.equal(o.webPreferences.contextIsolation, true);
  assert.equal(o.webPreferences.nodeIntegration, false);
  assert.equal(o.webPreferences.sandbox, false);
});

test('buildQuickAddOptions: 速记窗配置与安全设置', () => {
  const o = W.buildQuickAddOptions({ iconPath: 'ICON', preloadPath: 'PRELOAD' });
  assert.equal(o.width, 420);
  assert.equal(o.height, 160);
  assert.equal(o.frame, false);
  assert.equal(o.skipTaskbar, true);
  assert.equal(o.show, false);
  assert.equal(o.icon, 'ICON');
  assert.equal(o.webPreferences.preload, 'PRELOAD');
  assert.equal(o.webPreferences.contextIsolation, true);
  assert.equal(o.webPreferences.nodeIntegration, false);
  assert.equal(o.webPreferences.sandbox, false);
});

test('buildFocusOptions: 专注小窗无边框置顶且不显示在任务栏', () => {
  const opts = W.buildFocusOptions({ iconPath: 'i.ico', preloadPath: 'p.js' });
  assert.equal(opts.width, 320);
  assert.equal(opts.height, 220);
  assert.equal(opts.frame, false);
  assert.equal(opts.alwaysOnTop, true);
  assert.equal(opts.skipTaskbar, true);
  assert.equal(opts.show, false);
  assert.equal(opts.webPreferences.preload, 'p.js');
  assert.equal(opts.webPreferences.contextIsolation, true);
  assert.equal(opts.webPreferences.nodeIntegration, false);
});

test('buildFocusOptions: 尺寸固定、可拖动、沙箱与背景色', () => {
  const opts = W.buildFocusOptions({ iconPath: 'i.ico', preloadPath: 'p.js' });
  assert.equal(opts.resizable, false);
  assert.equal(opts.movable, true);
  assert.equal(opts.backgroundColor, '#f3ece0');
  assert.equal(opts.icon, 'i.ico');
  assert.equal(opts.webPreferences.sandbox, false);
});

test('buildAlarmOptions: 闹钟小窗 360×420、无边框置顶、隐藏启动与安全配置', () => {
  const o = W.buildAlarmOptions({ iconPath: 'ICON', preloadPath: 'PRELOAD' });
  assert.deepEqual(W.ALARM_SIZE, { width: 360, height: 420 });
  assert.equal(o.width, 360);
  assert.equal(o.height, 420);
  assert.equal(o.frame, false);
  assert.equal(o.alwaysOnTop, true);
  assert.equal(o.skipTaskbar, true);
  assert.equal(o.show, false);
  assert.equal(o.resizable, false);
  assert.equal(o.icon, 'ICON');
  assert.equal(o.webPreferences.preload, 'PRELOAD');
  assert.equal(o.webPreferences.contextIsolation, true);
  assert.equal(o.webPreferences.nodeIntegration, false);
  assert.equal(o.webPreferences.sandbox, false);
});

test('clampWidgetHeight: 钳制到 360–820', () => {
  assert.equal(W.clampWidgetHeight(500), 500);
  assert.equal(W.clampWidgetHeight(100), 360);
  assert.equal(W.clampWidgetHeight(2000), 820);
  assert.equal(W.clampWidgetHeight('700'), 700);
  assert.equal(W.clampWidgetHeight(null), 360);
  assert.equal(W.clampWidgetHeight(500.6), 501);
});

test('centerInWorkArea: 在工作区内居中且不为负', () => {
  assert.deepEqual(
    W.centerInWorkArea({ width: 420, height: 560 }, { width: 1920, height: 1080 }),
    { x: 750, y: 260 }
  );
  assert.deepEqual(
    W.centerInWorkArea({ width: 500, height: 400 }, { width: 400, height: 300 }),
    { x: 0, y: 0 }
  );
});
