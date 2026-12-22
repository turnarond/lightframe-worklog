// paletteView.mjs —— Ctrl+K 命令面板：候选、渲染、开关与动作分发。
// 导航动作由 appShell 注入，避免视图之间互相 import。

import { requireDeps } from './requireDeps.mjs';
import { buildCommands, rankCommands } from './commandPalette.mjs';

const PALETTE_DEPS = ['getState', 'D', 'document', 'actions'];
const ACTION_DEPS = ['switchTab', 'setViewDay', 'openSettings', 'toggleExpand', 'openEditor', 'openAlarmWindow'];

export function createPaletteView(deps) {
  requireDeps(deps, PALETTE_DEPS, 'paletteView');
  const { getState, D, document, actions } = deps;
  requireDeps(actions, ACTION_DEPS, 'paletteView.actions');

  function paletteCommands() {
    return buildCommands({ tasks: getState().tasks });
  }

  function renderPalette() {
    const state = getState();
    if (!D['palette-list'] || !D['palette-input']) return;
    const items = rankCommands(D['palette-input'].value, paletteCommands(), 10);
    state.paletteItems = items;
    if (state.paletteIndex >= items.length) state.paletteIndex = Math.max(0, items.length - 1);
    D['palette-list'].textContent = '';
    items.forEach(function (cmd, i) {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'palette-item' + (i === state.paletteIndex ? ' active' : '');
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', String(i === state.paletteIndex));
      const label = document.createElement('span');
      label.className = 'palette-label';
      label.textContent = cmd.label;
      const hint = document.createElement('span');
      hint.className = 'palette-hint-text';
      hint.textContent = cmd.hint || '';
      row.appendChild(label);
      row.appendChild(hint);
      row.addEventListener('click', function () { runPalette(cmd); });
      D['palette-list'].appendChild(row);
    });
    if (!items.length) {
      const empty = document.createElement('p');
      empty.className = 'set-tip';
      empty.textContent = '没有匹配的命令';
      D['palette-list'].appendChild(empty);
    }
  }

  function openPalette() {
    const state = getState();
    if (!D['palette']) return;
    state.paletteReturn = document.activeElement;
    D['palette'].hidden = false;
    D['palette-input'].value = '';
    state.paletteIndex = 0;
    renderPalette();
    D['palette-input'].focus();
  }

  function closePalette() {
    const state = getState();
    if (!D['palette']) return;
    D['palette'].hidden = true;
    const back = state.paletteReturn;
    state.paletteReturn = null;
    if (back && typeof back.focus === 'function') back.focus();
  }

  function runPalette(cmd) {
    if (!cmd) return;
    const state = getState();
    closePalette();
    const action = cmd.action || {};
    if (action.type === 'tab') actions.switchTab(action.tab);
    else if (action.type === 'today') { actions.setViewDay(state.today); actions.switchTab('task'); }
    else if (action.type === 'settings') actions.openSettings();
    else if (action.type === 'expand') actions.toggleExpand();
    else if (action.type === 'task') actions.openEditor(action.id);
    else if (action.type === 'alarm') actions.openAlarmWindow();
  }

  return { paletteCommands, renderPalette, openPalette, closePalette, runPalette };
}
