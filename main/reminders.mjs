// 主进程提醒逻辑（Phase 2 切片）：纯判定 + 依赖注入的工厂，无 Electron 直接依赖。
export function shouldRemind({ hour, dateStr, lastReminded, tasks, log }) {
  if (hour < 17 || hour >= 22) return { remind: false, parts: [] };

  const hourKey = dateStr + '-' + String(hour);
  if (lastReminded && lastReminded.todoHour === hourKey) return { remind: false, parts: [] };

  const progress = log || {};
  const logBlank = !String(progress.progress || '').trim() &&
    !String(progress.issues || '').trim() &&
    !String(progress.plan || '').trim();

  let dueToday = 0;
  let highDue = 0;
  let overdue = 0;
  (tasks || []).forEach(function (task) {
    if (!task || task.done || task.deletedAt) return;
    if (typeof task.dueDate !== 'string') return;
    if (task.dueDate === dateStr) {
      dueToday += 1;
      if (task.priority === 'high') highDue += 1;
    } else if (task.dueDate < dateStr) {
      overdue += 1;
    }
  });

  const parts = [];
  if (dueToday + overdue > 0) {
    parts.push('今日到期 ' + dueToday + ' 项（高优 ' + highDue + '），逾期 ' + overdue + ' 项');
  }
  if (logBlank) parts.push('日报还没写');
  return { remind: logBlank || dueToday + overdue > 0, parts };
}

export function createReminders({ isReady, getSettings, getTasks, getLogs, notify, persistSettings, now }) {
  const clock = now || (() => new Date());
  return {
    check() {
      if (!isReady()) return;
      const date = clock();
      const hour = date.getHours();
      const d = date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date.getDate()).padStart(2, '0');
      const settings = getSettings();
      const last = settings.lastReminded || (settings.lastReminded = {});
      const result = shouldRemind({
        hour, dateStr: d, lastReminded: last,
        tasks: getTasks(), log: (getLogs() || {})[d]
      });
      if (!result.remind) return;
      notify('每日待办提醒', result.parts.join('；'));
      last.todoHour = d + '-' + String(hour);
      persistSettings();
    }
  };
}
