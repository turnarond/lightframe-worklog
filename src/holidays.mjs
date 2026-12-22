// holidays.mjs —— 节假日/调休纯函数：严格 UTC 民用日期，无 IO。
import { HOLIDAY_DATA } from './holidayData.mjs';

const MAX_OVERRIDES = 100;
const SEARCH_DAYS = 400;

export function isValidDateStr(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

function addDays(s, n) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

function weekdayOf(s) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

function mondayOf(s) {
  return addDays(s, -((weekdayOf(s) + 6) % 7));
}

function normalizeOverrides(raw) {
  const map = new Map();
  (Array.isArray(raw) ? raw : []).forEach(function (o) {
    if (!o || !isValidDateStr(o.date)) return;
    if (o.type !== 'holiday' && o.type !== 'makeup') return;
    map.set(o.date, o.type);
  });
  return Array.from(map.entries())
    .sort(function (a, b) { return a[0] < b[0] ? -1 : 1; })
    .slice(0, MAX_OVERRIDES);
}

export function createHolidayCalendar(settings) {
  const s = settings || {};
  const enabled = s.enabled !== false;
  const overrides = normalizeOverrides(s.overrides);
  const overrideMap = new Map(overrides);

  function officialOf(dateStr) {
    const data = HOLIDAY_DATA[dateStr.slice(0, 4)];
    if (!data) return null;
    if ((data.holidays || []).indexOf(dateStr) >= 0) return 'holiday';
    if ((data.workdays || []).indexOf(dateStr) >= 0) return 'makeup';
    return null;
  }

  function dayType(dateStr) {
    if (!isValidDateStr(dateStr)) return null;
    const weekend = weekdayOf(dateStr) === 0 || weekdayOf(dateStr) === 6;
    if (!enabled) return weekend ? 'weekend' : 'normal';
    const ov = overrideMap.get(dateStr);
    if (ov) return ov;
    const off = officialOf(dateStr);
    if (off) return off;
    return weekend ? 'weekend' : 'normal';
  }

  function isWorkday(dateStr) {
    const t = dayType(dateStr);
    return t === null ? null : t === 'makeup' || t === 'normal';
  }

  function workdaysInWeek(weekStart) {
    if (!isValidDateStr(weekStart)) return null;
    const start = mondayOf(weekStart);
    let n = 0;
    for (let i = 0; i < 7; i++) if (isWorkday(addDays(start, i))) n++;
    return n;
  }

  function isHoliday(dateStr) { return dayType(dateStr) === 'holiday'; }

  function nextHolidayStart(dateStr) {
    if (!isValidDateStr(dateStr)) return null;
    for (let i = 1; i <= SEARCH_DAYS; i++) {
      const d = addDays(dateStr, i);
      if (dayType(d) === 'holiday' && dayType(addDays(d, -1)) !== 'holiday') return { date: d, daysAhead: i };
    }
    return null;
  }

  function nextWorkdayAfterHoliday(dateStr) {
    if (!isValidDateStr(dateStr)) return null;
    for (let i = 1; i <= SEARCH_DAYS; i++) {
      const d = addDays(dateStr, i);
      const t = dayType(d);
      if (t === 'makeup' || t === 'normal') return { date: d, daysAhead: i };
    }
    return null;
  }

  function upcomingNotice(dateStr) {
    const today = dayType(dateStr);
    if (!today) return null;
    const tomorrow = dayType(addDays(dateStr, 1));
    if (tomorrow === today) return '';
    if (tomorrow === 'holiday') return '明天休';
    if (tomorrow === 'makeup') return '明天班';
    return '';
  }

  return { dayType, isWorkday, workdaysInWeek, nextHolidayStart, nextWorkdayAfterHoliday, upcomingNotice, isHoliday };
}
