// store —— 三个 JSON 文件的读写层（仅 CommonJS，主进程使用）
'use strict';

const fs = require('node:fs');
const fsp = fs.promises;
const path = require('node:path');
const TaskModel = require('./taskModel.js');
const DEFAULT_CATEGORIES = require('./defaultCategories.js');
const ConflictStore = require('./conflictStore.mjs');

const DEFAULT_SETTINGS = {
  categories: DEFAULT_CATEGORIES.slice(),
  lastCategory: DEFAULT_CATEGORIES[0],
  syncCode: '',
  serverUrl: '',
  syncPaused: false,
  backup: { enabled: true },
  capture: { clipboardPrefill: false },
  launchAtLogin: true,
  alwaysOnTop: true,
  closeToTray: true,
  morningReminder: true,
  hotkey: 'Ctrl+Shift+Space',
  lastReminded: {},
  weeklyPlans: {},
  widget: {
    opacity: 0.9,
    blur: 14,
    expanded: false,
    rect: null,
    scale: 1
  },
  focus: { workMin: 25, shortBreakMin: 5, longBreakMin: 15, longBreakEvery: 4, sound: true },
  weather: { enabled: false, city: '', lat: null, lon: null },
  holidays: { enabled: true, overrides: [] }
};

const NESTED_SETTINGS = ['lastReminded', 'weeklyPlans', 'widget', 'backup', 'capture', 'focus', 'weather', 'holidays'];
const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

const USAGE_EVENTS = ['open', 'capture', 'completion', 'daily-close', 'nudge-sent', 'nudge-snooze'];
const USAGE_VERSION = 1;

