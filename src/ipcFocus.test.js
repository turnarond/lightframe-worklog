'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { registerFocusIpc } = require('../main/ipc-focus.mjs');

test('注册全部 focus 通道并转发到 focus 实例', async () => {
  const handlers = {};
  const ipcMain = { handle: (ch, fn) => { handlers[ch] = fn; } };
  const calls = [];
  const focus = {
    start: (o) => { calls.push(['start', o]); return { phase: 'focus' }; },
    pause: () => ({ phase: 'paused' }), resume: () => ({ phase: 'focus' }),
    skip: () => ({ phase: 'shortBreak' }), stop: () => ({ phase: 'stopped' }),
    snapshot: () => ({ phase: 'snap' }), summary: async () => ({ todayMs: 1, weekMs: 2 }),
    listSessions: async () => [{ id: 's1' }]
  };
  let opened = 0;
  registerFocusIpc({ ipcMain, focus, openFocusWindow: () => { opened++; }, listTasks: async () => [{ id: 't1', title: '任务一' }] });
  for (const ch of ['focus:start', 'focus:pause', 'focus:resume', 'focus:skip', 'focus:stop', 'focus:getState', 'focus:openWindow', 'focus:summary', 'focus:listTasks', 'focus:listSessions']) {
    assert.equal(typeof handlers[ch], 'function', ch + ' 必须注册');
  }
  assert.deepEqual(await handlers['focus:start']({}, { taskId: 't1' }), { phase: 'focus' });
  assert.deepEqual(calls, [['start', { taskId: 't1' }]]);
  // 每个通道必须转发到同名方法（防止 pause 误接 resume 之类）
  assert.deepEqual(await handlers['focus:pause']({}), { phase: 'paused' });
  assert.deepEqual(await handlers['focus:resume']({}), { phase: 'focus' });
  assert.deepEqual(await handlers['focus:skip']({}), { phase: 'shortBreak' });
  assert.deepEqual(await handlers['focus:stop']({}), { phase: 'stopped' });
  assert.deepEqual(await handlers['focus:getState']({}), { phase: 'snap' });
  handlers['focus:openWindow']({});
  assert.equal(opened, 1);
  assert.deepEqual(await handlers['focus:summary']({}), { todayMs: 1, weekMs: 2 });
  assert.deepEqual(await handlers['focus:listTasks']({}), [{ id: 't1', title: '任务一' }]);
  assert.deepEqual(await handlers['focus:listSessions']({}), [{ id: 's1' }]);
});
