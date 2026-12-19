'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { createQuickAddWindow } = require('../main/quickAddWindow.mjs');

function harness() {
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
      restored: 0,
      loaded: [],
      webContents: { on: (ev, fn) => { handlers['wc:' + ev] = fn; } },
      loadFile: (f) => w.loaded.push(f),
      setMenu: () => {},
      center: () => {},
      show: () => { w.shown++; },
      focus: () => { w.focused++; },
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
  const usage = [];
  const qa = createQuickAddWindow({
    BrowserWindow: FakeBrowserWindow,
    path,
    baseDir: 'APP',
    iconPath: 'ICON',
    markUsage: (t) => usage.push(t)
  });
  return { qa, instances, usage };
}

test('show：创建速记小窗、加载 quick-add.html，ready-to-show 后显示并记使用度', () => {
  const h = harness();
  h.qa.show();
  assert.equal(h.instances.length, 1);
  const w = h.instances[0];
  assert.equal(w.options.webPreferences.preload, path.join('APP', 'preload.js'));
  assert.deepEqual(w.loaded, ['quick-add.html']);
  assert.equal(h.usage.length, 0);
  w.emitOnce('ready-to-show');
  assert.equal(w.shown, 1);
  assert.equal(w.focused, 1);
  assert.deepEqual(h.usage, ['open']);
});

test('show：窗口已存在时复用、最小化先恢复并记使用度', () => {
  const h = harness();
  h.qa.show();
  const w = h.instances[0];
  w.minimized = true;
  h.qa.show();
  assert.equal(h.instances.length, 1);
  assert.equal(w.restored, 1);
  assert.equal(w.shown, 1);
  assert.deepEqual(h.usage, ['open']);
});

test('closed 后再次 show 重新创建', () => {
  const h = harness();
  h.qa.show();
  h.instances[0].emit('closed');
  h.qa.show();
  assert.equal(h.instances.length, 2);
});

test('已销毁的窗口按不存在处理', () => {
  const h = harness();
  h.qa.show();
  h.instances[0].destroyed = true;
  h.qa.show();
  assert.equal(h.instances.length, 2);
});
