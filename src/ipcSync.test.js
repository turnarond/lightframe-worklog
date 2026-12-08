'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const IS = require('../main/ipc-sync.mjs');

function harness(overrides) {
  const handlers = {};
  const calls = [];
  const settings = { syncCode: '', serverUrl: '', syncPaused: true };
  const bridge = {
    setAuth: (u, c) => calls.push('auth:' + u + ':' + c),
    seedIfFirstSync: async () => calls.push('seed')
  };
  const SyncCode = {
    normalizeSyncCode: (v) => String(v || '').trim().toUpperCase(),
    isValidSyncCode: (v) => /^[A-Z0-9]{4,12}$/.test(v)
  };
  const opts = Object.assign({
    ipcMain: { handle: (name, fn) => { handlers[name] = fn; } },
    assertWritable: (k) => calls.push('writable:' + k),
    SyncCode: SyncCode,
    getSettings: () => settings,
    persistSettingsStrict: async () => calls.push('persist'),
    getSyncBridge: () => bridge,
    runSync: async () => calls.push('runSync'),
    sendToMain: (ch, p) => calls.push('send:' + ch + ':' + JSON.stringify(p))
  }, overrides || {});
  IS.registerSyncIpc(opts);
  return { handlers, calls, settings };
}

test('registerSyncIpc: 注册 4 个 handler', () => {
  const h = harness().handlers;
  assert.deepEqual(Object.keys(h).sort(), ['sync:apply', 'sync:clear', 'sync:now', 'sync:resume'].sort());
});

test('sync:apply: 校验失败不写设置', async () => {
  const { handlers, settings } = harness();
  assert.equal((await handlers['sync:apply']({}, { code: 'x', serverUrl: 'https://s' })).ok, false);
  assert.equal((await handlers['sync:apply']({}, { code: 'ABC123', serverUrl: '' })).ok, false);
  assert.equal(settings.syncCode, '');
});

test('sync:apply: 正常写入、设 auth、seed、同步', async () => {
  const { handlers, calls, settings } = harness();
  const r = await handlers['sync:apply']({}, { code: 'abc123', serverUrl: 'https://s/' });
  assert.deepEqual(r, { ok: true });
  assert.equal(settings.syncCode, 'ABC123');
  assert.equal(settings.serverUrl, 'https://s');
  assert.equal(settings.syncPaused, false);
  assert.ok(calls.includes('auth:https://s:ABC123'));
  assert.ok(calls.includes('seed'));
  assert.ok(calls.includes('runSync'));
});

test('sync:apply: 持久化失败时回滚', async () => {
  const { handlers, settings } = harness({
    persistSettingsStrict: async () => { throw new Error('disk full'); }
  });
  const r = await handlers['sync:apply']({}, { code: 'ABC123', serverUrl: 'https://s' });
  assert.equal(r.ok, false);
  assert.match(r.error, /disk full/);
  assert.equal(settings.syncCode, '');
  assert.equal(settings.syncPaused, true);
});

test('sync:clear: 清空同步码并推送 idle', async () => {
  const { handlers, calls, settings } = harness();
  settings.syncCode = 'ABC123';
  const r = await handlers['sync:clear']();
  assert.deepEqual(r, { ok: true });
  assert.equal(settings.syncCode, '');
  assert.ok(calls.includes('auth::null'));
  assert.ok(calls.some((c) => c.startsWith('send:sync:status')));
});

test('sync:now: 触发同步', async () => {
  const { handlers, calls } = harness();
  assert.deepEqual(await handlers['sync:now'](), { ok: true });
  assert.ok(calls.includes('runSync'));
});

test('sync:resume: 恢复同步并持久化', async () => {
  const { handlers, calls, settings } = harness();
  assert.deepEqual(await handlers['sync:resume'](), { ok: true });
  assert.equal(settings.syncPaused, false);
  assert.ok(calls.includes('persist'));
  assert.ok(calls.includes('runSync'));
});

test('sync:resume: 持久化失败回滚', async () => {
  const { handlers, settings } = harness({
    persistSettingsStrict: async () => { throw new Error('disk full'); }
  });
  const r = await handlers['sync:resume']();
  assert.equal(r.ok, false);
  assert.equal(settings.syncPaused, true);
});
