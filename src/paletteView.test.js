'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createPaletteView } = require('./paletteView.mjs');

function node() {
  return {
    type: '', className: '', textContent: '', hidden: false, children: [], attrs: {},
    appendChild(c) { this.children.push(c); return c; },
    setAttribute(k, v) { this.attrs[k] = v; },
    addEventListener() {},
    focus() { this.focused = true; }
  };
}

function make() {
  const state = {
    tasks: [{ id: 't1', title: '写周报', done: false, deletedAt: null }],
    paletteIndex: 0,
    paletteItems: [],
    paletteReturn: null,
    today: '2026-12-10'
  };
  const D = { palette: node(), 'palette-input': node(), 'palette-list': node() };
  const calls = [];
  const trigger = node();
  const document = { activeElement: trigger, createElement: () => node() };
  const view = createPaletteView({
    getState: () => state,
    D,
    document,
    actions: {
      switchTab: (t) => calls.push('tab:' + t),
      setViewDay: (d) => calls.push('day:' + d),
      openSettings: () => calls.push('settings'),
      toggleExpand: () => calls.push('expand'),
      openEditor: (id) => calls.push('edit:' + id),
      openAlarmWindow: () => calls.push('alarm')
    }
  });
  return { view, state, D, calls, trigger };
}

test('paletteCommands: 含固定动作与任务', () => {
  const { view } = make();
  const ids = view.paletteCommands().map((c) => c.id);
  assert.ok(ids.includes('settings'));
  assert.ok(ids.includes('task:t1'));
});

test('renderPalette: 生成候选行并记录选中项', () => {
  const { view, state, D } = make();
  D['palette-input'].value = '设置';
  view.renderPalette();
  assert.equal(state.paletteItems[0].id, 'settings');
  assert.equal(D['palette-list'].children.length, 1);
  assert.match(D['palette-list'].children[0].className, /active/);
});

test('renderPalette: 无匹配时显示空态', () => {
  const { view, D } = make();
  D['palette-input'].value = 'zzzz';
  view.renderPalette();
  assert.equal(D['palette-list'].children[0].className, 'set-tip');
});

test('openPalette / closePalette: 显隐与焦点归还', () => {
  const { view, state, D, trigger } = make();
  view.openPalette();
  assert.equal(D['palette'].hidden, false);
  assert.equal(state.paletteReturn, trigger);
  assert.equal(D['palette-input'].focused, true);
  view.closePalette();
  assert.equal(D['palette'].hidden, true);
  assert.equal(trigger.focused, true);
  assert.equal(state.paletteReturn, null);
});

test('runPalette: 六类动作分发', () => {
  const { view, calls } = make();
  view.runPalette({ action: { type: 'tab', tab: 'daily' } });
  view.runPalette({ action: { type: 'today' } });
  view.runPalette({ action: { type: 'settings' } });
  view.runPalette({ action: { type: 'expand' } });
  view.runPalette({ action: { type: 'task', id: 't1' } });
  view.runPalette({ action: { type: 'alarm' } });
  assert.deepEqual(calls, ['tab:daily', 'day:2026-12-10', 'tab:task', 'settings', 'expand', 'edit:t1', 'alarm']);
});
