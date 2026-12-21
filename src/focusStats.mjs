// focusStats.mjs —— 专注会话的周报聚合（纯函数，无 IO）。
const DAY_MS = 24 * 3600 * 1000;
const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日'];
const NONE_KEY = 'none';

function parseDay(dateStr) {
  const p = String(dateStr || '').split('-');
  if (p.length !== 3) return null;
  const d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
  return isNaN(d.getTime()) ? null : d;
}

function dayIndex(ts, start) {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return Math.round((d.getTime() - start.getTime()) / DAY_MS);
}

export function buildFocusSection(sessions, weekStart) {
  const start = parseDay(weekStart);
  const byDay = [0, 0, 0, 0, 0, 0, 0];
  const empty = { totalMs: 0, byDay, byTask: [] };
  if (!start) return empty;
  const tasks = new Map();
  let totalMs = 0;
  (Array.isArray(sessions) ? sessions : []).forEach(function (s) {
    if (!s || !(s.endedAt > 0)) return;
    const idx = dayIndex(s.endedAt, start);
    if (idx < 0 || idx > 6) return;
    const ms = Math.max(0, Number(s.durationMs) || 0);
    byDay[idx] += ms;
    totalMs += ms;
    const key = s.taskId || NONE_KEY;
    const row = tasks.get(key) || { key, title: s.taskId ? '' : '未关联任务', durationMs: 0 };
    if (s.taskTitle) row.title = s.taskTitle;
    row.durationMs += ms;
    tasks.set(key, row);
  });
  const byTask = Array.from(tasks.values())
    .sort(function (a, b) { return b.durationMs - a.durationMs; })
    .slice(0, 5)
    .map(function (t) { return { key: t.key, title: t.title || '未命名任务', durationMs: t.durationMs }; });
  return { totalMs, byDay, byTask };
}

export function formatFocusSection(stats) {
  if (!stats || !stats.totalMs) return '';
  const min = Math.round(stats.totalMs / 60000);
  const head = stats.totalMs < 60000 ? '<1 分钟' : min + ' 分钟';
  const days = stats.byDay
    .map(function (ms, i) { return ms ? WEEKDAYS[i] + ' ' + Math.round(ms / 60000) + '′' : ''; })
    .filter(Boolean)
    .join(' · ');
  const top = stats.byTask
    .map(function (t) { return t.title + ' ' + Math.round(t.durationMs / 60000) + '′'; })
    .join(' · ');
  return '专注 ' + head + (days ? '｜' + days : '') + (top ? '｜Top：' + top : '');
}
