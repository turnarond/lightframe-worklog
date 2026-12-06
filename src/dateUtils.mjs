// 日期纯函数（Phase 2 ESM spike 切片）：无 DOM / IPC / state 依赖。
export const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

export function pad2(n) { return n < 10 ? '0' + n : String(n); }

// '2026-10-31' -> '10/31'
export function mmdd(dateStr) {
  var parts = String(dateStr || '').split('-');
  return parts.length === 3 ? parts[1] + '/' + parts[2] : '';
}

export function weekdayOf(dateStr) {
  var parts = String(dateStr || '').split('-');
  if (parts.length !== 3) return '';
  return WEEKDAYS[new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2])).getDay()];
}

// '2026-10-31' -> '2026年10月31日 周六'
export function dateLongCN(dateStr) {
  var parts = String(dateStr || '').split('-');
  if (parts.length !== 3) return '';
  return parts[0] + '年' + Number(parts[1]) + '月' + Number(parts[2]) + '日 ' + weekdayOf(dateStr);
}
