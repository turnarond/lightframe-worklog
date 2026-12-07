// 同步类 IPC handler（Phase 2 切片）：依赖注入工厂，逻辑可单测。
export function registerSyncIpc({
  ipcMain, assertWritable, SyncCode, getSettings, persistSettingsStrict,
  getSyncBridge, runSync, sendToMain
}) {
  ipcMain.handle('sync:apply', async function (_event, payload) {
    assertWritable('settings');
    const code = SyncCode.normalizeSyncCode(payload && payload.code);
    const serverUrl = String((payload && payload.serverUrl) || '').trim().replace(/\/$/, '');
    if (!SyncCode.isValidSyncCode(code)) return { ok: false, error: '同步码格式不正确' };
    if (!serverUrl) return { ok: false, error: '请填写服务器地址' };
    const settings = getSettings();
    const previous = { syncCode: settings.syncCode, serverUrl: settings.serverUrl, syncPaused: settings.syncPaused };
    settings.syncCode = code;
    settings.serverUrl = serverUrl;
    settings.syncPaused = false;
    try {
      await persistSettingsStrict();
    } catch (err) {
      Object.assign(settings, previous);
      return { ok: false, error: '保存同步设置失败：' + (err && err.message || err) };
    }
    const bridge = getSyncBridge();
    if (bridge) {
      bridge.setAuth(serverUrl, code);
      try { await bridge.seedIfFirstSync(); } catch (e) { console.warn('[sync] 首次同步：', e && e.message); }
      await runSync();
    }
    return { ok: true };
  });

  ipcMain.handle('sync:clear', async function () {
    assertWritable('settings');
    const settings = getSettings();
    const previous = { syncCode: settings.syncCode, serverUrl: settings.serverUrl };
    settings.syncCode = '';
    try {
      await persistSettingsStrict();
    } catch (err) {
      Object.assign(settings, previous);
      return { ok: false, error: '保存同步设置失败：' + (err && err.message || err) };
    }
    const bridge = getSyncBridge();
    if (bridge) bridge.setAuth('', null);
    sendToMain('sync:status', { state: 'idle' });
    return { ok: true };
  });

  ipcMain.handle('sync:now', async function () {
    await runSync();
    return { ok: true };
  });

  ipcMain.handle('sync:resume', async function () {
    assertWritable('settings');
    const settings = getSettings();
    const previous = settings.syncPaused;
    settings.syncPaused = false;
    try {
      await persistSettingsStrict();
    } catch (err) {
      settings.syncPaused = previous;
      return { ok: false, error: '保存同步设置失败：' + (err && err.message || err) };
    }
    runSync();
    return { ok: true };
  });
}
