// appEvents.mjs —— 事件绑定与主进程事件订阅（从 renderer.js 抽出）。
// 依赖由 appShell 注入；这是装配层模块，行为由打包版烟测守护。

import { createWeatherView } from './weatherView.mjs';

export function createAppEvents({
  D,
  RP,
  TM,
  addCategory,
  apiCall,
  appendProgressLine,
  applyDataStatus,
  applyHotkey,
  applySyncCode,
  applyWidgetStyle,
  bridge,
  checkForUpdate,
  clearConflicts,
  clearSyncCode,
  closeEditor,
  closePalette,
  closeSettings,
  conflictThrottle,
  copyDaily,
  copySyncCode,
  copyWeekly,
  deleteFromEditor,
  dismissDailyNudge,
  flushDailySave,
  flushWeeklyPlan,
  generateSyncCode,
  goDaily,
  goWeek,
  handleAdd,
  importBackupFile,
  loadConflicts,
  mergeSettings,
  normalizeTasks,
  onDetailsKeydown,
  onManualSync,
  onPriorityClick,
  openPalette,
  openSettings,
  openView,
  patchSettings,
  persistSettings,
  renderBackupArea,
  renderDaily,
  renderHeader,
  renderPalette,
  renderQuickParse,
  renderSettings,
  renderSyncArea,
  renderTasks,
  renderWeekly,
  renderWidget,
  restoreBackup,
  runPalette,
  saveEditor,
  saveInlineDaily,
  scheduleDailySave,
  scheduleWeeklyPlanSave,
  setViewDay,
  shiftMonth,
  shiftWeek,
  showToast,
  state,
  switchTab,
  getTabs,
  toggleExpand
}) {
  // 天气挂件：纯显示视图；状态由主进程 weather:get / weather:state 提供
  var weatherView = createWeatherView({ getD: function () { return D; } });

  function bindEvents() {
    // 速记
    D['quickadd'].addEventListener('submit', handleAdd);
    D['qa-priority'].addEventListener('click', onPriorityClick);
    D['qa-category'].addEventListener('change', function () {
      state.settings.lastCategory = D['qa-category'].value;
      persistSettings();
    });

    // Tab
    getTabs().forEach(function (btn) {
      btn.addEventListener('click', function () { switchTab(btn.getAttribute('data-tab')); });
    });
    D.tabs.addEventListener('keydown', function (event) {
      if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
      event.preventDefault();
      var order = getTabs().map(function (b) { return b.getAttribute('data-tab'); });
      var current = order.indexOf(state.tab);
      var next = (current + (event.key === 'ArrowRight' ? 1 : -1) + order.length) % order.length;
      switchTab(order[next]);
      getTabs()[next].focus();
    });

    // 顶栏（已并入手柄：置顶按钮随 app-head 移除，挂件默认常驻最前）

    // 任务详情编辑弹窗
    D['te-save'].addEventListener('click', saveEditor);
    D['te-cancel'].addEventListener('click', closeEditor);
    D['te-close'].addEventListener('click', closeEditor);
    D['te-backdrop'].addEventListener('click', closeEditor);
    D['te-delete'].addEventListener('click', deleteFromEditor);
    D['te-details'].addEventListener('keydown', onDetailsKeydown);
    D['te-title'].addEventListener('keydown', function (event) {
      if (event.key === 'Enter') {
        event.preventDefault();
        saveEditor();
      }
    });

    // 桌面挂件：手柄控件
    D['w-expand'].addEventListener('click', toggleExpand);
    if (D['w-focus']) {
      D['w-focus'].addEventListener('click', function () {
        if (typeof bridge.openFocusWindow === 'function') bridge.openFocusWindow();
      });
    }
    if (D['w-more'] && D['w-menu']) {
      D['w-more'].addEventListener('click', function (event) {
        event.stopPropagation();
        D['w-menu'].hidden = !D['w-menu'].hidden;
        D['w-more'].setAttribute('aria-expanded', String(!D['w-menu'].hidden));
        if (!D['w-menu'].hidden) {
          var first = D['w-menu'].querySelector('button');
          if (first) first.focus();
        }
      });
      D['w-menu'].addEventListener('click', function () {
        D['w-menu'].hidden = true;
        D['w-more'].setAttribute('aria-expanded', 'false');
      });
      // 菜单键盘语义：上下/Home/End 在菜单项间移动，Tab 离开即关闭
      D['w-menu'].addEventListener('keydown', function (event) {
        var items = Array.prototype.slice.call(D['w-menu'].querySelectorAll('[role="menuitem"], button'));
        if (!items.length) return;
        var idx = items.indexOf(document.activeElement);
        if (event.key === 'ArrowDown') {
          event.preventDefault();
          items[(idx + 1) % items.length].focus();
        } else if (event.key === 'ArrowUp') {
          event.preventDefault();
          items[(idx - 1 + items.length) % items.length].focus();
        } else if (event.key === 'Home') {
          event.preventDefault();
          items[0].focus();
        } else if (event.key === 'End') {
          event.preventDefault();
          items[items.length - 1].focus();
        } else if (event.key === 'Tab') {
          D['w-menu'].hidden = true;
          D['w-more'].setAttribute('aria-expanded', 'false');
        }
      });
      document.addEventListener('click', function (event) {
        if (D['w-menu'].hidden) return;
        if (event.target.closest('.w-more-wrap')) return;
        D['w-menu'].hidden = true;
        D['w-more'].setAttribute('aria-expanded', 'false');
      });
    }
    D['w-tray'].addEventListener('click', function () {
      if (typeof bridge.hideWindow === 'function') { try { bridge.hideWindow(); } catch (e) { /* 忽略 */ } }
      // P2-#12：明确告知「还在跑，只是收进托盘」
      showToast('已隐藏到托盘，点托盘图标可唤回');
    });
    D['w-quit'].addEventListener('click', function () {
      if (!window.confirm('确定退出 光影工作志？')) return;
      if (typeof bridge.quit === 'function') { try { bridge.quit(); } catch (e) { /* 忽略 */ } }
    });
    D['w-settings'].addEventListener('click', openSettings);
    if (D['head-weather']) D['head-weather'].addEventListener('click', function () { weatherView.toggle(); });
    if (D['w-daily-nudge']) {
      D['w-daily-save'].addEventListener('click', saveInlineDaily);
      D['w-daily-progress'].addEventListener('keydown', function (event) {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        saveInlineDaily();
      });
      D['w-daily-detail'].addEventListener('click', function () { openView('daily'); });
      D['w-daily-dismiss'].addEventListener('click', dismissDailyNudge);
    }
    D['sync-apply'].addEventListener('click', applySyncCode);
    D['sync-generate'].addEventListener('click', generateSyncCode);
    D['sync-copy'].addEventListener('click', copySyncCode);
    D['sync-clear'].addEventListener('click', clearSyncCode);
    if (D['sync-now']) D['sync-now'].addEventListener('click', onManualSync);
    if (D['sync-resume']) {
      D['sync-resume'].addEventListener('click', async function () {
        var res = await apiCall('resumeSync', { ok: false });
        if (!res || !res.ok) { showToast('恢复同步失败', 'error'); return; }
        state.settings.syncPaused = false;
        renderSyncArea();
        showToast('同步已恢复', 'ok');
      });
    }
    if (D['conflict-clear']) D['conflict-clear'].addEventListener('click', clearConflicts);

    if (D['palette-input']) {
      D['palette-input'].addEventListener('input', function () {
        state.paletteIndex = 0;
        renderPalette();
      });
      D['palette-input'].addEventListener('keydown', function (event) {
        if (event.key === 'ArrowDown') {
          event.preventDefault();
          state.paletteIndex = Math.min(state.paletteIndex + 1, Math.max(0, state.paletteItems.length - 1));
          renderPalette();
        } else if (event.key === 'ArrowUp') {
          event.preventDefault();
          state.paletteIndex = Math.max(state.paletteIndex - 1, 0);
          renderPalette();
        } else if (event.key === 'Enter') {
          event.preventDefault();
          runPalette(state.paletteItems[state.paletteIndex]);
        }
      });
    }
    if (D['palette-backdrop']) D['palette-backdrop'].addEventListener('click', closePalette);
    document.addEventListener('keydown', function (event) {
      if ((event.ctrlKey || event.metaKey) && String(event.key).toLowerCase() === 'k') {
        event.preventDefault();
        if (D['palette'] && D['palette'].hidden) openPalette();
        else closePalette();
      }
    });

    if (D['qa-title']) D['qa-title'].addEventListener('input', renderQuickParse);
    if (D['quickadd']) {
      // 只拦截文件拖入：普通文本拖放保留原生行为
      var hasFiles = function (event) {
        var dt = event.dataTransfer;
        return !!(dt && Array.prototype.indexOf.call(dt.types || [], 'Files') >= 0);
      };
      document.addEventListener('dragover', function (event) { if (hasFiles(event)) event.preventDefault(); });
      document.addEventListener('drop', function (event) { if (hasFiles(event)) event.preventDefault(); });
      D['quickadd'].addEventListener('dragover', function (event) {
        if (hasFiles(event)) event.preventDefault();
      });
      D['quickadd'].addEventListener('drop', function (event) {
        if (!hasFiles(event)) return;
        event.preventDefault();
        var files = event.dataTransfer && event.dataTransfer.files
          ? Array.prototype.slice.call(event.dataTransfer.files) : [];
        var paths = files.map(function (file) {
          return typeof bridge.getPathForFile === 'function' ? bridge.getPathForFile(file) : '';
        }).filter(Boolean);
        if (!paths.length) return;
        var merged = (state.qaAttachments || []).slice();
        paths.forEach(function (p) { if (merged.indexOf(p) < 0) merged.push(p); });
        state.qaAttachments = merged;
        renderQuickParse();
      });
    }

    D['backup-enabled'].addEventListener('change', async function () {
      state.settings.backup = Object.assign({}, state.settings.backup, {
        enabled: D['backup-enabled'].checked
      });
      await apiCall('saveSettings', null, state.settings);
      renderBackupArea();
    });
    D['backup-create'].addEventListener('click', async function () {
      var res = await apiCall('createBackup', { ok: false });
      if (!res || !res.ok) { showToast((res && res.error) || '备份失败', 'error'); return; }
      showToast(res.created ? '已创建恢复点' : '内容未变化，跳过', 'ok');
      renderBackupArea();
    });
    D['backup-import'].addEventListener('click', function () { D['backup-file'].click(); });
    D['backup-file'].addEventListener('change', function () {
      if (D['backup-file'].files[0]) importBackupFile(D['backup-file'].files[0]);
      D['backup-file'].value = '';
    });
    D['backup-open'].addEventListener('click', function () { apiCall('openBackupDir', null); });
    D['data-error-restore'].addEventListener('click', async function () {
      var res = await apiCall('listBackups', { ok: false, items: [] });
      if (!res || !res.items.length) { showToast('没有可用备份', 'error'); return; }
      restoreBackup(res.items[0].id, res.items[0]);
    });
    D['data-error-export'].addEventListener('click', async function () {
      var res = await apiCall('exportCorrupt', { ok: false });
      if (!res || !res.ok) { showToast((res && res.error) || '导出失败', 'error'); return; }
      showToast('损坏文件已导出', 'ok');
    });

    D['w-prev'].addEventListener('click', function () {
      if (state.settings.widget.expanded) shiftMonth(-1); else shiftWeek(-1);
    });
    D['w-next'].addEventListener('click', function () {
      if (state.settings.widget.expanded) shiftMonth(1); else shiftWeek(1);
    });
    // P2-#13：回到今天（展开态回本月、收起态回本周，并选中今天）
    D['w-today'].addEventListener('click', function () {
      var today = TM.todayString();
      var parts = today.split('-');
      state.today = today;
      state.calYear = Number(parts[0]);
      state.calMonth = Number(parts[1]);
      state.weekAnchor = today;
      setViewDay(today);   // 单一状态：回到今天即清除筛选
    });

    // 筛选
    D['filter-clear'].addEventListener('click', function () { setViewDay(state.today); });

    // 月历（任务 Tab 内的旧月历已移除，单一月历即挂件主区月历）

    // 日报
    D['daily-prev'].addEventListener('click', function () { goDaily(RP.addDays(state.dailyDate, -1)); });
    D['daily-next'].addEventListener('click', function () { goDaily(RP.addDays(state.dailyDate, 1)); });
    D['daily-today'].addEventListener('click', function () { goDaily(TM.todayString()); });
    D['daily-copy'].addEventListener('click', copyDaily);
    [D['daily-progress'], D['daily-issues'], D['daily-plan']].forEach(function (box) {
      box.addEventListener('input', scheduleDailySave);
      box.addEventListener('blur', function () { flushDailySave(); });
    });

    // 周报
    D['weekly-prev'].addEventListener('click', function () { goWeek(-7); });
    D['weekly-next'].addEventListener('click', function () { goWeek(7); });
    D['weekly-this'].addEventListener('click', async function () {
      await flushWeeklyPlan();
      state.weekStart = RP.weekStartOf(TM.todayString());
      renderWeekly();
    });
    D['weekly-copy'].addEventListener('click', copyWeekly);
    D['weekly-plan'].addEventListener('input', scheduleWeeklyPlanSave);
    D['weekly-plan'].addEventListener('blur', function () { flushWeeklyPlan(); });

    // 设置
    D['settings-close'].addEventListener('click', closeSettings);
    D['settings-backdrop'].addEventListener('click', closeSettings);
    D['cat-add'].addEventListener('click', addCategory);
    D['cat-input'].addEventListener('keydown', function (event) {
      if (event.key === 'Enter') {
        event.preventDefault();
        addCategory();
      }
    });

    D['set-launch'].addEventListener('change', function () {
      var next = this.checked;
      state.settings.launchAtLogin = next;
      apiCall('setLaunchAtLogin', null, next);
      persistSettings();
    });
    D['set-tray'].addEventListener('change', function () {
      patchSettings({ closeToTray: this.checked });
    });
    if (D['set-morning-reminder']) {
      D['set-morning-reminder'].addEventListener('change', async function () {
        var box = this;
        var previous = state.settings.morningReminder !== false;
        state.settings.morningReminder = box.checked;
        var saved = await apiCall('saveSettings', null, state.settings);
        if (!saved) {
          box.checked = previous;
          state.settings.morningReminder = previous;
        }
      });
    }
    if (D['set-capture-clipboard']) {
      D['set-capture-clipboard'].addEventListener('change', async function () {
        var box = this;
        var previous = !!(state.settings.capture && state.settings.capture.clipboardPrefill);
        state.settings.capture = Object.assign({ clipboardPrefill: false }, state.settings.capture, {
          clipboardPrefill: box.checked
        });
        var saved = await apiCall('saveSettings', null, state.settings);
        if (!saved) {
          box.checked = previous;
          state.settings.capture.clipboardPrefill = previous;
          showToast('保存设置失败', 'error');
        }
      });
    }
    if (D['set-opacity']) {
      D['set-opacity'].addEventListener('input', function () {
        var v = parseFloat(this.value);
        if (!(v > 0)) v = 0.9;
        state.settings.widget.opacity = v;
        if (D['set-opacity-val']) D['set-opacity-val'].textContent = Math.round(v * 100) + '%';
        applyWidgetStyle();
      });
      D['set-opacity'].addEventListener('change', function () {
        apiCall('saveSettings', null, state.settings);
      });
    }
    if (D['set-scale']) {
      D['set-scale'].addEventListener('input', function () {
        var v = parseFloat(this.value);
        if (!(v > 0)) v = 1;
        state.settings.widget.scale = v;
        if (D['set-scale-val']) D['set-scale-val'].textContent = Math.round(v * 100) + '%';
        this.style.setProperty('--fill', ((v - 0.85) / (1.4 - 0.85) * 100) + '%');
        applyWidgetStyle();
      });
      D['set-scale'].addEventListener('change', function () {
        apiCall('saveSettings', null, state.settings);
      });
    }
    var hotkeyInput = D['set-hotkey'];
    hotkeyInput.addEventListener('keydown', function (event) {
      if (event.key === 'Enter') {
        event.preventDefault();
        applyHotkey(this.value);
      }
    });
    hotkeyInput.addEventListener('blur', function () { applyHotkey(this.value); });
    D['btn-quit'].addEventListener('click', function () {
      if (!window.confirm('确定退出 光影工作志？')) return;
      apiCall('quit', null);
    });
    D['set-reset-pos'].addEventListener('click', async function () {
      if (typeof bridge.resetWidgetPosition === 'function') {
        try { await bridge.resetWidgetPosition(); } catch (e) { /* 忽略 */ }
      }
      showToast('已复位挂件位置');
    });
    if (D['check-update']) {
      D['check-update'].addEventListener('click', function () { checkForUpdate(); });
    }

    // Esc 关弹窗 / 菜单 / 命令面板
    document.addEventListener('keydown', function (event) {
      if (event.key !== 'Escape') return;
      if (D['palette'] && !D['palette'].hidden) {
        closePalette();
      } else if (D['w-menu'] && !D['w-menu'].hidden) {
        D['w-menu'].hidden = true;
        D['w-more'].setAttribute('aria-expanded', 'false');
        D['w-more'].focus();
      } else if (!D['task-editor'].hidden) {
        closeEditor();
      } else if (!D['settings-modal'].hidden) {
        closeSettings();
      }
    });

    // 离开前尽量落盘
    window.addEventListener('blur', function () {
      flushDailySave();
      flushWeeklyPlan();
    });
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) {
        flushDailySave();
        flushWeeklyPlan();
      }
    });

    // v2.6 自动更新：接收主进程推送的更新状态并提示
    if (typeof bridge.onUpdate === 'function') {
      bridge.onUpdate(function (p) {
        if (p && p.message) showToast(p.message, p.type || 'info');
      });
    }
  }

  /* ============ 启动 ============ */

  // 专注会话缓存：写入 state.focusSessions，周报页停留时顺带重绘
  async function refreshFocusSessions() {
    if (typeof bridge.getFocusSessions !== 'function') return;
    try {
      const list = await bridge.getFocusSessions();
      state.focusSessions = Array.isArray(list) ? list : [];
      if (state.tab === 'weekly') renderWeekly();
    } catch (err) {
      console.warn('[光影] 读取专注会话失败', err);
    }
  }

  function subscribeBridge() {
    if (typeof bridge.onSyncStatus === 'function') {
      bridge.onSyncStatus(function (s) {
        if (!s) return;
        if (s.state) {
          state.syncState = s.state;
          if (s.state === 'paused') {
            state.settings.syncPaused = true;
          } else if (s.state === 'idle') {
            state.settings.syncPaused = false;
          } else if (s.state === 'synced') {
            state.syncError = '';
            state.settings.syncPaused = false;
            if (s.lastSyncAt) state.lastSyncAt = s.lastSyncAt;
          } else if (s.state === 'error') {
            state.syncError = s.error || '同步失败';
          }
          state.syncPending = (typeof s.pending === 'number') ? s.pending : 0;
        } else if (typeof s.ok === 'boolean') {
          // 兼容旧格式（理论上已不再产生）
          if (s.ok) {
            state.syncState = 'synced';
            state.syncError = '';
            if (!state.lastSyncAt) state.lastSyncAt = Date.now();
          } else {
            state.syncState = 'error';
            state.syncError = s.error || '同步失败';
          }
        }
        renderSyncArea();
      });
    }

    // 冲突提示：纯客户端检测到的「未确认本地改动被另一台设备覆盖」
    if (typeof bridge.onDataStatus === 'function') {
      bridge.onDataStatus(applyDataStatus);
    }
    if (typeof bridge.getDataStatus === 'function') {
      bridge.getDataStatus().then(applyDataStatus).catch(function () {});
    }
    if (typeof bridge.onSyncConflict === 'function') {
      bridge.onSyncConflict(function (info) {
        if (!info) return;
        loadConflicts();
        var key = (info.type || '') + ':' + (info.key || '');
        // 同一冲突 60s 内只提示一次，避免 30s 轮询重复打扰
        if (!conflictThrottle.shouldNotify(key)) return;
        showToast('「' + (info.title || '条目') + '」已被另一台设备更新', 'warn');
      });
    }
    loadConflicts();
    if (typeof bridge.onRefresh === 'function') {
      bridge.onRefresh(async function () {
        try {
          // 数据可能被外部整份替换（备份恢复）或回写（冲突恢复）：三类都重载
          state.settings = mergeSettings(await apiCall('loadSettings', state.settings));
          state.tasks = normalizeTasks(await apiCall('loadTasks', state.tasks));
          state.logs = (await apiCall('loadLogs', state.logs)) || {};
          state.today = TM.todayString();
          renderHeader();
          renderTasks();
          renderWidget();
          renderDaily();
          renderWeekly();
          if (D['settings-modal'] && !D['settings-modal'].hidden) renderSettings();
          await loadConflicts();
        } catch (err) {
          console.error('[光影] 刷新失败', err);
        }
      });
    }
    if (typeof bridge.onOpenTab === 'function') bridge.onOpenTab(openView);

    // 天气挂件：先订阅广播，再拉初始状态（窗口未就绪时早先的广播会丢，靠这里补）；
    // 默认关闭时视图保持 hidden，weather.get 只读缓存，不联网。
    if (bridge.weather) {
      if (typeof bridge.weather.onState === 'function') {
        bridge.weather.onState(function (s) { weatherView.render(s); });
      }
      if (typeof bridge.weather.get === 'function') {
        bridge.weather.get().then(function (s) { weatherView.render(s); }).catch(function () {});
      }
    }

    // 专注结束：把一段进展追加进当天日报（失败只告警，不影响计时）
    if (bridge.onFocusCompleted) {
      bridge.onFocusCompleted(function (p) {
        const mins = Math.max(1, Math.round((p.durationMs || 0) / 60000));
        const line = '· 专注 ' + mins + ' 分钟' + (p.taskTitle ? '：' + p.taskTitle : '');
        appendProgressLine(line).catch(function (err) { console.warn('[光影] 写专注日报失败', err); });
        refreshFocusSessions();
      });
    }

    // 启动时先拉一次会话缓存（周报专注统计依赖 state.focusSessions）
    refreshFocusSessions();
  }

  return { bindEvents, subscribeBridge };
}
