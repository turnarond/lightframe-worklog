// commandPalette.mjs —— 命令面板的候选构建与排序（纯函数，可单测）。

const FIXED = [
  { id: 'tab:task', label: '任务', hint: '切换到任务', keywords: 'task 任务 列表' },
  { id: 'tab:daily', label: '日报', hint: '切换到日报', keywords: 'daily 日报 日志' },
  { id: 'tab:weekly', label: '周报', hint: '切换到周报', keywords: 'weekly 周报 总结' },
  { id: 'today', label: '回到今天', hint: '日历与列表复位到今天', keywords: 'today 今天 日期' },
  { id: 'expand', label: '展开 / 收起面板', hint: '切换挂件展开态', keywords: 'expand 展开 收起 面板' },
  { id: 'open-alarm', label: '打开闹钟', hint: '闹钟小窗', keywords: 'alarm 闹钟 提醒' },
  { id: 'settings', label: '打开设置', hint: '外观 / 同步 / 备份', keywords: 'settings 设置 配置' }
];

const ACTION = {
  'tab:task': { type: 'tab', tab: 'task' },
  'tab:daily': { type: 'tab', tab: 'daily' },
  'tab:weekly': { type: 'tab', tab: 'weekly' },
  'today': { type: 'today' },
  'expand': { type: 'expand' },
  'open-alarm': { type: 'alarm' },
  'settings': { type: 'settings' }
};

export function buildCommands(options) {
  const opts = options || {};
  const out = FIXED.map(function (c) {
    return { id: c.id, label: c.label, hint: c.hint, keywords: c.keywords, action: ACTION[c.id] };
  });
  (opts.tasks || []).forEach(function (t) {
    if (!t || t.deletedAt) return;
    out.push({
      id: 'task:' + t.id,
      label: t.title || '未命名任务',
      hint: (t.done ? '已完成' : '打开任务') + (t.category ? ' · ' + t.category : ''),
      keywords: (t.category || '') + ' ' + (t.details || '') + ' 任务',
      action: { type: 'task', id: t.id }
    });
  });
  return out;
}

export function rankCommands(query, commands, limit) {
  const q = String(query == null ? '' : query).trim().toLowerCase();
  const max = Number(limit) > 0 ? Number(limit) : 12;
  const list = Array.isArray(commands) ? commands : [];
  if (!q) return list.slice(0, max);
  const scored = [];
  list.forEach(function (cmd, order) {
    const label = String(cmd.label || '').toLowerCase();
    const hay = label + ' ' + String(cmd.keywords || '').toLowerCase() + ' ' + String(cmd.hint || '').toLowerCase();
    const idx = hay.indexOf(q);
    if (idx < 0) return;
    // 分层：标题前缀 > 标题命中 > 关键词/提示命中；层内按位置，再按原始顺序
    let tier = 2;
    let pos = idx;
    if (label.startsWith(q)) { tier = 0; pos = 0; }
    else if (label.indexOf(q) >= 0) { tier = 1; pos = label.indexOf(q); }
    scored.push({ cmd: cmd, score: tier * 1000 + pos, order: order });
  });
  scored.sort(function (a, b) { return a.score - b.score || a.order - b.order; });
  return scored.slice(0, max).map(function (x) { return x.cmd; });
}
