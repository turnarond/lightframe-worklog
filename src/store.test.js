// store 单元测试 —— 真实文件读写（os.tmpdir），不依赖 Electron
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const S = require('./store.js');

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'task-store-'));
}

function writeRaw(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, 'utf8');
}

function ymd(date) {
  return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date.getDate()).padStart(2, '0');
}

function usageRow(over) {
  return Object.assign({
    firstOpenAt: '', lastActiveAt: '', captures: 0, completions: 0,
    dailyCloseAt: '', nudgesSent: 0, nudgesSnoozed: 0
  }, over);
}

test('DEFAULT_SETTINGS: 与 SPEC §3 一致', () => {
  assert.deepEqual(S.DEFAULT_SETTINGS.categories, ['工作', '会议', '其他']);
  assert.equal(S.DEFAULT_SETTINGS.lastCategory, '工作');
  assert.equal(S.DEFAULT_SETTINGS.launchAtLogin, true);
  assert.equal(S.DEFAULT_SETTINGS.alwaysOnTop, true);
  assert.equal(S.DEFAULT_SETTINGS.closeToTray, true);
  assert.equal(S.DEFAULT_SETTINGS.morningReminder, true);
  assert.equal(S.DEFAULT_SETTINGS.hotkey, 'Ctrl+Shift+Space');
  assert.deepEqual(S.DEFAULT_SETTINGS.lastReminded, {});
  assert.deepEqual(S.DEFAULT_SETTINGS.weeklyPlans, {});
  assert.deepEqual(S.DEFAULT_SETTINGS.widget, {
    opacity: 0.9,
    blur: 14,
    expanded: false,
    rect: null,
    scale: 1
  });
});

// ---------- 缺失文件 ----------

test('任务 store: 文件不存在 → 空数组', async () => {
  const store = S.createTaskStore(path.join(tmpDir(), 'tasks.json'));
  assert.deepEqual(await store.load(), []);
});

test('日志 store: 文件不存在 → 空对象', async () => {
  const store = S.createLogStore(path.join(tmpDir(), 'daily-logs.json'));
  assert.deepEqual(await store.load(), {});
});

test('设置 store: 文件不存在 → 默认设置（深拷贝，不共享引用）', async () => {
  const store = S.createSettingsStore(path.join(tmpDir(), 'settings.json'));
  const settings = await store.load();
  assert.deepEqual(settings, S.DEFAULT_SETTINGS);
  settings.categories.push('被污染');
  assert.deepEqual(S.DEFAULT_SETTINGS.categories, ['工作', '会议', '其他']);
});

// ---------- 存取往返 ----------

test('任务 store: 保存后可原样读回（含自动建目录）', async () => {
  const file = path.join(tmpDir(), 'deep', 'nested', 'tasks.json');
  const store = S.createTaskStore(file);
  const tasks = [
    {
      id: 'a1', title: '写日报', category: '工作', priority: 'high', dueDate: '2026-10-31',
      done: false, createdAt: '2026-10-30T01:00:00.000Z', completedAt: null, completedOn: null
    }
  ];
  await store.save(tasks);
  assert.ok(fs.existsSync(file), '父目录被递归创建');
  const loaded = await store.load();
  assert.equal(loaded.length, 1);
  assert.equal(loaded[0].title, '写日报');
  assert.equal(loaded[0].category, '工作');
  assert.equal(loaded[0].dueDate, '2026-10-31');
});

test('任务 store: 保存为 2 空格缩进的 JSON', async () => {
  const file = path.join(tmpDir(), 'tasks.json');
  await S.createTaskStore(file).save([{ title: '缩进' }]);
  const raw = fs.readFileSync(file, 'utf8');
  assert.ok(raw.includes('\n  {\n'), '带缩进的排版');
});

test('任务 store: 再次保存覆盖旧内容', async () => {
  const file = path.join(tmpDir(), 'tasks.json');
  const store = S.createTaskStore(file);
  await store.save([{ title: '旧的' }]);
  await store.save([{ title: '新的' }]);
  const loaded = await store.load();
  assert.equal(loaded.length, 1);
  assert.equal(loaded[0].title, '新的');
});

