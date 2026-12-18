// focus.mjs —— 番茄钟主进程编排：引擎、定时器、通知、会话落盘与广播。
import { createFocusEngine } from '../src/focusEngine.mjs';

function newSessionId(at) {
  return 'f' + at.toString(36) + '-' + Math.random().toString(36).slice(2, 8);
}

function readDurations(settings) {
  return (settings && settings.focus) || {};
}

export function createFocus(deps) {
  const { getSettings, focusStore, notify, broadcast, now, timers } = deps;
  const clock = now || function () { return Date.now(); };
  const setT = (timers && timers.setInterval) || setInterval;
  const clearT = (timers && timers.clearInterval) || clearInterval;
  const engine = createFocusEngine({ durations: readDurations(getSettings()), now: clock });
  let taskTitle = '';
  let handle = null;

  function snapshot() {
    return Object.assign(engine.snapshot(), { taskTitle });
  }

  function ensureTicking() {
    if (handle) return;
    handle = setT(function () { tick(); }, 1000);
  }

  function stopTicking() {
    if (handle) { clearT(handle); handle = null; }
  }

  function onEvent(ev) {
    const endedAt = clock();
    if (ev.type === 'focusCompleted') {
      focusStore.append({
        id: newSessionId(endedAt), taskId: ev.taskId, taskTitle,
        startedAt: endedAt - ev.durationMs, endedAt, durationMs: ev.durationMs
      }).catch(function (err) {
        console.error('[光影] 专注会话保存失败', err);
      });
      broadcast('focus:completed', { taskId: ev.taskId, taskTitle, durationMs: ev.durationMs, endedAt });
      if (notify) notify('专注完成', '休息一下吧');
    } else if (notify) {
      notify('休息结束', '准备好后开始下一段专注');
    }
    // 不自动续：停在下一段的起点，由用户点继续。
    engine.pause();
  }

  function tick() {
    const ev = engine.tick();
    if (ev) onEvent(ev);
    broadcast('focus:state', snapshot());
    if (engine.snapshot().phase === 'idle') stopTicking();
  }

  function start(opts) {
    taskTitle = (opts && opts.taskTitle) || '';
    const state = engine.start(opts);
    ensureTicking();
    broadcast('focus:state', snapshot());
    return snapshot();
  }

  function pause() { const s = engine.pause(); broadcast('focus:state', snapshot()); return snapshot(); }
  function resume() { engine.resume(); ensureTicking(); broadcast('focus:state', snapshot()); return snapshot(); }
  function skip() { engine.skip(); engine.pause(); broadcast('focus:state', snapshot()); return snapshot(); }
  function stop() { engine.stop(); stopTicking(); broadcast('focus:state', snapshot()); return snapshot(); }

  async function summary() {
    const data = await focusStore.load();
    const nowMs = clock();
    const dayStart = new Date(nowMs); dayStart.setHours(0, 0, 0, 0);
    const weekStart = new Date(dayStart.getTime() - ((dayStart.getDay() + 6) % 7) * 86400000);
    let todayMs = 0;
    let weekMs = 0;
    (data.sessions || []).forEach(function (s) {
      if (s.endedAt >= dayStart.getTime()) todayMs += s.durationMs || 0;
      if (s.endedAt >= weekStart.getTime()) weekMs += s.durationMs || 0;
    });
    return { todayMs, weekMs };
  }

  return { start, pause, resume, skip, stop, tick, snapshot, summary };
}
