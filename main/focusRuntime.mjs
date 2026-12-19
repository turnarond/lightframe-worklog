// focusRuntime.mjs —— 专注运行时装配：小窗生命周期、状态广播、通知与 focus:* IPC。
// main.js 只创建一次并接入托盘入口；Electron 对象全部注入，逻辑可单测。
import { buildFocusOptions } from './window.mjs';
import { registerFocusIpc } from './ipc-focus.mjs';
import { createFocus } from './focus.mjs';

export function createFocusRuntime(deps) {
  const {
    app, BrowserWindow, Notification, path, baseDir, iconPath, userData,
    createFocusStore, getSettings, stores, ipcMain, sendToMain
  } = deps;
  let focusWindow = null;
  let focus = null;

  // 专注状态同时推给主挂件与专注小窗（窗口不存在时跳过）
  function broadcast(channel, payload) {
    sendToMain(channel, payload);
    if (focusWindow && !focusWindow.isDestroyed()) {
      focusWindow.webContents.send(channel, payload);
    }
  }

  // 专注小窗：仿速记小窗，关闭 = 隐藏，只有真正退出应用时才销毁
  function showWindow() {
    if (!focusWindow || focusWindow.isDestroyed()) {
      focusWindow = new BrowserWindow(buildFocusOptions({
        iconPath: iconPath,
        preloadPath: path.join(baseDir, 'preload.js')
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

  // 专注完成/休息结束的系统通知（与日终、晨间提醒同一套 Notification 用法）
  function notify(title, body) {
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

  async function listTasks() {
    const tasks = await stores.tasks.load();
    return tasks
      .filter(function (t) { return !t.deletedAt; })
      .map(function (t) { return { id: t.id, title: t.title }; });
  }

  // 创建引擎并注册 focus:* IPC；须在 bootstrap 的 stores/settings 就绪后调用一次。
  function start() {
    // 会话独立文件（不参与同步）
    focus = createFocus({
      getSettings: getSettings,
      focusStore: createFocusStore(path.join(userData, 'focus.json')),
      notify: notify,
      broadcast: broadcast,
      beep: deps.beep,
      now: deps.now || (() => Date.now()),
      timers: deps.timers
    });
    registerFocusIpc({
      ipcMain: ipcMain,
      focus: focus,
      openFocusWindow: showWindow,
      listTasks: listTasks
    });
  }

  return { showWindow, start, getFocus: () => focus, getWindow: () => focusWindow };
}
