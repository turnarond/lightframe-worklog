// 窗口类 IPC handler（Phase 2 切片）：依赖注入工厂，逻辑可单测。
import { clampWidgetHeight, centerInWorkArea } from './window.mjs';

export function registerWindowIpc({
  ipcMain, BrowserWindow, getMainWindow, showMainWindow, sendToMain,
  getSettings, getWorkArea, persistSettings
}) {
  ipcMain.handle('window:hide', function (event) {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win && !win.isDestroyed()) win.hide();
    return true;
  });

  ipcMain.handle('window:show', function () {
    showMainWindow();
    return true;
  });

  // 挂件折叠 / 展开：高度改由渲染端按内容自适应（widget:setHeight），此处仅作兼容空操作
  ipcMain.handle('widget:setExpanded', function () {
    return true;
  });

  // 按内容高度自适应窗口（绕过 resizable:false 限制）
  ipcMain.handle('widget:setHeight', function (_event, h) {
    const mainWindow = getMainWindow();
    if (!mainWindow || mainWindow.isDestroyed()) return false;
    const height = clampWidgetHeight(h);
    const [w] = mainWindow.getSize();
    try {
      mainWindow.setResizable(true);
      mainWindow.setSize(w, height, false);
      mainWindow.setResizable(false);
    } catch (err) { /* 忽略 */ }
    return true;
  });

  // 复位挂件位置：居中并清空保存的坐标（高度由渲染端自适应，这里保留当前高度）
  ipcMain.handle('widget:resetPosition', function () {
    const mainWindow = getMainWindow();
    if (!mainWindow || mainWindow.isDestroyed()) return false;
    const [w, h] = mainWindow.getSize();
    const pos = centerInWorkArea({ width: w, height: h }, getWorkArea());
    try { mainWindow.setBounds({ x: pos.x, y: pos.y, width: w, height: h }); } catch (err) { /* 忽略 */ }
    const settings = getSettings();
    if (settings && settings.widget) {
      settings.widget.rect = null;
      persistSettings();
    }
    return true;
  });

  ipcMain.handle('app:open-tab', function (_event, tab) {
    showMainWindow();
    sendToMain('open-tab', tab);
    return true;
  });
}
