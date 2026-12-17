// settingsView.mjs —— 设置弹窗渲染、分类增删与全局快捷键。
// 依赖由 appShell 注入；不 import 其它视图模块。

import { requireDeps } from './requireDeps.mjs';

const SETTINGS_DEPS = ['getState', 'D', 'el', 'clear', 'renderVersion', 'renderSyncArea',
  'renderBackupArea', 'renderUsageSummary', 'loadConflicts', 'renderCategorySelect',
  'persistSettings', 'showToast', 'apiCall', 'defaultHotkey'];

export function createSettingsView(deps) {
  requireDeps(deps, SETTINGS_DEPS, 'settingsView');
  const {
    getState, D, el, clear, renderVersion, renderSyncArea, renderBackupArea, renderUsageSummary,
    loadConflicts, renderCategorySelect, persistSettings, showToast, apiCall, defaultHotkey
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
    renderVersion();
    renderSyncArea();
    renderBackupArea();
    renderUsageSummary();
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

  return { renderSettings, openSettings, closeSettings, addCategory, removeCategory, applyHotkey };
}
