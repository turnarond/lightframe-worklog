// settingsPersistence.mjs —— 设置的读取、补丁与落盘。
// 依赖由 appShell 注入；不 import 其它视图模块。

import { requireDeps } from './requireDeps.mjs';

const PERSIST_DEPS = ['getState', 'writeApi'];

export function createSettingsPersistence(deps) {
  requireDeps(deps, PERSIST_DEPS, 'settingsPersistence');
  const { getState, writeApi } = deps;

  async function persistSettings() {
    return writeApi('saveSettings', getState().settings);
  }

  async function patchSettings(partial) {
    const state = getState();
    state.settings = Object.assign({}, state.settings, partial);
    await persistSettings();
  }

  return { persistSettings: persistSettings, patchSettings: patchSettings };
}
