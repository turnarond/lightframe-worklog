'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { HOLIDAY_DATA } = require('./holidayData.mjs');

const YEARS = ['2025', '2026', '2027'];

function isValid(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

test('数据完整性：年份齐全、日期合法、无重复、休班不交集', () => {
  for (const y of YEARS) {
    const data = HOLIDAY_DATA[y];
    assert.ok(data, y + ' 年缺失');
    const all = (data.holidays || []).concat(data.workdays || []);
    all.forEach((d) => assert.equal(isValid(d), true, y + ' 非法日期 ' + d));
    assert.equal(new Set(all).size, all.length, y + ' 年有重复日期');
    (data.holidays || []).forEach((d) => assert.equal((data.workdays || []).includes(d), false, y + ' 休班交集 ' + d));
    (data.holidays || []).forEach((d) => assert.equal(d.slice(0, 4), y, y + ' 年混入他年日期 ' + d));
  }
});

test('关键锚点（按官方通知原文核对）', () => {
  // 2025：春节 1/28–2/4，调休 1/26、2/8；国庆中秋 10/1–10/8，调休 9/28、10/11。
  assert.equal(HOLIDAY_DATA['2025'].holidays.includes('2025-01-28'), true);
  assert.equal(HOLIDAY_DATA['2025'].holidays.includes('2025-02-04'), true);
  assert.equal(HOLIDAY_DATA['2025'].workdays.includes('2025-01-26'), true);
  assert.equal(HOLIDAY_DATA['2025'].workdays.includes('2025-02-08'), true);
  assert.equal(HOLIDAY_DATA['2025'].workdays.includes('2025-09-28'), true);
  assert.equal(HOLIDAY_DATA['2025'].workdays.includes('2025-10-11'), true);
  // 2026：春节 2/15–2/23，调休 2/14、2/28；国庆 10/1–10/7，调休 9/20、10/10；元旦调休 1/4。
  assert.equal(HOLIDAY_DATA['2026'].holidays.includes('2026-02-15'), true);
  assert.equal(HOLIDAY_DATA['2026'].holidays.includes('2026-02-23'), true);
  assert.equal(HOLIDAY_DATA['2026'].holidays.includes('2026-10-01'), true);
  assert.equal(HOLIDAY_DATA['2026'].holidays.includes('2026-10-07'), true);
  assert.equal(HOLIDAY_DATA['2026'].workdays.includes('2026-01-04'), true);
  assert.equal(HOLIDAY_DATA['2026'].workdays.includes('2026-02-14'), true);
  assert.equal(HOLIDAY_DATA['2026'].workdays.includes('2026-02-28'), true);
  assert.equal(HOLIDAY_DATA['2026'].workdays.includes('2026-09-20'), true);
  assert.equal(HOLIDAY_DATA['2026'].workdays.includes('2026-10-10'), true);
  // 2027：春节 2/5–2/13，调休 1/31、2/14；国庆 10/1–10/7，调休 9/26、10/9；端午 6/9、中秋 9/15 单日。
  assert.equal(HOLIDAY_DATA['2027'].holidays.includes('2027-02-05'), true);
  assert.equal(HOLIDAY_DATA['2027'].holidays.includes('2027-02-13'), true);
  assert.equal(HOLIDAY_DATA['2027'].holidays.includes('2027-06-09'), true);
  assert.equal(HOLIDAY_DATA['2027'].holidays.includes('2027-09-15'), true);
  assert.equal(HOLIDAY_DATA['2027'].holidays.includes('2027-10-07'), true);
  assert.equal(HOLIDAY_DATA['2027'].workdays.includes('2027-01-31'), true);
  assert.equal(HOLIDAY_DATA['2027'].workdays.includes('2027-02-14'), true);
  assert.equal(HOLIDAY_DATA['2027'].workdays.includes('2027-05-08'), true);
  assert.equal(HOLIDAY_DATA['2027'].workdays.includes('2027-09-26'), true);
  assert.equal(HOLIDAY_DATA['2027'].workdays.includes('2027-10-09'), true);
});

test('天数与官方通知的区间合计一致（防逐日展开漏日）', () => {
  // 2025：元旦 1 + 春节 8 + 清明 3 + 劳动 5 + 端午 3 + 国庆中秋 8 = 28；调休 5。
  // 2026：元旦 3 + 春节 9 + 清明 3 + 劳动 5 + 端午 3 + 中秋 3 + 国庆 7 = 33；调休 6。
  // 2027：元旦 3 + 春节 9 + 清明 3 + 劳动 5 + 端午 1 + 中秋 1 + 国庆 7 = 29；调休 5。
  const expected = {
    '2025': { holidays: 28, workdays: 5 },
    '2026': { holidays: 33, workdays: 6 },
    '2027': { holidays: 29, workdays: 5 },
  };
  for (const y of YEARS) {
    assert.equal(HOLIDAY_DATA[y].holidays.length, expected[y].holidays, y + ' 年放假日数');
    assert.equal(HOLIDAY_DATA[y].workdays.length, expected[y].workdays, y + ' 年调休日数');
  }
});
