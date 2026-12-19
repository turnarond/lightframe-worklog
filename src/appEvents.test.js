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

function harness() {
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
  const mod = A.createAppEvents({
    D: D,
    RP: {},
    TM: {},
    addCategory: noop, apiCall: noop, applyDataStatus: noop, applyHotkey: noop,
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
  });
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