test('日志 store: 保存后可原样读回', async () => {
  const file = path.join(tmpDir(), 'logs', 'daily-logs.json');
  const store = S.createLogStore(file);
  const logs = {
    '2026-10-31': {
      date: '2026-10-31', progress: '推进', issues: '无', plan: '明天',
      updatedAt: '2026-10-31T09:00:00.000Z'
    }
  };
  await store.save(logs);
  const loaded = await store.load();
  assert.equal(loaded['2026-10-31'].updatedAt, Date.parse('2026-10-31T09:00:00.000Z'), 'updatedAt 兼容 ISO 并转为毫秒');
});

test('设置 store: 保存后可原样读回', async () => {
  const file = path.join(tmpDir(), 'settings.json');
  const store = S.createSettingsStore(file);
  const next = Object.assign({}, S.DEFAULT_SETTINGS, { alwaysOnTop: true, hotkey: 'Alt+Space' });
  await store.save(next);
  const loaded = await store.load();
  assert.equal(loaded.alwaysOnTop, true);
  assert.equal(loaded.hotkey, 'Alt+Space');
});

test('并发写同一文件：写入串行化，全部成功且最终内容为最后一次写入', async () => {
  const file = path.join(tmpDir(), 'settings.json');
  const store = S.createSettingsStore(file);
  const fsp = fs.promises;
  const origWriteFile = fsp.writeFile;
  let inFlight = 0;
  let maxInFlight = 0;
  fsp.writeFile = async function (target, ...rest) {
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    try { return await origWriteFile.call(this, target, ...rest); }
    finally { inFlight--; }
  };
  try {
    const writes = [];
    for (let i = 0; i < 8; i++) {
      writes.push(store.save(Object.assign({}, S.DEFAULT_SETTINGS, { lastCategory: 'c' + i })));
    }
    await Promise.all(writes);
  } finally {
    fsp.writeFile = origWriteFile;
  }
  assert.equal(maxInFlight, 1, '同一文件的写入必须串行，不得重叠');
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).lastCategory, 'c7');
  assert.deepEqual(fs.readdirSync(path.dirname(file)).filter((n) => n.endsWith('.tmp')), []);
});

test('并发写：前一个写失败不阻塞后续写', async () => {
  const file = path.join(tmpDir(), 'settings.json');
  const store = S.createSettingsStore(file);
  const fsp = fs.promises;
  const origWriteFile = fsp.writeFile;
  let calls = 0;
  fsp.writeFile = async function (target, ...rest) {
    calls++;
    if (calls === 1) throw new Error('模拟写盘失败');
    return origWriteFile.call(this, target, ...rest);
  };
  try {
    const first = store.save(Object.assign({}, S.DEFAULT_SETTINGS, { lastCategory: 'bad' }));
    const second = store.save(Object.assign({}, S.DEFAULT_SETTINGS, { lastCategory: 'good' }));
    await assert.rejects(first, /模拟写盘失败/);
    await second;
  } finally {
    fsp.writeFile = origWriteFile;
  }
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).lastCategory, 'good');
});

test('rename 失败时清理临时文件并如实抛错', async () => {
  const dir = tmpDir();
  const file = path.join(dir, 'settings.json');
  const store = S.createSettingsStore(file);
  const fsp = fs.promises;
  const origRename = fsp.rename;
  fsp.rename = async function () { throw new Error('模拟 rename 失败'); };
  try {
    await assert.rejects(store.save(S.DEFAULT_SETTINGS), /模拟 rename 失败/);
  } finally {
    fsp.rename = origRename;
  }
  assert.deepEqual(fs.readdirSync(dir).filter((n) => n.endsWith('.tmp')), []);
});

test('rename 遇 EPERM 瞬时锁定时有界重试并最终成功', async () => {
  const file = path.join(tmpDir(), 'settings.json');
  const store = S.createSettingsStore(file);
  const fsp = fs.promises;
  const origRename = fsp.rename;
  let calls = 0;
  fsp.rename = async function (from, to) {
    calls++;
    if (calls <= 2) { const e = new Error('EPERM: operation not permitted'); e.code = 'EPERM'; throw e; }
    return origRename.call(this, from, to);
  };
  try {
    await store.save(S.DEFAULT_SETTINGS);
  } finally {
    fsp.rename = origRename;
  }
  assert.equal(calls, 3, '前两次 EPERM 后第三次成功');
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).hotkey, S.DEFAULT_SETTINGS.hotkey);
});

