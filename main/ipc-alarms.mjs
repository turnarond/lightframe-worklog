// ipc-alarms.mjs —— 闹钟 IPC 注册。
export function registerAlarmsIpc({ ipcMain, runtime }) {
  ipcMain.handle('alarms:list', () => runtime.state());
  ipcMain.handle('alarms:add', (_e, input) => runtime.add(input));
  ipcMain.handle('alarms:remove', (_e, id) => runtime.remove(id));
  ipcMain.handle('alarms:snooze', (_e, payload) => runtime.snooze(payload.id, payload.minutes));
  ipcMain.handle('alarms:resend', (_e, id) => runtime.resend(id));
  ipcMain.handle('alarms:dismiss', (_e, id) => runtime.dismiss(id));
  ipcMain.handle('alarms:openWindow', () => runtime.openWindow());
}
