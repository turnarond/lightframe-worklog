// ipc-focus.mjs —— 专注计时 IPC 注册。
export function registerFocusIpc({ ipcMain, focus, openFocusWindow, listTasks }) {
  ipcMain.handle('focus:start', (_e, opts) => focus.start(opts));
  ipcMain.handle('focus:pause', () => focus.pause());
  ipcMain.handle('focus:resume', () => focus.resume());
  ipcMain.handle('focus:skip', () => focus.skip());
  ipcMain.handle('focus:stop', () => focus.stop());
  ipcMain.handle('focus:getState', () => focus.snapshot());
  ipcMain.handle('focus:openWindow', () => { openFocusWindow(); return true; });
  ipcMain.handle('focus:summary', () => focus.summary());
  ipcMain.handle('focus:listSessions', () => focus.listSessions());
  ipcMain.handle('focus:listTasks', () => listTasks());
}