// ---------- 容错 ----------

test('损坏 JSON → 各自安全默认，不抛错', async () => {
  const dir = tmpDir();
  const tasksFile = path.join(dir, 'tasks.json');
  const logsFile = path.join(dir, 'logs.json');
  const settingsFile = path.join(dir, 'settings.json');
  writeRaw(tasksFile, '{ 这不是 JSON');
  writeRaw(logsFile, '[1,2,3');
  writeRaw(settingsFile, 'null');

  assert.deepEqual(await S.createTaskStore(tasksFile).load(), []);
  assert.deepEqual(await S.createLogStore(logsFile).load(), {});
  assert.deepEqual(await S.createSettingsStore(settingsFile).load(), S.DEFAULT_SETTINGS);
});

test('顶层类型不对 → 安全默认', async () => {
  const dir = tmpDir();
  const tasksFile = path.join(dir, 'tasks.json');
  const logsFile = path.join(dir, 'logs.json');
  const settingsFile = path.join(dir, 'settings.json');
  writeRaw(tasksFile, '{"a":1}');
  writeRaw(logsFile, '[1,2,3]');
  writeRaw(settingsFile, '["数组"]');

  assert.deepEqual(await S.createTaskStore(tasksFile).load(), []);
  assert.deepEqual(await S.createLogStore(logsFile).load(), {});
  assert.deepEqual(await S.createSettingsStore(settingsFile).load(), S.DEFAULT_SETTINGS);
});

test('任务 store: 读取时过滤脏数据并补全字段', async () => {
  const file = path.join(tmpDir(), 'tasks.json');
  writeRaw(file, JSON.stringify([
    { title: '正常', priority: 'high' },
    { title: '   ' },
    null,
    'garbage',
    { id: 'ok', title: '也正常', category: '会议', done: true, completedOn: '2026-10-31' }
  ]));
  const loaded = await S.createTaskStore(file).load();
  assert.equal(loaded.length, 2);
  assert.equal(loaded[0].title, '正常');
  assert.equal(loaded[0].category, '未分类');
  assert.ok(loaded[0].id);
  assert.equal(loaded[1].category, '会议');
  assert.equal(loaded[1].completedOn, '2026-10-31');
});

// ---------- 设置合并 ----------

test('设置 store: 旧文件缺字段时保留默认值（浅层 + 嵌套）', async () => {
  const file = path.join(tmpDir(), 'settings.json');
  writeRaw(file, JSON.stringify({
    categories: ['只改这个'],
    lastReminded: { daily: '2026-10-30' }
  }));
  const s = await S.createSettingsStore(file).load();
  assert.deepEqual(s.categories, ['只改这个']);
  assert.deepEqual(s.lastReminded, { daily: '2026-10-30' });
  assert.deepEqual(s.weeklyPlans, {});
  assert.equal(s.hotkey, 'Ctrl+Shift+Space');
});

// ---------- Task 7: 同步字段 (updatedAt/deletedAt) + SyncMeta ----------

const TM = require('./taskModel.js');

test('createTask: 带数字毫秒 updatedAt + deletedAt:null', () => {
  const t = TM.createTask({ title: 'x' });
  assert.equal(typeof t.updatedAt, 'number');
  assert.ok(t.updatedAt > 0);
  assert.equal(t.deletedAt, null);
});

test('任务 store: save→load 产出数字 updatedAt 且默认 deletedAt:null（同步边界兜底）', async () => {
  const file = path.join(tmpDir(), 'tasks.json');
  const store = S.createTaskStore(file);
  await store.save([{ title: 'x' }]);          // 不显式给 updatedAt
  const [t] = await store.load();
  assert.equal(typeof t.updatedAt, 'number');
  assert.ok(t.updatedAt > 0, '缺省 updatedAt 在保存时被补上');
  assert.equal(t.deletedAt, null);
});

