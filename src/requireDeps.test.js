'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { requireDeps } = require('./requireDeps.mjs');

test('requireDeps: 依赖齐全时原样返回', () => {
  const deps = { a: 1, b: false, c: 0, d: '' };
  assert.equal(requireDeps(deps, ['a', 'b', 'c', 'd'], 'demo'), deps);
});

test('requireDeps: 缺失或 null 时抛出带模块名与字段名的错误', () => {
  assert.throws(() => requireDeps({ a: 1 }, ['a', 'b'], 'calendarView'),
    /calendarView 缺少依赖: b/);
  assert.throws(() => requireDeps({ a: 1, b: null }, ['b'], 'x'), /x 缺少依赖: b/);
  assert.throws(() => requireDeps(null, ['a'], 'x'), /x 缺少依赖: a/);
});
