// clock.mjs —— 顶栏时钟与跨天滚动。
// 依赖由 appShell 注入；不 import 其它视图模块。

import { requireDeps } from './requireDeps.mjs';

const CLOCK_DEPS = ['getState', 'D', 'TM', 'clockText', 'applyDayRollover', 'dailyView', 'taskView', 'widgetView', 'renderHeader'];

export function createClock(deps) {
  requireDeps(deps, CLOCK_DEPS, 'clock');
  const { getState, D, TM, clockText, applyDayRollover, dailyView, taskView, widgetView, renderHeader } = deps;
  let lastClockMinute = '';
  let dayRolloverBusy = false;

  // 跨天滚动是异步的（先落盘旧今天的日报），用 busy 标记防止下一秒的重叠触发
  async function rolloverDayOnce() {
    if (dayRolloverBusy) return;
    dayRolloverBusy = true;
    try {
      const state = getState();
      var changed = await applyDayRollover({
        today: TM.todayString(),
        state: state,
        flushDailySave: dailyView.flushDailySave
      });
      if (!changed) return;
      renderHeader();
      taskView.renderTasks();
      widgetView.renderWidget();
      dailyView.renderDailyNudge();
      if (state.tab === 'daily') dailyView.renderDaily();
    } finally {
      dayRolloverBusy = false;
    }
  }

  function tickClock() {
    const state = getState();
    var text = clockText(new Date());
    if (D['head-clock']) D['head-clock'].textContent = text;
    if (D['w-clock']) D['w-clock'].textContent = text;
    if (dayRolloverBusy) return;
    if (TM.todayString() !== state.today) {
      lastClockMinute = text;
      rolloverDayOnce().catch(function (err) {
        console.error('[光影] 跨天刷新失败', err);
      });
      return;
    }
    if (text !== lastClockMinute) {
      lastClockMinute = text;
      dailyView.renderDailyNudge();
    }
  }

  function startClock() {
    tickClock();
    setInterval(tickClock, 1000);
  }

  return { tickClock: tickClock, startClock: startClock, rolloverDayOnce: rolloverDayOnce };
}
