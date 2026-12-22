// alarmEngine.mjs —— 闹钟纯函数：无 IO、无定时器。
const MIN = 60000;

export function effectiveAt(alarm) {
  if (!alarm) return 0;
  if (alarm.snoozedUntil > 0) return alarm.snoozedUntil;
  return alarm.at - (alarm.advanceMin || 0) * MIN;
}

export function dueAlarms(alarms, now) {
  return (Array.isArray(alarms) ? alarms : []).filter(function (a) {
    return a && a.status === 'pending' && effectiveAt(a) <= now;
  });
}

export function missedAlarms(alarms, now, graceMs) {
  const grace = Number.isFinite(graceMs) ? graceMs : 60000;
  return (Array.isArray(alarms) ? alarms : []).filter(function (a) {
    return a && a.status === 'pending' && effectiveAt(a) < now - grace;
  });
}

export function snooze(alarm, now, minutes) {
  const m = Number.isFinite(minutes) ? minutes : 5;
  return Object.assign({}, alarm, { snoozedUntil: now + m * MIN });
}

export function normalizeAlarms(raw) {
  const list = (Array.isArray(raw) ? raw : []).filter(function (a) {
    return a && typeof a.id === 'string' && Number.isFinite(a.at) && a.at > 0;
  });
  const map = new Map();
  list.forEach(function (a) { map.set(a.id, a); });   // 同 id 后者胜
  return Array.from(map.values()).sort(function (a, b) { return effectiveAt(a) - effectiveAt(b); });
}

export function formatCountdown(ms) {
  const min = Math.max(1, Math.ceil((ms || 0) / MIN));
  const h = Math.floor(min / 60);
  const m = min % 60;
  return (h > 0 ? h + ' 小时 ' : '') + m + ' 分钟后';
}

export function formatFireBody(alarm, now) {
  const d = new Date(alarm.at);
  const hhmm = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  let lead;
  if (Number.isFinite(now)) {
    const rest = alarm.at - now;
    lead = (rest > 0 ? Math.ceil(rest / MIN) + ' 分钟后' : '现在') + '（' + hhmm + '）';
  } else {
    lead = alarm.advanceMin > 0 ? alarm.advanceMin + ' 分钟后（' + hhmm + '）' : hhmm;
  }
  return lead + '：' + alarm.message;
}
