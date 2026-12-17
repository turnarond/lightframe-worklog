'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createSyncView } = require('./syncView.mjs');

function node() {
  return {
    value: '', textContent: '', className: '', hidden: false, disabled: false, children: [],
    appendChild(c) { this.children.push(c); return c; },
    addEventListener() {},
    focus() { this.focused = true; }
  };
}

function make(overrides) {
  const state = {
    settings: { syncCode: '', serverUrl: '', syncPaused: false },
    syncState: '', syncError: '', lastSyncAt: 0, syncPending: 0, conflicts: []
  };
  const D = {};
  ['sync-code', 'sync-server', 'sync-status', 'sync-clear', 'sync-resume', 'sync-now',
    'sync-health-state', 'sync-health-last', 'sync-health-pending', 'sync-health-error',
    'conflict-list', 'conflict-status', 'conflict-clear'].forEach((id) => { D[id] = node(); });
  const calls = [];
  const toasts = [];
  const opts = Object.assign({
    getState: () => state,
    D,
    SC: {
      displaySyncCode: (c) => 'D-' + c,
      isValidSyncCode: (c) => /^[A-Z]{4}$/.test(String(c).trim().toUpperCase()),
      normalizeSyncCode: (c) => String(c).trim().toUpperCase(),
      generateSyncCode: () => 'ABCD'
    },
    apiCall: async (m, fb, arg) => {
      calls.push('api:' + m + ':' + JSON.stringify(arg === undefined ? null : arg));
      return { ok: true };
    },
    bridge: { listConflicts: async () => state.conflicts },
    copyText: async (t) => { calls.push('copy:' + t); },
    persistSettings: async () => calls.push('persist'),
    showToast: (m) => { toasts.push(m); },
    document: { createElement: () => node() },
    window: { confirm: () => true },
    conflictTypeLabel: (t) => t,
    rowSummary: (t, r) => (r && r.title) || '已删除'
  }, overrides || {});
  return { view: createSyncView(opts), state, D, calls, toasts };
}

test('syncStatusText: 覆盖未配置/暂停/同步中/离线/失败/已同步', () => {
  const { view, state } = make();
  assert.equal(view.syncStatusText(), '未配置同步');
  state.settings.syncCode = 'ABCD';
  state.settings.serverUrl = 'http://s';
  state.settings.syncPaused = true;
  assert.match(view.syncStatusText(), /已暂停/);
  state.settings.syncPaused = false;
  state.syncState = 'syncing';
  state.syncPending = 2;
  assert.match(view.syncStatusText(), /同步中.*待推送 2 条/);
  state.syncState = 'offline';
  assert.match(view.syncStatusText(), /^离线/);
  state.syncState = 'error';
  state.syncError = 'boom';
  assert.match(view.syncStatusText(), /同步失败：boom/);
  state.syncState = '';
  state.lastSyncAt = new Date(2026, 11, 10, 9, 5).getTime();
  assert.match(view.syncStatusText(), /已同步 · 09:05/);
});

test('renderSyncArea: 写入输入框、状态类、按钮与健康读数', () => {
  const { view, state, D } = make();
  state.settings.syncCode = 'ABCD';
  state.settings.serverUrl = 'http://s';
  state.syncState = 'error';
  state.syncError = '失败原因';
  state.syncPending = 3;
  view.renderSyncArea();
  assert.equal(D['sync-code'].value, 'D-ABCD');
  assert.equal(D['sync-server'].value, 'http://s');
  assert.match(D['sync-status'].className, /sync-err/);
  assert.equal(D['sync-clear'].hidden, false);
  assert.equal(D['sync-now'].disabled, false);
  assert.equal(D['sync-health-state'].textContent, '失败');
  assert.equal(D['sync-health-pending'].textContent, '3 条');
  assert.equal(D['sync-health-error'].textContent, '失败原因');
});

test('applySyncCode: 校验失败不落盘，成功则持久化并调用 IPC', async () => {
  const { view, state, D, calls, toasts } = make();
  D['sync-server'].value = '';
  await view.applySyncCode();
  assert.equal(toasts.length, 1);
  assert.equal(calls.length, 0);

  D['sync-server'].value = 'http://s/';
  D['sync-code'].value = 'abcd';
  await view.applySyncCode();
  assert.equal(state.settings.syncCode, 'ABCD');
  assert.equal(state.settings.serverUrl, 'http://s');
  assert.ok(calls.includes('persist'));
  assert.ok(calls.some((c) => c.startsWith('api:syncApply')));
});

test('clearSyncCode: 清空并通知主进程', async () => {
  const { view, state, calls } = make();
  state.settings.syncCode = 'ABCD';
  await view.clearSyncCode();
  assert.equal(state.settings.syncCode, '');
  assert.ok(calls.some((c) => c.startsWith('api:syncClear')));
});

test('renderConflictArea: 列表、状态文案与清空按钮', () => {
  const { view, state, D } = make();
  state.conflicts = [
    { id: 'c1', type: 'tasks', title: 'A', at: 1, local: { title: '本地' }, remote: null },
    { id: 'c2', type: 'tasks', title: 'B', at: 2, local: { title: '本地2' }, remote: { title: '远端2' } }
  ];
  view.renderConflictArea();
  assert.equal(D['conflict-list'].children.length, 2);
  assert.match(D['conflict-status'].textContent, /共 2 条/);
  assert.equal(D['conflict-clear'].disabled, false);
  state.conflicts = [];
  view.renderConflictArea();
  assert.equal(D['conflict-status'].textContent, '暂无冲突');
  assert.equal(D['conflict-clear'].disabled, true);
});

test('loadConflicts: 正常读取，异常降级为空', async () => {
  const { view, state } = make();
  state.conflicts = [{ id: 'c1' }];
  await view.loadConflicts();
  assert.equal(state.conflicts.length, 1);

  const bad = make({ bridge: { listConflicts: async () => { throw new Error('x'); } } });
  bad.state.conflicts = [{ id: 'old' }];
  await bad.view.loadConflicts();
  assert.deepEqual(bad.state.conflicts, []);
});

test('restoreConflict: 取消不调用 IPC，确认后恢复并重载', async () => {
  const no = make({ window: { confirm: () => false } });
  no.state.conflicts = [{ id: 'c1', type: 'tasks', title: 'A', local: {}, remote: null }];
  await no.view.restoreConflict('c1');
  assert.equal(no.calls.filter((c) => c.startsWith('api:restoreConflict')).length, 0);

  const yes = make();
  yes.state.conflicts = [{ id: 'c1', type: 'tasks', title: 'A', local: {}, remote: null }];
  await yes.view.restoreConflict('c1');
  assert.ok(yes.calls.some((c) => c.startsWith('api:restoreConflict')));
  assert.ok(yes.toasts.some((t) => t.indexOf('已恢复') >= 0));
});
