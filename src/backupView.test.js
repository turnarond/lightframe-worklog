'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createBackupView } = require('./backupView.mjs');

function node() {
  return {
    checked: false, hidden: false, textContent: '', children: [],
    appendChild(c) { this.children.push(c); return c; },
    addEventListener() {}
  };
}

function make(overrides) {
  const state = {
    settings: { backup: { enabled: true }, syncPaused: false },
    tasks: [], logs: {}
  };
  const D = {};
  ['backup-list', 'backup-enabled', 'backup-status', 'data-error', 'data-error-text']
    .forEach((id) => { D[id] = node(); });
  const calls = [];
  const toasts = [];
  let confirmValue = true;
  const confirmMessages = [];
  const renders = ['renderHeader', 'renderTasks', 'renderWidget', 'renderDaily', 'renderWeekly', 'renderSettings', 'applyWidgetStyle', 'renderSyncArea'];
  const opts = {
    getState: () => state,
    D,
    el: (tag, attrs, children) => {
      const n = node();
      if (attrs) Object.keys(attrs).forEach((k) => {
        if (k === 'class') n.className = attrs[k];
        else if (k === 'text') n.textContent = attrs[k];
        else n[k] = attrs[k];
      });
      (children || []).forEach((c) => n.appendChild(c));
      return n;
    },
    clear: (n) => { n.children = []; },
    apiCall: async (m, fb, ...args) => {
      calls.push(m + ':' + JSON.stringify(args));
      if (m === 'listBackups') return { ok: true, items: [{ id: 'b1', createdAt: 1, taskCount: 2, logDays: 1, hasSyncCode: false }], usage: 100 };
      if (m === 'loadSettings') return state.settings;
      if (m === 'loadTasks') return [];
      if (m === 'loadLogs') return {};
      return { ok: true };
    },
    window: { confirm: (msg) => { confirmMessages.push(msg); return confirmValue; } },
    showToast: (m) => toasts.push(m),
    mergeSettings: (raw) => raw,
    normalizeTasks: (raw) => raw,
    backupStatusText: (enabled, usage) => 'S' + enabled + ':' + usage,
    fmtBackupTime: (t) => 'T' + t,
    backupItemMeta: (i) => 'M' + i.taskCount,
    corruptKeys: (s) => (s && s.tasks && s.tasks.corrupt ? ['tasks.json'] : []),
    corruptText: (k) => 'C' + k.join(','),
    setConfirm: (v) => { confirmValue = v; }
  };
  renders.forEach((name) => { opts[name] = () => calls.push(name); });
  Object.assign(opts, overrides || {});
  const view = createBackupView(opts);
  return { view, state, D, calls, toasts, confirmMessages, opts };
}

test('renderBackupArea: 渲染恢复点行与状态文案', async () => {
  const { view, D } = make();
  await view.renderBackupArea();
  assert.equal(D['backup-enabled'].checked, true);
  assert.equal(D['backup-status'].textContent, 'Strue:100');
  assert.equal(D['backup-list'].children.length, 1);
});

test('renderBackupArea: 空列表与读取失败', async () => {
  const empty = make({ apiCall: async () => ({ ok: true, items: [], usage: 0 }) });
  await empty.view.renderBackupArea();
  assert.equal(empty.D['backup-list'].children[0].className, 'empty');

  const bad = make({ apiCall: async () => ({ ok: false, error: 'boom' }) });
  await bad.view.renderBackupArea();
  assert.match(bad.D['backup-status'].textContent, /读取失败/);
});

test('restoreBackup: 取消不调用，确认后暂停同步并重载', async () => {
  const no = make();
  no.opts.setConfirm(false);
  await no.view.restoreBackup('b1', { taskCount: 1, logDays: 1 });
  assert.equal(no.calls.filter((c) => c.startsWith('restoreBackup')).length, 0);

  const yes = make();
  await yes.view.restoreBackup('b1', { taskCount: 1, logDays: 1, hasSyncCode: true });
  assert.ok(yes.calls.some((c) => c.startsWith('restoreBackup')));
  assert.equal(yes.state.settings.syncPaused, true);
  assert.ok(yes.calls.includes('renderSettings'));
  assert.match(yes.confirmMessages[0], /含同步码/);
});

test('exportBackup: 确认是否包含同步码并传参', async () => {
  const ctx = make();
  await ctx.view.exportBackup('b1');
  assert.ok(ctx.calls.some((c) => c.startsWith('exportBackup:["b1",true]')));
});

test('importBackupFile: 预览校验 → 确认 → 导入并暂停同步', async () => {
  const ctx = make();
  await ctx.view.importBackupFile({ text: async () => '{"a":1}' });
  assert.ok(ctx.calls.some((c) => c.startsWith('previewImport')));
  assert.ok(ctx.calls.some((c) => c.startsWith('importBackup')));
  assert.equal(ctx.state.settings.syncPaused, true);
  assert.match(ctx.confirmMessages[0], /未包含同步码/);
});

test('reloadAllData: 重载三类数据并重渲染', async () => {
  const ctx = make();
  await ctx.view.reloadAllData();
  ['renderHeader', 'renderTasks', 'renderWidget', 'renderDaily', 'renderWeekly', 'renderSettings', 'applyWidgetStyle', 'renderSyncArea']
    .forEach((name) => assert.ok(ctx.calls.includes(name), name));
});

test('applyDataStatus: 损坏文件提示显隐', () => {
  const ctx = make();
  ctx.view.applyDataStatus({ tasks: { corrupt: true }, logs: {}, settings: {} });
  assert.equal(ctx.D['data-error'].hidden, false);
  assert.equal(ctx.D['data-error-text'].textContent, 'Ctasks.json');
  ctx.view.applyDataStatus({ tasks: {}, logs: {}, settings: {} });
  assert.equal(ctx.D['data-error'].hidden, true);
});