test('normalizeTask: updatedAt 兼容 ISO，deletedAt 缺省为 null', () => {
  const t = TM.normalizeTask({ title: 'y', updatedAt: '2026-11-01T00:00:00.000Z', deletedAt: null });
  assert.equal(t.updatedAt, Date.parse('2026-11-01T00:00:00.000Z'));
  assert.equal(t.deletedAt, null);
  const t2 = TM.normalizeTask({ title: 'z' });
  assert.equal(typeof t2.updatedAt, 'number');
  assert.equal(t2.deletedAt, null);
});

test('deleteTask: 软删——保留对象并置数字 deletedAt', () => {
  const list = [TM.createTask({ title: 'a' }), TM.createTask({ title: 'b' })];
  const id = list[0].id;
  const out = TM.deleteTask(list, id);
  assert.equal(out.length, 2, '不移除对象');
  assert.equal(out[0].id, id);
  assert.ok(typeof out[0].deletedAt === 'number' && out[0].deletedAt > 0);
  assert.equal(list[0].deletedAt, null, '原数组不被改动');
});

test('任务 store: 软删墓碑 save→load 保留 deletedAt（同步删除跨端传播）', async () => {
  const file = path.join(tmpDir(), 'tasks.json');
  const store = S.createTaskStore(file);
  await store.save([{ id: 'k1', title: 'x', updatedAt: 100, deletedAt: 200 }]);
  const [t] = await store.load();
  assert.equal(t.deletedAt, 200, '墓碑 deletedAt 被持久化');
  assert.equal(t.updatedAt, 100);
});

test('SyncMeta store: 默认值 + 持久化往返', async () => {
  const file = path.join(tmpDir(), 'syncmeta.json');
  const store = S.createSyncMetaStore(file);
  const fresh = await store.load();
  assert.deepEqual(fresh.tasks, { lastPull: 0, pushCursor: 0 });
  fresh.tasks.pushCursor = 123;
  await store.save(fresh);
  const reloaded = await store.load();
  assert.equal(reloaded.tasks.pushCursor, 123);
  assert.deepEqual(reloaded.daily_logs, { lastPull: 0, pushCursor: 0 });
});

test('SyncMeta store: 忽略未知类型，保留已知类型', async () => {
  const file = path.join(tmpDir(), 'syncmeta2.json');
  writeRaw(file, JSON.stringify({ tasks: { lastPull: 5, pushCursor: 9 }, bogus: { x: 1 } }));
  const m = await S.createSyncMetaStore(file).load();
  assert.equal(m.tasks.lastPull, 5);
  assert.equal(m.tasks.pushCursor, 9);
  assert.equal(m.prefs.pushCursor, 0);
});


test('save 前调用 beforeWrite，失败则不写盘', async () => {
  const dir = tmpDir();
  const file = path.join(dir, 'tasks.json');
  writeRaw(file, '[]');
  let called = 0;
  const store = S.createTaskStore(file, {
    beforeWrite: async () => { called++; throw new Error('backup failed'); }
  });
  await assert.rejects(() => store.save([{ id: 'x', title: 'x', category: '工作' }]), /backup failed/);
  assert.equal(called, 1);
  assert.equal(fs.readFileSync(file, 'utf8'), '[]');
});

test('loadWithStatus 标记损坏文件且 load 保持原行为', async () => {
  const dir = tmpDir();
  const file = path.join(dir, 'tasks.json');
  writeRaw(file, '{bad json');
  const store = S.createTaskStore(file);
  const result = await store.loadWithStatus();
  assert.equal(result.corrupt, true);
  assert.deepEqual(result.data, []);
  assert.deepEqual(await store.load(), []);
});

test('DEFAULT_SETTINGS 包含备份与同步暂停字段', () => {
  assert.equal(S.DEFAULT_SETTINGS.syncPaused, false);
  assert.deepEqual(S.DEFAULT_SETTINGS.backup, { enabled: true });
  assert.equal(typeof S.defaultSyncMeta, 'function');
});

