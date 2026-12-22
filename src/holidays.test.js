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
  assert.equal(cal().workdaysInWeek('2025-01-06'), 5);   // 普通周：周一至周五
  assert.equal(cal().workdaysInWeek('2025-02-03'), 4);   // 2/3–4 假期、2/8 调休；只数前 5 天会得 3
  // 1/28 属 1/27 那周（整周只有 1/27 一个工作日）。若不归一化、直接从 1/28 数 7 天
  //（1/28–2/3），会得到 0。
  assert.equal(cal().workdaysInWeek('2025-01-27'), 1);
  assert.equal(cal().workdaysInWeek('2025-01-28'), 1);
  const allOff = createHolidayCalendar({ enabled: true, overrides: [
    '2025-01-06', '2025-01-07', '2025-01-08', '2025-01-09', '2025-01-10', '2025-01-11', '2025-01-12'
  ].map((date) => ({ date, type: 'holiday' })) });
  assert.equal(allOff.workdaysInWeek('2025-01-06'), 0);
});

test('upcomingNotice: 只在转换日显示；非法日期返回 null', () => {
  assert.equal(cal().upcomingNotice('2025-01-27'), '明天休');   // 1/28 假期开始
  assert.equal(cal().upcomingNotice('2025-01-28'), '');         // 假期中段不重复
  assert.equal(cal().upcomingNotice('2025-02-07'), '明天班');   // 2/8 调休上班
  assert.equal(cal().upcomingNotice('2025-01-23'), '');
  assert.equal(cal().upcomingNotice('2025-02-30'), null);
  assert.equal(cal().upcomingNotice(null), null);
});

test('isHoliday: 仅休假为真（契约为布尔，非法日期为 false）', () => {
  assert.equal(cal().isHoliday('2025-01-28'), true);
  assert.equal(cal().isHoliday('2025-01-26'), false);   // 调休上班
  assert.equal(cal().isHoliday('2025-01-25'), false);   // 周末
  assert.equal(cal().isHoliday('2025-02-30'), false);   // 非法日期
});

test('nextHolidayStart: 下一段假期首日；假期中段跳到下一段；非法日期返回 null', () => {
  assert.deepEqual(cal().nextHolidayStart('2025-01-27'), { date: '2025-01-28', daysAhead: 1 });
  assert.equal(cal().nextHolidayStart('2025-01-30').date, '2025-04-04');   // 不返回本段中段
  assert.equal(cal().nextHolidayStart('2025-02-30'), null);
  assert.equal(cal().nextHolidayStart(null), null);
});

test('nextWorkdayAfterHoliday: 假期后首个工作日（含调休）；非法日期返回 null', () => {
  assert.deepEqual(cal().nextWorkdayAfterHoliday('2025-01-31'), { date: '2025-02-05', daysAhead: 5 });
  assert.deepEqual(cal().nextWorkdayAfterHoliday('2025-02-07'), { date: '2025-02-08', daysAhead: 1 });
  assert.equal(cal().nextWorkdayAfterHoliday('2025-13-01'), null);
});
