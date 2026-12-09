// 同步冲突中心：快照落盘、恢复本地版本、忽略/清空。
// 纯逻辑通过依赖注入隔离文件与 Electron，可在 src/conflicts.test.js 单测。
import {
  normalizeConflict,
  appendConflict,
  removeConflict,
  buildRestoredRow
} from '../src/conflictStore.mjs';

export function createConflictService({
  conflictStore, tasksStore, logsStore,
  getTasks, setTasks, getLogs, setLogs,
  getSettings, persistSettingsStrict,
  markDirty, refresh, now, assertWritable
}) {
  const clock = now || function () { return Date.now(); };
  const mark = markDirty || function () {};
  const notify = refresh || function () {};
  const assertWritableFn = assertWritable || function () {};

  // conflicts.json 的 load → append → save 是无锁读改写：
  // 同一次 pull 的多条冲突会并发 capture，必须串行化，否则后写覆盖先写。
  let queue = Promise.resolve();
  function locked(fn) {
    const run = queue.then(fn, fn);
    queue = run.then(function () {}, function () {});
    return run;
  }

  async function loadItems() {
    return (await conflictStore.load()).items;
  }

  async function saveItems(items) {
    await conflictStore.save({ version: 1, items: items });
  }

  function list() {
    return locked(loadItems);
  }

  // 同步引擎发现冲突时调用：保存被覆盖的本地版本与远端版本。
  function capture(info) {
    return locked(async function () {
      const entry = normalizeConflict(info, clock());
      if (!entry) return null;
      const items = await loadItems();
      await saveItems(appendConflict(items, entry));
      return entry;
    });
  }

  function restore(id) {
    return locked(async function () {
      const items = await loadItems();
      const entry = items.find(function (x) { return x.id === id; });
      if (!entry) return { ok: false, error: '冲突记录不存在' };

      const kind = entry.type === 'tasks' ? 'tasks' : entry.type === 'daily_logs' ? 'logs' : 'settings';
      try {
        assertWritableFn(kind);
      } catch (err) {
        return { ok: false, error: (err && err.message) || String(err) };
      }

      const row = buildRestoredRow(entry.local, clock());
      try {
        if (entry.type === 'tasks') {
          // 从盘面读取，不能用缓存：冲突发生在 pull 之后，缓存可能早于刚合并的远端数据
          const rows = (await tasksStore.load() || []).slice();
          const idx = rows.findIndex(function (r) { return String(r.id) === String(row.id); });
          if (idx >= 0) rows[idx] = row;
          else rows.push(row);
          await tasksStore.save(rows);
          setTasks(rows);
        } else if (entry.type === 'daily_logs') {
          const logs = Object.assign({}, await logsStore.load() || {});
          logs[row.date] = row;
          await logsStore.save(logs);
          setLogs(logs);
        } else if (entry.type === 'prefs') {
          const settings = getSettings();
          const previous = settings[row.key];
          settings[row.key] = row.value;
          try {
            await persistSettingsStrict();
          } catch (err) {
            settings[row.key] = previous;
            throw err;
          }
        } else {
          return { ok: false, error: '未知冲突类型' };
        }
      } catch (err) {
        return { ok: false, error: '恢复失败：' + ((err && err.message) || err) };
      }

      // 数据已恢复成功；冲突记录清理失败不能反过来报「恢复失败」
      let warning = '';
      try {
        await saveItems(removeConflict(items, id));
      } catch (err) {
        warning = '冲突记录清理失败：' + ((err && err.message) || err);
      }
      mark(entry.type);
      notify();
      return warning ? { ok: true, warning: warning } : { ok: true };
    });
  }

  function remove(id) {
    return locked(async function () {
      await saveItems(removeConflict(await loadItems(), id));
      return { ok: true };
    });
  }

  function clear() {
    return locked(async function () {
      await saveItems([]);
      return { ok: true };
    });
  }

  return { list: list, capture: capture, restore: restore, remove: remove, clear: clear };
}
