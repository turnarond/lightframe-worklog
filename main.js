// main —— Electron 主进程：窗口、托盘、全局快捷键、提醒、数据 IPC
'use strict';

const path = require('node:path');
const fs = require('node:fs');
const fsp = require('node:fs').promises;
const {
  app,
  BrowserWindow,
  Tray,
  Menu,
  ipcMain,
  Notification,
  globalShortcut,
  clipboard,
  nativeImage,
  screen,
  net,
  dialog,
  shell
} = require('electron');

const {
  createTaskStore, createLogStore, createSettingsStore, createSyncMetaStore, createConflictStore,
  createUsageStore, createFocusStore, defaultSyncMeta, DEFAULT_SETTINGS
} = require('./src/store.js');
const { createBackupManager, shouldAutoBackup } = require('./src/backup.js');
const { createSyncBridge } = require('./src/syncBridge.js');
const { normalizeStartupSettings } = require('./src/startupSettings.js');
const SyncCode = require('./src/syncCode.js');
const { summarizeUsage, computeTodayStatus, formatTrayTooltip, buildTrayLabels } = require('./src/engagement.mjs');
const { pad2, todayString, hhmmString } = require('./main/timeUtils.mjs');
const { createReminders } = require('./main/reminders.mjs');
const { createTray, buildTrayTemplate, refreshTray } = require('./main/tray.mjs');
const { WIDGET_SIZE, buildMainWindowOptions, buildQuickAddOptions, buildFocusOptions } = require('./main/window.mjs');
const { registerWindowIpc } = require('./main/ipc-window.mjs');
const { registerAppIpc } = require('./main/ipc-app.mjs');
const { registerDataIpc } = require('./main/ipc-data.mjs');
const { registerEngagementIpc } = require('./main/ipc-engagement.mjs');
const { registerBackupIpc } = require('./main/ipc-backup.mjs');
const { registerSyncIpc } = require('./main/ipc-sync.mjs');
const { registerConflictIpc } = require('./main/ipc-conflicts.mjs');
const { createConflictService } = require('./main/conflicts.mjs');
const { registerFocusIpc } = require('./main/ipc-focus.mjs');
const { createFocus } = require('./main/focus.mjs');

// v2.6 自动更新：electron-updater 为可选依赖，未安装时优雅降级（检查更新走占位提示）
let autoUpdater = null;
try { autoUpdater = require('electron-updater').autoUpdater; } catch (e) { autoUpdater = null; }

function notifyUpdate(message, type) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('app:update-status', { message: message, type: type || 'info' });
  }
}
if (autoUpdater) {
  autoUpdater.autoDownload = true;
  autoUpdater.on('update-available', function (info) {
    notifyUpdate('发现新版本 v' + (info && info.version ? info.version : '') + '，正在后台下载…', 'info');
  });
  autoUpdater.on('update-not-available', function () {
    notifyUpdate('已是最新版本 v' + app.getVersion(), 'ok');
  });
  autoUpdater.on('update-downloaded', function () {
    notifyUpdate('更新已下载，重启后生效', 'ok');
  });
  autoUpdater.on('error', function (err) {
    notifyUpdate('检查更新失败：' + (err && err.message ? err.message : '未知错误'), 'error');
  });
}

const APP_ID = 'com.lightframe.worklog';
const ICON_PATH = path.join(__dirname, 'assets', 'icon.png');
const REMINDER_INTERVAL = 60 * 1000;

// ---------- 单实例 ----------
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

app.on('second-instance', function () {
  showMainWindow();
});

app.setAppUserModelId(APP_ID);

// ---------- 状态 ----------
let mainWindow = null;
let quickAddWindow = null;
// 专注小窗由 showFocusWindow 创建（Task 6）；此处先声明供状态广播使用
let focusWindow = null;
let focus = null;
let tray = null;
let reminderTimer = null;
let morningWarnDate = '';
let syncTimer = null;
let stores = null;
let syncBridge = null;
let syncMetaStore = null;
let conflictStore = null;
let conflictService = null;
let backupManager = null;
let usageStore = null;
let lastSyncState = { state: 'idle', pending: 0 };
let dataBusy = false;