test('设置 store: morningReminder 非布尔回退默认 true', async () => {
  const file = path.join(tmpDir(), 'settings-morning.json');
  writeRaw(file, JSON.stringify({ morningReminder: 'yes', categories: ['工作'] }));
  const loaded = await S.createSettingsStore(file).load();
  assert.equal(loaded.morningReminder, true);
  writeRaw(file, JSON.stringify({ morningReminder: false, categories: ['工作'] }));
  assert.equal((await S.createSettingsStore(file).load()).morningReminder, false);
});

test('Conflict store: 持久化往返、损坏降级为空、上限 50 条', async () => {
  const file = path.join(tmpDir(), 'conflicts.json');
  const store = S.createConflictStore(file);
  assert.deepEqual((await store.load()).items, []);

  const entry = {
    type: 'tasks', key: 't1', title: '写周报', at: 10,
    local: { id: 't1', title: '写周报', updatedAt: 1 }, remote: null
  };
  await store.save({ version: 1, items: [entry] });
  const loaded = await store.load();
  assert.equal(loaded.items.length, 1);
  assert.equal(loaded.items[0].id, 'tasks:t1:1');
  assert.equal(loaded.items[0].remote, null);

  const many = [];
  for (let i = 0; i < 60; i++) {
    many.push({ type: 'tasks', key: 'k' + i, at: i, local: { id: 'k' + i, updatedAt: i } });
  }
  await store.save({ version: 1, items: many });
  const capped = await store.load();
  assert.equal(capped.items.length, 50);
  assert.equal(capped.items[0].key, 'k0');
  assert.equal(capped.items[49].key, 'k49');

  writeRaw(file, '{broken json');
  assert.deepEqual((await store.load()).items, []);
});

// ---------- Task 2: 本地 usage store ----------

test('Usage store: 事件计数、首次打开与损坏重建', async () => {
  const file = path.join(tmpDir(), 'usage.json');
  const store = S.createUsageStore(file);
  const first = new Date(2026, 11, 12, 9, 0);
  await store.mark('open', first);
  await store.mark('capture', new Date(2026, 11, 12, 10, 0));
  await store.mark('completion', new Date(2026, 11, 12, 20, 0));
  await store.mark('daily-close', new Date(2026, 11, 12, 20, 5));
  const data = await store.load();
  assert.equal(data.days['2026-12-12'].captures, 1);
  assert.equal(data.days['2026-12-12'].completions, 1);
  assert.ok(data.days['2026-12-12'].firstOpenAt);
  assert.ok(data.days['2026-12-12'].dailyCloseAt);

  fs.writeFileSync(file, '{broken', 'utf8');
  const recovered = await store.load();
  assert.deepEqual(recovered, { version: 1, days: {} });
});

test('Usage store: 不保存内容字段，且裁剪 400 天', async () => {
  const file = path.join(tmpDir(), 'usage-prune.json');
  const store = S.createUsageStore(file);
  await store.mark('capture', new Date(2025, 0, 1, 10, 0));
  await store.mark('capture', new Date(2026, 11, 12, 10, 0));
  const data = await store.load();
  assert.equal(data.days['2025-01-01'], undefined);
  assert.deepEqual(Object.keys(data.days['2026-12-12']).sort(), [
    'captures', 'completions', 'dailyCloseAt', 'firstOpenAt', 'lastActiveAt', 'nudgesSent', 'nudgesSnoozed'
  ]);
});

test('Usage store: 未知事件不写盘也不改数据', async () => {
  const file = path.join(tmpDir(), 'usage-unknown.json');
  const store = S.createUsageStore(file);
  const result = await store.mark('bogus', new Date(2026, 11, 12, 9, 0));
  assert.deepEqual(result, { version: 1, days: {} });
  assert.equal(fs.existsSync(file), false, '未知事件首次调用不创建文件');

  await store.mark('capture', new Date(2026, 11, 12, 10, 0));
  const before = fs.readFileSync(file, 'utf8');
  const mutated = await store.mark('bogus', new Date(2026, 11, 13, 10, 0));
  assert.equal(fs.readFileSync(file, 'utf8'), before, '未知事件不改写已有文件');
  assert.equal(mutated.days['2026-12-13'], undefined);
});

