// 备份类 IPC handler（Phase 2 切片）：依赖注入工厂，含恢复后状态重载流程。
export function registerBackupIpc({
  ipcMain, backupManager, stores, syncMetaStore, defaultSyncMeta,
  normalizeSettings, defaultSettings, getDataStatus,
  getSettings, setSettings, getTasks, setTasks, getLogs, setLogs,
  getDataBusy, setDataBusy, applyAllSettings, sendToMain,
  dialog, shell, fsp, path, getUserData, now, onDataReplaced, onTrayRefresh, reloadAlarms
}) {
  const clock = now || (() => Date.now());

  // restore / import 共用的"恢复后重载状态"流程
  async function reloadAfterRestore() {
    const s = await stores.settings.loadWithStatus();
    const status = getDataStatus();
    status.settings = s;
    setSettings(Object.assign(normalizeSettings(s.data || defaultSettings()), { syncPaused: true }));
    await stores.settings.save(getSettings());
    await syncMetaStore.save(defaultSyncMeta());
    status.tasks = await stores.tasks.loadWithStatus();
    status.logs = await stores.logs.loadWithStatus();
    status.settings = await stores.settings.loadWithStatus();
    setTasks(status.tasks.data);
    setLogs(status.logs.data);
    // 闹钟文件也被整份替换：重载运行时内存，防止下一次 persist 用旧值覆盖
    if (reloadAlarms) await reloadAlarms();
    // 数据集已被整份替换：旧冲突快照指向旧数据，必须清掉，防止误恢复
    if (onDataReplaced) {
      try { await onDataReplaced(); } catch (e) { console.warn('[backup] 清理冲突记录失败：', e && e.message); }
    }
    sendToMain('refresh');
    sendToMain('data:status', status);
    sendToMain('sync:status', { state: 'paused' });
    // 整份数据已替换，托盘 tooltip/菜单需按新任务与日报重算
    if (onTrayRefresh) onTrayRefresh();
  }

  ipcMain.handle('backup:list', async function () {
    return { ok: true, items: await backupManager.list(), usage: await backupManager.spaceUsage() };
  });

  ipcMain.handle('backup:create', async function () {
    if (getDataBusy()) return { ok: false, error: '正在恢复数据，请稍候再试' };
    const r = await backupManager.beforeWrite('manual');
    return { ok: true, created: r.created, id: r.id || null };
  });

  ipcMain.handle('backup:restore', async function (_event, id) {
    if (getDataBusy()) return { ok: false, error: '正在处理另一个恢复任务' };
    const previousPaused = getSettings().syncPaused;
    setDataBusy(true);
    getSettings().syncPaused = true;
    try {
      const result = await backupManager.restore(id);
      await reloadAfterRestore();
      return { ok: true, preRestoreId: result.preRestoreId, restoredFiles: result.restoredFiles, syncPaused: true };
    } catch (err) {
      getSettings().syncPaused = previousPaused;
      sendToMain('sync:status', { state: previousPaused ? 'paused' : 'idle' });
      throw err;
    } finally {
      setDataBusy(false);
    }
  });

  ipcMain.handle('backup:export', async function (_event, id, includeSecrets) {
    const out = await backupManager.exportBundle(id, { includeSecrets: !!includeSecrets });
    const picked = await dialog.showSaveDialog({
      defaultPath: out.filename,
      filters: [{ name: 'JSON', extensions: ['json'] }]
    });
    if (picked.canceled || !picked.filePath) return { ok: false, canceled: true };
    await fsp.writeFile(picked.filePath, out.text, 'utf8');
    return { ok: true, path: picked.filePath };
  });

  ipcMain.handle('backup:previewImport', async function (_event, text) {
    const parsed = await backupManager.importBundle(text);
    return { ok: true, summary: parsed.summary };
  });

  ipcMain.handle('backup:import', async function (_event, text) {
    if (getDataBusy()) return { ok: false, error: '正在处理另一个恢复任务' };
    const parsed = await backupManager.importBundle(text);
    const previousPaused = getSettings().syncPaused;
    setDataBusy(true);
    getSettings().syncPaused = true;
    try {
      const result = await backupManager.restoreBundle(parsed.bundle);
      await reloadAfterRestore();
      return {
        ok: true,
        taskCount: parsed.summary.taskCount,
        logDays: parsed.summary.logDays,
        preRestoreId: result.preRestoreId,
        syncPaused: true
      };
    } catch (err) {
      getSettings().syncPaused = previousPaused;
      sendToMain('sync:status', { state: previousPaused ? 'paused' : 'idle' });
      throw err;
    } finally {
      setDataBusy(false);
    }
  });

  ipcMain.handle('backup:openDir', async function () {
    await shell.openPath(path.join(getUserData(), 'backups'));
    return true;
  });

  ipcMain.handle('backup:exportCorrupt', async function () {
    const userData = getUserData();
    const names = { tasks: 'tasks.json', logs: 'dailyLogs.json', settings: 'settings.json' };
    const files = {};
    const status = getDataStatus();
    for (const kind of Object.keys(names)) {
      if (!status[kind] || !status[kind].corrupt) continue;
      try {
        files[names[kind]] = await fsp.readFile(path.join(userData, names[kind]), 'utf8');
      } catch (e) {
        files[names[kind]] = '';
      }
    }
    if (!Object.keys(files).length) return { ok: false, error: '没有损坏文件' };
    const picked = await dialog.showSaveDialog({
      defaultPath: 'lightframe-corrupt-' + clock() + '.json',
      filters: [{ name: 'JSON', extensions: ['json'] }]
    });
    if (picked.canceled || !picked.filePath) return { ok: false, canceled: true };
    await fsp.writeFile(picked.filePath, JSON.stringify({
      format: 'lightframe-corrupt', exportedAt: new Date().toISOString(), files
    }, null, 2), 'utf8');
    return { ok: true, path: picked.filePath };
  });
}
