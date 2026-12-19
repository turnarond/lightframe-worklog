// quickAddWindow.mjs —— 速记小窗生命周期：创建、居中显示、关闭即销毁。
// Electron 对象全部注入，逻辑可单测；main.js 只保留入口接线。
import { buildQuickAddOptions } from './window.mjs';

export function createQuickAddWindow({ BrowserWindow, path, baseDir, iconPath, markUsage }) {
  let win = null;
  const usage = markUsage || function () {};

  function show() {
    if (!win || win.isDestroyed()) {
      win = new BrowserWindow(buildQuickAddOptions({
        iconPath: iconPath,
        preloadPath: path.join(baseDir, 'preload.js')
      }));

      win.loadFile('quick-add.html');
      // 速记窗同样禁止应用内导航
      win.webContents.on('will-navigate', function (event) { event.preventDefault(); });
      win.setMenu(null);

      win.once('ready-to-show', function () {
        if (!win || win.isDestroyed()) return;
        win.center();
        win.show();
        win.focus();
        usage('open');
      });

      // 失焦不在此处处理：由页面判断（原生下拉弹出时会短暂失焦）
      win.on('closed', function () {
        win = null;
      });
    } else {
      if (win.isMinimized()) win.restore();
      win.center();
      win.show();
      win.focus();
      usage('open');
    }
  }

  return { show, getWindow: () => win };
}
