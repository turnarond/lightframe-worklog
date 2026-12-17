/* 光影工作志 · 渲染层
   纯原生 JS，无框架。所有 IPC 调用都包在 try/catch 里：
   任何一步失败只弹一条短提示，界面本身不崩。 */
import { WEEKDAYS, pad2, mmdd, weekdayOf, dateLongCN } from './dateUtils.mjs';
import { createToast, createThrottle } from './toast.mjs';
import { mergeSettings as mergeSettingsRaw } from './settingsMerge.mjs';
import { createIpcBridge } from './ipcBridge.mjs';
import { createDaily } from './daily.mjs';
import { createWeekly } from './weekly.mjs';
import { fmtBackupTime, backupStatusText, backupItemMeta, corruptKeys, corruptText } from './backupDisplay.mjs';
import { clockText, headerDateText, pinButtonAttrs, validTab, categoryFallback } from './headerDisplay.mjs';
import { conflictTypeLabel, rowSummary } from './conflictStore.mjs';
import { createCalendarView } from './calendarView.mjs';
import { createComposeView } from './composeView.mjs';
import { createTaskView } from './taskView.mjs';
import { createDailyView } from './dailyView.mjs';
import { createWeeklyView } from './weeklyView.mjs';
import { createUsageView } from './usageView.mjs';
import { createSyncView } from './syncView.mjs';
import { createSettingsView } from './settingsView.mjs';
import { createWidgetView } from './widgetView.mjs';
import { createBackupView } from './backupView.mjs';
import { createPaletteView } from './paletteView.mjs';
import { createAppEvents } from './appEvents.mjs';
import { parseQuickInput } from './quickParse.mjs';
import { appendPathsToDetails } from './captureInput.mjs';
import { buildCommands, rankCommands } from './commandPalette.mjs';
import { shouldShowDailyPrompt } from './engagement.mjs';
import { applyDayRollover } from './dayRollover.mjs';

