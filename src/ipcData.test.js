'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const ID = require('../main/ipc-data.mjs');

function harness(overrides) {
  const handlers = {};
  const calls = [];
  const state = {
    tasksCache: [{ id: 't1' }],
    logsCache: { '2026-12-07': { progress: 'ok' } },
    settings: { widget: { clickThrough: true, opacity: 0.9 }, syncCode: 'old' }
  };
  const opts = Object.assign({
    ipcMain: { handle: (name, fn) => { handlers[name] = fn; } },
    assertWritable: (k) => calls.push('writable:' + k),
    getTasks: () => state.tasksCache,
    setTasks: (v) => { state.tasksCache = v; calls.push('setTasks'); },
    getLogs: () => state.logsCache,
    setLogs: (v) => { state.logsCache = v; calls.push('setLogs'); },
    getSettings: () => state.settings,
    setSettings: (v) => { state.settings = v; calls.push('setSettings'); },
    saveTasks: async (v) => calls.push('saveTasks:' + v.length),
    saveLogs: async (v) => calls.push('saveLogs:' + Object.keys(v).length),
    persistSettingsStrict: async () => calls.push('persistStrict'),
    applyAllSettings: () => calls.push('applySettings'),
    getSyncBridge: () => ({ markDirty: (k) => calls.push('dirty:' + k) })
  }, overrides || {});
  ID.registerDataIpc(opts);
  return { handlers, calls, state };
}

test('registerDataIpc: 注册 6 个 handler', () => {
  const h = harness().handlers;
  assert.deepEqual(Object.keys(h).sort(), [
    'tasks:load', 'tasks:save', 'logs:load', 'logs:save', 'settings:load', 'settings:save'
  ].sort());
});

test('load handlers: 返回当前缓存', async () => {
  const { handlers, state } = harness();
  assert.deepEqual(handlers['tasks:load'](), state.tasksCache);
  assert.deepEqual(handlers['logs:load'](), state.logsCache);
  assert.deepEqual(handlers['settings:load'](), state.settings);
});

test('tasks:save: 校验写入、更新缓存、落盘、标记 dirty', async () => {
  const { handlers, calls, state } = harness();
  assert.equal(await handlers['tasks:save']({}, [{ id: 't2' }]), true);
  assert.deepEqual(state.tasksCache, [{ id: 't2' }]);
  assert.ok(calls.includes('writable:tasks'));
  assert.ok(calls.includes('saveTasks:1'));
  assert.ok(calls.includes('dirty:tasks'));
});

test('settings:save: 并发保存时，先失败的保存不得回滚覆盖后一次保存', async () => {
  let rejectFirst;
  let call = 0;
  const h = harness({
    persistSettingsStrict: async () => {
      call++;
      if (call === 1) await new Promise((_res, reject) => { rejectFirst = reject; });
    }
  });
  const save = h.handlers['settings:save'];
  const first = save({}, { hotkey: 'A' });      // 卡在第一次落盘
  const second = save({}, { hotkey: 'B' });     // 并发进来
  await new Promise((r) => setImmediate(r));    // 让第一次保存启动并卡在落盘
  rejectFirst(new Error('disk full'));
  await assert.rejects(first, /disk full/);
  await second;
  assert.equal(h.state.settings.hotkey, 'B', '最终内存必须是第二次保存的结果，不得被第一次的回滚覆盖');
});

test('tasks:save: 非数组入参转空数组', async () => {
  const { handlers, state } = harness();
  await handlers['tasks:save']({}, null);
  assert.deepEqual(state.tasksCache, []);
});

test('logs:save: 非对象入参转空对象', async () => {
  const { handlers, state } = harness();
  assert.equal(await handlers['logs:save']({}, 'bad'), true);
  assert.deepEqual(state.logsCache, {});
});

test('settings:save: 合并设置并清理废弃 clickThrough', async () => {
  const { handlers, state, calls } = harness();
  const r = await handlers['settings:save']({}, { syncCode: 'new', widget: { blur: 20 } });
  assert.equal(r.syncCode, 'new');
  assert.equal(r.widget.blur, 20);
  assert.equal('clickThrough' in r.widget, false);
  assert.equal(state.settings, r);
  assert.ok(calls.includes('applySettings'));
  assert.ok(calls.includes('dirty:prefs'));
});

test('settings:save: 渲染层快照不得覆盖主进程 lastReminded', async () => {
  const { handlers, state } = harness();
  state.settings.lastReminded = {
    nudgeDate: '2026-12-12',
    nudgeCount: 1,
    snoozeUntil: '2026-12-12T10:30:00.000Z'
  };
  const r = await handlers['settings:save']({}, { lastReminded: {}, widget: { blur: 12 } });
  assert.deepEqual(r.lastReminded, {
    nudgeDate: '2026-12-12',
    nudgeCount: 1,
    snoozeUntil: '2026-12-12T10:30:00.000Z'
  });
  assert.equal(state.settings.lastReminded.nudgeCount, 1);
});

test('settings:save: 主进程无 lastReminded 时渲染层也不能凭空创建', async () => {
  const { handlers } = harness();
  const r = await handlers['settings:save']({}, { lastReminded: { inlineDismissedDate: '2026-12-12' } });
  assert.equal('lastReminded' in r, false);
});

test('settings:save: 成功后回调 onSettingsSaved（天气失效刷新）', async () => {
  const { handlers, calls } = harness({ onSettingsSaved: () => calls.push('weatherRefresh') });
  await handlers['settings:save']({}, { weather: { enabled: true } });
  assert.ok(calls.includes('weatherRefresh'));
  assert.ok(calls.indexOf('applySettings') < calls.indexOf('weatherRefresh'), '应在应用设置之后刷新天气');
});

test('settings:save: 持久化失败时不回调 onSettingsSaved', async () => {
  const { handlers, calls } = harness({
    persistSettingsStrict: async () => { throw new Error('disk full'); },
    onSettingsSaved: () => calls.push('weatherRefresh')
  });
  await assert.rejects(() => handlers['settings:save']({}, { weather: { enabled: true } }), /disk full/);
  assert.equal(calls.includes('weatherRefresh'), false);
});

test('settings:save: 持久化失败时回滚设置', async () => {
  let toggle = 0;
  const { handlers, state } = harness({
    persistSettingsStrict: async () => {
      toggle++;
      if (toggle === 1) throw new Error('disk full');
    }
  });
  const before = state.settings;
  await assert.rejects(() => handlers['settings:save']({}, { syncCode: 'new' }), /disk full/);
  assert.equal(state.settings, before, '设置应回滚到原对象');
});