test('Usage store: open 只记录当天首次打开', async () => {
  const file = path.join(tmpDir(), 'usage-open.json');
  const store = S.createUsageStore(file);
  const first = new Date(2026, 11, 12, 8, 0);
  const second = new Date(2026, 11, 12, 9, 30);
  await store.mark('open', first);
  await store.mark('open', second);
  const row = (await store.load()).days['2026-12-12'];
  assert.equal(row.firstOpenAt, first.toISOString());
  assert.equal(row.lastActiveAt, second.toISOString());
});

test('Usage store: nudge 计数递增且字段集仍为 7 个', async () => {
  const file = path.join(tmpDir(), 'usage-nudge.json');
  const store = S.createUsageStore(file);
  const at = new Date(2026, 11, 12, 12, 0);
  await store.mark('nudge-sent', at);
  await store.mark('nudge-sent', at);
  await store.mark('nudge-snooze', at);
  const row = (await store.load()).days['2026-12-12'];
  assert.equal(row.nudgesSent, 2);
  assert.equal(row.nudgesSnoozed, 1);
  assert.deepEqual(Object.keys(row).sort(), [
    'captures', 'completions', 'dailyCloseAt', 'firstOpenAt', 'lastActiveAt', 'nudgesSent', 'nudgesSnoozed'
  ]);
});

test('Usage store: 并发 mark 串行化，不丢计数', async () => {
  const file = path.join(tmpDir(), 'usage-concurrent.json');
  const store = S.createUsageStore(file);
  const at = new Date(2026, 11, 12, 10, 0);
  const tasks = [];
  for (let i = 0; i < 20; i++) tasks.push(store.mark('capture', at));
  await Promise.all(tasks);
  const row = (await store.load()).days['2026-12-12'];
  assert.equal(row.captures, 20);
});

test('Usage store: 400 天窗口边界——锚点前 399 天保留', async () => {
  const file = path.join(tmpDir(), 'usage-399.json');
  const store = S.createUsageStore(file);
  const anchor = new Date(2026, 11, 12, 10, 0);
  const oldestKept = new Date(2026, 11, 12 - 399, 10, 0);
  writeRaw(file, JSON.stringify({
    version: 1,
    days: { [ymd(oldestKept)]: usageRow({ captures: 1 }) }
  }));
  await store.mark('capture', anchor);
  const data = await store.load();
  assert.equal(data.days[ymd(oldestKept)].captures, 1, '第 400 个桶保留');
  assert.equal(data.days['2026-12-12'].captures, 1);
});

test('Usage store: 400 天窗口边界——锚点前 400 天裁剪', async () => {
  const file = path.join(tmpDir(), 'usage-400.json');
  const store = S.createUsageStore(file);
  const anchor = new Date(2026, 11, 12, 10, 0);
  const tooOld = new Date(2026, 11, 12 - 400, 10, 0);
  writeRaw(file, JSON.stringify({
    version: 1,
    days: { [ymd(tooOld)]: usageRow({ captures: 1 }) }
  }));
  await store.mark('capture', anchor);
  const data = await store.load();
  assert.equal(data.days[ymd(tooOld)], undefined, '第 401 个桶被裁剪');
  assert.equal(Object.keys(data.days).length, 1);
});

test('专注 store: append 往返并按 400 天窗口裁剪', async () => {
  const file = path.join(tmpDir(), 'focus.json');
  const store = S.createFocusStore(file);
  const now = Date.now();
  await store.append({ id: 'new', taskId: 't1', taskTitle: '写代码', startedAt: now - 1500000, endedAt: now, durationMs: 1500000 });
  await store.append({ id: 'old', taskId: null, taskTitle: '', startedAt: now - 500 * 86400000, endedAt: now - 401 * 86400000, durationMs: 60000 });
  const data = await store.load();
  assert.deepEqual(data.sessions.map((s) => s.id), ['new'], '401 天前的会话被裁剪');
  assert.equal(data.sessions[0].taskTitle, '写代码');
});

test('专注 store: 损坏文件降级为空', async () => {
  const file = path.join(tmpDir(), 'focus.json');
  writeRaw(file, '{ 不是 JSON');
  assert.deepEqual(await S.createFocusStore(file).load(), { version: 1, sessions: [] });
});

