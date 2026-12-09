// 冲突中心 IPC：列表 / 恢复本地版本 / 忽略单条 / 清空。
export function registerConflictIpc({ ipcMain, conflictService }) {
  ipcMain.handle('conflicts:list', function () {
    return conflictService.list();
  });
  ipcMain.handle('conflicts:restore', function (_event, id) {
    return conflictService.restore(String(id || ''));
  });
  ipcMain.handle('conflicts:remove', function (_event, id) {
    return conflictService.remove(String(id || ''));
  });
  ipcMain.handle('conflicts:clear', function () {
    return conflictService.clear();
  });
}
