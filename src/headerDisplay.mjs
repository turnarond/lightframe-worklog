// 顶栏/速记条显示纯函数（Phase 2 切片）：无 DOM 依赖。
const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

export function clockText(date) {
  const pad = (n) => (n < 10 ? '0' + n : String(n));
  return pad(date.getHours()) + ':' + pad(date.getMinutes());
}

function mmdd(dateStr) {
  const parts = String(dateStr || '').split('-');
  return parts.length === 3 ? parts[1] + '/' + parts[2] : '';
}

function weekdayOf(dateStr) {
  const parts = String(dateStr || '').split('-');
  if (parts.length !== 3) return '';
  return WEEKDAYS[new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2])).getDay()];
}

export function headerDateText(dateStr) {
  return mmdd(dateStr) + ' ' + weekdayOf(dateStr);
}

export function pinButtonAttrs(on) {
  return { ariaPressed: String(!!on), title: on ? '取消窗口置顶' : '窗口置顶' };
}

export function validTab(name) {
  return ['task', 'daily', 'weekly'].indexOf(name) >= 0;
}

export function categoryFallback(categories, fallback) {
  return (categories && categories.length) ? categories[0] : fallback;
}

// 休班徽标：假日「休」、调休上班「班」，其余不显示。
export function dayTypeBadgeText(type) {
  if (type === 'holiday') return '休';
  if (type === 'makeup') return '班';
  return '';
}

// 节前提示：只在明天与今天类型不同且明天是假日/调休上班时提示。
export function upcomingText(todayType, tomorrowType) {
  if (!tomorrowType || tomorrowType === todayType) return '';
  if (tomorrowType === 'holiday') return '明天休';
  if (tomorrowType === 'makeup') return '明天班';
  return '';
}
