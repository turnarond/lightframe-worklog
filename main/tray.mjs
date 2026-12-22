// 主进程托盘逻辑（Phase 2 切片）：菜单模板纯函数 + 依赖注入的 createTray。
export function buildTrayTemplate({ onShow, onOpenTab, onQuit, onQuickAdd, onOpenFocus, onOpenAlarm, labels }) {
  const text = labels || {};
  return [
    { label: '快速记一条', click: function () { if (onQuickAdd) onQuickAdd(); } },
    { label: '显示主窗口', click: function () { onShow(); } },
    { type: 'separator' },
    { label: text.task || '今日任务', click: function () { onOpenTab('task'); } },
    { label: text.daily || '今天日报', click: function () { onOpenTab('daily'); } },
    { label: '本周周报', click: function () { onOpenTab('weekly'); } },
    { label: '专注计时…', click: function () { if (onOpenFocus) onOpenFocus(); } },
    { label: '闹钟…', click: function () { if (onOpenAlarm) onOpenAlarm(); } },
    { type: 'separator' },
    { label: '退出', click: function () { onQuit(); } }
  ];
}

export function refreshTray(tray, options) {
  if (!tray) return;
  if (options.tooltip && typeof tray.setToolTip === 'function') tray.setToolTip(options.tooltip);
  if (typeof options.buildMenu === 'function' && typeof tray.setContextMenu === 'function') {
    tray.setContextMenu(options.buildMenu(options.labels || {}));
  }
}

export function createTray({ Tray, Menu, loadIcon, getMainWindow, onShow, onOpenTab, onQuit, buildMenu, onTrayError }) {
  let tray;
  try {
    tray = new Tray(loadIcon());
  } catch (err) {
    if (onTrayError) onTrayError(err);
    else console.warn('[tray] 创建托盘失败：', err && err.message);
    return null;
  }

  const menu = buildMenu
    ? buildMenu()
    : Menu.buildFromTemplate(buildTrayTemplate({ onShow, onOpenTab, onQuit }));
  tray.setToolTip('光影工作志');
  tray.setContextMenu(menu);

  function isVisible() {
    const win = getMainWindow();
    return !!(win && !win.isDestroyed() && win.isVisible());
  }

  tray.on('click', function () {
    if (isVisible()) {
      const win = getMainWindow();
      if (win) win.focus();
    } else {
      onShow();
    }
  });
  tray.on('double-click', function () {
    if (isVisible()) {
      const win = getMainWindow();
      if (win) win.hide();
    } else {
      onShow();
    }
  });
  return tray;
}
