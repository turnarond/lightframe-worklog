'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createAlarmRuntime } = require('../main/alarmRuntime.mjs');

// overrides 可替换依赖（如 notify/alarmStore）；注意替换 now 后 advance 不再生效。
function harness(initial, overrides) {
  let now = 1000000;
  let alarms = initial || [];
  const notes = [];
  const broadcasts = [];
  const runtime = createAlarmRuntime(Object.assign({
    ipcMain: { handle: () => {} },
    alarmStore: {
      load: async () => ({ version: 1, alarms }),
      save: async (list) => { alarms = list; return list.length; }
    },
    notify: (title, body) => notes.push({ title, body }),
    broadcast: (ch, p) => broadcasts.push({ ch, p }),
    now: () => now,
    timers: { setInterval: () => 1, clearInterval: () => {} }
  }, overrides));
  return { runtime, notes, broadcasts, advance(ms) { now += ms; }, alarms: () => alarms };
}

test('到点只通知一次并标 done', async () => {
  const h = harness([{ id: 'a', message: '抢票', at: 1000000 + 60000, advanceMin: 0, status: 'pending', snoozedUntil: 0, firedAt: 0, createdAt: 0 }]);
  await h.runtime.start();
  h.advance(60000);
  await h.runtime.tick();
  await h.runtime.tick();
  assert.equal(h.notes.length, 1);
  assert.match(h.notes[0].body, /抢票/);
  assert.equal(h.alarms().find((a) => a.id === 'a').status, 'done');
});

test('贪睡后再次到点', async () => {
  const h = harness([{ id: 'a', message: '抢票', at: 1000000 + 60000, advanceMin: 0, status: 'pending', snoozedUntil: 0, firedAt: 0, createdAt: 0 }]);
  await h.runtime.start();
  h.advance(60000);
  await h.runtime.tick();
  await h.runtime.snooze('a', 5);
  h.advance(60000);
  await h.runtime.tick();
  assert.equal(h.notes.length, 1, '贪睡未到期不应再响');
  h.advance(4 * 60000);
  await h.runtime.tick();
  assert.equal(h.notes.length, 2);
});

test('启动时标记错过的闹钟，可补发/忽略', async () => {
  const h = harness([{ id: 'm', message: '旧事', at: 1000000 - 120000, advanceMin: 0, status: 'pending', snoozedUntil: 0, firedAt: 0, createdAt: 0 }]);
  await h.runtime.start();
  assert.equal(h.alarms().find((a) => a.id === 'm').status, 'missed');
  await h.runtime.resend('m');
  assert.equal(h.notes.length, 1);
  assert.equal(h.alarms().find((a) => a.id === 'm').status, 'done');
});

test('添加：过去时间拒绝；有效输入入列', async () => {
  const h = harness([]);
  await h.runtime.start();
  await assert.rejects(() => h.runtime.add({ message: 'x', at: 1000000 - 1, advanceMin: 0 }), /过去/);
  await h.runtime.add({ message: '抢票', at: 1000000 + 3600000, advanceMin: 5 });
  assert.equal(h.alarms().length, 1);
  assert.equal(h.alarms()[0].advanceMin, 5);
});

test('通知失败：记录错误、不重试、不阻塞其它闹钟', async (t) => {
  t.mock.method(console, 'error', () => {});
  const attempts = [];
  const h = harness([
    { id: 'bad', message: '坏闹钟', at: 1000000 + 60000, advanceMin: 0, status: 'pending', snoozedUntil: 0, firedAt: 0, createdAt: 0 },
    { id: 'good', message: '好闹钟', at: 1000000 + 60000, advanceMin: 0, status: 'pending', snoozedUntil: 0, firedAt: 0, createdAt: 0 }
  ], {
    notify: (title, body) => {
      attempts.push(body);
      if (/坏闹钟/.test(body)) throw new Error('通知炸了');
    }
  });
  await h.runtime.start();
  h.advance(60000);
  await h.runtime.tick();
  assert.equal(attempts.length, 2, '两个到点闹钟都要处理');
  assert.ok(attempts.some((b) => /好闹钟/.test(b)), '另一个闹钟仍被通知');
  assert.equal(h.alarms().find((a) => a.id === 'bad').status, 'done', '失败者也标 done，避免重试');
  assert.equal(console.error.mock.calls.length, 1, '错误被记录一次');
  await h.runtime.tick();
  assert.equal(attempts.length, 2, '失败者不再重试');
});

test('重启后待触发保留', async () => {
  let stored = [{ id: 'p', message: '保留', at: 1000000 + 600000, advanceMin: 0, status: 'pending', snoozedUntil: 0, firedAt: 0, createdAt: 0 }];
  const store = {
    load: async () => ({ version: 1, alarms: stored }),
    save: async (list) => { stored = list; return list.length; }
  };
  const first = harness(stored, { alarmStore: store });
  await first.runtime.start();
  const second = harness(stored, { alarmStore: store });
  await second.runtime.start();
  const pending = second.runtime.state().pending;
  assert.equal(pending.length, 1);
  assert.equal(pending[0].id, 'p');
});

