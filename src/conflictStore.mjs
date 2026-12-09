// conflictStore.mjs —— 同步冲突快照的纯函数层（可单测，不碰文件系统）。
// 冲突记录保存在本地 userData/conflicts.json，不参与同步，也不参与自动备份。

export const MAX_CONFLICTS = 50;
export const CONFLICT_TYPES = ['tasks', 'daily_logs', 'prefs'];

function isObj(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function toMs(v) {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v) {
    const n = Date.parse(v);
    if (!Number.isNaN(n)) return n;
  }
  return 0;
}

export function conflictTypeLabel(type) {
  if (type === 'tasks') return '任务';
  if (type === 'daily_logs') return '日报';
  if (type === 'prefs') return '偏好';
  return '条目';
}

function defaultTitle(type, row) {
  if (type === 'tasks') return String((row && row.title) || '任务');
  if (type === 'daily_logs') return String((row && row.date) || '日报');
  if (type === 'prefs') return String((row && row.key) || '偏好');
  return '条目';
}

// 单行摘要：用于冲突列表的「本地 / 远端」两列。
export function rowSummary(type, row) {
  if (!row) return '远端已删除';
  if (row.deletedAt) return '已删除';
  if (type === 'tasks') return String(row.title || '任务');
  if (type === 'daily_logs') return String(row.date || '日报');
  if (type === 'prefs') {
    return String(row.key || '偏好') + (row.value === undefined ? '' : ' = ' + String(row.value));
  }
  return '条目';
}

export function normalizeConflict(raw, nowMs) {
  if (!isObj(raw)) return null;
  const type = String(raw.type || '');
  if (CONFLICT_TYPES.indexOf(type) < 0) return null;
  const key = raw.key == null ? '' : String(raw.key);
  if (!key || !isObj(raw.local)) return null;
  const local = raw.local;
  // 快照主键必须与冲突 key 一致，否则恢复会写错行
  const localKey = type === 'tasks' ? local.id : type === 'daily_logs' ? local.date : local.key;
  if (localKey == null || String(localKey) !== key) return null;
  const remote = isObj(raw.remote) ? raw.remote : null;
  return {
    id: type + ':' + key + ':' + toMs(local.updatedAt),
    type: type,
    key: key,
    title: String(raw.title || defaultTitle(type, local)),
    at: toMs(raw.at) || Number(nowMs) || Date.now(),
    local: local,
    remote: remote
  };
}

// 追加一条冲突：同 id 去重（保留最新），新的在前，超过上限丢弃最旧。
export function appendConflict(items, entry, max) {
  const limit = Number(max) > 0 ? Number(max) : MAX_CONFLICTS;
  const list = Array.isArray(items) ? items.slice() : [];
  if (!entry || !entry.id) return list;
  const rest = list.filter(function (x) { return x && x.id !== entry.id; });
  rest.unshift(entry);
  return rest.slice(0, limit);
}

export function removeConflict(items, id) {
  return (Array.isArray(items) ? items : []).filter(function (x) { return x && x.id !== id; });
}

// 恢复本地版本：原样保留快照（含 deletedAt 删除态），只把 updatedAt 抬到当前时间，
// 让该行在 LWW 中胜出。不修改入参。
export function buildRestoredRow(local, nowMs) {
  return Object.assign({}, local, { updatedAt: Number(nowMs) || Date.now() });
}

// 读取 conflicts.json 时做一次防御性规范化：损坏/非法项直接丢弃，不阻塞同步。
export function normalizeConflictFile(raw, nowMs) {
  const src = isObj(raw) && Array.isArray(raw.items) ? raw.items : [];
  const items = [];
  for (const item of src) {
    const e = normalizeConflict(item, nowMs);
    if (e && !items.some(function (x) { return x.id === e.id; })) items.push(e);
    if (items.length >= MAX_CONFLICTS) break;
  }
  return { version: 1, items: items };
}
