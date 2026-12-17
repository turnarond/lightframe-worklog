// weeklyView.mjs —— 周报视图包装：把 src/weekly.mjs 的实例接口收进独立模块。
// 依赖由 appShell 注入；不 import 其它视图模块。

import { requireDeps } from './requireDeps.mjs';

export function createWeeklyView(deps) {
  requireDeps(deps, ['weekly'], 'weeklyView');
  const { weekly } = deps;
  function renderWeekly() { return weekly.renderWeekly(); }
  function scheduleWeeklyPlanSave() { return weekly.scheduleWeeklyPlanSave(); }
  function flushWeeklyPlan() { return weekly.flushWeeklyPlan(); }
  function goWeek(delta) { return weekly.goWeek(delta); }
  function copyWeekly() { return weekly.copyWeekly(); }

  return { renderWeekly, scheduleWeeklyPlanSave, flushWeeklyPlan, goWeek, copyWeekly };
}
