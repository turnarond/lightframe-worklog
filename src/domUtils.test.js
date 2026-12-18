'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createDomUtils } = require('./domUtils.mjs');

function fakeDocument() {
  const calls = [];
  return {
    calls: calls,
    document: {
      getElementById: function (id) { calls.push(id); return { id: id }; },
      querySelectorAll: function () { return [{ tab: 'a' }, { tab: 'b' }]; },
      querySelector: function (sel) { return { sel: sel }; }
    }
  };
}

test('cacheDom 就地填充传入的 D 并返回 tabs/sections（D 身份不变）', function () {
  const fake = fakeDocument();
  const D = {};
  const dom = createDomUtils({ getState: function () { return { tasks: [] }; }, document: fake.document, D: D });
  const out = dom.cacheDom();

  // 身份契约：填充的是调用方传入的同一个对象；内部若重新赋值 D，这里仍为空。
  assert.ok(Object.keys(D).length > 50, 'D 应被就地填充');
  // 逐 id 哨兵对账：每个请求的 id 都落在同名键上，无错位、无遗漏；除 D.tabs 外一一对应。
  fake.calls.forEach(function (id) { assert.strictEqual(D[id].id, id); });
  assert.strictEqual(fake.calls.length, Object.keys(D).length - 1);

  assert.deepStrictEqual(out.tabs, [{ tab: 'a' }, { tab: 'b' }]);
  assert.deepStrictEqual(out.sections, {
    task: D['view-task'], daily: D['view-daily'], weekly: D['view-weekly']
  });
  assert.strictEqual(D.tabs.sel, '.tabs');
});
