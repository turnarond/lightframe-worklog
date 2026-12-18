// focusEngine.mjs —— 番茄钟纯状态机：无 IO、无定时器，时间由调用方注入。
export const FOCUS_DEFAULTS = { workMin: 25, shortBreakMin: 5, longBreakMin: 15, longBreakEvery: 4 };

function clampMin(n, fallback) {
  const v = Math.round(Number(n));
  return Number.isFinite(v) && v >= 1 && v <= 120 ? v : fallback;
}

function normalizeDurations(raw) {
  const d = raw || {};
  return {
    workMin: clampMin(d.workMin, FOCUS_DEFAULTS.workMin),
    shortBreakMin: clampMin(d.shortBreakMin, FOCUS_DEFAULTS.shortBreakMin),
    longBreakMin: clampMin(d.longBreakMin, FOCUS_DEFAULTS.longBreakMin),
    longBreakEvery: Math.min(8, Math.max(2, Math.round(Number(d.longBreakEvery)) || FOCUS_DEFAULTS.longBreakEvery))
  };
}

export function createFocusEngine(deps) {
  const durations = normalizeDurations(deps && deps.durations);
  const clock = (deps && deps.now) || function () { return Date.now(); };
  let phase = 'idle';
  let pausedPhase = null;
  let taskId = null;
  let round = 0;
  let endsAt = null;
  let remainingMs = 0;
  let totalMs = 0;

  const min = (m) => m * 60000;

  function snapshot() {
    const remaining = (phase === 'idle' || phase === 'paused') ? remainingMs : Math.max(0, endsAt - clock());
    return { phase, pausedPhase, taskId, round, remainingMs: remaining, totalMs };
  }

  function enter(next, minutes) {
    phase = next;
    pausedPhase = null;
    totalMs = min(minutes);
    remainingMs = totalMs;
    endsAt = clock() + totalMs;
    if (next === 'focus') round += 1;
  }

  function start(opts) {
    if (phase !== 'idle') return snapshot();
    round = 0;
    taskId = (opts && opts.taskId) || null;
    enter('focus', durations.workMin);
    return snapshot();
  }

  function pause() {
    if (phase === 'idle' || phase === 'paused') return snapshot();
    remainingMs = Math.max(0, endsAt - clock());
    pausedPhase = phase;
    phase = 'paused';
    return snapshot();
  }

  function resume() {
    if (phase !== 'paused') return snapshot();
    phase = pausedPhase;
    pausedPhase = null;
    endsAt = clock() + remainingMs;
    return snapshot();
  }

  function stop() {
    phase = 'idle'; pausedPhase = null; taskId = null; round = 0;
    endsAt = null; remainingMs = 0; totalMs = 0;
    return snapshot();
  }

  function nextBreak() {
    const long = round % durations.longBreakEvery === 0;
    enter(long ? 'longBreak' : 'shortBreak', long ? durations.longBreakMin : durations.shortBreakMin);
  }

  function skip() {
    if (phase === 'idle' || phase === 'paused') return snapshot();
    if (phase === 'focus') nextBreak(); else enter('focus', durations.workMin);
    return snapshot();
  }

  function tick() {
    if (phase === 'idle' || phase === 'paused' || clock() < endsAt) return null;
    if (phase === 'focus') {
      const ev = { type: 'focusCompleted', taskId, durationMs: totalMs };
      nextBreak();
      return ev;
    }
    const ev = { type: 'breakCompleted', taskId, durationMs: totalMs };
    enter('focus', durations.workMin);
    return ev;
  }

  return { start, pause, resume, skip, stop, tick, snapshot };
}
