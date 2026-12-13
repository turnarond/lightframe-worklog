// 跨天状态迁移：把「旧今天 → 新今天」的字段滚动抽成可注入依赖的编排，便于单测。
// 约定：今日日报若要随跨天切换，必须先 flush 旧日期的未保存内容，再改 dailyDate。
export async function applyDayRollover({ today, state, flushDailySave }) {
  if (!state || typeof today !== 'string' || today === state.today) return false;
  const previousToday = state.today;
  if (state.dailyDate === previousToday) {
    if (typeof flushDailySave === 'function') await flushDailySave();
    state.dailyDate = today;
  }
  state.today = today;
  if (state.viewDay === previousToday) state.viewDay = today;
  return true;
}
