// settingsView.mjs —— 设置弹窗渲染、分类增删与全局快捷键。
// 依赖由 appShell 注入；不 import 其它视图模块。

import { requireDeps } from './requireDeps.mjs';
import { createHolidayCalendar, isValidDateStr } from './holidays.mjs';

const SETTINGS_DEPS = ['getState', 'D', 'el', 'clear', 'renderVersion', 'renderSyncArea',
  'renderBackupArea', 'renderUsageSummary', 'loadConflicts', 'renderCategorySelect',
  'persistSettings', 'showToast', 'apiCall', 'defaultHotkey', 'renderWidget'];

// 专注设置：与 focusEngine / DEFAULT_SETTINGS 的默认值保持一致
const FOCUS_DEFAULTS = { workMin: 25, shortBreakMin: 5, longBreakMin: 15, longBreakEvery: 4, sound: true };
const FOCUS_LIMITS = {
  workMin: [1, 120], shortBreakMin: [1, 120], longBreakMin: [1, 120], longBreakEvery: [2, 8]
};

function currentFocus(settings) {
  return Object.assign({}, FOCUS_DEFAULTS, (settings && settings.focus) || {});
}

// 非整数或越界一律回退默认值
function focusInt(raw, key) {
  const v = Math.round(Number(raw));
  const range = FOCUS_LIMITS[key];
  return Number.isFinite(v) && v >= range[0] && v <= range[1] ? v : FOCUS_DEFAULTS[key];
}

