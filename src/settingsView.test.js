'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createSettingsView } = require('./settingsView.mjs');

function node() {
  return {
    checked: false, value: '', textContent: '', children: [], listeners: {},
    style: { setProperty() {} },
    appendChild(c) { this.children.push(c); return c; },
    addEventListener(type, fn) { this.listeners[type] = fn; },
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
    'set-weather-enabled', 'set-weather-city', 'set-weather-save', 'set-weather-status',
    'set-holidays-enabled', 'set-holiday-date', 'set-holiday-type', 'set-holiday-add', 'set-holiday-list', 'set-holidays-note',
    'cat-input', 'settings-modal', 'settings-close', 'w-settings'].forEach((id) => { D[id] = node(); });
  const calls = [];
  const toasts = [];
  let hotkeyResult = { ok: true, key: 'Ctrl+Alt+K' };
  const opts = Object.assign({
    getState: () => state,
    D,
    el: (tag, attrs, children) => {
      const n = node();
      if (attrs) Object.keys(attrs).forEach((k) => {
        if (k === 'text') n.textContent = attrs[k];
        else n[k] = attrs[k];
      });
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
    renderWidget: () => calls.push('renderWidget'),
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

test('天气设置：渲染当前值并保存解析后的城市', async () => {
  const geocoded = [];
  const h = make({
    geocode: async (city) => { geocoded.push(city); return { ok: true, name: '武汉市', lat: 30.5, lon: 114.3, country: '中国' }; }
  });
  h.state.settings.weather = { enabled: true, city: '上海', lat: 31.2, lon: 121.5 };
  h.view.renderSettings();
  assert.equal(h.D['set-weather-enabled'].checked, true);
  assert.equal(h.D['set-weather-city'].value, '上海');
  assert.equal(h.D['set-weather-status'].textContent, '已配置：上海');

  h.D['set-weather-city'].value = '武汉';
  await h.D['set-weather-save'].onclick();
  assert.deepEqual(geocoded, ['武汉']);
  assert.equal(h.state.settings.weather.city, '武汉市');
  assert.equal(h.state.settings.weather.lat, 30.5);
  assert.equal(h.state.settings.weather.lon, 114.3);
  assert.ok(h.calls.includes('persist'));
  assert.equal(h.D['set-weather-status'].textContent, '已配置：武汉市');
});

test('天气设置：解析失败不改原配置、不持久化', async () => {
  const h = make({ geocode: async () => ({ ok: false, error: 'not-found' }) });
  h.state.settings.weather = { enabled: true, city: '上海', lat: 31.2, lon: 121.5 };
  h.view.renderSettings();

  h.D['set-weather-city'].value = '不存在市';
  await h.D['set-weather-save'].onclick();
  assert.equal(h.state.settings.weather.city, '上海');
  assert.equal(h.state.settings.weather.lat, 31.2);
  assert.equal(h.state.settings.weather.lon, 121.5);
  assert.ok(!h.calls.includes('persist'));
  assert.match(h.toasts[h.toasts.length - 1], /找不到该城市/);

  h.D['set-weather-city'].value = '   ';
  await h.D['set-weather-save'].onclick();
  assert.equal(h.state.settings.weather.city, '上海');
  assert.ok(!h.calls.includes('persist'));
});

test('天气设置：解析异常提示服务不可用、不改原配置', async () => {
  const h = make({ geocode: async () => { throw new Error('ipc down'); } });
  h.state.settings.weather = { enabled: true, city: '上海', lat: 31.2, lon: 121.5 };
  h.view.renderSettings();

  h.D['set-weather-city'].value = '武汉';
  await h.D['set-weather-save'].onclick();
  assert.equal(h.state.settings.weather.city, '上海');
  assert.equal(h.state.settings.weather.lat, 31.2);
  assert.equal(h.state.settings.weather.lon, 121.5);
  assert.ok(!h.calls.includes('persist'));
  assert.match(h.toasts[h.toasts.length - 1], /天气服务不可用/);
});

test('天气设置：开关写回并持久化、触发刷新', async () => {
  let refreshed = 0;
  const h = make({ refreshWeather: async () => { refreshed += 1; } });
  h.state.settings.weather = { enabled: false, city: '', lat: null, lon: null };
  h.view.renderSettings();
  assert.equal(h.D['set-weather-enabled'].checked, false);
  assert.equal(h.D['set-weather-status'].textContent, '未配置');

  h.D['set-weather-enabled'].checked = true;
  await h.D['set-weather-enabled'].onchange();
  assert.equal(h.state.settings.weather.enabled, true);
  assert.ok(h.calls.includes('persist'));
  assert.equal(refreshed, 1);
});

test('节假日：渲染开关与覆盖列表，官方冲突条目标注「已覆盖」', () => {
  const { view, D, state } = make();
  state.settings.holidays = {
    enabled: true,
    overrides: [{ date: '2025-01-01', type: 'holiday' }, { date: '2025-01-15', type: 'makeup' }]
  };
  view.renderSettings();
  assert.equal(D['set-holidays-enabled'].checked, true);
  assert.equal(D['set-holiday-list'].children.length, 2);

  const official = D['set-holiday-list'].children[0];
  assert.equal(official.children[0].textContent, '2025-01-01');
  assert.equal(official.children[1].textContent, '休');
  assert.equal(official.children[2].textContent, '已覆盖');

  const custom = D['set-holiday-list'].children[1];
  assert.equal(custom.children[0].textContent, '2025-01-15');
  assert.equal(custom.children[1].textContent, '班');
  assert.equal(custom.children.length, 3); // 日期 + 类型 + 删除（无官方数据不标注）
});

test('节假日：覆盖列表过滤畸形条目', () => {
  const { view, D, state } = make();
  state.settings.holidays = { enabled: true, overrides: [null, { date: '2025-01-01', type: 'holiday' }] };
  view.renderSettings();
  assert.equal(D['set-holiday-list'].children.length, 1);
  assert.equal(D['set-holiday-list'].children[0].children[0].textContent, '2025-01-01');
});

test('节假日：添加覆盖持久化、列表重绘并刷新挂件', async () => {
  const { view, D, state, calls } = make();
  state.settings.holidays = { enabled: true, overrides: [] };
  view.renderSettings();
  D['set-holiday-date'].value = '2025-01-01';
  D['set-holiday-type'].value = 'holiday';
  await D['set-holiday-add'].onclick();
  assert.deepEqual(state.settings.holidays.overrides, [{ date: '2025-01-01', type: 'holiday' }]);
  assert.ok(calls.includes('persist'));
  assert.ok(calls.includes('renderWidget'));
  assert.equal(D['set-holiday-list'].children.length, 1);
});

test('节假日：同日期重复添加替换为一条并保持排序', async () => {
  const { view, D, state } = make();
  state.settings.holidays = { enabled: true, overrides: [{ date: '2025-01-01', type: 'holiday' }] };
  view.renderSettings();
  D['set-holiday-date'].value = '2025-01-01';
  D['set-holiday-type'].value = 'makeup';
  await D['set-holiday-add'].onclick();
  assert.deepEqual(state.settings.holidays.overrides, [{ date: '2025-01-01', type: 'makeup' }]);

  D['set-holiday-date'].value = '2024-12-31';
  D['set-holiday-type'].value = 'holiday';
  await D['set-holiday-add'].onclick();
  assert.deepEqual(state.settings.holidays.overrides.map((o) => o.date), ['2024-12-31', '2025-01-01']);
});

test('节假日：删除覆盖生效并持久化', async () => {
  const { view, D, state, calls } = make();
  state.settings.holidays = { enabled: true, overrides: [{ date: '2025-01-01', type: 'holiday' }] };
  view.renderSettings();
  const item = D['set-holiday-list'].children[0];
  await item.children[item.children.length - 1].listeners.click();
  assert.deepEqual(state.settings.holidays.overrides, []);
  assert.ok(calls.includes('persist'));
  assert.equal(D['set-holiday-list'].children.length, 0);
});

test('节假日：未选日期不添加、不持久化', async () => {
  const { view, D, state, calls } = make();
  state.settings.holidays = { enabled: true, overrides: [] };
  view.renderSettings();
  D['set-holiday-date'].value = '';
  await D['set-holiday-add'].onclick();
  assert.deepEqual(state.settings.holidays.overrides, []);
  assert.ok(!calls.includes('persist'));
});

test('节假日：开关切换写回设置、持久化、重绘列表并刷新挂件', async () => {
  const { view, D, state, calls } = make();
  state.settings.holidays = { enabled: true, overrides: [{ date: '2025-01-01', type: 'holiday' }] };
  view.renderSettings();
  const before = D['set-holiday-list'].children[0];
  D['set-holidays-enabled'].checked = false;
  await D['set-holidays-enabled'].onchange();
  assert.equal(state.settings.holidays.enabled, false);
  assert.equal(calls.filter((c) => c === 'persist').length, 1);
  assert.ok(calls.includes('renderWidget'));
  assert.equal(D['set-holidays-enabled'].checked, false);
  assert.equal(D['set-holiday-list'].children.length, 1);
  assert.notEqual(D['set-holiday-list'].children[0], before); // 列表确实重绘
});

test('节假日：开关保存失败回滚勾选并提示', async () => {
  const h = make({ persistSettings: async () => false });
  h.state.settings.holidays = { enabled: true, overrides: [] };
  h.view.renderSettings();
  h.D['set-holidays-enabled'].checked = false;
  await h.D['set-holidays-enabled'].onchange();
  assert.equal(h.state.settings.holidays.enabled, true);
  assert.equal(h.D['set-holidays-enabled'].checked, true);
  assert.match(h.toasts[h.toasts.length - 1], /保存失败/);
});

test('节假日：添加保存失败回滚列表并提示', async () => {
  const h = make({ persistSettings: async () => false });
  h.state.settings.holidays = { enabled: true, overrides: [] };
  h.view.renderSettings();
  h.D['set-holiday-date'].value = '2025-01-01';
  h.D['set-holiday-type'].value = 'holiday';
  await h.D['set-holiday-add'].onclick();
  assert.deepEqual(h.state.settings.holidays.overrides, []);
  assert.equal(h.D['set-holiday-list'].children.length, 0);
  assert.match(h.toasts[h.toasts.length - 1], /保存失败/);
});
