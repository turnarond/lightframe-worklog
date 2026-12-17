// backupView.mjs —— 设置页「数据与备份」：恢复点列表、恢复/导出/导入、数据状态。
// 依赖由 appShell 注入；不 import 其它视图模块。

import { requireDeps } from './requireDeps.mjs';

const BACKUP_DEPS = ['getState', 'D', 'el', 'clear', 'apiCall', 'window', 'showToast',
  'mergeSettings', 'normalizeTasks',
  'renderHeader', 'renderTasks', 'renderWidget', 'renderDaily', 'renderWeekly', 'renderSettings',
  'applyWidgetStyle', 'renderSyncArea',
  'backupStatusText', 'fmtBackupTime', 'backupItemMeta', 'corruptKeys', 'corruptText'];

export function createBackupView(deps) {
  requireDeps(deps, BACKUP_DEPS, 'backupView');
  const {
    getState, D, el, clear, apiCall, window, showToast, mergeSettings, normalizeTasks,
    renderHeader, renderTasks, renderWidget, renderDaily, renderWeekly, renderSettings,
    applyWidgetStyle, renderSyncArea,
    backupStatusText, fmtBackupTime, backupItemMeta, corruptKeys, corruptText
  } = deps;

  async function renderBackupArea() {
    const state = getState();
    if (!D['backup-list']) return;
    const enabled = state.settings.backup ? state.settings.backup.enabled !== false : true;
    D['backup-enabled'].checked = enabled;
    try {
      const res = await apiCall('listBackups', { ok: false, items: [], usage: 0 });
      if (!res || res.ok === false) throw new Error((res && res.error) || '读取失败');
      const list = D['backup-list'];
      clear(list);
      D['backup-status'].textContent = backupStatusText(enabled, res.usage);
      if (!res.items.length) {
        list.appendChild(el('p', { class: 'empty', text: '还没有恢复点，先点「立即备份」' }));
        return;
      }
      res.items.forEach(function (item) {
        const restore = el('button', { class: 'btn-mini', type: 'button', text: '恢复' });
        const exportBtn = el('button', { class: 'btn-mini ghost', type: 'button', text: '导出' });
        restore.addEventListener('click', function () { restoreBackup(item.id, item); });
        exportBtn.addEventListener('click', function () { exportBackup(item.id); });
        list.appendChild(el('div', { class: 'backup-row' }, [
          el('div', { class: 'backup-meta' }, [
            el('strong', { text: fmtBackupTime(item.createdAt) }),
            el('span', { text: backupItemMeta(item) })
          ]),
          el('div', { class: 'backup-actions' }, [restore, exportBtn])
        ]));
      });
    } catch (e) {
      D['backup-status'].textContent = '备份列表读取失败：' + (e && e.message || e);
    }
  }

  async function restoreBackup(id, item) {
    const state = getState();
    const info = item
      ? '任务 ' + item.taskCount + ' 项、日志 ' + item.logDays + ' 天' +
        (item.hasSyncCode ? '、含同步码' : '、不含同步码')
      : '任务、日报与设置';
    if (!window.confirm('将恢复 ' + info + '；同步会暂停。继续？')) return;
    const res = await apiCall('restoreBackup', { ok: false }, id);
    if (!res || !res.ok) { showToast((res && res.error) || '恢复失败', 'error'); return; }
    state.settings.syncPaused = true;
    showToast('已恢复；同步已暂停，请在设置中确认后恢复同步', 'ok');
    await reloadAllData();
  }

  async function exportBackup(id) {
    const include = window.confirm('导出是否包含同步码？选择“取消”将脱敏导出。');
    const res = await apiCall('exportBackup', { ok: false }, id, include);
    if (!res || !res.ok) { showToast((res && res.error) || '导出失败', 'error'); return; }
    showToast('备份已导出', 'ok');
  }

  async function importBackupFile(file) {
    const state = getState();
    const text = await file.text();
    const preview = await apiCall('previewImport', { ok: false }, text);
    if (!preview || !preview.ok) { showToast((preview && preview.error) || '导入文件校验失败', 'error'); return; }
    const s = preview.summary || {};
    let msg = '将覆盖任务（' + (s.taskCount || 0) + ' 项）与日报（' + (s.logDays || 0) + ' 天），同步会暂停。';
    if (!s.hasSyncCode) msg += ' 该备份未包含同步码，导入后会清空当前同步码。';
    if (!window.confirm(msg + ' 继续？')) return;
    const res = await apiCall('importBackup', { ok: false }, text);
    if (!res || !res.ok) { showToast((res && res.error) || '导入失败', 'error'); return; }
    state.settings.syncPaused = true;
    showToast('导入完成；同步已暂停', 'ok');
    await reloadAllData();
  }

  async function reloadAllData() {
    const state = getState();
    state.settings = mergeSettings(await apiCall('loadSettings', state.settings));
    state.tasks = normalizeTasks(await apiCall('loadTasks', state.tasks));
    state.logs = (await apiCall('loadLogs', state.logs)) || {};
    renderHeader();
    renderTasks();
    renderWidget();
    renderDaily();
    renderWeekly();
    renderSettings();
    applyWidgetStyle();
    renderSyncArea();
  }

  function applyDataStatus(status) {
    if (!D['data-error']) return;
    const corrupt = corruptKeys(status);
    D['data-error'].hidden = corrupt.length === 0;
    if (corrupt.length) {
      D['data-error-text'].textContent = corruptText(corrupt);
    }
  }

  return { renderBackupArea, restoreBackup, exportBackup, importBackupFile, reloadAllData, applyDataStatus };
}
