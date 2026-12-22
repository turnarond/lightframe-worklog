'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { registerAlarmsIpc } = require('../main/ipc-alarms.mjs');

// 假 runtime：记录调用参数并返回可断言的结果；时间校验与真实 runtime 同责（IPC 层不校验）。
function makeRuntime(now) {
  const calls = [];
  return {
    calls: calls,
    state: () => { calls.push(['state']); return { alarms: [], firing: null }; },
    add: async (input) => {
      calls.push(['add', input]);
      if (!input || !Number.isFinite(input.at) || input.at <= now) throw new Error('闹钟时间必须晚于当前时间');
      return { id: 'a1', at: input.at, message: input.message, status: 'pending' };
    },
    remove: async (id) => { calls.push(['remove', id]); return { removed: id }; },
    snooze: async (id, minutes) => { calls.push(['snooze', id, minutes]); return { id: id, snoozedUntil: now + minutes * 60000 }; },
    resend: async (id) => { calls.push(['resend', id]); return { resent: id }; },
    dismiss: async (id) => { calls.push(['dismiss', id]); return { dismissed: id }; },
    openWindow: () => { calls.push(['openWindow']); return true; }
  };
}

test('注册全部 alarms 通道并转发到同名方法', async () => {
  const handlers = {};
  const ipcMain = { handle: (ch, fn) => { handlers[ch] = fn; } };
  const runtime = makeRuntime(1700000000000);
  registerAlarmsIpc({ ipcMain, runtime });
  for (const ch of ['alarms:list', 'alarms:add', 'alarms:remove', 'alarms:snooze', 'alarms:resend', 'alarms:dismiss']) {
    assert.equal(typeof handlers[ch], 'function', ch + ' 必须注册');
  }
  assert.deepEqual(await handlers['alarms:list']({}), { alarms: [], firing: null });
  const input = { at: 1700000060000, message: '喝水' };
  assert.deepEqual(await handlers['alarms:add']({}, input), { id: 'a1', at: 1700000060000, message: '喝水', status: 'pending' });
  // add 传参原样：同一对象，不改名、不裁剪
  assert.equal(runtime.calls.find((c) => c[0] === 'add')[1], input);
  assert.deepEqual(await handlers['alarms:remove']({}, 'a1'), { removed: 'a1' });
  assert.deepEqual(await handlers['alarms:snooze']({}, { id: 'a1', minutes: 5 }), { id: 'a1', snoozedUntil: 1700000300000 });
  assert.deepEqual(await handlers['alarms:resend']({}, 'a1'), { resent: 'a1' });
  assert.deepEqual(await handlers['alarms:dismiss']({}, 'a1'), { dismissed: 'a1' });
  // 每个通道必须转发到同名方法（防止 snooze 误接 resend 之类），且 sans 参数拆包正确
  assert.deepEqual(runtime.calls, [
    ['state'],
    ['add', input],
    ['remove', 'a1'],
    ['snooze', 'a1', 5],
    ['resend', 'a1'],
    ['dismiss', 'a1']
  ]);
});

test('alarms:openWindow 注册并转发到 runtime.openWindow', async () => {
  const handlers = {};
  const ipcMain = { handle: (ch, fn) => { handlers[ch] = fn; } };
  const runtime = makeRuntime(1700000000000);
  registerAlarmsIpc({ ipcMain, runtime });
  assert.equal(typeof handlers['alarms:openWindow'], 'function', 'alarms:openWindow 必须注册');
  await handlers['alarms:openWindow']({});
  assert.deepEqual(runtime.calls, [['openWindow']]);
});

test('alarms:add 过去时间由 runtime 拒绝，IPC 层原样抛出', async () => {
  const handlers = {};
  const ipcMain = { handle: (ch, fn) => { handlers[ch] = fn; } };
  const runtime = makeRuntime(1700000000000);
  registerAlarmsIpc({ ipcMain, runtime });
  await assert.rejects(handlers['alarms:add']({}, { at: 1699999999999, message: '过去' }), /闹钟时间必须晚于当前时间/);
});