function usageDateKey(date) {
  const d = date instanceof Date ? date : new Date(date);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

function emptyUsage() {
  return { version: USAGE_VERSION, days: {} };
}

function normalizeUsage(raw) {
  if (!raw || typeof raw !== 'object' || raw.version !== USAGE_VERSION || !raw.days || typeof raw.days !== 'object') {
    return emptyUsage();
  }
  const days = {};
  Object.keys(raw.days).forEach(function (key) {
    if (!DATE_KEY_RE.test(key)) return;
    const row = raw.days[key];
    if (!row || typeof row !== 'object') return;
    days[key] = {
      firstOpenAt: typeof row.firstOpenAt === 'string' ? row.firstOpenAt : '',
      lastActiveAt: typeof row.lastActiveAt === 'string' ? row.lastActiveAt : '',
      captures: Number(row.captures) || 0,
      completions: Number(row.completions) || 0,
      dailyCloseAt: typeof row.dailyCloseAt === 'string' ? row.dailyCloseAt : '',
      nudgesSent: Number(row.nudgesSent) || 0,
      nudgesSnoozed: Number(row.nudgesSnoozed) || 0
    };
  });
  return { version: USAGE_VERSION, days: days };
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function isPlainObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function str(value) {
  return typeof value === 'string' ? value : '';
}

// 同步字段统一用毫秒时间戳；兼容历史 ISO 字符串
function toMs(value) {
  if (typeof value === 'number') return value;
  if (typeof value === 'string' && value) {
    const n = Date.parse(value);
    if (!Number.isNaN(n)) return n;
  }
  return 0;
}

/** 读取并解析 JSON；缺失 / 损坏 / 空文件一律返回 undefined，不抛错 */
async function readJson(filePath) {
  try {
    const text = await fsp.readFile(filePath, 'utf8');
    return JSON.parse(text);
  } catch (err) {
    return undefined;
  }
}

async function readJsonWithStatus(filePath) {
  try {
    const text = await fsp.readFile(filePath, 'utf8');
    return { data: JSON.parse(text), missing: false, corrupt: false, error: '' };
  } catch (err) {
    if (err.code === 'ENOENT') {
      return { data: undefined, missing: true, corrupt: false, error: '' };
    }
    return { data: undefined, missing: false, corrupt: true, error: err.message };
  }
}

function withHook(options) {
  const fn = options && typeof options.beforeWrite === 'function' ? options.beforeWrite : null;
  return fn ? () => fn() : async () => {};
}

/** 递归建目录后原子写入：先写临时文件，再 rename 覆盖，避免写一半崩溃/断电导致文件损坏。
 *  同一路径的写入串行化：并发 save 若共享同一临时文件，会互相 rename 覆盖（ENOENT/EPERM）。
 *  临时文件名带 pid 与序号，进程内/同机多实例都不再共用。 */
const writeQueues = new Map();
let tmpSeq = 0;

function enqueueWrite(filePath, job) {
  const prev = writeQueues.get(filePath) || Promise.resolve();
  const next = prev.then(job, job);
  writeQueues.set(filePath, next);
  const cleanup = function () {
    if (writeQueues.get(filePath) === next) writeQueues.delete(filePath);
  };
  next.then(cleanup, cleanup);
  return next;
}

const RENAME_RETRIES = 5;
const RENAME_BACKOFF_MS = 20;

function isTransientRenameError(err) {
  return !!err && (err.code === 'EPERM' || err.code === 'EBUSY' || err.code === 'EACCES');
}

function sleep(ms) {
  return new Promise(function (resolve) { setTimeout(resolve, ms); });
}

// Windows 上杀毒/索引器会短暂持锁目标文件，rename 可能瞬时 EPERM/EBUSY。
// 有界退避重试，不掩盖其它错误（只对瞬时锁错误重试，最终仍失败会如实抛出）。
async function renameWithRetry(from, to) {
  let lastErr = null;
  for (let i = 0; i < RENAME_RETRIES; i++) {
    try {
      return await fsp.rename(from, to);
    } catch (err) {
      if (!isTransientRenameError(err)) throw err;
      lastErr = err;
      await sleep(RENAME_BACKOFF_MS * (i + 1));
    }
  }
  throw lastErr;
}

async function writeJson(filePath, data) {
  return enqueueWrite(filePath, async function () {
    const dir = path.dirname(filePath);
    await fsp.mkdir(dir, { recursive: true });
    const tmpPath = filePath + '.' + process.pid + '.' + (++tmpSeq) + '.tmp';
    await fsp.writeFile(tmpPath, JSON.stringify(data, null, 2), 'utf8');
    try {
      await renameWithRetry(tmpPath, filePath);
    } catch (err) {
      await fsp.unlink(tmpPath).catch(function () {});
      throw err;
    }
  });
}

function createTaskStore(filePath, options) {
  const beforeWrite = withHook(options);
  return {
    async loadWithStatus() {
      const r = await readJsonWithStatus(filePath);
      const raw = r.data;
      const data = Array.isArray(raw) ? raw.map(function (item) {
        return TaskModel.normalizeTask(item);
      }).filter(Boolean) : [];
      return { data: data, missing: r.missing, corrupt: r.corrupt, error: r.error };
    },
    async load() {
      return (await this.loadWithStatus()).data;
    },
    async save(tasks) {
      await beforeWrite();
      const list = Array.isArray(tasks) ? tasks.map(function (item) {
        const t = TaskModel.normalizeTask(item);
        if (!t) return null;
        // 同步边界兜底：缺有效 updatedAt 的任务在保存时补时间戳，
        // 否则 updatedAt=0 的任务在 SyncEngine 的 dirtyDiff 中永远不会被推送
        if (!(t.updatedAt > 0)) t.updatedAt = Date.now();
        if (t.deletedAt === null || t.deletedAt === undefined) t.deletedAt = null;
        return t;
      }).filter(Boolean) : [];
      await writeJson(filePath, list);
    }
  };
}

function createLogStore(filePath, options) {
  const beforeWrite = withHook(options);
  return {
    async loadWithStatus() {
      const r = await readJsonWithStatus(filePath);
      const raw = r.data;
      const out = {};
      if (isPlainObject(raw)) Object.keys(raw).forEach(function (key) {
        if (!DATE_KEY_RE.test(key)) return;
        const entry = raw[key];
        if (!isPlainObject(entry)) return;
        out[key] = {
          date: key,
          progress: str(entry.progress),
          issues: str(entry.issues),
          plan: str(entry.plan),
          updatedAt: toMs(entry.updatedAt),
          deletedAt: entry.deletedAt ? toMs(entry.deletedAt) : null
        };
      });
      return { data: out, missing: r.missing, corrupt: r.corrupt, error: r.error };
    },
    async load() {
      return (await this.loadWithStatus()).data;
    },
    async save(logs) {
      await beforeWrite();
      const out = isPlainObject(logs) ? logs : {};
      await writeJson(filePath, out);
    }
  };
}

function mergeSettings(stored) {
  const defaults = clone(DEFAULT_SETTINGS);
  if (!isPlainObject(stored)) return defaults;

  const merged = Object.assign({}, defaults, stored);
  NESTED_SETTINGS.forEach(function (key) {
    merged[key] = Object.assign({}, defaults[key], isPlainObject(stored[key]) ? stored[key] : {});
  });
  const categories = Array.isArray(merged.categories) ? merged.categories.filter(function (c) {
    return typeof c === 'string' && c.length > 0;
  }) : [];
  merged.categories = categories.length ? categories : defaults.categories;
  merged.morningReminder = typeof stored.morningReminder === 'boolean'
    ? stored.morningReminder : defaults.morningReminder;
  return merged;
}

function createSettingsStore(filePath, options) {
  const beforeWrite = withHook(options);
  return {
    async loadWithStatus() {
      const r = await readJsonWithStatus(filePath);
      return {
        data: mergeSettings(r.data),
        missing: r.missing,
        corrupt: r.corrupt,
        error: r.error
      };
    },
    async load() {
      return (await this.loadWithStatus()).data;
    },
    async save(settings) {
      await beforeWrite();
      await writeJson(filePath, mergeSettings(settings));
    }
  };
}

/**
 * 同步游标存储：记录每类内容的 lastPull 与 pushCursor（毫秒时间戳）。
 * 用于 SyncEngine 的增量拉/推，不入云、纯本机。
 */
function defaultSyncMeta() {
  return {
    tasks: { lastPull: 0, pushCursor: 0 },
    daily_logs: { lastPull: 0, pushCursor: 0 },
    prefs: { lastPull: 0, pushCursor: 0 }
  };
}

function createSyncMetaStore(filePath, options) {
  const beforeWrite = withHook(options);
  const TYPES = ['tasks', 'daily_logs', 'prefs'];
  return {
    async loadWithStatus() {
      const r = await readJsonWithStatus(filePath);
      const raw = r.data;
      const out = defaultSyncMeta();
      if (isPlainObject(raw)) {
        TYPES.forEach(function (t) {
          if (isPlainObject(raw[t])) {
            out[t].lastPull = Number(raw[t].lastPull) || 0;
            out[t].pushCursor = Number(raw[t].pushCursor) || 0;
          }
        });
      }
      return { data: out, missing: r.missing, corrupt: r.corrupt, error: r.error };
    },
    async load() {
      return (await this.loadWithStatus()).data;
    },
    async save(meta) {
      await beforeWrite();
      await writeJson(filePath, meta);
    }
  };
}

function createUsageStore(filePath) {
  let queue = Promise.resolve();

  async function load() {
    const raw = await readJson(filePath);
    return normalizeUsage(raw);
  }

  async function markNow(type, at) {
    if (USAGE_EVENTS.indexOf(type) < 0) return load();
    const data = await load();
    const when = at instanceof Date ? at : new Date(at || Date.now());
    const dayKey = usageDateKey(when);
    const row = data.days[dayKey] || {
      firstOpenAt: '', lastActiveAt: '', captures: 0, completions: 0,
      dailyCloseAt: '', nudgesSent: 0, nudgesSnoozed: 0
    };
    const iso = when.toISOString();
    if (type === 'open' && !row.firstOpenAt) row.firstOpenAt = iso;
    row.lastActiveAt = iso;
    if (type === 'capture') row.captures += 1;
    if (type === 'completion') row.completions += 1;
    if (type === 'daily-close') row.dailyCloseAt = iso;
    if (type === 'nudge-sent') row.nudgesSent += 1;
    if (type === 'nudge-snooze') row.nudgesSnoozed += 1;
    data.days[dayKey] = row;

    // 最近 400 天（含当天）：裁剪早于锚点前 399 天的日期
    const cutoff = new Date(when.getFullYear(), when.getMonth(), when.getDate() - 399);
    const cutoffKey = usageDateKey(cutoff);
    Object.keys(data.days).forEach(function (key) {
      if (key < cutoffKey) delete data.days[key];
    });
    await writeJson(filePath, data);
    return data;
  }

  return {
    load: load,
    mark(type, at) {
      const run = queue.then(function () {
        return markNow(type, at);
      });
      queue = run.catch(function () {});
      return run;
    }
  };
}

const FOCUS_KEEP_DAYS = 400;
const FOCUS_MAX_SESSIONS = 2000;

function normalizeFocusSessions(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.sessions)) return [];
  return raw.sessions.filter(function (s) {
    return s && typeof s.id === 'string' && Number.isFinite(s.endedAt) && s.endedAt > 0;
  });
}

