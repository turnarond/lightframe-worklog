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