const dataStatus = { tasks: null, logs: null, settings: null };

let settings = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
let tasksCache = [];
let logsCache = {};
let ready = false;

// ---------- 工具函数 ----------
function loadIcon() {
  try {
    if (fs.existsSync(ICON_PATH)) {
      const img = nativeImage.createFromPath(ICON_PATH);
      if (!img.isEmpty()) return img;
    }
  } catch (err) {
    console.warn('[icon] 读取图标失败：', err && err.message);
  }
  return nativeImage.createEmpty();
}

// ---------- 主窗口（桌面挂件形态） ----------
let rectSaveTimer = null;

function createMainWindow() {
  const rect = settings && settings.widget && settings.widget.rect;
  const size = (settings && settings.widget && settings.widget.expanded)
    ? WIDGET_SIZE.expanded
    : WIDGET_SIZE.collapsed;
  // 窗口配置由 main/window.mjs 生成并单测锁定：
  // contextIsolation=true / nodeIntegration=false / sandbox=false（preload 需加载 Markdown 依赖）
  const options = buildMainWindowOptions({
    iconPath: ICON_PATH,
    preloadPath: path.join(__dirname, 'preload.js'),
    settings: settings
  });

  mainWindow = new BrowserWindow(options);

  if (rect && typeof rect.x === 'number' && typeof rect.y === 'number') {
    try { mainWindow.setBounds({ x: rect.x, y: rect.y, width: size.width, height: size.height }); } catch (err) { /* 忽略 */ }
  }

  mainWindow.loadFile('index.html');
  // 应用内不做任何导航（拖入文件也不应替换界面）；外链一律交给 shell
  mainWindow.webContents.on('will-navigate', function (event) { event.preventDefault(); });
  mainWindow.setAlwaysOnTop(true);

  // 启动一律为普通可交互窗口；显式复位，防止任何历史路径遗留 OS 级鼠标穿透
  try { mainWindow.setIgnoreMouseEvents(false); } catch (err) { /* 忽略 */ }

  // 位置变化后落盘，下次启动回到原位
  mainWindow.on('moved', function () {
    if (!mainWindow || mainWindow.isDestroyed() || !settings.widget) return;
    const pos = mainWindow.getPosition();
    settings.widget.rect = { x: pos[0], y: pos[1] };
    if (rectSaveTimer) clearTimeout(rectSaveTimer);
    rectSaveTimer = setTimeout(persistSettings, 600);
  });

  mainWindow.on('close', function (e) {
    if (app.isQuitting) return;
    if (settings.closeToTray) {
      e.preventDefault();
      mainWindow.hide();
    }
  });

  mainWindow.on('closed', function () {
    mainWindow = null;
  });
}

function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createMainWindow();
  } else {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  }
  markUsage('open');
}

// 同步状态计入托盘 tooltip（模块内的 sendToMain 也会经过这里）
function refreshTrayStatus() {
  if (!tray) return;
  if (typeof tray.isDestroyed === 'function' && tray.isDestroyed()) return;
  try {
    const today = todayString();
    const status = computeTodayStatus(tasksCache, logsCache[today], today);
    refreshTray(tray, {
      tooltip: formatTrayTooltip(status, lastSyncState),
      labels: buildTrayLabels(status),
      buildMenu: makeTrayMenu
    });
  } catch (err) {
    console.warn('[tray] 刷新状态失败：', err && err.message);
  }
}

