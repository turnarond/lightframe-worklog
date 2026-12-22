// domUtils.mjs —— 通用 DOM 小工具与任务查找。
// 依赖由 appShell 注入；不 import 其它视图模块。

import { requireDeps } from './requireDeps.mjs';

const DOM_DEPS = ['getState', 'document', 'D'];

export function createDomUtils(deps) {
  requireDeps(deps, DOM_DEPS, 'domUtils');
  const { getState, document, D } = deps;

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
    var tasks = getState().tasks;
    for (var i = 0; i < tasks.length; i++) {
      if (tasks[i].id === id) return i;
    }
    return -1;
  }

  // 就地填充 appShell 的 D（绝不重新赋值）：D 被 12+ 工厂按引用捕获。
  // 返回 tabs/sections，由 appShell 写回自己的状态。
  function cacheDom() {
    [
      'view-task', 'view-daily', 'view-weekly', 'app-main',
      'quickadd', 'qa-title', 'qa-category', 'qa-date', 'qa-priority', 'qa-parse',
      'filter-bar', 'filter-text', 'filter-clear',
      'task-groups',
      'daily-prev', 'daily-next', 'daily-today', 'daily-label',
      'daily-total', 'daily-summary', 'daily-ai', 'daily-progress', 'daily-issues', 'daily-plan',
      'daily-copy', 'daily-hint',
      'weekly-prev', 'weekly-next', 'weekly-this', 'weekly-label', 'weekly-total', 'weekly-workdays',
      'weekly-completed', 'weekly-progress', 'weekly-issues', 'weekly-plan',
      'weekly-overview', 'weekly-focus', 'weekly-ai', 'weekly-copy', 'weekly-hint',
      'settings-modal', 'settings-close', 'settings-backdrop', 'settings-title',
      'cat-chips', 'cat-input', 'cat-add',
      'task-editor', 'te-title', 'te-category', 'te-priority', 'te-date', 'te-details',
      'te-save', 'te-cancel', 'te-delete', 'te-close', 'te-backdrop',
      'w-handle', 'w-clock', 'w-expand', 'w-tray', 'w-focus', 'w-more', 'w-menu', 'w-quit', 'w-settings',
      'w-body', 'w-cal', 'panel-cal-slot', 'w-calTitle', 'w-prev', 'w-next', 'w-today', 'w-cal-grid', 'w-todayLabel',
      'w-todayCount', 'w-tlist', 'w-panel', 'w-dateBig', 'w-dateMeta', 'w-dateCount',
      'w-daytype', 'w-upcoming',
      'w-daily-nudge', 'w-daily-nudge-text', 'w-daily-progress', 'w-daily-save', 'w-daily-detail', 'w-daily-dismiss',
      'usage-summary', 'head-weather', 'weather-detail',
      'set-launch', 'set-tray', 'set-morning-reminder', 'set-hotkey', 'set-capture-clipboard', 'set-reset-pos', 'set-opacity', 'set-opacity-val', 'set-scale', 'set-scale-val', 'btn-quit', 'toast',
      'set-focus-work', 'set-focus-short', 'set-focus-long', 'set-focus-every', 'set-focus-sound',
      'set-weather-enabled', 'set-weather-city', 'set-weather-save', 'set-weather-status',
      'set-holidays-enabled', 'set-holiday-date', 'set-holiday-type', 'set-holiday-add', 'set-holiday-list', 'set-holidays-note',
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

    var tabs = Array.prototype.slice.call(document.querySelectorAll('.tab'));
    var sections = {
      task: D['view-task'],
      daily: D['view-daily'],
      weekly: D['view-weekly']
    };
    D.tabs = document.querySelector('.tabs');
    return { tabs: tabs, sections: sections };
  }

  return { $: $, el: el, clear: clear, findIndex: findIndex, cacheDom: cacheDom };
}
