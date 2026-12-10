'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const IC = require('../main/ipc-conflicts.mjs');

function harness() {
  const handlers = {};
  const calls = [];
  const service = {
    list: async () => { calls.push('list'); return []; },
    restore: async (id) => { calls.push('restore:' + id); return { ok: true }; },
    remove: async (id) => { calls.push('remove:' + id); return { ok: true }; },
    clear: async () => { calls.push('clear'); return { ok: true }; }
  };
  IC.registerConflictIpc({
    ipcMain: { handle: (name, fn) => { handlers[name] = fn; } },
    conflictService: service
  });
  return { handlers, calls };
}

test('registerConflictIpc: 注册 4 个 handler', () => {
  const h = harness().handlers;
  assert.deepEqual(Object.keys(h).sort(),
    ['conflicts:clear', 'conflicts:list', 'conflicts:remove', 'conflicts:restore'].sort());
});

test('冲突 IPC 委托给服务并规范化 id', async () => {
  const { handlers, calls } = harness();
  await handlers['conflicts:list']();
  await handlers['conflicts:restore']({}, 'tasks:t1:1');
  await handlers['conflicts:restore']({}, null);
  await handlers['conflicts:remove']({}, 'tasks:t2:2');
  await handlers['conflicts:clear']();
  assert.deepEqual(calls, [
    'list', 'restore:tasks:t1:1', 'restore:', 'remove:tasks:t2:2', 'clear'
  ]);
});
