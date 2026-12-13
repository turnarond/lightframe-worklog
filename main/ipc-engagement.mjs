// 使用度事件 IPC（回访闭环）：只接受白名单类型，实际写入由主进程注入。
const ALLOWED = ['open', 'capture', 'completion', 'daily-close'];
const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

export function registerEngagementIpc({ ipcMain, markUsage, getUsageSummary, getSettings, persistSettings }) {
  ipcMain.handle('usage:mark', async function (_event, type) {
    if (ALLOWED.indexOf(type) < 0) return false;
    return !!(await markUsage(type));
  });
  ipcMain.handle('usage:summary', function () {
    return getUsageSummary();
  });
  // 只改回访去重字段：不接受渲染层的整份 settings 快照，避免旧值覆盖主进程状态
  ipcMain.handle('engagement:dismiss-inline', async function (_event, date) {
    if (typeof date !== 'string' || !DATE_KEY_RE.test(date)) return false;
    const settings = getSettings();
    if (!settings || typeof settings !== 'object') return false;
    const last = settings.lastReminded && typeof settings.lastReminded === 'object'
      ? settings.lastReminded : {};
    settings.lastReminded = Object.assign({}, last, { inlineDismissedDate: date });
    await persistSettings();
    return true;
  });
}
