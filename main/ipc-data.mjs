// 数据类 IPC handler（Phase 2 切片）：依赖注入工厂，状态通过 getter/setter 注入。
export function registerDataIpc({
  ipcMain, assertWritable, getTasks, setTasks, getLogs, setLogs,
  getSettings, setSettings, saveTasks, saveLogs,
  persistSettingsStrict, applyAllSettings, getSyncBridge, onDataChanged, onSettingsSaved
}) {
  ipcMain.handle('tasks:load', function () {
    return getTasks();
  });

  ipcMain.handle('tasks:save', async function (_event, tasks) {
    assertWritable('tasks');
    const list = Array.isArray(tasks) ? tasks : [];
    setTasks(list);
    await saveTasks(list);
    const bridge = getSyncBridge();
    if (bridge) bridge.markDirty('tasks');
    if (onDataChanged) onDataChanged();
    return true;
  });

  ipcMain.handle('logs:load', function () {
    return getLogs();
  });

  ipcMain.handle('logs:save', async function (_event, logs) {
    assertWritable('logs');
    const next = logs && typeof logs === 'object' ? logs : {};
    setLogs(next);
    await saveLogs(next);
    const bridge = getSyncBridge();
    if (bridge) bridge.markDirty('daily_logs');
    if (onDataChanged) onDataChanged();
    return true;
  });

  ipcMain.handle('settings:load', function () {
    return getSettings();
  });

  // 设置保存串行化：并发保存时，先失败的保存的回滚不得覆盖后一次保存
  let settingsSaveQueue = Promise.resolve();

  function saveSettings(next) {
    assertWritable('settings');
    const previous = getSettings();
    const merged = Object.assign({}, previous, next || {});
    // lastReminded 归主进程所有：渲染层整份快照不得覆盖提醒/去重状态
    if (Object.prototype.hasOwnProperty.call(previous, 'lastReminded')) {
      merged.lastReminded = previous.lastReminded;
    } else {
      delete merged.lastReminded;
    }
    // 壁纸穿透态已移除：清理历史 settings.json 里可能残留的废弃字段
    merged.widget = Object.assign({}, merged.widget || {});
    delete merged.widget.clickThrough;
    setSettings(merged);
    return persistSettingsStrict().then(function () {
      applyAllSettings();
      if (onSettingsSaved) onSettingsSaved();
      const bridge = getSyncBridge();
      if (bridge) bridge.markDirty('prefs');
      return getSettings();
    }, function (err) {
      setSettings(previous);
      throw err;
    });
  }

  ipcMain.handle('settings:save', function (_event, next) {
    const run = settingsSaveQueue.then(
      function () { return saveSettings(next); },
      function () { return saveSettings(next); }
    );
    settingsSaveQueue = run.catch(function () {});
    return run;
  });
}
