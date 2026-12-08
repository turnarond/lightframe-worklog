'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('../main/timeUtils.mjs');

test('pad2: 补零与两位数透传', () => {
  assert.equal(T.pad2(1), '01');
  assert.equal(T.pad2(9), '09');
  assert.equal(T.pad2(10), '10');
  assert.equal(T.pad2(12), '12');
});

test('todayString: 本地日期 YYYY-MM-DD', () => {
  const s = T.todayString();
  assert.match(s, /^\d{4}-\d{2}-\d{2}$/);
  const d = new Date();
  const expect = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  assert.equal(s, expect);
});

test('hhmmString: 本地时间 HH:MM', () => {
  const s = T.hhmmString();
  assert.match(s, /^\d{2}:\d{2}$/);
  const d = new Date();
  const expect = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  assert.equal(s, expect);
});
