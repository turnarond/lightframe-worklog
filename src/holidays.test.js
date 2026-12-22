'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createHolidayCalendar } = require('./holidays.mjs');

const cal = () => createHolidayCalendar({ enabled: true, overrides: [] });

test('dayType: 休假、调休、周末、普通日', () => {
  assert.equal(cal().dayType('2025-01-28'), 'holiday');
  assert.equal(cal().dayType('2025-01-26'), 'makeup');
  assert.equal(cal().dayType('2025-01-25'), 'weekend');   // 周六
  assert.equal(cal().dayType('2025-01-23'), 'normal');    // 周四
});

test('isWorkday: makeup 与 normal 为真，holiday/weekend 为假', () => {
  assert.equal(cal().isWorkday('2025-01-26'), true);
  assert.equal(cal().isWorkday('2025-01-23'), true);
  assert.equal(cal().isWorkday('2025-01-28'), false);
  assert.equal(cal().isWorkday('2025-01-25'), false);
});

test('enabled=false：官方数据与覆盖都不生效', () => {
  const off = createHolidayCalendar({ enabled: false, overrides: [{ date: '2025-01-23', type: 'holiday' }] });
  assert.equal(off.dayType('2025-01-28'), 'normal');    // 周四，不再算假日
  assert.equal(off.dayType('2025-01-23'), 'normal');    // 覆盖也不生效
  assert.equal(off.dayType('2025-01-25'), 'weekend');
});

test('覆盖优先且同日 last-wins', () => {
  const c = createHolidayCalendar({ enabled: true, overrides: [
    { date: '2025-01-23', type: 'holiday' },
    { date: '2025-01-23', type: 'makeup' }
  ] });
  assert.equal(c.dayType('2025-01-23'), 'makeup');
});

test('非法日期返回 null；非数组 overrides 不抛错', () => {
  assert.equal(cal().dayType('2025-02-30'), null);
  assert.equal(cal().dayType(null), null);
  assert.equal(cal().isWorkday('2025-13-01'), null);
  assert.equal(cal().workdaysInWeek('2025-02-30'), null);
  assert.doesNotThrow(() => createHolidayCalendar({ enabled: true, overrides: 'x' }));
});

test('workdaysInWeek: 跨年周逐日查表、非周一入参归一化、整周假期为 0', () => {
  assert.equal(cal().workdaysInWeek('2026-12-28'), cal().workdaysInWeek('2026-12-31'));
  assert.equal(typeof cal().workdaysInWeek('2026-12-28'), 'number');
  const allOff = createHolidayCalendar({ enabled: true, overrides: [
    '2025-01-06', '2025-01-07', '2025-01-08', '2025-01-09', '2025-01-10', '2025-01-11', '2025-01-12'
  ].map((date) => ({ date, type: 'holiday' })) });
  assert.equal(allOff.workdaysInWeek('2025-01-06'), 0);
});

test('upcomingNotice: 只在转换日显示', () => {
  assert.equal(cal().upcomingNotice('2025-01-27'), '明天休');   // 1/28 假期开始
  assert.equal(cal().upcomingNotice('2025-01-28'), '');         // 假期中段不重复
  assert.equal(cal().upcomingNotice('2025-02-07'), '明天班');   // 2/8 调休上班
  assert.equal(cal().upcomingNotice('2025-01-23'), '');
});
