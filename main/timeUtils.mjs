// 主进程日期时间纯函数（Phase 2 切片）：零依赖，仅用 Date。
export function pad2(n) {
  return n < 10 ? '0' + n : String(n);
}

export function todayString() {
  const d = new Date();
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
}

export function hhmmString() {
  const d = new Date();
  return pad2(d.getHours()) + ':' + pad2(d.getMinutes());
}
