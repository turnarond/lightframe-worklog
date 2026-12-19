// usageView.mjs —— 设置页「回访摘要」：本地 7/28 天使用读数。
// 依赖由 appShell 注入；不 import 其它视图模块。

export function createUsageView({ getD, bridge }) {
  async function renderUsageSummary() {
    const D = getD();
    const node = D['usage-summary'];
    if (!node) return;
    try {
      const s = await bridge.getUsageSummary();
      if (!s) throw new Error('no summary');
      const f = bridge.focus && typeof bridge.focus.getSummary === 'function' ? await bridge.focus.getSummary().catch(() => null) : null;
      const focusText = f
        ? '；专注 今日 ' + Math.round(f.todayMs / 60000) + ' 分钟 · 本周 ' + Math.round(f.weekMs / 60000) + ' 分钟'
        : '';
      node.textContent = '近 7 天使用 ' + s.last7.activeDays + ' 天 · 捕获 ' +
        s.last7.captures + ' 条 · 日终收口 ' + s.last7.dailyCloses +
        ' 天；近 28 天使用 ' + s.last28.activeDays + ' 天' + focusText;
    } catch (err) {
      node.textContent = '暂无使用记录';
    }
  }

  function refreshUsageSummaryIfOpen() {
    const D = getD();
    if (D['settings-modal'] && !D['settings-modal'].hidden) renderUsageSummary();
  }

  return { refreshUsageSummaryIfOpen, renderUsageSummary };
}
