// 使用度事件 IPC（回访闭环）：只接受白名单类型，实际写入由主进程注入。
const ALLOWED = ['open', 'capture', 'completion', 'daily-close'];

export function registerEngagementIpc({ ipcMain, markUsage, getUsageSummary }) {
  ipcMain.handle('usage:mark', async function (_event, type) {
    if (ALLOWED.indexOf(type) < 0) return false;
    return !!(await markUsage(type));
  });
  ipcMain.handle('usage:summary', function () {
    return getUsageSummary();
  });
}
