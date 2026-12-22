'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('./settingsMerge.mjs');

const defaults = {
  categories: ['工作', '生活'],
  lastCategory: '工作',
  launchAtLogin: true,
  alwaysOnTop: true,
  closeToTray: true,
  morningReminder: true,
  hotkey: 'Ctrl+Shift+Space',
  weeklyPlans: {},
  syncCode: '',
  serverUrl: '',
  widget: { opacity: 0.9, blur: 14, scale: 1, expanded: false, rect: null }
};

test('mergeSettings: 空入参返回完整默认值', () => {
  const r = M.mergeSettings(null, defaults);
  assert.deepEqual(r.categories, ['工作', '生活']);
  assert.equal(r.lastCategory, '工作');
  assert.equal(r.launchAtLogin, true);
  assert.equal(r.widget.opacity, 0.9);
  assert.equal(r.widget.rect, null);
  assert.deepEqual(r.weeklyPlans, {});
});

test('mergeSettings: 清理非法分类与脏字符串', () => {
  const r = M.mergeSettings({
    categories: ['  工作  ', '', 42, '生活'],
    lastCategory: '不存在'
  }, defaults);
  assert.deepEqual(r.categories, ['工作', '生活']);
  assert.equal(r.lastCategory, '工作');
});

test('mergeSettings: widget 字段类型校验与 rect 校验', () => {
  const r = M.mergeSettings({
    widget: { opacity: 'bad', blur: 20, scale: 1.25, expanded: 'yes', rect: { x: 'bad', y: 2 } }
  }, defaults);
  assert.equal(r.widget.opacity, 0.9);
  assert.equal(r.widget.blur, 20);
  assert.equal(r.widget.scale, 1.25);
  assert.equal(r.widget.expanded, false);
  assert.equal(r.widget.rect, null);
});

test('mergeSettings: 保留合法 sync / backup / capture / weeklyPlans', () => {
  const r = M.mergeSettings({
    syncCode: 'ABC123', serverUrl: 'https://s', syncPaused: true,
    backup: { enabled: false },
    capture: { clipboardPrefill: true },
    weeklyPlans: { '2026-W48': 'plan' }
  }, defaults);
  assert.equal(r.syncCode, 'ABC123');
  assert.equal(r.serverUrl, 'https://s');
  assert.equal(r.syncPaused, true);
  assert.equal(r.backup.enabled, false);
  assert.equal(r.capture.clipboardPrefill, true);
  assert.deepEqual(r.weeklyPlans, { '2026-W48': 'plan' });
  // 默认关闭；非布尔值回退 false
  assert.equal(M.mergeSettings({}, defaults).capture.clipboardPrefill, false);
  assert.equal(M.mergeSettings({ capture: { clipboardPrefill: 'yes' } }, defaults).capture.clipboardPrefill, false);
});

test('mergeSettings: weeklyPlans 为数组时回退空对象', () => {
  const r = M.mergeSettings({ weeklyPlans: [1, 2] }, defaults);
  assert.deepEqual(r.weeklyPlans, {});
});

test('mergeSettings: 不修改入参', () => {
  const raw = { categories: ['工作'], widget: { opacity: 0.5 } };
  M.mergeSettings(raw, defaults);
  assert.deepEqual(raw, { categories: ['工作'], widget: { opacity: 0.5 } });
});

test('mergeSettings: morningReminder 默认 true、保留 false、非布尔回落 true', () => {
  assert.equal(M.mergeSettings({}, defaults).morningReminder, true);
  assert.equal(M.mergeSettings({ morningReminder: false }, defaults).morningReminder, false);
  assert.equal(M.mergeSettings({ morningReminder: 'yes' }, defaults).morningReminder, true);
  assert.notEqual(M.mergeSettings({ morningReminder: false }, defaults).morningReminder, undefined);
});

test('holidays 经渲染层白名单合并不丢失', () => {
  const merged = M.mergeSettings({ holidays: { enabled: false, overrides: [{ date: '2025-01-01', type: 'holiday' }] } }, defaults);
  assert.equal(merged.holidays.enabled, false);
  assert.equal(merged.holidays.overrides.length, 1);
  assert.deepEqual(M.mergeSettings({}, defaults).holidays, { enabled: true, overrides: [] });
});