test('专注 store: 并发 append 不丢会话', async () => {
  const file = path.join(tmpDir(), 'focus-concurrent.json');
  const store = S.createFocusStore(file);
  const now = Date.now();
  await Promise.all([
    store.append({ id: 'a', taskId: 't1', taskTitle: 'A', startedAt: now - 1000, endedAt: now, durationMs: 1000 }),
    store.append({ id: 'b', taskId: 't2', taskTitle: 'B', startedAt: now - 2000, endedAt: now - 500, durationMs: 1500 })
  ]);
  const data = await store.load();
  assert.deepEqual(data.sessions.map((s) => s.id).sort(), ['a', 'b'], '并发 append 两条都保留');
});

test('专注 store: 超过 2000 条只保留最近 2000 条', async () => {
  const file = path.join(tmpDir(), 'focus-cap.json');
  const now = Date.now();
  const sessions = [];
  for (let i = 0; i < 2000; i++) {
    sessions.push({ id: 'old-' + i, taskId: null, taskTitle: '', startedAt: now - i * 1000, endedAt: now - i * 1000, durationMs: 1000 });
  }
  writeRaw(file, JSON.stringify({ version: 1, sessions: sessions }));
  const kept = await S.createFocusStore(file).append({ id: 'fresh', taskId: null, taskTitle: '', startedAt: now, endedAt: now + 1, durationMs: 1 });
  assert.equal(kept, 2000);
  const data = await S.createFocusStore(file).load();
  assert.equal(data.sessions.length, 2000);
  assert.equal(data.sessions[data.sessions.length - 1].id, 'fresh');
  assert.equal(data.sessions.some((s) => s.id === 'old-0'), false, '最旧一条被截断');
});

test('专注 store: append 拒绝缺 id 或 endedAt≤0，且队列不中断', async () => {
  const file = path.join(tmpDir(), 'focus-invalid.json');
  const store = S.createFocusStore(file);
  await assert.rejects(store.append({ id: '', endedAt: Date.now() }), /缺少 id\/endedAt/);
  await assert.rejects(store.append({ id: 'x', endedAt: 0 }), /缺少 id\/endedAt/);
  await assert.rejects(store.append({ id: 'y' }), /缺少 id\/endedAt/);
  assert.deepEqual(await store.load(), { version: 1, sessions: [] }, '无效入参不落盘');
  await store.append({ id: 'ok', endedAt: Date.now() });
  assert.deepEqual((await store.load()).sessions.map((s) => s.id), ['ok'], '失败后队列仍可用');
});

test('DEFAULT_SETTINGS 包含专注配置（旧设置文件自动补齐）', async () => {
  assert.deepEqual(S.DEFAULT_SETTINGS.focus, {
    workMin: 25, shortBreakMin: 5, longBreakMin: 15, longBreakEvery: 4, sound: true
  });
  const file = path.join(tmpDir(), 'settings.json');
  writeRaw(file, JSON.stringify({ hotkey: 'Alt+Space' }));
  const loaded = await S.createSettingsStore(file).load();
  assert.deepEqual(loaded.focus, S.DEFAULT_SETTINGS.focus);
  assert.equal(loaded.hotkey, 'Alt+Space');
});

test('设置 store: 存储部分字段 focus 仍逐字段补齐', async () => {
  const file = path.join(tmpDir(), 'settings-focus-partial.json');
  writeRaw(file, JSON.stringify({ focus: { workMin: 50 } }));
  const loaded = await S.createSettingsStore(file).load();
  assert.equal(loaded.focus.workMin, 50);
  assert.equal(loaded.focus.shortBreakMin, S.DEFAULT_SETTINGS.focus.shortBreakMin);
  assert.equal(loaded.focus.longBreakMin, S.DEFAULT_SETTINGS.focus.longBreakMin);
  assert.equal(loaded.focus.longBreakEvery, S.DEFAULT_SETTINGS.focus.longBreakEvery);
  assert.equal(loaded.focus.sound, S.DEFAULT_SETTINGS.focus.sound);
});

