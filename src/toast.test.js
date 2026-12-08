'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('./toast.mjs');

function fakeDocument() {
  return {
    createTextNode: (s) => ({ type: 'text', text: s }),
    createElement: () => ({
      type: '', className: '', textContent: '', listeners: {},
      addEventListener(evt, fn) { this.listeners[evt] = fn; }
    })
  };
}

function node() {
  return { textContent: '', className: '', children: [], appendChild(c) { this.children.push(c); } };
}

test('showToast: 无节点时静默返回', () => {
  const t = T.createToast({ getNode: () => null, document: fakeDocument() });
  assert.doesNotThrow(() => t.showToast('hi'));
});

test('showToast: 内容与 kind', () => {
  const n = node();
  const t = T.createToast({ getNode: () => n, document: fakeDocument() });
  t.showToast('保存成功', 'ok');
  assert.equal(n.children[0].text, '保存成功');
  assert.equal(n.className, 'toast ok show');
});

test('showToast: 带 action 时添加 actionable 类与按钮', () => {
  const n = node();
  let clicked = 0;
  const t = T.createToast({ getNode: () => n, document: fakeDocument() });
  t.showToast('已删除', 'ok', { label: '撤销', run: () => { clicked++; } });
  assert.equal(n.className, 'toast ok actionable show');
  const btn = n.children.find((c) => c.className === 'toast-action');
  assert.ok(btn, '应有撤销按钮');
  assert.equal(btn.textContent, '撤销');
  btn.listeners.click();
  assert.equal(clicked, 1);
});

test('showToast: action 点击后移除 show 类', () => {
  const n = node();
  const t = T.createToast({ getNode: () => n, document: fakeDocument() });
  t.showToast('x', 'ok', { label: '撤销', run() {} });
  const btn = n.children.find((c) => c.className === 'toast-action');
  btn.listeners.click();
  assert.equal(n.className, 'toast ok actionable');
});

test('showToast: 超时后移除 show 类', async () => {
  const n = node();
  let captured;
  const t = T.createToast({
    getNode: () => n, document: fakeDocument(),
    setTimeout: (fn, ms) => { captured = { fn, ms }; return 1; },
    clearTimeout: () => {}
  });
  t.showToast('临时');
  assert.equal(captured.ms, 2200);
  captured.fn();
  assert.equal(n.className, 'toast');
});

test('showToast: 带 action 超时更久', () => {
  const n = node();
  let captured;
  const t = T.createToast({
    getNode: () => n, document: fakeDocument(),
    setTimeout: (fn, ms) => { captured = { ms }; return 1; },
    clearTimeout: () => {}
  });
  t.showToast('x', 'ok', { label: '撤销', run() {} });
  assert.equal(captured.ms, 6000);
});

test('createThrottle: 同一 key 在时间窗内只放行一次', () => {
  let t = 1000;
  const th = T.createThrottle({ windowMs: 60000, now: () => t });
  assert.equal(th.shouldNotify('tasks:t1'), true);
  assert.equal(th.shouldNotify('tasks:t1'), false, '60s 内重复应被拦截');
  t += 59999;
  assert.equal(th.shouldNotify('tasks:t1'), false, '窗口内仍拦截');
  t += 1;
  assert.equal(th.shouldNotify('tasks:t1'), true, '超过窗口后放行');
});

test('createThrottle: 不同 key 互不影响', () => {
  let t = 1000;
  const th = T.createThrottle({ windowMs: 60000, now: () => t });
  assert.equal(th.shouldNotify('tasks:t1'), true);
  assert.equal(th.shouldNotify('logs:l1'), true, '不同 key 应各自放行');
  assert.equal(th.shouldNotify('tasks:t1'), false);
});
