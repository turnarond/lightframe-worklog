// weatherView.mjs —— 头部天气一行与详情切换（纯显示，不联网）。
// 依赖由 appShell 注入；不 import 其它视图模块。

function hhmm(ts) {
  const d = new Date(ts);
  return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}

export function createWeatherView({ getD }) {
  function render(state) {
    const D = getD();
    const btn = D['head-weather'];
    const detail = D['weather-detail'];
    if (!btn) return;
    const data = state && state.data;
    if (!state || !state.enabled || !data) {
      btn.hidden = true;
      if (detail) detail.hidden = true;
      return;
    }
    btn.hidden = false;
    btn.textContent = data.icon + ' ' + data.tempC + '°';
    if (detail) {
      // 新状态到达时详情回到收起态：详情里的「更新于」会过期，点击按钮再展开。
      detail.hidden = true;
      const high = data.highC === null ? '—' : data.highC;
      const low = data.lowC === null ? '—' : data.lowC;
      detail.textContent = data.text + ' · 体感 ' + data.feelsC + '° · 今日 ' + low + '°~' + high +
        '° · 风 ' + data.windKmh + ' km/h · 更新于 ' + hhmm(data.fetchedAt);
    }
  }

  function toggle() {
    const detail = getD()['weather-detail'];
    if (detail) detail.hidden = !detail.hidden;
  }

  return { render, toggle };
}
