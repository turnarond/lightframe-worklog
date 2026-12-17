// syncView.mjs —— 同步状态、同步码与冲突中心 UI。
// 依赖由 appShell 注入；不 import 其它视图模块。

import { requireDeps } from './requireDeps.mjs';

const SYNC_DEPS = ['getState', 'D', 'SC', 'apiCall', 'bridge', 'copyText', 'persistSettings',
  'showToast', 'document', 'window', 'conflictTypeLabel', 'rowSummary'];

export function createSyncView(deps) {
  requireDeps(deps, SYNC_DEPS, 'syncView');
  const {
    getState, D, SC, apiCall, bridge, copyText, persistSettings,
    showToast, document, window, conflictTypeLabel, rowSummary
  } = deps;

  function fmtTime(ts) {
    if (!ts) return '';
    try {
      return new Date(ts).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
    } catch (e) {
      return String(ts);
    }
  }

  function syncStatusText() {
    const state = getState();
    if (!state.settings.syncCode || !state.settings.serverUrl) return '未配置同步';
    if (state.settings.syncPaused) return '同步已暂停（恢复备份后）';
    const pendingTxt = state.syncPending > 0 ? ('（待推送 ' + state.syncPending + ' 条）') : '';
    if (state.syncState === 'syncing') return '同步中…' + pendingTxt;
    if (state.syncState === 'offline') return '离线' + pendingTxt;
    if (state.syncState === 'error') return '同步失败：' + state.syncError;
    if (state.lastSyncAt) return '已同步 · ' + fmtTime(state.lastSyncAt) + pendingTxt;
    return '已启用，等待首次同步';
  }

  function renderSyncArea() {
    const state = getState();
    if (!D['sync-code']) return;
    D['sync-server'].value = state.settings.serverUrl || '';
    D['sync-code'].value = state.settings.syncCode
      ? SC.displaySyncCode(state.settings.syncCode) : '';
    D['sync-status'].textContent = syncStatusText();
    let cls = 'set-tip';
    if (state.settings.syncPaused) cls += ' sync-paused';
    else if (state.syncState === 'error') cls += ' sync-err';
    else if (state.syncState === 'syncing') cls += ' sync-busy';
    else if (state.syncState === 'offline') cls += ' sync-offline';
    else if (state.lastSyncAt) cls += ' sync-ok';
    D['sync-status'].className = cls;
    D['sync-clear'].hidden = !state.settings.syncCode;
    if (D['sync-resume']) {
      D['sync-resume'].hidden = !state.settings.syncPaused || !state.settings.syncCode;
    }
    if (D['sync-now']) D['sync-now'].disabled = (state.syncState === 'syncing');
    if (D['sync-health-state']) {
      const healthState = (!state.settings.syncCode || !state.settings.serverUrl) ? '未配置'
        : state.settings.syncPaused ? '已暂停'
          : state.syncState === 'syncing' ? '同步中'
            : state.syncState === 'offline' ? '离线'
              : state.syncState === 'error' ? '失败'
                : state.lastSyncAt ? '已同步' : '已启用';
      D['sync-health-state'].textContent = healthState;
      D['sync-health-last'].textContent = state.lastSyncAt ? fmtTime(state.lastSyncAt) : '—';
      D['sync-health-pending'].textContent = (state.syncPending || 0) + ' 条';
      D['sync-health-error'].textContent = state.syncError || '—';
      D['sync-health-error'].className = 'v' + (state.syncError ? ' sync-err' : '');
    }
  }

  async function onManualSync() {
    const state = getState();
    if (state.syncState === 'syncing') return;
    showToast('正在同步…');
    await apiCall('syncNow', null);
  }

  async function applySyncCode() {
    const state = getState();
    const serverUrl = (D['sync-server'].value || '').trim().replace(/\/$/, '');
    const raw = (D['sync-code'].value || '').trim();
    if (!serverUrl) { showToast('请填写服务器地址', 'error'); return; }
    if (!SC.isValidSyncCode(raw)) { showToast('同步码格式不正确（16 位）', 'error'); return; }
    const code = SC.normalizeSyncCode(raw);
    state.settings.serverUrl = serverUrl;
    state.settings.syncCode = code;
    state.syncError = '';
    await persistSettings();
    const result = await apiCall('syncApply', { ok: false }, { code: code, serverUrl: serverUrl });
    if (!result || !result.ok) {
      state.syncError = (result && result.error) || '同步启用失败';
      showToast(state.syncError, 'error');
    } else {
      showToast('同步已启用', 'ok');
    }
    renderSyncArea();
  }

  function generateSyncCode() {
    D['sync-code'].value = SC.displaySyncCode(SC.generateSyncCode());
    D['sync-code'].focus();
  }

  async function copySyncCode() {
    const code = SC.normalizeSyncCode(D['sync-code'].value);
    if (!code) { showToast('请先生成或填写同步码', 'error'); return; }
    await copyText(SC.displaySyncCode(code), '同步码已复制，请妥善保存');
  }

  async function clearSyncCode() {
    const state = getState();
    state.settings.syncCode = '';
    state.syncError = '';
    await persistSettings();
    await apiCall('syncClear', { ok: false });
    renderSyncArea();
    showToast('已退出同步（云端数据保留）');
  }

  // ---------- 冲突中心 ----------
  function conflictTime(ts) {
    if (!ts) return '';
    try {
      return new Date(ts).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
    } catch (e) {
      return String(ts);
    }
  }

  function renderConflictArea() {
    const state = getState();
    if (!D['conflict-list'] || !D['conflict-status']) return;
    const items = state.conflicts || [];
    D['conflict-status'].textContent = items.length
      ? ('共 ' + items.length + ' 条待处理冲突')
      : '暂无冲突';
    D['conflict-list'].textContent = '';
    items.forEach(function (item) {
      const row = document.createElement('div');
      row.className = 'conflict-item';

      const head = document.createElement('div');
      head.className = 'conflict-head';
      head.textContent = conflictTypeLabel(item.type) + ' · ' + (item.title || item.key) + ' · ' + conflictTime(item.at);

      const diff = document.createElement('div');
      diff.className = 'conflict-diff';
      diff.textContent = '本地：' + rowSummary(item.type, item.local) +
        ' ／ 远端：' + rowSummary(item.type, item.remote);

      const actions = document.createElement('div');
      actions.className = 'conflict-actions';
      const restoreBtn = document.createElement('button');
      restoreBtn.type = 'button';
      restoreBtn.className = 'btn-mini primary';
      restoreBtn.textContent = '恢复本地版本';
      restoreBtn.addEventListener('click', function () { restoreConflict(item.id); });
      const ignoreBtn = document.createElement('button');
      ignoreBtn.type = 'button';
      ignoreBtn.className = 'btn-mini';
      ignoreBtn.textContent = '忽略';
      ignoreBtn.addEventListener('click', function () { ignoreConflict(item.id); });
      actions.appendChild(restoreBtn);
      actions.appendChild(ignoreBtn);

      row.appendChild(head);
      row.appendChild(diff);
      row.appendChild(actions);
      D['conflict-list'].appendChild(row);
    });
    if (D['conflict-clear']) D['conflict-clear'].disabled = !items.length;
  }

  async function loadConflicts() {
    const state = getState();
    if (!bridge || typeof bridge.listConflicts !== 'function') return;
    try {
      const items = await bridge.listConflicts();
      state.conflicts = Array.isArray(items) ? items : [];
    } catch (e) {
      state.conflicts = [];
    }
    renderConflictArea();
  }

  async function restoreConflict(id) {
    const state = getState();
    const item = (state.conflicts || []).find(function (x) { return x.id === id; });
    let msg = '恢复本地版本会用旧快照覆盖当前数据，确定继续？';
    if (item) {
      msg += '\n\n' + conflictTypeLabel(item.type) + ' · ' + (item.title || item.key) +
        '\n本地：' + rowSummary(item.type, item.local) +
        '\n远端：' + rowSummary(item.type, item.remote);
    }
    if (!window.confirm(msg)) return;
    const res = await apiCall('restoreConflict', { ok: false }, id);
    if (!res || !res.ok) {
      showToast((res && res.error) || '恢复失败', 'error');
      return;
    }
    if (res.warning) showToast(res.warning, 'warn');
    else showToast('已恢复本地版本，正在同步', 'ok');
    await loadConflicts();
  }

  async function ignoreConflict(id) {
    await apiCall('removeConflict', { ok: false }, id);
    await loadConflicts();
  }

  async function clearConflicts() {
    await apiCall('clearConflicts', { ok: false });
    await loadConflicts();
  }

  return {
    fmtTime, syncStatusText, renderSyncArea, onManualSync, applySyncCode, generateSyncCode,
    copySyncCode, clearSyncCode, conflictTime, renderConflictArea, loadConflicts,
    restoreConflict, ignoreConflict, clearConflicts
  };
}
