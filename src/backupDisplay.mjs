// 备份区显示纯函数（Phase 2 切片）：时间/状态/损坏提示，无 DOM 依赖。
export function fmtBackupTime(ts) {
  try { return new Date(ts).toLocaleString('zh-CN', { hour12: false }); }
  catch (e) { return String(ts); }
}

export function backupStatusText(enabled, usageBytes) {
  return (enabled ? '自动备份已开启 · ' : '自动备份已关闭 · ') +
    '已用 ' + (usageBytes ? (usageBytes / 1024).toFixed(0) + ' KB' : '0 KB') +
    ' · 保留最近 10 份 + 每日 7 份';
}

export function backupItemMeta(item) {
  return '任务 ' + item.taskCount + ' · 日志 ' + item.logDays + ' 天' +
    (item.hasSyncCode ? ' · 含同步码' : ' · 脱敏');
}

export function corruptKeys(status) {
  return ['tasks', 'logs', 'settings'].filter(function (key) {
    return status && status[key] && status[key].corrupt;
  });
}

export function corruptText(corrupt) {
  return corrupt.length ? '损坏文件：' + corrupt.join(', ') + '；原文件未被覆盖。' : '';
}
