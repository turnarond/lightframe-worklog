// navigation.mjs —— Tab 切换、视图打开与日期筛选。
// 依赖由 appShell 注入；不 import 其它视图模块。

import { requireDeps } from './requireDeps.mjs';
import { validTab } from './headerDisplay.mjs';

const NAV_DEPS = ['getState', 'D', 'applyTabUI', 'dailyView', 'weeklyView', 'taskView', 'widgetView', 'compose'];

export function createNavigation(deps) {
  requireDeps(deps, NAV_DEPS, 'navigation');
  const { getState, D, applyTabUI, dailyView, weeklyView, taskView, widgetView, compose } = deps;

  async function switchTab(name) {
    if (!validTab(name)) return;
    // 切走之前先把待保存的输入落盘，避免丢字
    await dailyView.flushDailySave();
    await weeklyView.flushWeeklyPlan();
    const state = getState();
    state.tab = name;
    applyTabUI();
    if (name === 'task') {
      taskView.renderTasks();
      widgetView.renderWidget();
    } else if (name === 'daily') {
      dailyView.renderDaily();
    } else {
      weeklyView.renderWeekly();
    }
    D['app-main'].scrollTop = 0;
  }

  // 从收起态一步进入某个视图：先展开面板，再切 Tab。
  // 手柄快捷入口与托盘/主进程的 open-tab 共用，避免「点了没反应」。
  async function openView(tab) {
    const state = getState();
    if (tab === 'quickadd') {
      if (!state.settings.widget.expanded) await widgetView.toggleExpand();
      await switchTab('task');
      if (D['qa-title']) D['qa-title'].focus();
      return;
    }
    if (!validTab(tab)) return;
    if (!state.settings.widget.expanded) await widgetView.toggleExpand();
    await switchTab(tab);
  }

  // 单一日期状态：viewDay 同时驱动挂件今日列表、日历选中态与任务 Tab 筛选。
  // 回到今天即清除筛选，不再有第二份日期状态。
  function setViewDay(dateStr) {
    const state = getState();
    state.viewDay = dateStr || state.today;
    compose.syncQuickDate();
    taskView.renderTasks();
    widgetView.renderWidget();
  }

  return { switchTab: switchTab, openView: openView, setViewDay: setViewDay };
}
