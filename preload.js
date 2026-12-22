// preload —— 仅通过 contextBridge 暴露窄接口，不泄露 ipcRenderer
'use strict';

const { contextBridge, ipcRenderer, webUtils } = require('electron');

// v2.7 Markdown 渲染：markdown-it 产 HTML，DOMPurify 在渲染进程经真实 DOM 二次净化防 XSS
let MarkdownLib = null, MarkdownIt = null, DOMPurify = null;
try {
  MarkdownLib = require('./src/markdown.js');
  MarkdownIt = MarkdownLib.makeMarkdownIt();
  DOMPurify = require('dompurify')(window);
} catch (e) {
  console.error('[preload] Markdown 渲染初始化失败，已降级：', e && e.message);
}

contextBridge.exposeInMainWorld('api', {
  // 数据
  loadTasks: function () { return ipcRenderer.invoke('tasks:load'); },
  saveTasks: function (tasks) { return ipcRenderer.invoke('tasks:save', tasks); },
  loadLogs: function () { return ipcRenderer.invoke('logs:load'); },
  saveLogs: function (logs) { return ipcRenderer.invoke('logs:save', logs); },
  loadSettings: function () { return ipcRenderer.invoke('settings:load'); },
  saveSettings: function (settings) { return ipcRenderer.invoke('settings:save', settings); },

  // 数据备份 / 恢复
  listBackups: function () { return ipcRenderer.invoke('backup:list'); },
  createBackup: function () { return ipcRenderer.invoke('backup:create'); },
  restoreBackup: function (id) { return ipcRenderer.invoke('backup:restore', id); },
  exportBackup: function (id, includeSecrets) { return ipcRenderer.invoke('backup:export', id, includeSecrets); },
  previewImport: function (text) { return ipcRenderer.invoke('backup:previewImport', text); },
  importBackup: function (text) { return ipcRenderer.invoke('backup:import', text); },
  openBackupDir: function () { return ipcRenderer.invoke('backup:openDir'); },
  exportCorrupt: function () { return ipcRenderer.invoke('backup:exportCorrupt'); },
  getDataStatus: function () { return ipcRenderer.invoke('data:status'); },
  resumeSync: function () { return ipcRenderer.invoke('sync:resume'); },

  // 回访使用度（仅本地计数）
  markUsage: function (type) { return ipcRenderer.invoke('usage:mark', type); },
  getUsageSummary: function () { return ipcRenderer.invoke('usage:summary'); },
  dismissInlineNudge: function (date) { return ipcRenderer.invoke('engagement:dismiss-inline', date); },

  // 多设备同步（同步码）
  syncApply: function (payload) { return ipcRenderer.invoke('sync:apply', payload); },
  syncClear: function () { return ipcRenderer.invoke('sync:clear'); },
  syncNow: function () { return ipcRenderer.invoke('sync:now'); },

  // 冲突中心
  listConflicts: function () { return ipcRenderer.invoke('conflicts:list'); },
  restoreConflict: function (id) { return ipcRenderer.invoke('conflicts:restore', id); },
  removeConflict: function (id) { return ipcRenderer.invoke('conflicts:remove', id); },
  clearConflicts: function () { return ipcRenderer.invoke('conflicts:clear'); },

  // 专注番茄钟
  focus: {
    start: function (opts) { return ipcRenderer.invoke('focus:start', opts); },
    pause: function () { return ipcRenderer.invoke('focus:pause'); },
    resume: function () { return ipcRenderer.invoke('focus:resume'); },
    skip: function () { return ipcRenderer.invoke('focus:skip'); },
    stop: function () { return ipcRenderer.invoke('focus:stop'); },
    getState: function () { return ipcRenderer.invoke('focus:getState'); },
    openWindow: function () { return ipcRenderer.invoke('focus:openWindow'); },
    getSummary: function () { return ipcRenderer.invoke('focus:summary'); },
    getSessions: function () { return ipcRenderer.invoke('focus:listSessions'); },
    listTasks: function () { return ipcRenderer.invoke('focus:listTasks'); },
    onState: function (cb) {
      if (typeof cb !== 'function') return function () {};
      const handler = function (_e, payload) { cb(payload); };
      ipcRenderer.on('focus:state', handler);
      return function () { ipcRenderer.removeListener('focus:state', handler); };
    },
    onCompleted: function (cb) {
      if (typeof cb !== 'function') return function () {};
      const handler = function (_e, payload) { cb(payload); };
      ipcRenderer.on('focus:completed', handler);
      return function () { ipcRenderer.removeListener('focus:completed', handler); };
    }
  },

  // 闹钟提醒
  alarms: {
    list: function () { return ipcRenderer.invoke('alarms:list'); },
    add: function (input) { return ipcRenderer.invoke('alarms:add', input); },
    remove: function (id) { return ipcRenderer.invoke('alarms:remove', id); },
    snooze: function (id, minutes) { return ipcRenderer.invoke('alarms:snooze', { id: id, minutes: minutes }); },
    resend: function (id) { return ipcRenderer.invoke('alarms:resend', id); },
    dismiss: function (id) { return ipcRenderer.invoke('alarms:dismiss', id); },
    openWindow: function () { return ipcRenderer.invoke('alarms:openWindow'); },
    onState: function (cb) {
      if (typeof cb !== 'function') return function () {};
      const handler = function (_e, payload) { cb(payload); };
      ipcRenderer.on('alarms:state', handler);
      return function () { ipcRenderer.removeListener('alarms:state', handler); };
    }
  },

  // 天气挂件
  weather: {
    get: function () { return ipcRenderer.invoke('weather:get'); },
    refresh: function () { return ipcRenderer.invoke('weather:refresh'); },
    geocode: function (city) { return ipcRenderer.invoke('weather:geocode', { city: city }); },
    onState: function (cb) {
      if (typeof cb !== 'function') return function () {};
      const handler = function (_e, payload) { cb(payload); };
      ipcRenderer.on('weather:state', handler);
      return function () { ipcRenderer.removeListener('weather:state', handler); };
    }
  },

  // 应用动作
  copyText: function (text) { return ipcRenderer.invoke('app:copy', text); },
  readClipboardText: function () { return ipcRenderer.invoke('app:readClipboardText'); },
  // 拖入的 File → 本地路径（Electron 32+ 用 webUtils，file.path 已移除）
  getPathForFile: function (file) {
    try { return webUtils.getPathForFile(file) || ''; } catch (e) { return ''; }
  },
  quit: function () { return ipcRenderer.invoke('app:quit'); },
  hideWindow: function () { return ipcRenderer.invoke('window:hide'); },
  showWindow: function () { return ipcRenderer.invoke('window:show'); },
  openTab: function (tab) { return ipcRenderer.invoke('app:open-tab', tab); },
  setAlwaysOnTop: function (value) { return ipcRenderer.invoke('app:set-always-on-top', value); },
  setLaunchAtLogin: function (value) { return ipcRenderer.invoke('app:set-launch-at-login', value); },
  setHotkey: function (value) { return ipcRenderer.invoke('app:set-hotkey', value); },
  setWidgetExpanded: function (expanded) { return ipcRenderer.invoke('widget:setExpanded', expanded); },
  setHeight: function (h) { return ipcRenderer.invoke('widget:setHeight', h); },
  resetWidgetPosition: function () { return ipcRenderer.invoke('widget:resetPosition'); },
  notifyRefresh: function () { return ipcRenderer.invoke('app:refresh'); },
  getVersion: function () { return ipcRenderer.invoke('app:getVersion'); },
  checkUpdate: function () { return ipcRenderer.invoke('app:checkUpdate'); },
  onUpdate: function (cb) { ipcRenderer.on('app:update-status', function (_e, payload) { cb(payload); }); },

  // v2.7 Markdown 渲染（任务详情 / 日报 / 周报），输出已净化的安全 HTML
  renderMarkdown: function (src) {
    if (!MarkdownLib || !MarkdownIt || !DOMPurify) return '';
    try {
      return MarkdownLib.render(src, MarkdownIt, DOMPurify);
    } catch (e) {
      console.error('[preload] Markdown 渲染失败，已降级为空：', e && e.message);
      return '';
    }
  },

  // 主进程 -> 渲染进程
  onRefresh: function (cb) {
    if (typeof cb !== 'function') return function () {};
    const handler = function () { cb(); };
    ipcRenderer.on('refresh', handler);
    return function () { ipcRenderer.removeListener('refresh', handler); };
  },
  onOpenTab: function (cb) {
    if (typeof cb !== 'function') return function () {};
    const handler = function (_event, tab) { cb(tab); };
    ipcRenderer.on('open-tab', handler);
    return function () { ipcRenderer.removeListener('open-tab', handler); };
  },
  onSyncStatus: function (cb) {
    if (typeof cb !== 'function') return function () {};
    const handler = function (_event, payload) { cb(payload); };
    ipcRenderer.on('sync:status', handler);
    return function () { ipcRenderer.removeListener('sync:status', handler); };
  },
  onSyncConflict: function (cb) {
    if (typeof cb !== 'function') return function () {};
    const handler = function (_event, info) { cb(info); };
    ipcRenderer.on('sync:conflict', handler);
    return function () { ipcRenderer.removeListener('sync:conflict', handler); };
  },
  onDataStatus: function (cb) {
    if (typeof cb !== 'function') return function () {};
    const handler = function (_event, status) { cb(status); };
    ipcRenderer.on('data:status', handler);
    return function () { ipcRenderer.removeListener('data:status', handler); };
  }
});
