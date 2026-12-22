// 主进程窗口配置（Phase 2 切片）：纯函数，锁定挂件尺寸与安全敏感配置。
export const WIDGET_SIZE = {
  collapsed: { width: 420, height: 560 },
  expanded: { width: 420, height: 820 }
};
export const QUICK_ADD_SIZE = { width: 420, height: 160 };

export function buildMainWindowOptions({ iconPath, preloadPath, settings }) {
  const size = (settings && settings.widget && settings.widget.expanded)
    ? WIDGET_SIZE.expanded
    : WIDGET_SIZE.collapsed;
  return {
    width: size.width,
    height: size.height,
    minWidth: 360,
    minHeight: 420,
    title: '光影工作志',
    transparent: true,
    frame: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    backgroundColor: '#00000000',
    icon: iconPath,
    autoHideMenuBar: true,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  };
}

// 按内容高度自适应时的钳制：与 main.js widget:setHeight 行为一致。
export function clampWidgetHeight(h) {
  return Math.max(360, Math.min(820, Math.round(Number(h) || 360)));
}

// 在主显示器工作区内居中，坐标不为负。
export function centerInWorkArea(size, workArea) {
  return {
    x: Math.max(0, Math.round((workArea.width - size.width) / 2)),
    y: Math.max(0, Math.round((workArea.height - size.height) / 2))
  };
}

export function buildQuickAddOptions({ iconPath, preloadPath }) {
  return {
    width: QUICK_ADD_SIZE.width,
    height: QUICK_ADD_SIZE.height,
    frame: false,
    resizable: false,
    movable: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    show: false,
    backgroundColor: '#f3ece0',
    icon: iconPath,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  };
}

export const FOCUS_SIZE = { width: 320, height: 220 };

export const ALARM_SIZE = { width: 360, height: 420 };

export function buildAlarmOptions({ iconPath, preloadPath }) {
  return {
    width: ALARM_SIZE.width,
    height: ALARM_SIZE.height,
    frame: false,
    resizable: false,
    movable: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    show: false,
    backgroundColor: '#f3ece0',
    icon: iconPath,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  };
}

export function buildFocusOptions({ iconPath, preloadPath }) {
  return {
    width: FOCUS_SIZE.width,
    height: FOCUS_SIZE.height,
    frame: false,
    resizable: false,
    movable: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    show: false,
    backgroundColor: '#f3ece0',
    icon: iconPath,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  };
}