function sendToMain(channel, payload) {
  if (channel === 'sync:status') {
    lastSyncState = payload || {};
    refreshTrayStatus();
  }
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

// 专注状态同时推给主挂件与专注小窗（窗口不存在时跳过）
function broadcastFocus(channel, payload) {
  sendToMain(channel, payload);
  if (focusWindow && !focusWindow.isDestroyed()) {
    focusWindow.webContents.send(channel, payload);
  }
}

// ---------- 速记框 ----------
function showQuickAdd() {
  if (!quickAddWindow || quickAddWindow.isDestroyed()) {
    quickAddWindow = new BrowserWindow(buildQuickAddOptions({
      iconPath: ICON_PATH,
      preloadPath: path.join(__dirname, 'preload.js')
    }));

    quickAddWindow.loadFile('quick-add.html');
    // 速记窗同样禁止应用内导航
    quickAddWindow.webContents.on('will-navigate', function (event) { event.preventDefault(); });
    quickAddWindow.setMenu(null);

    quickAddWindow.once('ready-to-show', function () {
      if (!quickAddWindow || quickAddWindow.isDestroyed()) return;
      quickAddWindow.center();
      quickAddWindow.show();
      quickAddWindow.focus();
      markUsage('open');
    });

    // 失焦不在此处处理：由页面判断（原生下拉弹出时会短暂失焦）
    quickAddWindow.on('closed', function () {
      quickAddWindow = null;
    });
  } else {
    if (quickAddWindow.isMinimized()) quickAddWindow.restore();
    quickAddWindow.center();
    quickAddWindow.show();
    quickAddWindow.focus();
    markUsage('open');
  }
}

// ---------- 专注小窗 ----------
function showFocusWindow() {
  if (!focusWindow || focusWindow.isDestroyed()) {
    focusWindow = new BrowserWindow(buildFocusOptions({
      iconPath: ICON_PATH,
      preloadPath: path.join(__dirname, 'preload.js')
    }));
    focusWindow.loadFile('focus.html');
    focusWindow.webContents.on('will-navigate', function (event) { event.preventDefault(); });
    focusWindow.setMenu(null);
    focusWindow.once('ready-to-show', function () {
      if (!focusWindow || focusWindow.isDestroyed()) return;
      focusWindow.center();
      focusWindow.show();
      focusWindow.focus();
    });
    // 关闭 = 隐藏；只有真正退出应用时才销毁
    focusWindow.on('close', function (event) {
      if (!app.isQuitting && focusWindow) { event.preventDefault(); focusWindow.hide(); }
    });
    focusWindow.on('closed', function () { focusWindow = null; });
  } else {
    if (focusWindow.isMinimized()) focusWindow.restore();
    focusWindow.show();
    focusWindow.focus();
  }
}

// ---------- 托盘（逻辑在 main/tray.mjs） ----------
function makeTrayMenu(labels) {
  return Menu.buildFromTemplate(buildTrayTemplate({
    onShow: showMainWindow,
    onOpenTab: (tab) => { showMainWindow(); sendToMain('open-tab', tab); },
    onQuit: () => { app.isQuitting = true; app.quit(); },
    onQuickAdd: showQuickAdd,
    onOpenFocus: showFocusWindow,
    labels: labels
  }));
}

function initTray() {
  tray = createTray({
    Tray: Tray,
    Menu: Menu,
    loadIcon: loadIcon,
    getMainWindow: () => mainWindow,
    onShow: showMainWindow,
    onOpenTab: (tab) => { showMainWindow(); sendToMain('open-tab', tab); },
    onQuit: () => { app.isQuitting = true; app.quit(); },
    buildMenu: makeTrayMenu
  });
  refreshTrayStatus();
}

// ---------- 系统设置应用 ----------
function applyAlwaysOnTop(value) {
  const on = !!value;
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.setAlwaysOnTop(on);
}

function applyLoginItem(value) {
  try {
    app.setLoginItemSettings({
      openAtLogin: !!value,
      path: process.execPath
    });
  } catch (err) {
    console.warn('[login] 设置开机自启失败：', err && err.message);
  }
}

function registerHotkey(accelerator) {
  try {
    const key = typeof accelerator === 'string' && accelerator.trim()
      ? accelerator.trim()
      : DEFAULT_SETTINGS.hotkey;
    return globalShortcut.register(key, function () { showQuickAdd(); });
  } catch (err) {
    console.warn('[hotkey] 注册异常：', err && err.message);
    return false;
  }
}

/** 应用快捷键；失败则回退默认键，保证速记始终可用。返回 { key, ok } */
function applyHotkey(accelerator) {
  try {
    globalShortcut.unregisterAll();
  } catch (err) {
    /* 忽略 */
  }
  const key = typeof accelerator === 'string' && accelerator.trim()
    ? accelerator.trim()
    : DEFAULT_SETTINGS.hotkey;
  if (registerHotkey(key)) return { key: key, ok: true };

  console.warn('[hotkey] 注册失败（格式非法或已被占用）：', key);
  const fallback = DEFAULT_SETTINGS.hotkey;
  if (fallback !== key && registerHotkey(fallback)) return { key: fallback, ok: false };
  return { key: key, ok: false };
}

function applyAllSettings() {
  applyAlwaysOnTop(settings.alwaysOnTop);
  applyLoginItem(settings.launchAtLogin);
  const applied = applyHotkey(settings.hotkey);
  settings.hotkey = applied.key;
  refreshTrayStatus();
  return applied;
}

async function persistSettingsStrict() {
  if (!stores) throw new Error('存储尚未就绪');
  await stores.settings.save(settings);
}

// 后台设置写入（窗口移动、提醒去重）失败只记录；用户主动的同步/设置写入走 strict
function persistSettings() {
  return persistSettingsStrict().catch(function (err) {
    console.warn('[settings] 保存失败：', err && err.message);
    return false;
  });
}

// ---------- 使用度（仅本地计数：不同步、不进备份） ----------
function getUsageSummary() {
  return usageStore.load().then(function (data) {
    const today = todayString();
    return {
      last7: summarizeUsage(data.days, today, 7),
      last28: summarizeUsage(data.days, today, 28)
    };
  });
}

async function markUsage(type) {
  if (!usageStore) return false;
  try {
    await usageStore.mark(type, new Date());
    refreshTrayStatus();
    return true;
  } catch (err) {
    console.warn('[usage] 写入失败：', err && err.message);
    return false;
  }
}

// ---------- 提醒 ----------
function showToday() {
  showMainWindow();
  sendToMain('open-tab', 'task');
}

function notifyDaily(payload) {
  try {
    if (typeof Notification.isSupported === 'function' && !Notification.isSupported()) return false;
    const status = (payload && payload.status) || {};
    const parts = [];
    if (status.dueToday) parts.push('今日到期 ' + status.dueToday + ' 项');
    if (status.overdue) parts.push('逾期 ' + status.overdue + ' 项');
    if (status.dailyBlank) parts.push('日报还没写');
    // 稍后提醒不再带「稍后」动作，避免无限顺延
    const actions = [{ type: 'button', text: '打开今日' }];
    if (!payload || payload.kind !== 'snooze') actions.push({ type: 'button', text: '稍后 30 分钟' });
    const notification = new Notification({
      title: '每日回访',
      body: parts.join('；') || '回来看看今天的进展',
      actions: actions
    });
    notification.on('click', showToday);
    notification.on('action', function (_event, index) {
      if (index === 0) showToday();
      else if (index === 1 && payload && typeof payload.onSnooze === 'function') payload.onSnooze(30);
    });
    notification.show();
    return true;
  } catch (err) {
    console.warn('[notify] 日终提醒失败：', err && err.message);
    return false;
  }
}

function openQuickAdd() {
  showMainWindow();
  sendToMain('open-tab', 'quickadd');
}

// 专注完成/休息结束的系统通知（与日终、晨间提醒同一套 Notification 用法）
function notifyFocus(title, body) {
  try {
    if (typeof Notification.isSupported === 'function' && !Notification.isSupported()) return false;
    const notification = new Notification({ title: title, body: body });
    notification.show();
    return true;
  } catch (err) {
    console.warn('[notify] 专注提醒失败：', err && err.message);
    return false;
  }
}

function notifyMorning() {
  try {
    if (typeof Notification.isSupported === 'function' && !Notification.isSupported()) {
      const today = todayString();
      if (morningWarnDate !== today) {
        morningWarnDate = today;
        console.warn('[notify] 晨间提醒不可用：系统通知不受支持');
      }
      return false;
    }
    const notification = new Notification({
      title: '今日还没有任务',
      body: '花 30 秒记一条今天的任务？',
      actions: [{ type: 'button', text: '记一条' }]
    });
    notification.on('click', openQuickAdd);
    notification.on('action', function (_event, index) {
      if (index === 0) openQuickAdd();
    });
    notification.show();
    return true;
  } catch (err) {
    const today = todayString();
    if (morningWarnDate !== today) {
      morningWarnDate = today;
      console.warn('[notify] 晨间提醒失败：', err && err.message);
    }
    return false;
  }
}

// ---------- 多设备同步（同步码） ----------
async function updateLastSyncAt(ts) {
  if (!syncMetaStore) return;
  try {
    const m = await syncMetaStore.load();
    m.lastSyncAt = ts;
    await syncMetaStore.save(m);
  } catch (e) { /* 忽略持久化失败 */ }
}

// 冲突快照落盘失败只告警，绝不影响同步主流程
function captureConflict(info) {
  if (!conflictService) return;
  conflictService.capture(info).catch(function (err) {
    console.warn('[sync] 保存冲突快照失败：', err && err.message);
  });
}

async function runSync() {
  if (settings.syncPaused || dataBusy) {
    sendToMain('sync:status', { state: 'paused' });
    return;
  }
  if (!syncBridge || !settings.syncCode || !settings.serverUrl) return;
  // 离线：不静默清空状态，显式告知并附带待推送条数
  if (typeof net.isOnline === 'function' && !net.isOnline()) {
    let pending = 0;
    try { pending = await syncBridge.pendingCount(); } catch (e) { /* 忽略 */ }
    sendToMain('sync:status', { state: 'offline', pending: pending });
    return;
  }
  sendToMain('sync:status', { state: 'syncing' });
  try {
    await syncBridge.syncNow();
    const ts = Date.now();
    await updateLastSyncAt(ts);
    sendToMain('sync:status', { state: 'synced', lastSyncAt: ts, pending: 0 });
  } catch (err) {
    sendToMain('sync:status', { state: 'error', error: (err && err.message) || '同步失败' });
  }
}

function assertWritable(kind) {
  if (dataBusy) throw new Error('正在恢复数据，请稍候再试');
  const st = dataStatus[kind];
  if (!st || !st.corrupt) return;
  const err = new Error(kind === 'tasks' ? '任务数据损坏，请先从备份恢复'
    : kind === 'logs' ? '日报数据损坏，请先从备份恢复'
      : '设置数据损坏，请先从备份恢复');
  err.corrupt = true;
  throw err;
}

// ---------- IPC ----------
async function listFocusTasks() {
  const tasks = await stores.tasks.load();
  return tasks
    .filter(function (t) { return !t.deletedAt; })
    .map(function (t) { return { id: t.id, title: t.title }; });
}

function registerIpc() {
  // 数据类 IPC（tasks/logs/settings:load|save）见 main/ipc-data.mjs
  registerDataIpc({
    ipcMain: ipcMain,
    assertWritable: assertWritable,
    getTasks: () => tasksCache,
    setTasks: (v) => { tasksCache = v; },
    getLogs: () => logsCache,
    setLogs: (v) => { logsCache = v; },
    getSettings: () => settings,
    setSettings: (v) => { settings = v; },
    saveTasks: (list) => stores.tasks.save(list),
    saveLogs: (logs) => stores.logs.save(logs),
    persistSettingsStrict: persistSettingsStrict,
    applyAllSettings: applyAllSettings,
    getSyncBridge: () => syncBridge,
    onDataChanged: refreshTrayStatus
  });

  // 使用度 IPC（usage:*）与收起态日终条去重见 main/ipc-engagement.mjs
  registerEngagementIpc({
    ipcMain: ipcMain,
    markUsage: markUsage,
    getUsageSummary: getUsageSummary,
    getSettings: () => settings,
    persistSettings: persistSettingsStrict
  });

  // 同步类 IPC（sync:*）见 main/ipc-sync.mjs
  registerSyncIpc({
    ipcMain: ipcMain,
    assertWritable: assertWritable,
    SyncCode: SyncCode,
    getSettings: () => settings,
    persistSettingsStrict: persistSettingsStrict,
    getSyncBridge: () => syncBridge,
    runSync: runSync,
    sendToMain: sendToMain
  });

  // 冲突中心 IPC（conflicts:*）见 main/ipc-conflicts.mjs
  registerConflictIpc({
    ipcMain: ipcMain,
    conflictService: conflictService
  });

  // 专注番茄钟 IPC（focus:*）见 main/ipc-focus.mjs
  registerFocusIpc({
    ipcMain: ipcMain,
    focus: focus,
    openFocusWindow: function () { showFocusWindow(); },
    listTasks: listFocusTasks
  });

  // 备份类 IPC（backup:*）见 main/ipc-backup.mjs
  registerBackupIpc({
    ipcMain: ipcMain,
    backupManager: backupManager,
    stores: stores,
    syncMetaStore: syncMetaStore,
    defaultSyncMeta: defaultSyncMeta,
    normalizeSettings: normalizeStartupSettings,
    defaultSettings: () => JSON.parse(JSON.stringify(DEFAULT_SETTINGS)),
    getDataStatus: () => dataStatus,
    getSettings: () => settings,
    setSettings: (v) => { settings = v; },
    getTasks: () => tasksCache,
    setTasks: (v) => { tasksCache = v; },
    getLogs: () => logsCache,
    setLogs: (v) => { logsCache = v; },
    getDataBusy: () => dataBusy,
    setDataBusy: (v) => { dataBusy = v; },
    applyAllSettings: applyAllSettings,
    sendToMain: sendToMain,
    dialog: dialog,
    shell: shell,
    fsp: fsp,
    path: path,
    getUserData: () => app.getPath('userData'),
    onDataReplaced: () => (conflictService ? conflictService.clear() : Promise.resolve()),
    onTrayRefresh: refreshTrayStatus
  });

  // 窗口类 IPC（window:* / widget:* / app:open-tab）见 main/ipc-window.mjs
  registerWindowIpc({
    ipcMain: ipcMain,
    BrowserWindow: BrowserWindow,
    getMainWindow: () => mainWindow,
    showMainWindow: showMainWindow,
    sendToMain: sendToMain,
    getSettings: () => settings,
    getWorkArea: () => screen.getPrimaryDisplay().workAreaSize,
    persistSettings: persistSettings
  });

  // 应用类 IPC（data:status / app:*）见 main/ipc-app.mjs
  registerAppIpc({
    ipcMain: ipcMain,
    app: app,
    clipboard: clipboard,
    autoUpdater: autoUpdater,
    getDataStatus: () => dataStatus,
    getSettings: () => settings,
    applyAlwaysOnTop: applyAlwaysOnTop,
    applyLoginItem: applyLoginItem,
    applyHotkey: applyHotkey,
    persistSettings: persistSettings,
    sendToMain: sendToMain
  });
}

// ---------- 启动 ----------
async function bootstrap() {
  const userData = app.getPath('userData');

  backupManager = createBackupManager({
    dataDir: userData,
    backupDir: path.join(userData, 'backups'),
    appVersion: app.getVersion()
  });
  const beforeWrite = function () {
    if (dataBusy || !shouldAutoBackup(settings)) return Promise.resolve();
    return backupManager.beforeWrite('write');
  };

  stores = {
    tasks: createTaskStore(path.join(userData, 'tasks.json'), { beforeWrite: beforeWrite }),
    logs: createLogStore(path.join(userData, 'dailyLogs.json'), { beforeWrite: beforeWrite }),
    settings: createSettingsStore(path.join(userData, 'settings.json'), { beforeWrite: beforeWrite })
  };
  // 使用度独立文件：只记计数与时间，不参与同步、不进自动备份
  usageStore = createUsageStore(path.join(userData, 'usage.json'));

  // v3.0：本地 store 不变，新增 SyncEngine 桥接；登录后置 baseUrl/token 才会真正推送
  syncMetaStore = createSyncMetaStore(path.join(userData, 'syncmeta.json'), { beforeWrite: beforeWrite });
  // 冲突快照独立文件：不参与同步，也不进自动备份
  conflictStore = createConflictStore(path.join(userData, 'conflicts.json'));
  syncBridge = createSyncBridge({
    tasksStore: stores.tasks,
    logsStore: stores.logs,
    settingsStore: stores.settings,
    syncMetaStore: syncMetaStore,
    onError: function (msg) { sendToMain('sync:status', { state: 'error', error: msg }); },
    onConflict: function (info) {
      sendToMain('sync:conflict', info);
      captureConflict(info);
    }
  });

  const settingsStatus = await stores.settings.loadWithStatus();
  dataStatus.settings = settingsStatus;
  settings = normalizeStartupSettings(settingsStatus.data || JSON.parse(JSON.stringify(DEFAULT_SETTINGS)));

  // 同步码：启动即恢复，使重启后本地改动继续自动同步
  if (settings.syncCode && settings.serverUrl && syncBridge) {
    syncBridge.setAuth(settings.serverUrl, settings.syncCode);
  }
  const tasksStatus = await stores.tasks.loadWithStatus();
  dataStatus.tasks = tasksStatus;
  tasksCache = tasksStatus.data;
  const logsStatus = await stores.logs.loadWithStatus();
  dataStatus.logs = logsStatus;
  logsCache = logsStatus.data;

  // 冲突中心：快照读取、恢复本地版本、忽略/清空
  conflictService = createConflictService({
    conflictStore: conflictStore,
    tasksStore: stores.tasks,
    logsStore: stores.logs,
    getTasks: () => tasksCache,
    setTasks: (v) => { tasksCache = v; },
    getLogs: () => logsCache,
    setLogs: (v) => { logsCache = v; },
    getSettings: () => settings,
    persistSettingsStrict: persistSettingsStrict,
    markDirty: (type) => { if (syncBridge) syncBridge.markDirty(type); },
    refresh: () => {
      sendToMain('refresh');
      refreshTrayStatus();
    },
    now: () => Date.now(),
    assertWritable: assertWritable
  });

  ready = true;

  // 专注番茄钟：会话独立文件（不参与同步）；状态广播到主挂件与专注小窗
  const focusStore = createFocusStore(path.join(userData, 'focus.json'));
  focus = createFocus({
    getSettings: () => settings,
    focusStore: focusStore,
    notify: notifyFocus,
    broadcast: broadcastFocus,
    now: () => Date.now()
  });

  const reminders = createReminders({
    isReady: () => ready,
    getSettings: () => settings,
    getTasks: () => tasksCache,
    getLogs: () => logsCache,
    notifyDaily: notifyDaily,
    notifyMorning: notifyMorning,
    persistSettings: persistSettings,
    markUsage: markUsage
  });

  registerIpc();
  createMainWindow();
  // 渲染层订阅 sync:status 后再推送「上次同步时间」，避免事件在订阅前发出被丢弃
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.once('did-finish-load', function () {
      sendToMain('data:status', dataStatus);
      if (settings.syncPaused) sendToMain('sync:status', { state: 'paused' });
      if (!syncMetaStore) return;
      syncMetaStore.load().then(function (m) {
        if (m && m.lastSyncAt) {
          sendToMain('sync:status', { state: 'synced', lastSyncAt: m.lastSyncAt, restored: true });
        }
      }).catch(function () {});
    });
  }
  initTray();
  applyAllSettings();

  setTimeout(reminders.check, 5000);
  reminderTimer = setInterval(reminders.check, REMINDER_INTERVAL);

  // 同步码：启动后补一次，随后每 30s 周期同步（本地改动另有 5s 防抖触发）
  setTimeout(runSync, 2000);
  syncTimer = setInterval(runSync, 30000);
}

if (gotLock) {
  app.whenReady().then(bootstrap).catch(function (err) {
    console.error('[boot] 启动失败：', err);
  });
}

// 托盘常驻：有窗口关闭不退出
app.on('window-all-closed', function () {
  // 故意留空：靠托盘右键“退出”结束进程
});

app.on('activate', function () {
  if (!mainWindow || mainWindow.isDestroyed()) createMainWindow();
  else showMainWindow();
});

app.on('before-quit', function () {
  app.isQuitting = true;
  if (reminderTimer) {
    clearInterval(reminderTimer);
    reminderTimer = null;
  }
  if (syncTimer) {
    clearInterval(syncTimer);
    syncTimer = null;
  }
  try {
    globalShortcut.unregisterAll();
  } catch (err) {
    /* 忽略 */
  }
});
