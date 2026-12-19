'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createFocusView } = require('./focusView.mjs');

function fakeNode() {
  return { textContent: '', hidden: false, disabled: false, className: '', children: [], addEventListener() {} };
}

function harness() {
  const ids = ['focus-phase', 'focus-time', 'focus-task', 'focus-start', 'focus-pause',
    'focus-resume', 'focus-skip', 'focus-stop', 'focus-dots'];
  const D = {};
  ids.forEach((id) => { D[id] = fakeNode(); });
  const handlers = {};
  const bridge = {
    onState: (cb) => { handlers.state = cb; },
    getState: async () => ({ phase: 'focus', taskId: 't1', taskTitle: '写计划', round: 2, remainingMs: 65000, totalMs: 1500000 }),
    start: async () => ({}), pause: async () => ({}), resume: async () => ({}),
    skip: async () => ({}), stop: async () => ({}), listTasks: async () => []
  };
  const view = createFocusView({ getD: () => D, bridge, document: { getElementById: (id) => D[id] } });
  return { view, D, bridge, handlers };
}

test('render: 阶段、倒计时、任务名与轮次圆点', () => {
  const h = harness();
  h.view.render({ phase: 'focus', taskId: 't1', taskTitle: '写计划', round: 2, remainingMs: 65000, totalMs: 1500000 });
  assert.equal(h.D['focus-phase'].textContent, '专注');
  assert.equal(h.D['focus-time'].textContent, '01:05');
  assert.equal(h.D['focus-task'].textContent, '写计划');
  assert.equal((h.D['focus-dots'].textContent.match(/●/g) || []).length, 2);
});

test('render: 暂停态显示继续按钮', () => {
  const h = harness();
  h.view.render({ phase: 'paused', pausedPhase: 'shortBreak', round: 1, remainingMs: 300000, totalMs: 300000 });
  assert.equal(h.D['focus-phase'].textContent, '短休（已暂停）');
  assert.equal(h.D['focus-resume'].hidden, false);
  assert.equal(h.D['focus-pause'].hidden, true);
});