(function () {
  'use strict';

  var TM = window.TaskModel;
  var RP = window.Report;
  var DC = window.DefaultCategories;
  var SC = window.SyncCode;
  var Editor = window.Editor || { autoBulletOnEnter: function (v, c) { return { value: v, caret: c }; }, cleanDetails: function (t) { return (t || '').trim(); } };
  var bridge = window.api || {};

  if (!TM || !RP || !DC || !SC) {
    document.addEventListener('DOMContentLoaded', function () {
      document.body.textContent = '核心模块加载失败，请检查 taskModel / report / defaultCategories / syncCode。';
    });
    return;
  }

  // 分组顺序与圆点样式（与 SPEC §4 一致）
  var GROUP_DEFS = [
    { key: 'overdue', name: '逾期', dot: 'over' },
    { key: 'today', name: '今天', dot: 'today' },
    { key: 'upcoming', name: '即将到来', dot: 'soon' },
    { key: 'unscheduled', name: '未安排', dot: 'none' },
    { key: 'done', name: '已完成', dot: 'done' }
  ];

  // 设置读取失败时的兜底（与 SPEC §3 默认值一致）
  var DEFAULT_SETTINGS = {
    categories: DC.slice(),
    lastCategory: DC[0],
    launchAtLogin: true,
    alwaysOnTop: true,
    closeToTray: true,
    morningReminder: true,
    hotkey: 'Ctrl+Shift+Space',
    weeklyPlans: {},
    syncCode: '',
    serverUrl: '',
    widget: {
      opacity: 0.9,
      blur: 14,
      scale: 1,
      expanded: false,
      rect: null
    }
  };

  var API_LABEL = {
    loadSettings: '读取设置',
    saveSettings: '保存设置',
    loadTasks: '读取任务',
    saveTasks: '保存任务',
    loadLogs: '读取日志',
    saveLogs: '保存日志',
    copyText: '复制',
    quit: '退出',
    setAlwaysOnTop: '置顶',
    setLaunchAtLogin: '开机自启',
    getVersion: '读取版本',
    checkUpdate: '检查更新'
  };

  var state = {
    settings: null,
    syncError: '',
    lastSyncAt: '',
    syncState: '',        // configuring | offline | syncing | synced | error
    syncPending: 0,       // 待推送本地改动条数
    conflicts: [],        // 同步冲突快照（conflicts.json）
    qaAttachments: [],    // 速记条拖入的文件/文件夹路径（提交时写入任务详情）
    paletteIndex: 0,      // 命令面板当前选中项
    paletteItems: [],     // 命令面板当前候选
    paletteReturn: null,  // 命令面板打开前的焦点元素
    tasks: [],
    logs: {},
    today: TM.todayString(),
    tab: 'task',
    calYear: 0,
    calMonth: 0,
    dailyDate: '',
    weekStart: '',
    addPriority: 'mid',
    viewDay: '',          // 唯一的「当前查看日」：驱动挂件列表、日历选中态与任务 Tab 筛选
    weekAnchor: '',       // 收起态周视图的锚点（周一所在那周）
    doneGroupOpen: false  // 已完成分组开合状态，跨重渲染保留
  };

  var D = {};            // DOM 缓存
  var tabs = [];
  var sections = {};

  /* ============ 小工具 ============ */

  function $(id) { return document.getElementById(id); }

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (key) {
        var value = attrs[key];
        if (value === null || value === undefined) return;
        if (key === 'class') node.className = value;
        else if (key === 'text') node.textContent = value;
        else if (key === 'value') node.value = value;
        else node.setAttribute(key, value);
      });
    }
    (children || []).forEach(function (child) {
      if (child === null || child === undefined) return;
      node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
    });
    return node;
  }

  function clear(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function findIndex(id) {
    for (var i = 0; i < state.tasks.length; i++) {
      if (state.tasks[i].id === id) return i;
    }
    return -1;
  }

  /* ============ 提示（逻辑在 src/toast.mjs） ============ */

  var toast = createToast({ getNode: () => D.toast, document: document });
  function showToast(message, kind, action) { toast.showToast(message, kind, action); }
  // 同步冲突轮询去重：同一冲突 60s 内只提示一次
  var conflictThrottle = createThrottle({ windowMs: 60000 });

  /* ============ IPC 包装（逻辑在 src/ipcBridge.mjs） ============ */

  var ipc = createIpcBridge({
    bridge: bridge,
    showToast: showToast,
    API_LABEL: API_LABEL,
    createWriter: window.ApiWrite && window.ApiWrite.createWriter
  });
  function apiCall(method, fallback) {
    return ipc.apiCall.apply(ipc, arguments);
  }
  var writeApi = ipc.writeApi;
  function copyText(text, okMessage) { return ipc.copyText(text, okMessage); }

  // 使用度计数只是统计，不阻塞主流程；失败静默丢弃，不产生 console.error
  function markUsage(type) {
    if (typeof bridge.markUsage !== 'function') return Promise.resolve();
    try {
      var result = bridge.markUsage(type);
      if (result && typeof result.then === 'function') return result.catch(function () {});
      return Promise.resolve();
    } catch (e) { return Promise.resolve(); }
  }

  /* ============ 设置读写 ============ */

  function mergeSettings(raw) {
    return mergeSettingsRaw(raw, DEFAULT_SETTINGS);
  }

  async function persistSettings() {
    return writeApi('saveSettings', state.settings);
  }

  async function patchSettings(partial) {
    state.settings = Object.assign({}, state.settings, partial);
    await persistSettings();
  }

  /* ============ 渲染 · 顶栏与 Tab ============ */

  function renderHeader() {
    state.today = TM.todayString();
    if (D['head-date']) D['head-date'].textContent = headerDateText(state.today);
  }

  // 顶栏实时时钟（HH:MM），每秒刷新一次；分钟变化时重算日终条（17:00 后才可能出现）
  var lastClockMinute = '';
  var dayRolloverBusy = false;

  // 跨天滚动是异步的（先落盘旧今天的日报），用 busy 标记防止下一秒的重叠触发
  async function rolloverDayOnce() {
    if (dayRolloverBusy) return;
    dayRolloverBusy = true;
    try {
      var changed = await applyDayRollover({
        today: TM.todayString(),
        state: state,
        flushDailySave: flushDailySave
      });
      if (!changed) return;
      renderHeader();
      renderTasks();
      renderWidget();
      renderDailyNudge();
      if (state.tab === 'daily') renderDaily();
    } finally {
      dayRolloverBusy = false;
    }
  }

  function tickClock() {
    var text = clockText(new Date());
    if (D['head-clock']) D['head-clock'].textContent = text;
    if (D['w-clock']) D['w-clock'].textContent = text;
    if (dayRolloverBusy) return;
    if (TM.todayString() !== state.today) {
      lastClockMinute = text;
      rolloverDayOnce().catch(function (err) {
        console.error('[光影] 跨天刷新失败', err);
      });
      return;
    }
    if (text !== lastClockMinute) {
      lastClockMinute = text;
      renderDailyNudge();
    }
  }

  function startClock() {
    tickClock();
    setInterval(tickClock, 1000);
  }

  function renderPinButton() {
    if (!D['btn-pin']) return;
    var attrs = pinButtonAttrs(state.settings.alwaysOnTop);
    D['btn-pin'].setAttribute('aria-pressed', attrs.ariaPressed);
    D['btn-pin'].setAttribute('title', attrs.title);
  }

  async function togglePin() {
    if (!D['btn-pin']) return;
    var next = !state.settings.alwaysOnTop;
    state.settings.alwaysOnTop = next;
    await apiCall('setAlwaysOnTop', null, next);
    await persistSettings();
    renderPinButton();
    showToast(next ? '窗口已置顶' : '已取消置顶');
  }

  function applyTabUI() {
    tabs.forEach(function (btn) {
      var on = btn.getAttribute('data-tab') === state.tab;
      btn.setAttribute('aria-selected', String(on));
      btn.tabIndex = on ? 0 : -1;
    });
    Object.keys(sections).forEach(function (key) {
      sections[key].hidden = key !== state.tab;
    });
  }

  async function switchTab(name) {
    if (!validTab(name)) return;
    // 切走之前先把待保存的输入落盘，避免丢字
    await flushDailySave();
    await flushWeeklyPlan();
    state.tab = name;
    applyTabUI();
    if (name === 'task') {
      renderTasks();
      renderWidget();
    } else if (name === 'daily') {
      renderDaily();
    } else {
      renderWeekly();
    }
    D['app-main'].scrollTop = 0;
  }

  // 从收起态一步进入某个视图：先展开面板，再切 Tab。
  // 手柄快捷入口与托盘/主进程的 open-tab 共用，避免「点了没反应」。
  async function openView(tab) {
    if (tab === 'quickadd') {
      if (!state.settings.widget.expanded) await toggleExpand();
      await switchTab('task');
      if (D['qa-title']) D['qa-title'].focus();
      return;
    }
    if (!validTab(tab)) return;
    if (!state.settings.widget.expanded) await toggleExpand();
    await switchTab(tab);
  }

  /* ============ 渲染 · 速记条（逻辑在 src/composeView.mjs） ============ */
  var compose = createComposeView({
    getState: function () { return state; },
    D: D,
    TM: TM,
    el: el,
    clear: clear,
    parseQuickInput: parseQuickInput,
    appendPathsToDetails: appendPathsToDetails,
    showToast: showToast,
    writeApi: writeApi,
    persistSettings: persistSettings,
    categoryFallback: categoryFallback,
    markUsage: markUsage,
    refreshUsageSummaryIfOpen: refreshUsageSummaryIfOpen,
    renderTasks: renderTasks,
    renderWidget: renderWidget,
    paintQaDateTrigger: function () { if (qaDateTrigger) qaDateTrigger._paint(); },
    document: document
  });

  function renderCategorySelect() { return compose.renderCategorySelect(); }
  function renderPriorityButtons() { return compose.renderPriorityButtons(); }
  function onPriorityClick(event) { return compose.onPriorityClick(event); }
  function syncQuickDate() { return compose.syncQuickDate(); }
  function renderQuickParse() { return compose.renderQuickParse(); }
  async function handleAdd(event) { return compose.handleAdd(event); }

  /* ============ 渲染 · 任务列表 ============ */

  function renderFilterBar() {
    var bar = D['filter-bar'];
    // viewDay === today 表示「不额外筛选」；选了别的日子才显示筛选条
    if (!state.viewDay || state.viewDay === state.today) {
      bar.hidden = true;
      return;
    }
    bar.hidden = false;
    D['filter-text'].textContent = '筛选：' + TM.formatDateCN(state.viewDay);
  }

  // 单一日期状态：viewDay 同时驱动挂件今日列表、日历选中态与任务 Tab 筛选。
  // 回到今天即清除筛选，不再有第二份日期状态。
  function setViewDay(dateStr) {
    state.viewDay = dateStr || state.today;
    syncQuickDate();
    renderTasks();
    renderWidget();
  }

  /* ============ 任务列表与详情编辑器（逻辑在 src/taskView.mjs） ============ */
  var taskView = createTaskView({
    getState: function () { return state; },
    D: D,
    TM: TM,
    el: el,
    clear: clear,
    findIndex: findIndex,
    GROUP_DEFS: GROUP_DEFS,
    createDateTrigger: createDateTrigger,
    paintTeDateTrigger: function () { if (teDateTrigger) teDateTrigger._paint(); },
    renderHeader: renderHeader,
    renderFilterBar: renderFilterBar,
    renderDailySummary: renderDailySummary,
    renderWeekly: renderWeekly,
    renderWidget: renderWidget,
    writeApi: writeApi,
    showToast: showToast,
    markUsage: markUsage,
    refreshUsageSummaryIfOpen: refreshUsageSummaryIfOpen,
    Editor: Editor,
    renderMarkdown: function (src) { return window.api.renderMarkdown(src); }
  });

  function buildTaskRow(task) { return taskView.buildTaskRow(task); }
  function renderTasks() { return taskView.renderTasks(); }
  function toggleTask(id) { return taskView.toggleTask(id); }
  function updateTask(id, patch) { return taskView.updateTask(id, patch); }
  function deleteTask(id) { return taskView.deleteTask(id); }
  function openEditor(id) { return taskView.openEditor(id); }
  function closeEditor() { return taskView.closeEditor(); }
  async function saveEditor() { return taskView.saveEditor(); }
  async function deleteFromEditor() { return taskView.deleteFromEditor(); }
  function onDetailsKeydown(event) { return taskView.onDetailsKeydown(event); }

  /* ============ 渲染 · 迷你月历（挂件唯一月历，逻辑在 src/calendarView.mjs） ============ */
  var calendar = createCalendarView({
    getState: function () { return state; },
    D: D,
    TM: TM,
    el: el,
    clear: clear,
    pad2: pad2,
    mmdd: mmdd,
    document: document,
    window: window,
    renderWidget: renderWidget,
    setViewDay: setViewDay,
    switchTab: switchTab,
    openNewTask: openNewTask
  });

  function shiftMonth(delta) { return calendar.shiftMonth(delta); }
  function weekDates(anchorStr) { return calendar.weekDates(anchorStr); }
  function shiftWeek(delta) { return calendar.shiftWeek(delta); }
  function monthCellsMonFirst(year, month) { return calendar.monthCellsMonFirst(year, month); }
  function closeDatePopover() { return calendar.closeDatePopover(); }
  function openDatePopover(anchor, currentISO, onPick) { return calendar.openDatePopover(anchor, currentISO, onPick); }
  function createDateTrigger(getVal, setVal, opts) { return calendar.createDateTrigger(getVal, setVal, opts); }
  function setupDateFields() {
    var triggers = calendar.setupDateFields();
    qaDateTrigger = triggers.qa;
    teDateTrigger = triggers.te;
  }
  function renderWidgetCalendar() { return calendar.renderWidgetCalendar(); }
  function onWidgetDayClick(dateStr) { return calendar.onWidgetDayClick(dateStr); }

  /* ============ 挂件渲染（逻辑在 src/widgetView.mjs） ============ */
  var widgetView = createWidgetView({
    getState: function () { return state; },
    D: D,
    el: el,
    clear: clear,
    TM: TM,
    mmdd: mmdd,
    weekdayOf: weekdayOf,
    openEditor: openEditor,
    renderWidgetCalendar: renderWidgetCalendar,
    renderDailyNudge: renderDailyNudge,
    syncQuickDate: syncQuickDate,
    bridge: bridge,
    apiCall: apiCall,
    document: document
  });
  function renderWidgetToday() { return widgetView.renderWidgetToday(); }
  function renderWidget() { return widgetView.renderWidget(); }
  function applyWidgetStyle() { return widgetView.applyWidgetStyle(); }
  async function toggleExpand() { return widgetView.toggleExpand(); }

  var teDateTrigger = null;
  var qaDateTrigger = null;

  // 2.5.1：按内容高度自适应窗口（临时放开 body 高度量出真实内容高度）
  function fitWidgetHeight() { return widgetView.fitWidgetHeight(); }
  function openNewTask(dueDate) { return widgetView.openNewTask(dueDate); }

  /* ============ 渲染 · 日报（逻辑在 src/daily.mjs） ============ */

  function setSaveHint(node, text, saved) {
    node.textContent = text;
    node.classList.toggle('saved', !!saved);
  }

  var daily = createDaily({
    getState: () => state, getD: () => D, RP: RP, el: el, clear: clear,
    dateLongCN: dateLongCN, writeApi: writeApi, copyText: copyText,
    showToast: showToast, document: document,
    markUsage: markUsage, onSaved: onDailySaved
  });
  /* ============ 日报与日终条（逻辑在 src/dailyView.mjs） ============ */
  var dailyView = createDailyView({
    getState: function () { return state; },
    D: D,
    daily: daily,
    fitWidgetHeight: fitWidgetHeight,
    shouldShowDailyPrompt: shouldShowDailyPrompt,
    bridge: bridge,
    document: document,
    now: function () { return new Date(); }
  });

  function renderDailySummary() { return dailyView.renderDailySummary(); }
  function renderDaily() { return dailyView.renderDaily(); }
  function scheduleDailySave() { return dailyView.scheduleDailySave(); }
  function flushDailySave() { return dailyView.flushDailySave(); }
  function goDaily(dateStr) { return dailyView.goDaily(dateStr); }
  function copyDaily() { return dailyView.copyDaily(); }
  function renderDailyNudge() { return dailyView.renderDailyNudge(); }
  async function saveInlineDaily() { return dailyView.saveInlineDaily(); }
  function onDailySaved() { return dailyView.onDailySaved(); }
  function dismissDailyNudge() { return dailyView.dismissDailyNudge(); }

  /* ============ 渲染 · 周报（逻辑在 src/weekly.mjs） ============ */

  var weekly = createWeekly({
    getState: () => state, getD: () => D, RP: RP, TM: TM,
    el: el, clear: clear, mmdd: mmdd, persistSettings: persistSettings,
    copyText: copyText, showToast: showToast, setSaveHint: setSaveHint,
    document: document
  });
  var weeklyView = createWeeklyView({ weekly: weekly });
  function renderWeekly() { return weeklyView.renderWeekly(); }
  function scheduleWeeklyPlanSave() { return weeklyView.scheduleWeeklyPlanSave(); }
  function flushWeeklyPlan() { return weeklyView.flushWeeklyPlan(); }
  function goWeek(delta) { return weeklyView.goWeek(delta); }
  function copyWeekly() { return weeklyView.copyWeekly(); }

  /* ============ 设置弹窗 ============ */

  function renderVersion() {
    if (!D['app-version']) return;
    D['app-version'].textContent = 'v' + (state.appVersion || '…');
    if (!state.appVersionFetched) {
      state.appVersionFetched = true;
      apiCall('getVersion', null).then(function (v) {
        if (!v) { if (D['app-version']) D['app-version'].textContent = 'v—'; return; }
        state.appVersion = v;
        if (D['app-version']) D['app-version'].textContent = 'v' + v;
      });
    }
  }

  function checkForUpdate() {
    apiCall('checkUpdate', { available: false, message: '检查更新失败，请稍后重试' }).then(function (res) {
      var msg = (res && res.message) ? res.message : '已是最新版本';
      showToast(msg, res && res.available ? 'ok' : 'info');
    });
  }

  /* ============ 数据与备份（逻辑在 src/backupView.mjs） ============ */
  var backupView = createBackupView({
    getState: function () { return state; },
    D: D,
    el: el,
    clear: clear,
    apiCall: apiCall,
    window: window,
    showToast: showToast,
    mergeSettings: mergeSettings,
    normalizeTasks: normalizeTasks,
    renderHeader: renderHeader,
    renderTasks: renderTasks,
    renderWidget: renderWidget,
    renderDaily: renderDaily,
    renderWeekly: renderWeekly,
    renderSettings: renderSettings,
    applyWidgetStyle: applyWidgetStyle,
    renderSyncArea: renderSyncArea,
    backupStatusText: backupStatusText,
    fmtBackupTime: fmtBackupTime,
    backupItemMeta: backupItemMeta,
    corruptKeys: corruptKeys,
    corruptText: corruptText
  });

  async function renderBackupArea() { return backupView.renderBackupArea(); }
  async function restoreBackup(id, item) { return backupView.restoreBackup(id, item); }
  async function exportBackup(id) { return backupView.exportBackup(id); }
  async function importBackupFile(file) { return backupView.importBackupFile(file); }
  async function reloadAllData() { return backupView.reloadAllData(); }
  function applyDataStatus(status) { return backupView.applyDataStatus(status); }

  /* ============ 设置页回访摘要（逻辑在 src/usageView.mjs） ============ */
  var usageView = createUsageView({ getD: () => D, bridge: bridge });
  function refreshUsageSummaryIfOpen() { return usageView.refreshUsageSummaryIfOpen(); }
  async function renderUsageSummary() { return usageView.renderUsageSummary(); }

  /* ============ 设置弹窗（逻辑在 src/settingsView.mjs） ============ */
  var settingsView = createSettingsView({
    getState: function () { return state; },
    D: D,
    el: el,
    clear: clear,
    renderVersion: renderVersion,
    renderSyncArea: renderSyncArea,
    renderBackupArea: renderBackupArea,
    renderUsageSummary: renderUsageSummary,
    loadConflicts: loadConflicts,
    renderCategorySelect: renderCategorySelect,
    persistSettings: persistSettings,
    showToast: showToast,
    apiCall: apiCall,
    defaultHotkey: DEFAULT_SETTINGS.hotkey
  });
  function renderSettings() { return settingsView.renderSettings(); }

  // ---------- 多设备同步 / 冲突中心（逻辑在 src/syncView.mjs） ----------
  var syncView = createSyncView({
    getState: function () { return state; },
    D: D,
    SC: SC,
    apiCall: apiCall,
    bridge: bridge,
    copyText: copyText,
    persistSettings: persistSettings,
    showToast: showToast,
    document: document,
    window: window,
    conflictTypeLabel: conflictTypeLabel,
    rowSummary: rowSummary
  });

  function fmtTime(ts) { return syncView.fmtTime(ts); }
  function syncStatusText() { return syncView.syncStatusText(); }
  function renderSyncArea() { return syncView.renderSyncArea(); }
  async function onManualSync() { return syncView.onManualSync(); }
  async function applySyncCode() { return syncView.applySyncCode(); }
  function generateSyncCode() { return syncView.generateSyncCode(); }
  async function copySyncCode() { return syncView.copySyncCode(); }
  async function clearSyncCode() { return syncView.clearSyncCode(); }
  function conflictTime(ts) { return syncView.conflictTime(ts); }
  function renderConflictArea() { return syncView.renderConflictArea(); }
  async function loadConflicts() { return syncView.loadConflicts(); }
  async function restoreConflict(id) { return syncView.restoreConflict(id); }
  async function ignoreConflict(id) { return syncView.ignoreConflict(id); }
  async function clearConflicts() { return syncView.clearConflicts(); }

  // ---------- 命令面板（Ctrl+K，逻辑在 src/paletteView.mjs） ----------
  var paletteView = createPaletteView({
    getState: function () { return state; },
    D: D,
    document: document,
    actions: {
      switchTab: switchTab,
      setViewDay: setViewDay,
      openSettings: openSettings,
      toggleExpand: toggleExpand,
      openEditor: openEditor
    }
  });
  function paletteCommands() { return paletteView.paletteCommands(); }
  function renderPalette() { return paletteView.renderPalette(); }
  function openPalette() { return paletteView.openPalette(); }
  function closePalette() { return paletteView.closePalette(); }
  function runPalette(cmd) { return paletteView.runPalette(cmd); }

  function openSettings() { return settingsView.openSettings(); }
  function closeSettings() { return settingsView.closeSettings(); }
  async function addCategory() { return settingsView.addCategory(); }
  async function removeCategory(name) { return settingsView.removeCategory(name); }
  async function applyHotkey(rawValue) { return settingsView.applyHotkey(rawValue); }

  /* ============ 事件绑定 ============ */

  function bindEvents() { return appEvents.bindEvents(); }
  function setupMdField(textareaId) {
    var ta = D[textareaId];
    if (!ta) return;
    var preview = document.getElementById(textareaId + '-md');
    var btn = document.querySelector('.md-toggle[data-target="' + textareaId + '"]');
    if (!preview || !btn) return;

    function toEdit() {
      ta.hidden = false; preview.hidden = true; btn.textContent = '预览';
    }
    function toPreview() {
      var src = ta.value;
      if (!src.trim()) {
        preview.innerHTML = '<p class="md-empty">（空）</p>';
      } else {
        var html = window.api.renderMarkdown(src);
        preview.innerHTML = (html && html.trim()) ? html : '<p class="md-empty">（空）</p>';
      }
      ta.hidden = true; preview.hidden = false; btn.textContent = '编辑';
    }

    toEdit();                                 // 默认编辑态
    btn.addEventListener('click', function () {
      if (ta.hidden) toEdit(); else toPreview();
    });
    ta._resetMd = toEdit;                     // 打开任务详情时复位为编辑态
  }
  function setupMarkdownFields() {
    ['te-details', 'daily-progress', 'daily-issues', 'daily-plan', 'weekly-plan'].forEach(setupMdField);
  }

  async function init() {
    cacheDom();
    initDates();
    await loadAll();

    bindEvents();
    subscribeBridge();

    renderHeader();
    startClock();
    renderPinButton();
    renderCategorySelect();
    renderPriorityButtons();
    setupDateFields();
    renderTasks();
    renderWidget();
    renderDaily();
    renderWeekly();
    renderSettings();
    setupMarkdownFields();
    applyTabUI();

    // 桌面挂件：应用形态（透明/折叠）+ 初次渲染迷你月历与今日任务
    applyWidgetStyle();
    D['w-panel'].hidden = !state.settings.widget.expanded;
    // 若以展开态启动，月历应已在面板底部，避免被隐藏的挂件主区带走
    if (state.settings.widget.expanded && D['w-cal'] && D['panel-cal-slot']) {
      D['panel-cal-slot'].appendChild(D['w-cal']);
    }
    syncQuickDate();
    renderWidget();

    // 让入场动画在首屏渲染后启动。优先用 rAF 保证先绘制初始态；
    // 但后台/隐藏窗口下 rAF 可能被节流，故加 setTimeout 兜底，
    // 否则 body.ready 永不添加、首屏 .reveal 内容会停在 opacity:0。
    function markReady() { document.body.classList.add('ready'); }
    requestAnimationFrame(function () { requestAnimationFrame(markReady); });
    setTimeout(markReady, 300);

    // 主进程若未在启动时恢复置顶状态，这里补一次（失败也不影响使用）
    if (state.settings.alwaysOnTop) apiCall('setAlwaysOnTop', null, true);
  }

  function cacheDom() {
    [
      'view-task', 'view-daily', 'view-weekly', 'app-main',
      'quickadd', 'qa-title', 'qa-category', 'qa-date', 'qa-priority', 'qa-parse',
      'filter-bar', 'filter-text', 'filter-clear',
      'task-groups',
      'daily-prev', 'daily-next', 'daily-today', 'daily-label',
      'daily-total', 'daily-summary', 'daily-ai', 'daily-progress', 'daily-issues', 'daily-plan',
      'daily-copy', 'daily-hint',
      'weekly-prev', 'weekly-next', 'weekly-this', 'weekly-label', 'weekly-total',
      'weekly-completed', 'weekly-progress', 'weekly-issues', 'weekly-plan',
      'weekly-overview', 'weekly-ai', 'weekly-copy', 'weekly-hint',
      'settings-modal', 'settings-close', 'settings-backdrop', 'settings-title',
      'cat-chips', 'cat-input', 'cat-add',
      'task-editor', 'te-title', 'te-category', 'te-priority', 'te-date', 'te-details',
      'te-save', 'te-cancel', 'te-delete', 'te-close', 'te-backdrop',
      'w-handle', 'w-clock', 'w-expand', 'w-tray', 'w-more', 'w-menu', 'w-quit', 'w-settings',
      'w-body', 'w-cal', 'panel-cal-slot', 'w-calTitle', 'w-prev', 'w-next', 'w-today', 'w-cal-grid', 'w-todayLabel',
      'w-todayCount', 'w-tlist', 'w-panel', 'w-dateBig', 'w-dateMeta', 'w-dateCount',
      'w-daily-nudge', 'w-daily-nudge-text', 'w-daily-progress', 'w-daily-save', 'w-daily-detail', 'w-daily-dismiss',
      'usage-summary',
      'set-launch', 'set-tray', 'set-morning-reminder', 'set-hotkey', 'set-capture-clipboard', 'set-reset-pos', 'set-opacity', 'set-opacity-val', 'set-scale', 'set-scale-val', 'btn-quit', 'toast',
      'palette', 'palette-backdrop', 'palette-input', 'palette-list',
      'app-version', 'check-update',
      'sync-block', 'sync-server', 'sync-code', 'sync-status',      'sync-apply', 'sync-generate', 'sync-copy', 'sync-clear', 'sync-now', 'sync-resume',
      'sync-health-state', 'sync-health-last', 'sync-health-pending', 'sync-health-error',
      'conflict-block', 'conflict-status', 'conflict-list', 'conflict-clear',
      'backup-block', 'backup-enabled', 'backup-status', 'backup-create', 'backup-import',
      'backup-open', 'backup-list', 'backup-file',
      'data-error', 'data-error-text', 'data-error-restore', 'data-error-export'
    ].forEach(function (id) {
      D[id] = $(id);
    });

    tabs = Array.prototype.slice.call(document.querySelectorAll('.tab'));
    sections = {
      task: D['view-task'],
      daily: D['view-daily'],
      weekly: D['view-weekly']
    };
    D.tabs = document.querySelector('.tabs');
  }

  function initDates() {
    state.today = TM.todayString();
    var parts = state.today.split('-');
    state.calYear = Number(parts[0]);
    state.calMonth = Number(parts[1]);
    state.viewDay = state.today;
    state.weekAnchor = state.today;
    state.dailyDate = state.today;
    state.weekStart = RP.weekStartOf(state.today);
  }

  function normalizeTasks(raw) {
    if (!Array.isArray(raw)) return [];
    return raw.map(TM.normalizeTask).filter(Boolean);
  }

  async function loadAll() {
    var results = await Promise.all([
      apiCall('loadSettings', null),
      apiCall('loadTasks', null),
      apiCall('loadLogs', null)
    ]);

    state.settings = mergeSettings(results[0]);
    state.tasks = normalizeTasks(results[1]);
    state.logs = results[2] && typeof results[2] === 'object' && !Array.isArray(results[2])
      ? results[2]
      : {};

    // 分类兜底：lastCategory 必须落在枚举内
    if (state.settings.categories.indexOf(state.settings.lastCategory) < 0) {
      state.settings.lastCategory = state.settings.categories[0];
    }
  }


  function subscribeBridge() { return appEvents.subscribeBridge(); }

  /* ============ v2.7 Markdown 渲染（预览切换） ============ */
  var appEvents = createAppEvents({
    getTabs: function () { return tabs; },
    D: D,
    RP: RP,
    TM: TM,
    addCategory: addCategory,
    apiCall: apiCall,
    applyDataStatus: applyDataStatus,
    applyHotkey: applyHotkey,
    applySyncCode: applySyncCode,
    applyWidgetStyle: applyWidgetStyle,
    bridge: bridge,
    checkForUpdate: checkForUpdate,
    clearConflicts: clearConflicts,
    clearSyncCode: clearSyncCode,
    closeEditor: closeEditor,
    closePalette: closePalette,
    closeSettings: closeSettings,
    conflictThrottle: conflictThrottle,
    copyDaily: copyDaily,
    copySyncCode: copySyncCode,
    copyWeekly: copyWeekly,
    daily: daily,
    deleteFromEditor: deleteFromEditor,
    dismissDailyNudge: dismissDailyNudge,
    flushDailySave: flushDailySave,
    flushWeeklyPlan: flushWeeklyPlan,
    generateSyncCode: generateSyncCode,
    goDaily: goDaily,
    goWeek: goWeek,
    handleAdd: handleAdd,
    importBackupFile: importBackupFile,
    loadConflicts: loadConflicts,
    mergeSettings: mergeSettings,
    normalizeTasks: normalizeTasks,
    onDetailsKeydown: onDetailsKeydown,
    onManualSync: onManualSync,
    onPriorityClick: onPriorityClick,
    openPalette: openPalette,
    openSettings: openSettings,
    openView: openView,
    patchSettings: patchSettings,
    persistSettings: persistSettings,
    renderBackupArea: renderBackupArea,
    renderDaily: renderDaily,
    renderHeader: renderHeader,
    renderPalette: renderPalette,
    renderQuickParse: renderQuickParse,
    renderSettings: renderSettings,
    renderSyncArea: renderSyncArea,
    renderTasks: renderTasks,
    renderWeekly: renderWeekly,
    renderWidget: renderWidget,
    restoreBackup: restoreBackup,
    runPalette: runPalette,
    saveEditor: saveEditor,
    saveInlineDaily: saveInlineDaily,
    scheduleDailySave: scheduleDailySave,
    scheduleWeeklyPlanSave: scheduleWeeklyPlanSave,
    setViewDay: setViewDay,
    shiftMonth: shiftMonth,
    shiftWeek: shiftWeek,
    showToast: showToast,
    state: state,
    switchTab: switchTab,
    tabs: tabs,
    toggleExpand: toggleExpand,
    weekly: weekly
  });

  document.addEventListener('DOMContentLoaded', function () {
    init().catch(function (err) {
      console.error('[光影] 初始化失败', err);
      if (window.InitError) window.InitError.showInitError(document, err);
    });
  });
})();
