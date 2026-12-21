'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('./appEvents.mjs');

// 事件绑定是装配层：这里用最小假 DOM 跑通 bindEvents，只断言可观察行为（点击后调用了谁）。
global.window = { addEventListener() {}, confirm: () => true };
global.document = { addEventListener() {}, activeElement: null, hidden: false };

function fakeNode() {
  const handlers = {};
  return {
    hidden: false,
    handlers: handlers,
    addEventListener(type, fn) { (handlers[type] = handlers[type] || []).push(fn); },
    setAttribute() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
    click() {
      (handlers.click || []).forEach((fn) => {
        fn({ target: this, stopPropagation() {}, preventDefault() {} });
      });
    }
  };
}

function harness(overrides) {
  const nodes = {};
  const D = new Proxy(nodes, {
    get(target, key) {
      if (typeof key !== 'string') return target[key];
      if (!(key in target)) target[key] = fakeNode();
      return target[key];
    }
  });
  const bridge = {};
  const noop = function () {};
  const mod = A.createAppEvents(Object.assign({
    D: D,
    RP: {},
    TM: {},
    addCategory: noop, apiCall: noop, appendProgressLine: noop, applyDataStatus: noop, applyHotkey: noop,
    applySyncCode: noop, applyWidgetStyle: noop, bridge: bridge, checkForUpdate: noop,
    clearConflicts: noop, clearSyncCode: noop, closeEditor: noop, closePalette: noop,
    closeSettings: noop, conflictThrottle: { shouldNotify: () => true }, copyDaily: noop,
    copySyncCode: noop, copyWeekly: noop, deleteFromEditor: noop, dismissDailyNudge: noop,
    flushDailySave: noop, flushWeeklyPlan: noop, generateSyncCode: noop, goDaily: noop,
    goWeek: noop, handleAdd: noop, importBackupFile: noop, loadConflicts: noop,
    mergeSettings: (s) => s, normalizeTasks: (t) => t, onDetailsKeydown: noop,
    onManualSync: noop, onPriorityClick: noop, openPalette: noop, openSettings: noop,
    openView: noop, patchSettings: noop, persistSettings: noop, renderBackupArea: noop,
    renderDaily: noop, renderHeader: noop, renderPalette: noop, renderQuickParse: noop,
    renderSettings: noop, renderSyncArea: noop, renderTasks: noop, renderWeekly: noop,
    renderWidget: noop, restoreBackup: noop, runPalette: noop, saveEditor: noop,
    saveInlineDaily: noop, scheduleDailySave: noop, scheduleWeeklyPlanSave: noop,
    setViewDay: noop, shiftMonth: noop, shiftWeek: noop, showToast: noop,
    state: { settings: {}, tab: 'task' }, switchTab: noop,
    getTabs: () => [], toggleExpand: noop
  }, overrides || {}));
  return { mod: mod, nodes: nodes, bridge: bridge };
}

test('点击 w-focus 打开专注小窗', () => {
  const h = harness();
  h.nodes['w-focus'] = fakeNode();
  let opened = 0;
  h.bridge.openFocusWindow = () => { opened++; };
  h.mod.bindEvents();
  h.nodes['w-focus'].click();
  assert.equal(opened, 1);
});

test('subscribeBridge: 专注结束追加日报进展', () => {
  const lines = [];
  const h = harness({ appendProgressLine: (line) => { lines.push(line); return Promise.resolve(true); } });
  let handler = null;
  h.bridge.onFocusCompleted = (cb) => { handler = cb; };
  h.mod.subscribeBridge();
  assert.equal(typeof handler, 'function');
  handler({ durationMs: 25 * 60000, taskTitle: '写计划' });
  assert.deepEqual(lines, ['· 专注 25 分钟：写计划']);
  handler({ durationMs: 0 });
  assert.deepEqual(lines, ['· 专注 25 分钟：写计划', '· 专注 1 分钟']);
});

test('天气：初始状态渲染、广播更新与点击切换详情', async () => {
  const h = harness();
  const data = (tempC, icon) => ({
    tempC, feelsC: tempC - 1, text: '阴', icon, highC: tempC + 3, lowC: tempC - 4, windKmh: 6, fetchedAt: 0
  });
  let onState = null;
  h.bridge.weather = {
    get: () => Promise.resolve({ enabled: true, city: '上海', data: data(12, '☁') }),
    onState: (cb) => { onState = cb; }
  };
  h.mod.bindEvents();
  h.mod.subscribeBridge();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(h.nodes['head-weather'].hidden, false);
  assert.equal(h.nodes['head-weather'].textContent, '☁ 12°');
  h.nodes['weather-detail'].hidden = true;
  h.nodes['head-weather'].click();
  assert.equal(h.nodes['weather-detail'].hidden, false);
  onState({ enabled: true, city: '上海', data: data(9, '🌧') });
  assert.equal(h.nodes['head-weather'].textContent, '🌧 9°');
});

test('subscribeBridge: 启动与专注结束都刷新会话缓存并重绘周报', async () => {
  const state = { settings: {}, tab: 'weekly' };
  const calls = [];
  const h = harness({
    state,
    appendProgressLine: () => Promise.resolve(true),
    renderWeekly: () => { calls.push('renderWeekly'); }
  });
  const sessions = [{ id: 'a', endedAt: 1, durationMs: 60000 }];
  let focusHandler = null;
  h.bridge.getFocusSessions = async () => sessions;
  h.bridge.onFocusCompleted = (cb) => { focusHandler = cb; };
  h.mod.subscribeBridge();
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(state.focusSessions, sessions);
  assert.ok(calls.filter((c) => c === 'renderWeekly').length >= 1);
  h.bridge.getFocusSessions = async () => sessions.concat([{ id: 'b', endedAt: 2, durationMs: 1 }]);
  focusHandler({ durationMs: 1 });
  await new Promise((r) => setImmediate(r));
  assert.equal(state.focusSessions.length, 2);
});

test('subscribeBridge: 写专注日报失败只告警不抛出', async () => {
  const warns = [];
  const origWarn = console.warn;
  console.warn = (...args) => { warns.push(args); };
  try {
    const h = harness({ appendProgressLine: () => Promise.reject(new Error('磁盘满')) });
    let handler = null;
    h.bridge.onFocusCompleted = (cb) => { handler = cb; };
    h.mod.subscribeBridge();
    handler({ durationMs: 60000, taskTitle: 'x' });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(warns.length, 1);
    assert.match(String(warns[0][0]), /写专注日报失败/);
  } finally {
    console.warn = origWarn;
  }
});
