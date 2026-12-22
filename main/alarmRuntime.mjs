// alarmRuntime.mjs —— 闹钟调度：定时器、通知、错过检测与 alarms.json。
import { dueAlarms, missedAlarms, snooze as snoozeAlarm, normalizeAlarms, formatFireBody } from '../src/alarmEngine.mjs';
import { registerAlarmsIpc } from './ipc-alarms.mjs';

const TICK_MS = 30000;

function newId(at) { return 'a' + at.toString(36) + '-' + Math.random().toString(36).slice(2, 8); }

export function createAlarmRuntime(deps) {
  const { ipcMain, alarmStore, notify, broadcast } = deps;
  const clock = deps.now || function () { return Date.now(); };
  const setT = (deps.timers && deps.timers.setInterval) || setInterval;
  let alarms = [];

  async function persist() {
    alarms = normalizeAlarms(alarms);
    await alarmStore.save(alarms);
    broadcast('alarms:state', state());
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

  const api = { start, tick, state, add, remove, snooze, resend, dismiss, openWindow: function () { if (deps.openWindow) deps.openWindow(); } };
  return api;
}