/** 专注会话：只追加；按最近一条的 endedAt 往前保留 400 天、最多 2000 条。 */
function createFocusStore(filePath, options) {
  const beforeWrite = withHook(options);
  let queue = Promise.resolve();

  async function load() {
    const r = await readJsonWithStatus(filePath);
    return { version: 1, sessions: normalizeFocusSessions(r.data) };
  }

  async function appendNow(session) {
    const entry = Object.assign({}, session);
    if (!entry.id || !(entry.endedAt > 0)) throw new Error('focus session 缺少 id/endedAt');
    const data = await load();
    data.sessions.push(entry);
    const horizon = data.sessions.reduce(function (m, s) { return Math.max(m, s.endedAt); }, 0);
    const cutoff = horizon - FOCUS_KEEP_DAYS * 24 * 3600 * 1000;
    data.sessions = data.sessions
      .filter(function (s) { return s.endedAt >= cutoff; })
      .slice(-FOCUS_MAX_SESSIONS);
    await beforeWrite();
    await writeJson(filePath, data);
    return data.sessions.length;
  }

  return {
    load: load,
    append(session) {
      // 整个 load→push→裁剪→write 入队串行：writeJson 只串行物理写入，防不住旧快照覆盖
      const run = queue.then(function () {
        return appendNow(session);
      });
      queue = run.catch(function () {});
      return run;
    }
  };
}