test('DEFAULT_SETTINGS 包含天气配置且默认关闭', async () => {
  assert.deepEqual(S.DEFAULT_SETTINGS.weather, { enabled: false, city: '', lat: null, lon: null });
  const file = path.join(tmpDir(), 'settings.json');
  writeRaw(file, JSON.stringify({ weather: { enabled: true } }));
  const loaded = await S.createSettingsStore(file).load();
  assert.equal(loaded.weather.enabled, true);
  assert.equal(loaded.weather.city, '');
});

test('DEFAULT_SETTINGS 包含节假日配置（旧文件补齐、部分字段深合并）', async () => {
  assert.deepEqual(S.DEFAULT_SETTINGS.holidays, { enabled: true, overrides: [] });
  const file = path.join(tmpDir(), 'settings.json');
  writeRaw(file, JSON.stringify({ holidays: { overrides: [{ date: '2025-01-01', type: 'makeup' }] } }));
  const loaded = await S.createSettingsStore(file).load();
  assert.equal(loaded.holidays.enabled, true);
  assert.deepEqual(loaded.holidays.overrides, [{ date: '2025-01-01', type: 'makeup' }]);
});

test('闹钟 store: 保存往返并裁剪历史与待触发上限', async () => {
  const file = path.join(tmpDir(), 'alarms.json');
  const store = S.createAlarmStore(file);
  const now = Date.now();
  const pending = [];
  for (let i = 0; i < 55; i++) pending.push({ id: 'p' + i, message: 'm', at: now + i * 1000, advanceMin: 0, status: 'pending', snoozedUntil: 0, firedAt: 0, createdAt: i });
  const done = [];
  for (let i = 0; i < 25; i++) done.push({ id: 'd' + i, message: 'm', at: now, advanceMin: 0, status: 'done', snoozedUntil: 0, firedAt: now - i * 1000, createdAt: i });
  await store.save(pending.concat(done));
  const data = await store.load();
  assert.equal(data.alarms.filter((a) => a.status === 'pending').length, 50);
  assert.equal(data.alarms.filter((a) => a.status !== 'pending').length, 20);
  assert.equal(data.alarms.find((a) => a.id === 'd24'), undefined, '最旧历史被裁剪');
});

test('闹钟 store: done 与 missed 分开裁剪，missed 不被 done 的历史上限挤掉', async () => {
  const file = path.join(tmpDir(), 'alarms.json');
  const store = S.createAlarmStore(file);
  const now = Date.now();
  const done = [];
  for (let i = 0; i < 20; i++) done.push({ id: 'd' + i, message: 'm', at: now - i * 1000, advanceMin: 0, status: 'done', snoozedUntil: 0, firedAt: now - i * 1000, createdAt: i });
  const missed = [{ id: 'm1', message: '错过的', at: now + 5000, advanceMin: 0, status: 'missed', snoozedUntil: 0, firedAt: 0, createdAt: 100 }];
  await store.save(done.concat(missed));
  const data = await store.load();
  assert.equal(data.alarms.filter((a) => a.status === 'done').length, 20);
  assert.ok(data.alarms.find((a) => a.id === 'm1'), 'missed 不被 done 的历史上限挤掉（firedAt=0 不再最先被丢）');
});

test('闹钟 store: missed 单独上限 20，超出时裁剪最旧', async () => {
  const file = path.join(tmpDir(), 'alarms.json');
  const store = S.createAlarmStore(file);
  const now = Date.now();
  const missed = [];
  for (let i = 0; i < 25; i++) missed.push({ id: 'm' + i, message: 'm', at: now + i * 1000, advanceMin: 0, status: 'missed', snoozedUntil: 0, firedAt: 0, createdAt: i });
  await store.save(missed);
  const data = await store.load();
  assert.equal(data.alarms.length, 20);
  assert.equal(data.alarms.find((a) => a.id === 'm0'), undefined, '最旧 missed 被裁剪');
  assert.ok(data.alarms.find((a) => a.id === 'm24'), '最新 missed 保留');
});

test('闹钟 store: 损坏文件降级为空', async () => {
  const file = path.join(tmpDir(), 'alarms.json');
  writeRaw(file, '{ 不是 JSON');
  assert.deepEqual(await S.createAlarmStore(file).load(), { version: 1, alarms: [] });
});
