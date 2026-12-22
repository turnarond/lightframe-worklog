'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./headerDisplay.mjs');

test('clockText: 时/分补零', () => {
  const d = new Date(2026, 11, 7, 9, 5, 30);
  assert.equal(H.clockText(d), '09:05');
});

test('headerDateText: 月/日 + 星期', () => {
  assert.equal(H.headerDateText('2026-12-07'), '12/07 周一');
  assert.equal(H.headerDateText('2026-12-06'), '12/06 周日');
  assert.equal(H.headerDateText('bad'), ' ');
});

test('pinButtonAttrs: 置顶状态对应文案与 aria', () => {
  assert.deepEqual(H.pinButtonAttrs(true), { ariaPressed: 'true', title: '取消窗口置顶' });
  assert.deepEqual(H.pinButtonAttrs(false), { ariaPressed: 'false', title: '窗口置顶' });
});

test('validTab: 只接受三个 Tab', () => {
  assert.equal(H.validTab('task'), true);
  assert.equal(H.validTab('daily'), true);
  assert.equal(H.validTab('weekly'), true);
  assert.equal(H.validTab('other'), false);
  assert.equal(H.validTab(null), false);
});

test('categoryFallback: 空分类回退', () => {
  assert.equal(H.categoryFallback([], '未分类'), '未分类');
  assert.equal(H.categoryFallback(['工作'], '未分类'), '工作');
});

test('dayTypeBadgeText / upcomingText', () => {
  assert.equal(H.dayTypeBadgeText('holiday'), '休');
  assert.equal(H.dayTypeBadgeText('makeup'), '班');
  assert.equal(H.dayTypeBadgeText('normal'), '');
  assert.equal(H.upcomingText('normal', 'holiday'), '明天休');
  assert.equal(H.upcomingText('holiday', 'makeup'), '明天班');
  assert.equal(H.upcomingText('holiday', 'holiday'), '');
  assert.equal(H.upcomingText('normal', 'weekend'), '');
});