test('忽略：标 done、移出待触发、不再通知', async () => {
  const h = harness([{ id: 'd', message: '忽略我', at: 1000000 + 60000, advanceMin: 0, status: 'pending', snoozedUntil: 0, firedAt: 0, createdAt: 0 }]);
  await h.runtime.start();
  await h.runtime.dismiss('d');
  assert.equal(h.alarms().find((a) => a.id === 'd').status, 'done');
  assert.equal(h.runtime.state().pending.length, 0);
  h.advance(60000);
  await h.runtime.tick();
  assert.equal(h.notes.length, 0);
});

test('reload: 恢复后内存与文件一致，下一次 persist 不写回旧值', async () => {
  let stored = [{ id: 'old', message: '旧', at: 1000000 + 60000, advanceMin: 0, status: 'pending', snoozedUntil: 0, firedAt: 0, createdAt: 0 }];
  const writes = [];
  const store = {
    load: async () => ({ version: 1, alarms: stored }),
    save: async (list) => { writes.push(list.map((a) => a.id)); stored = list; return list.length; }
  };
  const broadcasts = [];
  const h = harness(stored, { alarmStore: store, broadcast: (ch, p) => broadcasts.push({ ch, p }) });
  await h.runtime.start();
  assert.equal(h.runtime.state().pending[0].id, 'old');
  // 模拟备份恢复：磁盘内容被整份替换
  stored = [{ id: 'new', message: '新', at: 1000000 + 120000, advanceMin: 0, status: 'pending', snoozedUntil: 0, firedAt: 0, createdAt: 0 }];
  await h.runtime.reload();
  assert.equal(h.runtime.state().pending[0].id, 'new');
  assert.ok(broadcasts.some((b) => b.ch === 'alarms:state' && b.p.pending.some((a) => a.id === 'new')), 'reload 后应广播新状态');
  // 下一次持久化不得把旧值写回
  await h.runtime.add({ message: '追加', at: 1000000 + 180000, advanceMin: 0 });
  const lastWrite = writes[writes.length - 1];
  assert.ok(lastWrite.includes('new'));
  assert.ok(!lastWrite.includes('old'), '旧内存值不得覆盖恢复后的文件');
});

// 最小假 BrowserWindow：记录选项、事件处理器与发往渲染层的消息。
function fakeWindowHarness() {
  const created = [];
  class FakeWindow {
    constructor(options) {
      this.options = options;
      this.handlers = {};
      this.destroyed = false;
      this.shown = false;
      this.webContents = {
        sent: [],
        on: (type, fn) => { this.handlers['wc:' + type] = fn; },
        send: (ch, p) => { this.webContents.sent.push([ch, p]); }
      };
      created.push(this);
    }
    loadFile(f) { this.loaded = f; }
    setMenu(m) { this.menu = m; }
    once(type, fn) { this.handlers[type] = fn; }
    on(type, fn) { this.handlers[type] = fn; }
    isDestroyed() { return this.destroyed; }
    isMinimized() { return false; }
    restore() {}
    center() { this.centered = true; }
    show() { this.shown = true; }
    hide() { this.shown = false; }
    focus() { this.focused = true; }
    close() {
      const event = { prevented: false, preventDefault() { this.prevented = true; } };
      this.handlers.close(event);
      return event;
    }
    destroy() { this.destroyed = true; if (this.handlers.closed) this.handlers.closed(); }
  }
  return { created, FakeWindow };
}

function windowDeps(extra) {
  const fw = fakeWindowHarness();
  const app = { isQuitting: false };
  return Object.assign({
    created: fw.created,
    app,
    overrides: {
      BrowserWindow: fw.FakeWindow,
      app,
      path: { join: (a, b) => a + '/' + b },
      baseDir: 'BASE',
      iconPath: 'ICON'
    }
  }, extra);
}

test('openWindow: 创建并复用小窗，关闭时隐藏，退出时放行，closed 后重建', () => {
  const w = windowDeps();
  const h = harness([], w.overrides);
  h.runtime.openWindow();
  assert.equal(w.created.length, 1);
  assert.equal(w.created[0].loaded, 'alarm.html');
  assert.equal(w.created[0].options.width, 360);
  assert.equal(w.created[0].options.height, 420);
  assert.equal(w.created[0].options.webPreferences.preload, 'BASE/preload.js');
  assert.equal(w.created[0].shown, false, 'ready-to-show 之前不显示');
  w.created[0].handlers['ready-to-show']();
  assert.equal(w.created[0].shown, true);

  h.runtime.openWindow();
  assert.equal(w.created.length, 1, '复用已有窗口');

  const e1 = w.created[0].close();
  assert.equal(e1.prevented, true);
  assert.equal(w.created[0].shown, false, '关闭 = 隐藏');

  w.app.isQuitting = true;
  const e2 = w.created[0].close();
  assert.equal(e2.prevented, false, '退出时放行');

  w.created[0].destroy();
  h.runtime.openWindow();
  assert.equal(w.created.length, 2, 'closed 后置空并重建');
});

test('openWindow: 小窗打开时状态广播同时送达小窗', async () => {
  const w = windowDeps();
  const h = harness([], w.overrides);
  h.runtime.openWindow();
  await h.runtime.add({ message: '抢票', at: 1000000 + 60000, advanceMin: 0 });
  assert.ok(w.created[0].webContents.sent.some((pair) => pair[0] === 'alarms:state'));
});
