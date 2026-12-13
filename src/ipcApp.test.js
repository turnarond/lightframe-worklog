'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const IA = require('../main/ipc-app.mjs');

function harness(overrides) {
  const handlers = {};
  const calls = [];
  const settings = { alwaysOnTop: false, launchAtLogin: false, hotkey: 'Ctrl+Shift+Space' };
  const app = {
    getVersion: () => '9.9.9',
    quit: () => calls.push('quit')
  };
  const opts = Object.assign({
    ipcMain: { handle: (name, fn) => { handlers[name] = fn; } },
    app: app,
    clipboard: { writeText: (t) => calls.push('copy:' + t), readText: () => '剪贴板内容' },
    autoUpdater: null,
    getDataStatus: () => ({ tasks: 'ok' }),
    getSettings: () => settings,
    applyAlwaysOnTop: (v) => calls.push('top:' + v),
    applyLoginItem: (v) => calls.push('login:' + v),
    applyHotkey: (v) => { calls.push('hotkey:' + v); return { key: v || 'Ctrl+Shift+Space', ok: !!v }; },
    persistSettings: async () => calls.push('persist'),
    sendToMain: (ch) => calls.push('send:' + ch)
  }, overrides || {});
  IA.registerAppIpc(opts);
  return { handlers, calls, settings };
}

test('registerAppIpc: 注册 10 个 handler', () => {
  const h = harness().handlers;
  assert.deepEqual(Object.keys(h).sort(), [
    'app:checkUpdate', 'app:copy', 'app:getVersion', 'app:quit', 'app:readClipboardText',
    'app:refresh', 'app:set-always-on-top', 'app:set-launch-at-login',
    'app:set-hotkey', 'data:status'
  ].sort());
});

test('app:readClipboardText: 截断超长内容，异常时返回空串', () => {
  const { handlers } = harness({ clipboard: { writeText() {}, readText: () => 'x'.repeat(30000) } });
  assert.equal(handlers['app:readClipboardText']().length, 20000);
  const { handlers: h2 } = harness({
    clipboard: { writeText() {}, readText: () => { throw new Error('no clipboard'); } }
  });
  assert.equal(h2['app:readClipboardText'](), '');
  const { handlers: h3 } = harness({ clipboard: { writeText() {}, readText: () => 123 } });
  assert.equal(h3['app:readClipboardText'](), '');
});

test('data:status 与 app:getVersion', () => {
  const { handlers } = harness();
  assert.deepEqual(handlers['data:status'](), { tasks: 'ok' });
  assert.equal(handlers['app:getVersion'](), '9.9.9');
});

test('app:copy: 字符串透传、null 转空串', () => {
  const { handlers, calls } = harness();
  assert.equal(handlers['app:copy']({}, 'abc'), true);
  assert.equal(handlers['app:copy']({}, null), true);
  assert.deepEqual(calls, ['copy:abc', 'copy:']);
});

test('app:quit: 设置 isQuitting 并退出', () => {
  const { handlers, calls } = harness();
  assert.equal(handlers['app:quit'](), true);
  assert.ok(calls.includes('quit'));
});

test('app:set-always-on-top: 更新设置、应用并持久化', async () => {
  const { handlers, settings, calls } = harness();
  assert.equal(await handlers['app:set-always-on-top']({}, true), true);
  assert.equal(settings.alwaysOnTop, true);
  assert.ok(calls.includes('top:true'));
  assert.ok(calls.includes('persist'));
});

test('app:set-launch-at-login: 更新设置、应用并持久化', async () => {
  const { handlers, settings, calls } = harness();
  assert.equal(await handlers['app:set-launch-at-login']({}, true), true);
  assert.equal(settings.launchAtLogin, true);
  assert.ok(calls.includes('login:true'));
});

test('app:set-hotkey: 回传实际生效值', async () => {
  const { handlers, settings } = harness();
  const r = await handlers['app:set-hotkey']({}, 'Ctrl+Alt+K');
  assert.deepEqual(r, { key: 'Ctrl+Alt+K', ok: true });
  assert.equal(settings.hotkey, 'Ctrl+Alt+K');
});

test('app:checkUpdate: 无 autoUpdater 时优雅降级', () => {
  const { handlers } = harness();
  const r = handlers['app:checkUpdate']();
  assert.equal(r.version, '9.9.9');
  assert.equal(r.available, false);
  assert.match(r.message, /暂无法检查更新/);
});

test('app:checkUpdate: 有 autoUpdater 时触发检查', () => {
  let checked = 0;
  const { handlers } = harness({ autoUpdater: { checkForUpdates: () => { checked++; return Promise.resolve(); } } });
  const r = handlers['app:checkUpdate']();
  assert.equal(r.available, null);
  assert.equal(checked, 1);
});

test('app:refresh: 通知主窗口刷新', () => {
  const { handlers, calls } = harness();
  assert.equal(handlers['app:refresh'](), true);
  assert.ok(calls.includes('send:refresh'));
});

test('registerEngagementIpc 白名单与摘要', async () => {
  const handlers = {};
  const { registerEngagementIpc } = require('../main/ipc-engagement.mjs');
  registerEngagementIpc({
    ipcMain: { handle: (name, fn) => { handlers[name] = fn; } },
    markUsage: async (type) => type === 'capture',
    getUsageSummary: () => ({ last7: { activeDays: 1 } })
  });
  assert.equal(await handlers['usage:mark'](null, 'capture'), true);
  assert.equal(await handlers['usage:mark'](null, 'unknown'), false);
  assert.deepEqual(await handlers['usage:summary'](), { last7: { activeDays: 1 } });
});

test('engagement:dismiss-inline: 校验日期并保留其余回访字段', async () => {
  const handlers = {};
  const settings = { lastReminded: { nudgeCount: 2, snoozeUntil: '2026-12-13T10:30:00.000Z' } };
  let persisted = 0;
  const { registerEngagementIpc } = require('../main/ipc-engagement.mjs');
  registerEngagementIpc({
    ipcMain: { handle: (name, fn) => { handlers[name] = fn; } },
    markUsage: async () => true,
    getUsageSummary: () => ({}),
    getSettings: () => settings,
    persistSettings: async () => { persisted += 1; }
  });

  assert.equal(await handlers['engagement:dismiss-inline'](null, '2026-12-13'), true);
  assert.equal(settings.lastReminded.inlineDismissedDate, '2026-12-13');
  assert.equal(settings.lastReminded.nudgeCount, 2);
  assert.equal(settings.lastReminded.snoozeUntil, '2026-12-13T10:30:00.000Z');
  assert.equal(persisted, 1);

  for (const bad of ['2026-12-13x', '2026/12/13', '', null, undefined, 20261213]) {
    assert.equal(await handlers['engagement:dismiss-inline'](null, bad), false);
  }
  assert.equal(persisted, 1);
});