export function createSettingsView(deps) {
  requireDeps(deps, SETTINGS_DEPS, 'settingsView');
  const {
    getState, D, el, clear, renderVersion, renderSyncArea, renderBackupArea, renderUsageSummary,
    loadConflicts, renderCategorySelect, persistSettings, showToast, apiCall, defaultHotkey,
    renderWidget
  } = deps;

  function renderSettings() {
    const settings = getState().settings;

    const chips = D['cat-chips'];
    clear(chips);
    settings.categories.forEach(function (name) {
      const chip = el('span', { class: 'cat-chip' }, [name]);
      const btn = el('button', { type: 'button', text: '✕' });
      btn.setAttribute('aria-label', '删除分类 ' + name);
      btn.addEventListener('click', function () { removeCategory(name); });
      chip.appendChild(btn);
      chips.appendChild(chip);
    });

    D['set-launch'].checked = !!settings.launchAtLogin;
    D['set-tray'].checked = !!settings.closeToTray;
    if (D['set-morning-reminder']) {
      D['set-morning-reminder'].checked = settings.morningReminder !== false;
    }
    D['set-hotkey'].value = settings.hotkey || defaultHotkey;
    if (D['set-capture-clipboard']) {
      D['set-capture-clipboard'].checked = !!(settings.capture && settings.capture.clipboardPrefill);
    }
    if (D['set-opacity']) {
      D['set-opacity'].value = settings.widget.opacity;
      if (D['set-opacity-val']) D['set-opacity-val'].textContent = Math.round(settings.widget.opacity * 100) + '%';
      D['set-opacity'].style.setProperty('--fill', (settings.widget.opacity * 100) + '%');
    }
    if (D['set-scale']) {
      const s = settings.widget.scale || 1;
      D['set-scale'].value = s;
      if (D['set-scale-val']) D['set-scale-val'].textContent = Math.round(s * 100) + '%';
      D['set-scale'].style.setProperty('--fill', ((s - 0.85) / (1.4 - 0.85) * 100) + '%');
    }
    renderFocusInputs(currentFocus(settings));
    renderWeatherInputs(settings.weather || {});
    renderHolidayBlock();
    renderVersion();
    renderSyncArea();
    renderBackupArea();
    renderUsageSummary();
  }

  // 渲染专注设置并绑定 change（用 onchange 属性，重复打开不会叠加监听）
  function renderFocusInputs(focus) {
    [['set-focus-work', 'workMin'], ['set-focus-short', 'shortBreakMin'],
      ['set-focus-long', 'longBreakMin'], ['set-focus-every', 'longBreakEvery']].forEach(function (pair) {
      const node = D[pair[0]];
      if (!node) return;
      const key = pair[1];
      node.value = focus[key];
      node.onchange = function () { return saveFocusSetting(key, this.value); };
    });
    if (D['set-focus-sound']) {
      D['set-focus-sound'].checked = focus.sound !== false;
      D['set-focus-sound'].onchange = function () { return saveFocusSetting('sound', this.checked); };
    }
  }

  // 专注设置：校验（非法回退默认）后写回 state 并持久化
  async function saveFocusSetting(key, rawValue) {
    const state = getState();
    const focus = currentFocus(state.settings);
    focus[key] = key === 'sound' ? !!rawValue : focusInt(rawValue, key);
    state.settings.focus = focus;
    renderFocusInputs(focus);
    await persistSettings();
    return focus[key];
  }

  // 天气设置：渲染当前值并用 on* 属性绑定（重复打开不会叠加监听）
  function renderWeatherInputs(weather) {
    if (D['set-weather-enabled']) {
      D['set-weather-enabled'].checked = !!weather.enabled;
      D['set-weather-enabled'].onchange = function () { return saveWeatherEnabled(this.checked); };
    }
    if (D['set-weather-city']) D['set-weather-city'].value = weather.city || '';
    if (D['set-weather-status']) {
      D['set-weather-status'].textContent = weather.city ? '已配置：' + weather.city : '未配置';
    }
    if (D['set-weather-save']) {
      D['set-weather-save'].onclick = function () { return saveWeatherCity(); };
    }
  }

  async function saveWeatherEnabled(enabled) {
    const state = getState();
    state.settings.weather = Object.assign({}, state.settings.weather, { enabled: !!enabled });
    await persistSettings();
    // 刷新失败不影响设置已保存，静默忽略并保留当前界面
    try { await refreshWeather(); } catch (_) { /* ignore */ }
  }

  // 先解析城市，成功才覆盖原配置；失败只提示，不改 city/lat/lon
  async function saveWeatherCity() {
    const city = String(D['set-weather-city'].value || '').trim();
    if (!city) {
      showToast('请输入城市名', 'error');
      return;
    }
    let res;
    try {
      res = await geocode(city);
    } catch (_) {
      showToast('天气服务不可用', 'error');
      return;
    }
    if (!res || !res.ok) {
      showToast(res && res.error === 'network' ? '天气服务不可用' : '找不到该城市', 'error');
      return;
    }
    const state = getState();
    state.settings.weather = Object.assign({}, state.settings.weather,
      { city: res.name, lat: res.lat, lon: res.lon });
    await persistSettings();
    renderWeatherInputs(state.settings.weather);
    showToast('天气城市已更新：' + res.name, 'ok');
  }

  function geocode(city) {
    if (typeof deps.geocode === 'function') return deps.geocode(city);
    return window.api.weather.geocode(city);
  }

  function refreshWeather() {
    if (typeof deps.refreshWeather === 'function') return deps.refreshWeather();
    return window.api.weather.refresh();
  }

  // 节假日：开关、单日覆盖列表与官方数据冲突标注。
  // 静态控件用 on* 属性（与专注/天气一致，重复打开不叠加监听）；列表项每次重建，可安全 addEventListener。
  function renderHolidayBlock() {
    const settings = getState().settings;
    const holidays = settings.holidays || {};
    // 过滤畸形条目：持久化文件可能被外部改坏（null/非法日期/非法类型），渲染不得因此崩溃。
    const overrides = (Array.isArray(holidays.overrides) ? holidays.overrides : [])
      .filter(function (o) {
        return o && isValidDateStr(o.date) && (o.type === 'holiday' || o.type === 'makeup');
      });
    if (D['set-holidays-enabled']) {
      D['set-holidays-enabled'].checked = holidays.enabled !== false;
      D['set-holidays-enabled'].onchange = function () { return saveHolidaysEnabled(this.checked); };
    }
    if (D['set-holiday-add']) {
      D['set-holiday-add'].onclick = function () { return addHolidayOverride(); };
    }
    const list = D['set-holiday-list'];
    if (!list) return;
    clear(list);
    // 空覆盖的日历只反映官方数据：用于判断该条目是否「已覆盖官方」
    const official = createHolidayCalendar({ enabled: true, overrides: [] });
    overrides.forEach(function (o) {
      const item = el('li', { class: 'set-holiday-item' });
      item.appendChild(el('span', { class: 'set-holiday-date', text: o.date }));
      item.appendChild(el('span', { class: 'set-holiday-type', text: o.type === 'makeup' ? '班' : '休' }));
      const base = official.dayType(o.date);
      if (base === 'holiday' || base === 'makeup') {
        item.appendChild(el('span', { class: 'set-holiday-flag', text: '已覆盖' }));
      }
      const del = el('button', { type: 'button', class: 'btn-mini', text: '✕' });
      del.setAttribute('data-date', o.date);
      del.setAttribute('aria-label', '删除休班覆盖 ' + o.date);
      del.addEventListener('click', function () { return removeHolidayOverride(o.date); });
      item.appendChild(del);
      list.appendChild(item);
    });
  }

  async function saveHolidaysEnabled(checked) {
    const state = getState();
    const prev = state.settings.holidays;
    const wasEnabled = !prev || prev.enabled !== false;
    state.settings.holidays = Object.assign({}, prev, { enabled: !!checked });
    if (!await persistSettings()) {
      state.settings.holidays = prev;
      if (D['set-holidays-enabled']) D['set-holidays-enabled'].checked = wasEnabled;
      showToast('保存失败', 'error');
    }
    renderHolidayBlock();
    renderWidget();
  }

  async function addHolidayOverride() {
    const date = D['set-holiday-date'] ? D['set-holiday-date'].value : '';
    if (!date) return;
    const type = D['set-holiday-type'] && D['set-holiday-type'].value === 'makeup' ? 'makeup' : 'holiday';
    const state = getState();
    const prev = state.settings.holidays;
    const rest = ((prev && prev.overrides) || []).filter(function (o) { return o.date !== date; });
    state.settings.holidays = Object.assign({}, prev, {
      overrides: rest.concat([{ date: date, type: type }])
        .sort(function (a, b) { return a.date < b.date ? -1 : 1; })
    });
    if (!await persistSettings()) {
      state.settings.holidays = prev;
      showToast('保存失败', 'error');
    }
    renderHolidayBlock();
    renderWidget();
  }

  async function removeHolidayOverride(date) {
    const state = getState();
    const prev = state.settings.holidays;
    const rest = ((prev && prev.overrides) || []).filter(function (o) { return o.date !== date; });
    state.settings.holidays = Object.assign({}, prev, { overrides: rest });
    if (!await persistSettings()) {
      state.settings.holidays = prev;
      showToast('保存失败', 'error');
    }
    renderHolidayBlock();
    renderWidget();
  }

  function openSettings() {
    renderSettings();
    D['settings-modal'].hidden = false;
    D['cat-input'].value = '';
    D['settings-close'].focus();
    loadConflicts();
  }

  function closeSettings() {
    D['settings-modal'].hidden = true;
    if (D['w-settings']) D['w-settings'].focus();
  }

  async function addCategory() {
    const state = getState();
    const input = D['cat-input'];
    const name = input.value.trim();
    if (!name) {
      input.focus();
      return;
    }
    if (state.settings.categories.indexOf(name) >= 0) {
      showToast('这个分类已经存在');
      input.select();
      return;
    }
    state.settings.categories.push(name);
    input.value = '';
    await persistSettings();
    renderSettings();
    renderCategorySelect();
    showToast('已添加分类「' + name + '」');
    input.focus();
  }

  async function removeCategory(name) {
    const state = getState();
    if (state.settings.categories.length <= 1) {
      showToast('至少保留一个分类');
      return;
    }
    state.settings.categories = state.settings.categories.filter(function (c) { return c !== name; });
    if (state.settings.lastCategory === name) {
      state.settings.lastCategory = state.settings.categories[0];
    }
    await persistSettings();
    renderSettings();
    renderCategorySelect();
    showToast('已删除分类「' + name + '」');
  }

  // 修改全局快捷键：主进程注册失败会回退默认键，这里按实际生效值回写输入框
  async function applyHotkey(rawValue) {
    const state = getState();
    const value = String(rawValue || '').trim();
    const current = state.settings.hotkey || defaultHotkey;
    if (!value || value === current) {
      D['set-hotkey'].value = current;
      return;
    }
    const result = await apiCall('setHotkey', { key: current, ok: false }, value);
    const applied = result && typeof result.key === 'string' ? result.key : current;
    state.settings.hotkey = applied;
    D['set-hotkey'].value = applied;
    if (result && result.ok) showToast('快捷键已更新：' + applied, 'ok');
    else showToast('该组合键无效或被占用，已退回 ' + applied, 'error');
  }

  return { renderSettings, openSettings, closeSettings, addCategory, removeCategory, applyHotkey, saveFocusSetting };
}
