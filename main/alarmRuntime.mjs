// alarmRuntime.mjs —— 闹钟调度与小窗：定时器、通知、错过检测、alarms.json 与窗口生命周期。
import { dueAlarms, missedAlarms, snooze as snoozeAlarm, normalizeAlarms, formatFireBody } from '../src/alarmEngine.mjs';
import { registerAlarmsIpc } from './ipc-alarms.mjs';
import { buildAlarmOptions } from './window.mjs';

const TICK_MS = 30000;

function newId(at) { return 'a' + at.toString(36) + '-' + Math.random().toString(36).slice(2, 8); }

export function createAlarmRuntime(deps) {
  const { ipcMain, alarmStore, notify, broadcast } = deps;
  const clock = deps.now || function () { return Date.now(); };
  const setT = (deps.timers && deps.timers.setInterval) || setInterval;
  let alarms = [];
  let alarmWindow = null;

  // 状态同时推给主挂件与闹钟小窗（窗口不存在时跳过）。
  function broadcastState() {
    const s = state();
    broadcast('alarms:state', s);
    if (alarmWindow && !alarmWindow.isDestroyed()) alarmWindow.webContents.send('alarms:state', s);
  }

  async function persist() {
    alarms = normalizeAlarms(alarms);
    await alarmStore.save(alarms);
    broadcastState();
  }

  function state() {
    return {
      pending: alarms.filter(function (a) { return a.status === 'pending'; }),
      history: alarms.filter(function (a) { return a.status === 'done'; }).slice(-20),
      missed: alarms.filter(function (a) { return a.status === 'missed'; })
    };
  }

  async function fire(alarm) {
    try {
      notify('闹钟', formatFireBody(alarm, clock()));
    } catch (err) {
      console.error('[alarms] 通知失败：', err);   // 记录错误，不重试（spec §11）
    }
    alarm.status = 'done';
    alarm.firedAt = clock();
    await persist();
  }

  async function tick() {
    const due = dueAlarms(alarms, clock());
    for (const a of due) await fire(a);
  }

  async function start() {
    alarms = (await alarmStore.load()).alarms;
    const missed = missedAlarms(alarms, clock());
    if (missed.length) {
      missed.forEach(function (a) { a.status = 'missed'; });
      await persist();
    }
    setT(function () { tick().catch(function (err) { console.error('[alarms] 定时检查失败：', err); }); }, TICK_MS);
    registerAlarmsIpc({ ipcMain, runtime: api });
  }

  async function add(input) {
    const at = Number(input && input.at);
    const message = String((input && input.message) || '').trim();
    if (!message || !Number.isFinite(at) || at <= clock()) throw new Error('闹钟时间已过去，必须晚于当前时间');
    const advanceMin = Math.max(0, Math.round(Number(input.advanceMin) || 0));
    alarms.push({ id: newId(at), message: message.slice(0, 60), at, advanceMin, status: 'pending', snoozedUntil: 0, firedAt: 0, createdAt: clock() });
    await persist();
    return state();
  }

  async function remove(id) { alarms = alarms.filter(function (a) { return a.id !== id; }); await persist(); }

  // 备份恢复后调用：内存列表与磁盘对齐，避免下一次 persist 用旧值覆盖刚恢复的文件。
  async function reload() {
    alarms = (await alarmStore.load()).alarms;
    broadcastState();
    return state();
  }

  async function snooze(id, minutes) {
    const a = alarms.find(function (x) { return x.id === id; });
    // 贪睡后必须回到 pending，否则下次 tick 不再触发（spec §7：状态保持 pending）。
    if (a) Object.assign(a, snoozeAlarm(a, clock(), minutes), { status: 'pending' });
    await persist();
  }

  async function resend(id) {
    const a = alarms.find(function (x) { return x.id === id; });
    if (a) { a.status = 'pending'; await fire(a); }
  }

  async function dismiss(id) {
    const a = alarms.find(function (x) { return x.id === id; });
    if (a) { a.status = 'done'; a.firedAt = clock(); await persist(); }
  }

  // 闹钟小窗：仿专注小窗，关闭 = 隐藏，只有真正退出应用时才销毁。
  function openWindow() {
    if (deps.openWindow) { deps.openWindow(); return; }
    if (!deps.BrowserWindow) return;
    if (!alarmWindow || alarmWindow.isDestroyed()) {
      alarmWindow = new deps.BrowserWindow(buildAlarmOptions({
        iconPath: deps.iconPath,
        preloadPath: deps.path.join(deps.baseDir, 'preload.js')
      }));
      alarmWindow.loadFile('alarm.html');
      alarmWindow.webContents.on('will-navigate', function (event) { event.preventDefault(); });
      alarmWindow.setMenu(null);
      alarmWindow.once('ready-to-show', function () {
        if (!alarmWindow || alarmWindow.isDestroyed()) return;
        alarmWindow.center();
        alarmWindow.show();
        alarmWindow.focus();
      });
      alarmWindow.on('close', function (event) {
        if (!(deps.app && deps.app.isQuitting) && alarmWindow) { event.preventDefault(); alarmWindow.hide(); }
      });
      alarmWindow.on('closed', function () { alarmWindow = null; });
    } else {
      if (alarmWindow.isMinimized()) alarmWindow.restore();
      alarmWindow.show();
      alarmWindow.focus();
    }
  }

  const api = { start, tick, state, add, remove, snooze, resend, dismiss, openWindow: openWindow, reload: reload };
  return api;
}
