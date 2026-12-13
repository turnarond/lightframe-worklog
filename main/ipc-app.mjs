// 应用类 IPC handler（Phase 2 切片）：依赖注入工厂，逻辑可单测。
export function registerAppIpc({
  ipcMain, app, clipboard, autoUpdater, getDataStatus, getSettings,
  applyAlwaysOnTop, applyLoginItem, applyHotkey, persistSettings, sendToMain
}) {
  ipcMain.handle('data:status', function () {
    return getDataStatus();
  });

  ipcMain.handle('app:copy', function (_event, text) {
    clipboard.writeText(typeof text === 'string' ? text : String(text == null ? '' : text));
    return true;
  });

  // 只读纯文本剪贴板；内容不写日志。上限防止把巨大内容灌进渲染层。
  ipcMain.handle('app:readClipboardText', function () {
    try {
      const text = clipboard.readText();
      return typeof text === 'string' ? text.slice(0, 20000) : '';
    } catch (e) {
      return '';
    }
  });

  ipcMain.handle('app:quit', function () {
    app.isQuitting = true;
    app.quit();
    return true;
  });

  ipcMain.handle('app:set-always-on-top', async function (_event, value) {
    const settings = getSettings();
    settings.alwaysOnTop = !!value;
    applyAlwaysOnTop(settings.alwaysOnTop);
    await persistSettings();
    return settings.alwaysOnTop;
  });

  ipcMain.handle('app:set-launch-at-login', async function (_event, value) {
    const settings = getSettings();
    settings.launchAtLogin = !!value;
    applyLoginItem(settings.launchAtLogin);
    await persistSettings();
    return settings.launchAtLogin;
  });

  // 修改全局速记快捷键：注册失败时回退默认键，并把实际生效值回传界面
  ipcMain.handle('app:set-hotkey', async function (_event, value) {
    const applied = applyHotkey(value);
    const settings = getSettings();
    settings.hotkey = applied.key;
    await persistSettings();
    return applied;
  });

  // 速记框保存后通知主窗口刷新
  ipcMain.handle('app:refresh', function () {
    sendToMain('refresh');
    return true;
  });

  // 读取当前版本号（来自 package.json 的 version 字段）
  ipcMain.handle('app:getVersion', function () {
    return app.getVersion();
  });

  // 检查更新：已接入 electron-updater（v2.6）；未安装依赖时优雅退回占位提示
  ipcMain.handle('app:checkUpdate', function () {
    const v = app.getVersion();
    if (!autoUpdater) {
      return { version: v, available: false, message: '当前版本 v' + v + '；自动更新组件未安装，暂无法检查更新。' };
    }
    try { autoUpdater.checkForUpdates().catch(function () {}); } catch (e) {}
    return { version: v, available: null, message: '正在检查更新…' };
  });
}
