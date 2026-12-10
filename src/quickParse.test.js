'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Q = require('./quickParse.mjs');

// 2026-12-10 是周四
const NOW = new Date(2026, 11, 10, 10, 30, 0);
const CATS = ['工作', '会议', '其他'];

function parse(text, opts) {
  return Q.parseQuickInput(text, Object.assign({ now: NOW, categories: CATS }, opts || {}));
}

test('parseQuickInput: 空输入与纯文本', () => {
  assert.deepEqual(parse('').title, '');
  assert.equal(parse('').dueDate, null);
  const plain = parse('写周报');
  assert.equal(plain.title, '写周报');
  assert.equal(plain.dueDate, null);
  assert.equal(plain.category, null);
  assert.equal(plain.priority, null);
  assert.deepEqual(plain.matched, []);
});

test('parseQuickInput: 明天 + 分类 + 优先级', () => {
  const r = parse('明天下午3点前交报告 #工作 !高');
  assert.equal(r.dueDate, '2026-12-11');
  assert.equal(r.category, '工作');
  assert.equal(r.priority, 'high');
  assert.equal(r.title, '下午3点前交报告');
  assert.deepEqual(r.matched.map((m) => m.kind).sort(), ['category', 'date', 'priority']);
});

test('parseQuickInput: 相对日期', () => {
  assert.equal(parse('今天 复盘').dueDate, '2026-12-10');
  assert.equal(parse('后天 体检').dueDate, '2026-12-12');
  assert.equal(parse('大后天 交材料').dueDate, '2026-12-13');
});

test('parseQuickInput: 周几取最近的上榜日期（含今天）', () => {
  assert.equal(parse('周四 复盘').dueDate, '2026-12-10'); // 今天
  assert.equal(parse('周五 评审').dueDate, '2026-12-11');
  assert.equal(parse('周一 例会').dueDate, '2026-12-14'); // 已过则下周
  assert.equal(parse('下周一 计划').dueDate, '2026-12-14');
  assert.equal(parse('下周五 演示').dueDate, '2026-12-18');
  assert.equal(parse('周日 休息').dueDate, '2026-12-13');
});

test('parseQuickInput: 月日与斜杠日期，已过则顺延明年', () => {
  assert.equal(parse('3月5日 交材料').dueDate, '2027-03-05');
  assert.equal(parse('12月31日 结算').dueDate, '2026-12-31');
  assert.equal(parse('1/5 归档').dueDate, '2027-01-05');
  assert.equal(parse('12/31 结算').dueDate, '2026-12-31');
});

test('parseQuickInput: 显式 ISO 日期优先且不误伤', () => {
  assert.equal(parse('2026-01-05 归档').dueDate, '2026-01-05');
  assert.equal(parse('明天 2026-01-05 归档').dueDate, '2026-01-05');
});

test('parseQuickInput: 非法月日不生效并保留原文', () => {
  const r = parse('2月30日 对账');
  assert.equal(r.dueDate, null);
  assert.equal(r.title, '2月30日 对账');
});

test('parseQuickInput: 未知分类不吞 token', () => {
  const r = parse('#不存在 任务');
  assert.equal(r.category, null);
  assert.equal(r.title, '#不存在 任务');
  const ok = parse('#会议 周会');
  assert.equal(ok.category, '会议');
  assert.equal(ok.title, '周会');
});

test('parseQuickInput: 优先级中英文', () => {
  assert.equal(parse('x !中').priority, 'mid');
  assert.equal(parse('x !低').priority, 'low');
  assert.equal(parse('x !high').priority, 'high');
  assert.equal(parse('x !nope').priority, null);
});

test('parseQuickInput: 全是 token 时标题回退原文', () => {
  assert.equal(parse('明天 !高').title, '明天 !高');
});

test('parseQuickInput: 中文显式年份不被忽略', () => {
  const r = parse('2025年12月31日 结算');
  assert.equal(r.dueDate, '2025-12-31');
  assert.equal(r.title, '结算');
});

test('parseQuickInput: 闰年 2月29日 顺延到下一个闰年', () => {
  assert.equal(parse('2月29日 生日').dueDate, '2028-02-29');
});

test('parseQuickInput: 本周/这周前缀不残留', () => {
  const mon = parse('本周一 例会');
  assert.equal(mon.dueDate, '2026-12-07'); // 本周一即使已过也保留
  assert.equal(mon.title, '例会');
  assert.equal(parse('这周五 演示').dueDate, '2026-12-11');
});

test('parseQuickInput: 英文优先级 token 有边界', () => {
  const r = parse('!higher 任务');
  assert.equal(r.priority, null);
  assert.equal(r.title, '!higher 任务');
});

test('parseQuickInput: 不修改入参且 now 可为时间戳', () => {
  const text = '明天 任务';
  parse(text);
  assert.equal(text, '明天 任务');
  const r = Q.parseQuickInput('明天 任务', { now: NOW.getTime() });
  assert.equal(r.dueDate, '2026-12-11');
});
