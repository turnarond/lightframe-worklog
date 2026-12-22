'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const IB = require('../main/ipc-backup.mjs');

function harness(overrides) {
  const handlers = {};
  const calls = [];
  const state = { dataBusy: false, settings: { syncPaused: false }, tasksCache: [], logsCache: {} };
  const dataStatus = { tasks: { data: [], corrupt: false }, logs: { data: {}, corrupt: false }, settings: { data: { syncPaused: false }, corrupt: false } };
  const stores = {
    settings: {
      loadWithStatus: async () => { calls.push('loadSettings'); return { data: { syncPaused: false }, corrupt: false }; },
      save: async () => calls.push('saveSettings')
    },
    tasks: { loadWithStatus: async () => ({ data: [{ id: 't1' }], corrupt: false }) },
    logs: { loadWithStatus: async () => ({ data: { d1: {} }, corrupt: false }) }
  };
  const backupManager = {
    list: async () => [{ id: 'b1' }],
    spaceUsage: async () => ({ bytes: 100 }),
    beforeWrite: async () => ({ created: true, id: 'b2' }),
    restore: async () => ({ preRestoreId: 'b1', restoredFiles: ['tasks.json'] }),
    exportBundle: async () => ({ filename: 'bundle.json', text: '{"a":1}' }),
    importBundle: async () => ({ summary: { taskCount: 1, logDays: 2 }, bundle: {} }),
    restoreBundle: async () => ({ preRestoreId: 'b1' })
  };
  const opts = Object.assign({
    ipcMain: { handle: (name, fn) => { handlers[name] = fn; } },
    backupManager: backupManager,
    stores: stores,
    syncMetaStore: { save: async () => calls.push('saveMeta') },
    defaultSyncMeta: () => ({ lastSyncAt: '' }),
    normalizeSettings: (s) => Object.assign({ syncPaused: false }, s || {}),
    defaultSettings: () => ({ syncPaused: false }),
    getDataStatus: () => dataStatus,
    getSettings: () => state.settings,
    setSettings: (v) => { state.settings = v; },
    getTasks: () => state.tasksCache,
    setTasks: (v) => { state.tasksCache = v; },
    getLogs: () => state.logsCache,
    setLogs: (v) => { state.logsCache = v; },
    getDataBusy: () => state.dataBusy,
    setDataBusy: (v) => { state.dataBusy = v; },
    applyAllSettings: () => calls.push('applySettings'),
    sendToMain: (ch) => calls.push('send:' + ch),
    onTrayRefresh: () => calls.push('trayRefresh'),
    dialog: { showSaveDialog: async () => ({ canceled: false, filePath: 'C:\\out.json' }) },
    shell: { openPath: async () => calls.push('openPath') },
    fsp: { writeFile: async () => calls.push('writeFile'), readFile: async () => '{"x":1}' },
    path: { join: (...a) => a.join('/') },
    getUserData: () => 'C:/userdata',
    now: () => 1000
  }, overrides || {});
  IB.registerBackupIpc(opts);
  return { handlers, calls, state, dataStatus };
}

test('registerBackupIpc: 注册 8 个 handler', () => {
  const h = harness().handlers;
  assert.deepEqual(Object.keys(h).sort(), [
    'backup:list', 'backup:create', 'backup:restore', 'backup:export',
    'backup:previewImport', 'backup:import', 'backup:openDir', 'backup:exportCorrupt'
  ].sort());
});

test('backup:list / create: 正常返回', async () => {
  const { handlers } = harness();
  assert.deepEqual(await handlers['backup:list'](), { ok: true, items: [{ id: 'b1' }], usage: { bytes: 100 } });
  const r = await handlers['backup:create']();
  assert.deepEqual(r, { ok: true, created: true, id: 'b2' });
});

test('backup:create: 忙碌时拒绝', async () => {
  const { handlers } = harness({ getDataBusy: () => true });
  assert.equal((await handlers['backup:create']()).ok, false);
});

test('backup:export: 取消保存时返回 canceled', async () => {
  const { handlers } = harness({ dialog: { showSaveDialog: async () => ({ canceled: true }) } });
  assert.deepEqual(await handlers['backup:export']({}, 'b1', false), { ok: false, canceled: true });
});

test('backup:export: 写文件并返回路径', async () => {
  const { handlers, calls } = harness();
  assert.deepEqual(await handlers['backup:export']({}, 'b1', true), { ok: true, path: 'C:\\out.json' });
  assert.ok(calls.includes('writeFile'));
});

test('backup:previewImport: 返回摘要', async () => {
  const { handlers } = harness();
  assert.deepEqual(await handlers['backup:previewImport']({}, '{}'), { ok: true, summary: { taskCount: 1, logDays: 2 } });
});

test('backup:restore: 恢复后重载状态、暂停同步、复位 dataBusy', async () => {
  const { handlers, calls, state } = harness();
  const r = await handlers['backup:restore']({}, 'b1');
  assert.equal(r.ok, true);
  assert.equal(r.syncPaused, true);
  assert.equal(r.preRestoreId, 'b1');
  assert.equal(state.dataBusy, false);
  assert.equal(state.settings.syncPaused, true);
  assert.equal(state.tasksCache.length, 1);
  assert.ok(calls.includes('saveMeta'));
  assert.ok(calls.includes('send:refresh'));
  assert.ok(calls.includes('trayRefresh'), '恢复后应刷新托盘状态');
});

test('backup:restore: 恢复后重载闹钟运行时', async () => {
  let reloaded = 0;
  const { handlers } = harness({ reloadAlarms: async () => { reloaded++; } });
  const r = await handlers['backup:restore']({}, 'b1');
  assert.equal(r.ok, true);
  assert.equal(reloaded, 1);
});

test('backup:import: 导入恢复后重载闹钟运行时', async () => {
  let reloaded = 0;
  const { handlers } = harness({ reloadAlarms: async () => { reloaded++; } });
  await handlers['backup:import']({}, '{}');
  assert.equal(reloaded, 1);
});

test('backup:restore: 数据集替换后清空冲突记录', async () => {
  let cleared = 0;
  const { handlers } = harness({ onDataReplaced: async () => { cleared++; } });
  const r = await handlers['backup:restore']({}, 'b1');
  assert.equal(r.ok, true);
  assert.equal(cleared, 1);
});

test('backup:restore: 失败时回滚 syncPaused 并复位 dataBusy', async () => {
  const { handlers, state } = harness({
    backupManager: { restore: async () => { throw new Error('restore failed'); } }
  });
  await assert.rejects(() => handlers['backup:restore']({}, 'b1'), /restore failed/);
  assert.equal(state.dataBusy, false);
  assert.equal(state.settings.syncPaused, false);
});

test('backup:import: 返回统计并暂停同步', async () => {
  const { handlers } = harness();
  const r = await handlers['backup:import']({}, '{}');
  assert.equal(r.ok, true);
  assert.equal(r.taskCount, 1);
  assert.equal(r.logDays, 2);
  assert.equal(r.syncPaused, true);
});

test('backup:exportCorrupt: 无损坏文件时返回错误', async () => {
  const { handlers } = harness({ getDataStatus: () => ({ tasks: { corrupt: false }, logs: { corrupt: false }, settings: { corrupt: false } }) });
  assert.equal((await handlers['backup:exportCorrupt']()).ok, false);
});

test('backup:openDir: 打开备份目录', async () => {
  const { handlers, calls } = harness();
  assert.equal(await handlers['backup:openDir'](), true);
  assert.ok(calls.includes('openPath'));
});
