'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { createFocusRuntime } = require('../main/focusRuntime.mjs');

function fakeWindows() {
  const instances = [];
  function FakeBrowserWindow(options) {
    const handlers = {};
    const onceHandlers = {};
    const w = {
      options,
      destroyed: false,
      minimized: false,
      shown: 0,
      focused: 0,
      hidden: 0,
      restored: 0,
      loaded: [],
      webContents: {
        sent: [],
        on: (ev, fn) => { handlers['wc:' + ev] = fn; },
        send: (ch, p) => w.webContents.sent.push({ ch, p })
      },
      loadFile: (f) => w.loaded.push(f),
      setMenu: () => {},
      center: () => {},
      show: () => { w.shown++; },
      focus: () => { w.focused++; },
      hide: () => { w.hidden++; },
      isDestroyed: () => w.destroyed,
      isMinimized: () => w.minimized,
      restore: () => { w.restored++; },
      once: (ev, fn) => { onceHandlers[ev] = fn; },
      on: (ev, fn) => { handlers[ev] = fn; },
      emitOnce: (ev, ...args) => { if (onceHandlers[ev]) onceHandlers[ev](...args); },
      emit: (ev, ...args) => { if (handlers[ev]) handlers[ev](...args); }
    };
    instances.push(w);
    return w;
  }
  return { FakeBrowserWindow, instances };
}

function fakeNotification() {
  const shown = [];
  function FakeNotification(opts) { this.opts = opts; }
  FakeNotification.prototype.show = function () { shown.push(this.opts); };
  FakeNotification.isSupported = () => true;
  return { FakeNotification, shown };
}

function harness() {
  const { FakeBrowserWindow, instances } = fakeWindows();
  const { FakeNotification, shown } = fakeNotification();
  const app = { isQuitting: false };
  const handlers = {};
  const toMain = [];
  const stored = [];
  const beeps = [];
  let now = 0;
  const intervals = [];
  const runtime = createFocusRuntime({
    app,
    BrowserWindow: FakeBrowserWindow,
    Notification: FakeNotification,
    path,
    baseDir: 'APP',
    iconPath: 'ICON',
    userData: 'UD',
    createFocusStore: () => ({ append: async (s) => { stored.push(s); }, load: async () => ({ sessions: [] }) }),
    getSettings: () => ({ focus: { workMin: 25, shortBreakMin: 5, longBreakMin: 15, longBreakEvery: 4 } }),
    stores: { tasks: { load: async () => [{ id: 't1', title: '甲' }, { id: 't2', title: '乙', deletedAt: 1 }] } },
    ipcMain: { handle: (ch, fn) => { handlers[ch] = fn; } },
    sendToMain: (ch, p) => toMain.push({ ch, p }),
    beep: () => beeps.push(1),
    now: () => now,
    timers: {
      setInterval: (fn) => { intervals.push(fn); return intervals.length; },
      clearInterval: () => {}
    }
  });
  return {
    runtime, app, instances, shown, handlers, toMain, stored, intervals, beeps,
    advance(ms) { now += ms; }
  };
}

test('showWindow：首次创建专注小窗、加载 focus.html，ready-to-show 后显示', () => {
  const h = harness();
  h.runtime.showWindow();
  assert.equal(h.instances.length, 1);
  const w = h.instances[0];
  assert.equal(w.options.icon, 'ICON');
  assert.equal(w.options.webPreferences.preload, path.join('APP', 'preload.js'));
  assert.deepEqual(w.loaded, ['focus.html']);
  w.emitOnce('ready-to-show');
  assert.equal(w.shown, 1);
  assert.equal(w.focused, 1);
});

test('showWindow：关闭 = 隐藏；退出应用时不再拦截', () => {
  const h = harness();
  h.runtime.showWindow();
  const w = h.instances[0];
  let prevented = 0;
  w.emit('close', { preventDefault: () => { prevented++; } });
  assert.equal(prevented, 1);
  assert.equal(w.hidden, 1);
  h.app.isQuitting = true;
  w.emit('close', { preventDefault: () => { prevented++; } });
  assert.equal(prevented, 1, '退出时不得阻止关闭');
});

test('showWindow：窗口已存在时复用、最小化先恢复', () => {
  const h = harness();
  h.runtime.showWindow();
  const w = h.instances[0];
  h.runtime.showWindow();
  assert.equal(h.instances.length, 1);
  assert.equal(w.shown, 1);
  w.minimized = true;
  h.runtime.showWindow();
  assert.equal(w.restored, 1);
  assert.equal(w.shown, 2);
});

test('closed 后再次 showWindow 重新创建', () => {
  const h = harness();
  h.runtime.showWindow();
  h.instances[0].emit('closed');
  h.runtime.showWindow();
  assert.equal(h.instances.length, 2);
});

test('start：注册 focus:* IPC，专注状态广播到主挂件与小窗', () => {
  const h = harness();
  h.runtime.showWindow();
  h.runtime.start();
  assert.ok(h.handlers['focus:start']);
  assert.ok(h.handlers['focus:summary']);
  assert.ok(h.handlers['focus:openWindow']);
  h.handlers['focus:start']({}, { taskId: 't1' });
  assert.equal(h.runtime.getFocus().snapshot().phase, 'focus');
  const state = h.toMain.find((x) => x.ch === 'focus:state');
  assert.ok(state, '必须广播 focus:state');
  const sent = h.instances[0].webContents.sent.find((x) => x.ch === 'focus:state');
  assert.ok(sent, '专注小窗也必须收到 focus:state');
  h.runtime.getFocus().stop();
});

test('focus 完成：写会话、通知并广播 focus:completed', async () => {
  const h = harness();
  h.runtime.start();
  h.handlers['focus:start']({}, { taskId: 't1' });
  h.advance(25 * 60000);
  h.intervals[0]();
  await new Promise((r) => setImmediate(r));
  assert.equal(h.stored.length, 1);
  assert.equal(h.stored[0].taskId, 't1');
  assert.equal(h.shown.length, 1);
  assert.equal(h.shown[0].title, '专注完成');
  assert.equal(h.beeps.length, 1, '提示音经 beep 依赖播放');
  assert.ok(h.toMain.some((x) => x.ch === 'focus:completed'));
});

test('listTasks：过滤已删除任务并只留 id/title', async () => {
  const h = harness();
  h.runtime.start();
  const out = await h.handlers['focus:listTasks']();
  assert.deepEqual(out, [{ id: 't1', title: '甲' }]);
});

test('openWindow IPC 打开专注小窗', () => {
  const h = harness();
  h.runtime.start();
  h.handlers['focus:openWindow']();
  assert.equal(h.instances.length, 1);
});