const ALARM_MAX_PENDING = 50;
const ALARM_MAX_HISTORY = 20;
const ALARM_MAX_MISSED = 20;

function normalizeAlarms(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.alarms)) return [];
  const valid = raw.alarms.filter(function (a) {
    return a && typeof a.id === 'string' && Number.isFinite(a.at) && a.at > 0;
  });
  const pending = valid.filter(function (a) { return a.status === 'pending'; })
    .sort(function (a, b) { return a.at - b.at; })
    .slice(-ALARM_MAX_PENDING);
  // missed 单独计量：firedAt 恒为 0，若与 done 共用历史上限会永远最先被丢。
  const missed = valid.filter(function (a) { return a.status === 'missed'; })
    .sort(function (a, b) { return a.at - b.at; })
    .slice(-ALARM_MAX_MISSED);
  const history = valid.filter(function (a) { return a.status !== 'pending' && a.status !== 'missed'; })
    .sort(function (a, b) { return (a.firedAt || 0) - (b.firedAt || 0); })
    .slice(-ALARM_MAX_HISTORY);
  return pending.concat(history, missed);
}

/** 闹钟存储：待触发 ≤50、历史 20 条、错过 20 条；损坏降级为空。 */
function createAlarmStore(filePath, options) {
  const beforeWrite = withHook(options);
  return {
    async load() {
      const r = await readJsonWithStatus(filePath);
      return { version: 1, alarms: normalizeAlarms(r.data) };
    },
    async save(alarms) {
      const data = { version: 1, alarms: normalizeAlarms({ alarms: alarms }) };
      await beforeWrite();
      await writeJson(filePath, data);
      return data.alarms.length;
    }
  };
}

// 冲突快照独立落盘：不参与同步，也不挂 beforeWrite（不进自动备份）。
function createConflictStore(filePath, options) {
  const beforeWrite = withHook(options);
  return {
    async load() {
      const r = await readJsonWithStatus(filePath);
      return ConflictStore.normalizeConflictFile(r.data, Date.now());
    },
    async save(data) {
      await beforeWrite();
      await writeJson(filePath, ConflictStore.normalizeConflictFile(data, Date.now()));
    }
  };
}

module.exports = {
  DEFAULT_SETTINGS: DEFAULT_SETTINGS,
  defaultSyncMeta: defaultSyncMeta,
  createTaskStore: createTaskStore,
  createLogStore: createLogStore,
  createSettingsStore: createSettingsStore,
  createSyncMetaStore: createSyncMetaStore,
  createConflictStore: createConflictStore,
  createUsageStore: createUsageStore,
  createFocusStore: createFocusStore,
  createAlarmStore: createAlarmStore
};
