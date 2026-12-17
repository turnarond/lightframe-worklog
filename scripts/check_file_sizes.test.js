'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('./check_file_sizes.js');

const BASE = {
  version: 1,
  files: { 'a.js': { max: 3, reason: 'r', review: 'd' } }
};

test('checkSizes: 等于或低于基线通过', () => {
  assert.deepEqual(C.checkSizes({ baseline: BASE, read: () => 'x\ny\nz\n' }), []);
  assert.deepEqual(C.checkSizes({ baseline: BASE, read: () => 'x\n' }), []);
});

test('checkSizes: 超过基线失败并给出差值', () => {
  const f = C.checkSizes({ baseline: BASE, read: () => 'x\ny\nz\nw\n' });
  assert.equal(f.length, 1);
  assert.equal(f[0].current, 4);
  assert.match(f[0].message, /超过基线 1 行/);
});

test('checkSizes: 不可读文件与缺 max 都报错', () => {
  const a = C.checkSizes({ baseline: BASE, read: () => { throw new Error('boom'); } });
  assert.match(a[0].message, /无法读取/);
  const b = C.checkSizes({ baseline: { files: { 'b.js': { reason: 'x' } } }, read: () => '' });
  assert.match(b[0].message, /缺少 max/);
});

test('wcLines 使用 wc -l 口径', () => {
  assert.equal(C.wcLines('a\nb\n'), 2);
  assert.equal(C.wcLines('a\nb'), 1);
  assert.equal(C.wcLines(''), 0);
});
