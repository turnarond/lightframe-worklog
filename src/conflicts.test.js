'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createConflictService } = require('../main/conflicts.mjs');

function fakeStore(initial) {
  let data = initial;
  return {
    async load() { return JSON.parse(JSON.stringify(data)); },
    async save(v) { data = JSON.parse(JSON.stringify(v)); }
  };
}

function make(nowMs, overrides) {
  const conflictStore = fakeStore({ version: 1, items: [] });
  const tasksStore = fakeStore([]);
  const logsStore = fakeStore({});
  let tasks = [];
  let logs = {};
  const settings = { theme: 'light' };
  const calls = { dirty: [], persisted: 0, refresh: 0, writable: [] };
  const opts = Object.assign({
    conflictStore: conflictStore,
    tasksStore: tasksStore,
    logsStore: logsStore,
    getTasks: () => tasks,
    setTasks: (v) => { tasks = v; },
    getLogs: () => logs,
    setLogs: (v) => { logs = v; },
    getSettings: () => settings,
    persistSettingsStrict: async () => { calls.persisted++; },
    markDirty: (t) => calls.dirty.push(t),
    refresh: () => { calls.refresh++; },
    assertWritable: (kind) => { calls.writable.push(kind); },
    now: () => nowMs || 1000
  }, overrides || {});
  const svc = createConflictService(opts);
  return {
    svc, conflictStore, tasksStore, logsStore, calls, settings,
    getTasks: () => tasks, getLogs: () => logs
  };
}

test('capture: 冲突落盘并按 id 去重', async () => {
  const ctx = make();
  const info = {
    type: 'tasks', key: 't1', title: 'A',
    local: { id: 't1', title: 'A', updatedAt: 1 },
    remote: { id: 't1', title: 'B', updatedAt: 2 }
  };
  const e = await ctx.svc.capture(info);
  assert.equal(e.id, 'tasks:t1:1');
  await ctx.svc.capture(info);
  const items = await ctx.svc.list();
  assert.equal(items.length, 1);
  assert.equal(items[0].remote.title, 'B');
});

test('restore 任务: 快照回写、抬 updatedAt、标脏并移除记录', async () => {
  const ctx = make(5000);
  await ctx.svc.capture({
    type: 'tasks', key: 't1',
    local: { id: 't1', title: '本地', updatedAt: 1, deletedAt: null },
    remote: { id: 't1', title: '云端', updatedAt: 2 }
  });
  const r = await ctx.svc.restore('tasks:t1:1');
  assert.equal(r.ok, true);
  assert.equal(ctx.getTasks().length, 1);
  assert.equal(ctx.getTasks()[0].title, '本地');
  assert.equal(ctx.getTasks()[0].updatedAt, 5000);
  assert.deepEqual(ctx.calls.dirty, ['tasks']);
  assert.equal(ctx.calls.refresh, 1);
  assert.equal((await ctx.svc.list()).length, 0);
  assert.equal((await ctx.tasksStore.load()).length, 1);
});

test('restore 保留删除态，并支持日报 / 偏好', async () => {
  const ctx = make(7000);
  await ctx.svc.capture({ type: 'tasks', key: 't9', local: { id: 't9', title: '已删', updatedAt: 1, deletedAt: 99 } });
  await ctx.svc.capture({ type: 'daily_logs', key: '2026-12-10', local: { date: '2026-12-10', progress: 'x', updatedAt: 1 } });
  await ctx.svc.capture({ type: 'prefs', key: 'theme', local: { key: 'theme', value: 'warm', updatedAt: 2 } });

  await ctx.svc.restore('tasks:t9:1');
  assert.equal(ctx.getTasks().find((t) => t.id === 't9').deletedAt, 99);

  await ctx.svc.restore('daily_logs:2026-12-10:1');
  assert.equal(ctx.getLogs()['2026-12-10'].updatedAt, 7000);

  await ctx.svc.restore('prefs:theme:2');
  assert.equal(ctx.settings.theme, 'warm');
  assert.equal(ctx.calls.persisted, 1);
});

test('restore 不存在的 id 返回错误；remove / clear 只删记录', async () => {
  const ctx = make();
  assert.equal((await ctx.svc.restore('nope')).ok, false);

  await ctx.svc.capture({ type: 'tasks', key: 't1', local: { id: 't1', updatedAt: 1 } });
  await ctx.svc.remove('tasks:t1:1');
  assert.equal((await ctx.svc.list()).length, 0);

  await ctx.svc.capture({ type: 'tasks', key: 't2', local: { id: 't2', updatedAt: 1 } });
  await ctx.svc.clear();
  assert.equal((await ctx.svc.list()).length, 0);
});

test('capture 并发执行不丢记录（读改写串行化）', async () => {
  const ctx = make();
  const originalSave = ctx.conflictStore.save;
  // 放大 load → save 之间的窗口
  ctx.conflictStore.save = async (v) => {
    await new Promise((resolve) => setTimeout(resolve, 20));
    return originalSave(v);
  };
  await Promise.all([
    ctx.svc.capture({ type: 'tasks', key: 'a', local: { id: 'a', updatedAt: 1 } }),
    ctx.svc.capture({ type: 'tasks', key: 'b', local: { id: 'b', updatedAt: 1 } })
  ]);
  const items = await ctx.svc.list();
  assert.deepEqual(items.map((x) => x.key).sort(), ['a', 'b']);
});

test('restore 受 assertWritable 保护（数据损坏 / 正在恢复时拒绝）', async () => {
  const ctx = make(1000, {
    assertWritable: (kind) => { throw new Error('正在恢复数据 kind=' + kind); }
  });
  await ctx.svc.capture({ type: 'tasks', key: 't1', local: { id: 't1', updatedAt: 1 } });
  const r = await ctx.svc.restore('tasks:t1:1');
  assert.equal(r.ok, false);
  assert.match(r.error, /正在恢复数据/);
  assert.equal((await ctx.svc.list()).length, 1); // 失败不动冲突记录
});

test('restore 基于最新盘面读取，不用过期缓存', async () => {
  const ctx = make(1000);
  await ctx.tasksStore.save([{ id: 'other', title: '刚拉取', updatedAt: 9 }]);
  // 缓存仍为空（模拟同步后未刷新缓存）
  await ctx.svc.capture({ type: 'tasks', key: 't1', local: { id: 't1', updatedAt: 1 } });
  const r = await ctx.svc.restore('tasks:t1:1');
  assert.equal(r.ok, true);
  const rows = await ctx.tasksStore.load();
  assert.ok(rows.some((x) => x.id === 'other'), '不能丢掉盘面上的其它记录');
  assert.ok(rows.some((x) => x.id === 't1'));
});

test('冲突记录清理失败时仍返回成功并带 warning', async () => {
  const ctx = make(1000);
  await ctx.svc.capture({ type: 'tasks', key: 't1', local: { id: 't1', updatedAt: 1 } });
  ctx.conflictStore.save = async () => { throw new Error('conflict save failed'); };
  const r = await ctx.svc.restore('tasks:t1:1');
  assert.equal(r.ok, true);
  assert.match(r.warning, /清理失败/);
});

test('prefs 恢复失败时回滚内存值', async () => {
  const ctx = make(1000, {
    persistSettingsStrict: async () => { throw new Error('disk full'); }
  });
  await ctx.svc.capture({ type: 'prefs', key: 'theme', local: { key: 'theme', value: 'warm', updatedAt: 2 } });
  const r = await ctx.svc.restore('prefs:theme:2');
  assert.equal(r.ok, false);
  assert.match(r.error, /disk full/);
  assert.equal(ctx.settings.theme, 'light');
});
