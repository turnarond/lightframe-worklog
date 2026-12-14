// 回访与使用度量的共享纯函数；主进程和渲染层共用，不依赖 DOM / Electron。
export function dateKey(date) {
  const d = date instanceof Date ? date : new Date(date);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isBlank(value) {
  return !String(value || '').trim();
}

export function computeTodayStatus(tasks, log, today) {
  let dueToday = 0;
  let overdue = 0;
  let completedToday = 0;
  (Array.isArray(tasks) ? tasks : []).forEach(function (task) {
    if (!task || task.deletedAt) return;
    if (task.completedOn === today) completedToday += 1;
    if (task.done || typeof task.dueDate !== 'string') return;
    if (task.dueDate === today) dueToday += 1;
    else if (task.dueDate < today) overdue += 1;
  });
  const entry = log || {};
  return {
    dueToday: dueToday,
    overdue: overdue,
    dailyBlank: isBlank(entry.progress) && isBlank(entry.issues) && isBlank(entry.plan),
    completedToday: completedToday
  };
}

export function formatTrayTooltip(status, syncState) {
  let text = status.dueToday ? '今日 ' + status.dueToday + ' 项' : '今日无待办';
  if (status.overdue) text += ' · 逾期 ' + status.overdue + ' 项';
  text += status.dailyBlank ? ' · 日报未写' : ' · 日报已写';
  if (syncState && syncState.state === 'error') text += ' · 同步失败';
  else if (syncState && syncState.pending > 0) text += ' · 待推送 ' + syncState.pending;
  return '光影工作志 · ' + text;
}

export function buildTrayLabels(status) {
  return {
    task: status.dueToday ? '今日任务（' + status.dueToday + '）' : '今日任务',
    daily: status.dailyBlank ? '今天日报（未写）' : '今天日报（已写）'
  };
}

export function shouldSendDailyNudge(input) {
  const now = input.now;
  const status = input.status || {};
  const last = input.lastReminded || {};
  const minutes = now.getHours() * 60 + now.getMinutes();
  if (minutes < 17 * 60 + 30 || minutes >= 22 * 60) return { send: false, kind: '' };
  if (!status.dueToday && !status.overdue && !status.dailyBlank) return { send: false, kind: '' };
  const today = dateKey(now);
  const count = Number(last.nudgeCount) || 0;
  if (last.nudgeDate !== today) return { send: true, kind: 'primary' };
  if (count === 1 && last.snoozeUntil && Date.parse(last.snoozeUntil) <= now.getTime()) {
    return { send: true, kind: 'snooze' };
  }
  return { send: false, kind: '' };
}

export function hasTodayWork(tasks, today) {
  const day = typeof today === 'string' && ISO_DATE_RE.test(today) ? today : dateKey(today);
  return (Array.isArray(tasks) ? tasks : []).some(function (task) {
    if (!task || task.deletedAt) return false;
    if (task.completedOn === day) return true;
    if (!task.done && typeof task.dueDate === 'string' && ISO_DATE_RE.test(task.dueDate) && task.dueDate <= day) return true;
    if (task.createdAt) {
      const created = new Date(task.createdAt);
      if (!Number.isNaN(created.getTime()) && dateKey(created) === day) return true;
    }
    return false;
  });
}

export function shouldSendMorningReminder(input) {
  const now = input.now;
  const last = input.lastReminded || {};
  if (input.enabled !== true) return { handled: false, send: false };
  const minutes = now.getHours() * 60 + now.getMinutes();
  if (minutes < 9 * 60 || minutes >= 12 * 60) return { handled: false, send: false };
  const today = dateKey(now);
  if (last.morningDate === today) return { handled: false, send: false };
  if (input.hasTodayWork) return { handled: true, send: false };
  return { handled: true, send: true };
}

export function shouldShowDailyPrompt(input) {
  if (input.expanded) return false;
  const now = input.now;
  if (now.getHours() * 60 + now.getMinutes() < 17 * 60) return false;
  if (!isBlank(input.progress)) return false;
  return input.dismissedDate !== input.today;
}

export function summarizeUsage(days, today, windowDays) {
  const map = days && typeof days === 'object' ? days : {};
  const out = { activeDays: 0, captures: 0, completions: 0, dailyCloses: 0 };
  const base = new Date(today + 'T12:00:00');
  for (let i = 0; i < windowDays; i++) {
    const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() - i);
    const key = dateKey(d);
    const row = map[key];
    if (!row || typeof row !== 'object') continue;
    const active = !!(row.firstOpenAt || row.captures || row.completions || row.dailyCloseAt);
    if (active) out.activeDays += 1;
    out.captures += Number(row.captures) || 0;
    out.completions += Number(row.completions) || 0;
    if (row.dailyCloseAt) out.dailyCloses += 1;
  }
  return out;
}
