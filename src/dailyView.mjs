// dailyView.mjs —— 日报包装、收起态日终条（一句话日报）与保存回调。
// 依赖由 appShell 注入；不 import 其它视图模块。

import { requireDeps } from './requireDeps.mjs';
import { createHolidayCalendar } from './holidays.mjs';

const DAILY_DEPS = ['getState', 'D', 'daily', 'fitWidgetHeight', 'shouldShowDailyPrompt', 'document'];

export function createDailyView(deps) {
  requireDeps(deps, DAILY_DEPS, 'dailyView');
  const { getState, D, daily, fitWidgetHeight, shouldShowDailyPrompt, bridge, document, now } = deps;
  const clock = now || function () { return new Date(); };
  let lastNudgeVisible = false;

  function renderDailySummary() { return daily.renderDailySummary(); }
  function renderDaily() { return daily.renderDaily(); }
  function scheduleDailySave() { return daily.scheduleDailySave(); }
  function flushDailySave() { return daily.flushDailySave(); }
  function goDaily(dateStr) { return daily.goDaily(dateStr); }
  function copyDaily() { return daily.copyDaily(); }

  function renderDailyNudge() {
    const state = getState();
    const node = D['w-daily-nudge'];
    if (!node) return;
    const entry = state.logs[state.today] || {};
    const last = state.settings.lastReminded || {};
    const show = !createHolidayCalendar(state.settings.holidays).isHoliday(state.today) && shouldShowDailyPrompt({
      now: clock(), today: state.today, progress: entry.progress || '',
      dismissedDate: last.inlineDismissedDate || '', expanded: !!state.settings.widget.expanded
    });
    const changed = show !== lastNudgeVisible;
    lastNudgeVisible = show;
    node.hidden = !show;
    // 供样式收窄今日块高度；展开态或隐藏时一律移除
    document.body.classList.toggle('has-daily-nudge', show);
    if (!show) {
      // 时刻切换（如 tickClock）也需要按新高度重排窗口，否则日历会被裁掉
      if (changed) fitWidgetHeight();
      return;
    }
    const count = state.tasks.filter(function (task) {
      return !task.deletedAt && task.completedOn === state.today;
    }).length;
    D['w-daily-nudge-text'].textContent = count
      ? '今天完成 ' + count + ' 件，写一句进展'
      : '写一句今日进展';
    if (changed) fitWidgetHeight();
  }

  async function saveInlineDaily() {
    const input = D['w-daily-progress'];
    if (!input) return;
    // 空输入不触发保存，也就不会顺带把日报面板里的未落盘内容冲掉
    if (!String(input.value || '').trim()) return;
    const ok = await daily.saveInlineProgress(input.value);
    if (ok) {
      input.value = '';
      renderDailyNudge();
    }
  }

  // 日报保存回调：一句话写入的永远是今天；日报视图正停在今天且可见时同步刷新
  function onDailySaved() {
    const state = getState();
    renderDailyNudge();
    if (state.tab === 'daily' && state.dailyDate === state.today) renderDaily();
  }

  function dismissDailyNudge() {
    const state = getState();
    const date = state.today;
    // 只改本地这一个去重字段用于立即隐藏；落盘走独立 IPC，避免拿旧 settings 覆盖主进程状态
    state.settings.lastReminded = Object.assign({}, state.settings.lastReminded, {
      inlineDismissedDate: date
    });
    renderDailyNudge();
    if (bridge && typeof bridge.dismissInlineNudge === 'function') {
      try {
        const result = bridge.dismissInlineNudge(date);
        if (result && typeof result.catch === 'function') result.catch(function () {});
      } catch (e) { /* 忽略 */ }
    }
  }

  return {
    renderDailySummary, renderDaily, scheduleDailySave, flushDailySave, goDaily, copyDaily,
    renderDailyNudge, saveInlineDaily, onDailySaved, dismissDailyNudge
  };
}
