'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createSettingsView } = require('./settingsView.mjs');

function node() {
  return {
    checked: false, value: '', textContent: '', children: [],
    style: { setProperty() {} },
    appendChild(c) { this.children.push(c); return c; },
    addEventListener() {},
    setAttribute() {},
    focus() { this.focused = true; },
    select() {}
  };
}

function make(overrides) {
  const state = {
    settings: {
      categories: ['工作', '会议'], lastCategory: '工作',
      launchAtLogin: true, closeToTray: true, morningReminder: true,
      hotkey: 'Ctrl+Shift+Space', capture: { clipboardPrefill: true },
      widget: { opacity: 0.9, scale: 1 }
    }
  };
  const D = {};
  ['cat-chips', 'set-launch', 'set-tray', 'set-morning-reminder', 'set-hotkey',
    'set-capture-clipboard', 'set-opacity', 'set-opacity-val', 'set-scale', 'set-scale-val',
    'set-focus-work', 'set-focus-short', 'set-focus-long', 'set-focus-every', 'set-focus-sound',
    'cat-input', 'settings-modal', 'settings-close', 'w-settings'].forEach((id) => { D[id] = node(); });
  const calls = [];
  const toasts = [];
  let hotkeyResult = { ok: true, key: 'Ctrl+Alt+K' };
  const opts = Object.assign({
    getState: () => state,
    D,
    el: (tag, attrs, children) => {
      const n = node();
      if (attrs) Object.keys(attrs).forEach((k) => { n[k] = attrs[k]; });
      (children || []).forEach((c) => n.appendChild(c));
      return n;
    },
    clear: (n) => { n.children = []; },
    renderVersion: () => calls.push('version'),
    renderSyncArea: () => calls.push('sync'),
    renderBackupArea: () => calls.push('backup'),
    renderUsageSummary: () => calls.push('usage'),
    loadConflicts: () => calls.push('conflicts'),
    renderCategorySelect: () => calls.push('cats'),
    persistSettings: async () => calls.push('persist'),
    showToast: (m) => toasts.push(m),
    apiCall: async (m, fb, arg) => { calls.push('api:' + m + ':' + arg); return hotkeyResult; },
    defaultHotkey: 'Ctrl+Shift+Space'
  }, overrides || {});
  const view = createSettingsView(opts);
  return { view, state, D, calls, toasts, setHotkeyResult: (v) => { hotkeyResult = v; } };
}

test('renderSettings: 填充分类、开关、滑块并联动各区块', () => {
  const { view, D, calls } = make();
  view.renderSettings();
  assert.equal(D['cat-chips'].children.length, 2);
  assert.equal(D['set-launch'].checked, true);
  assert.equal(D['set-hotkey'].value, 'Ctrl+Shift+Space');
  assert.equal(D['set-capture-clipboard'].checked, true);
  assert.equal(D['set-opacity'].value, 0.9);
  assert.equal(D['set-opacity-val'].textContent, '90%');
  assert.equal(D['set-scale-val'].textContent, '100%');
  assert.deepEqual(calls, ['version', 'sync', 'backup', 'usage']);
});

test('openSettings / closeSettings: 显隐、清输入、焦点', () => {
  const { view, D, calls } = make();
  D['cat-input'].value = '残留';
  view.openSettings();
  assert.equal(D['settings-modal'].hidden, false);
  assert.equal(D['cat-input'].value, '');
  assert.equal(D['settings-close'].focused, true);
  assert.ok(calls.includes('conflicts'));
  view.closeSettings();
  assert.equal(D['settings-modal'].hidden, true);
  assert.equal(D['w-settings'].focused, true);
});

test('addCategory: 空、重复、合法三条路径', async () => {
  const { view, D, state, calls, toasts } = make();
  D['cat-input'].value = '   ';
  await view.addCategory();
  assert.equal(D['cat-input'].focused, true);

  D['cat-input'].value = '工作';
  await view.addCategory();
  assert.match(toasts[0], /已经存在/);
  assert.equal(state.settings.categories.length, 2);

  D['cat-input'].value = '学习';
  await view.addCategory();
  assert.ok(state.settings.categories.includes('学习'));
  assert.equal(D['cat-input'].value, '');
  assert.ok(calls.includes('persist'));
  assert.ok(calls.includes('cats'));
});

test('removeCategory: 至少保留一个，合法删除同步 lastCategory', async () => {
  const { view, state, calls, toasts } = make();
  state.settings.categories = ['工作'];
  await view.removeCategory('工作');
  assert.match(toasts[0], /至少保留一个/);

  state.settings.categories = ['工作', '会议'];
  state.settings.lastCategory = '工作';
  await view.removeCategory('工作');
  assert.deepEqual(state.settings.categories, ['会议']);
  assert.equal(state.settings.lastCategory, '会议');
  assert.ok(calls.includes('persist'));
});

test('applyHotkey: 未变、成功、失败回退', async () => {
  const { view, D, state, toasts, setHotkeyResult } = make();
  await view.applyHotkey('Ctrl+Shift+Space');
  assert.equal(D['set-hotkey'].value, 'Ctrl+Shift+Space');

  await view.applyHotkey('Ctrl+Alt+K');
  assert.equal(state.settings.hotkey, 'Ctrl+Alt+K');
  assert.match(toasts[0], /已更新/);

  setHotkeyResult({ ok: false, key: 'Ctrl+Shift+Space' });
  await view.applyHotkey('Bad+Key');
  assert.equal(state.settings.hotkey, 'Ctrl+Shift+Space');
  assert.match(toasts[1], /退回/);
});

test('专注设置：渲染当前值，change 合法值写回并持久化', async () => {
  const { view, D, state, calls } = make();
  state.settings.focus = { workMin: 30, shortBreakMin: 6, longBreakMin: 20, longBreakEvery: 3, sound: false };
  view.renderSettings();
  assert.equal(D['set-focus-work'].value, 30);
  assert.equal(D['set-focus-short'].value, 6);
  assert.equal(D['set-focus-long'].value, 20);
  assert.equal(D['set-focus-every'].value, 3);
  assert.equal(D['set-focus-sound'].checked, false);

  D['set-focus-work'].value = '45';
  await D['set-focus-work'].onchange();
  assert.equal(state.settings.focus.workMin, 45);
  assert.equal(D['set-focus-work'].value, 45);
  assert.ok(calls.includes('persist'));

  D['set-focus-sound'].checked = true;
  await D['set-focus-sound'].onchange();
  assert.equal(state.settings.focus.sound, true);
});

test('专注设置：非法值回退默认', async () => {
  const { view, D, state } = make();
  state.settings.focus = { workMin: 30, shortBreakMin: 6, longBreakMin: 20, longBreakEvery: 3, sound: true };
  assert.equal(await view.saveFocusSetting('workMin', '0'), 25);
  assert.equal(await view.saveFocusSetting('shortBreakMin', '121'), 5);
  assert.equal(await view.saveFocusSetting('longBreakMin', 'abc'), 15);
  assert.equal(await view.saveFocusSetting('longBreakEvery', '9'), 4);
  assert.equal(await view.saveFocusSetting('longBreakEvery', '1'), 4);
  assert.equal(await view.saveFocusSetting('workMin', '12.6'), 13);
  assert.equal(state.settings.focus.workMin, 13);
  assert.equal(D['set-focus-work'].value, 13);
});
