// sessionData.mjs —— 会话日期初始化、任务归一化与全量数据加载。
// 依赖由 appShell 注入；不 import 其它视图模块。

import { requireDeps } from './requireDeps.mjs';

const SESSION_DEPS = ['getState', 'TM', 'RP', 'apiCall', 'mergeSettings'];

export function createSessionData(deps) {
  requireDeps(deps, SESSION_DEPS, 'sessionData');
  const { getState, TM, RP, apiCall, mergeSettings } = deps;

  function initDates() {
    const state = getState();
    state.today = TM.todayString();
    var parts = state.today.split('-');
    state.calYear = Number(parts[0]);
    state.calMonth = Number(parts[1]);
    state.viewDay = state.today;
    state.weekAnchor = state.today;
    state.dailyDate = state.today;
    state.weekStart = RP.weekStartOf(state.today);
  }

  function normalizeTasks(raw) {
    if (!Array.isArray(raw)) return [];
    return raw.map(TM.normalizeTask).filter(Boolean);
  }

  async function loadAll() {
    const state = getState();
    var results = await Promise.all([
      apiCall('loadSettings', null),
      apiCall('loadTasks', null),
      apiCall('loadLogs', null)
    ]);

    state.settings = mergeSettings(results[0]);
    state.tasks = normalizeTasks(results[1]);
    state.logs = results[2] && typeof results[2] === 'object' && !Array.isArray(results[2])
      ? results[2]
      : {};

    // 分类兜底：lastCategory 必须落在枚举内
    if (state.settings.categories.indexOf(state.settings.lastCategory) < 0) {
      state.settings.lastCategory = state.settings.categories[0];
    }
  }

  return { initDates: initDates, normalizeTasks: normalizeTasks, loadAll: loadAll };
}
