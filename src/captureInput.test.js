'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const CI = require('./captureInput.mjs');

test('splitClipboardText: 单行只做标题', () => {
  assert.deepEqual(CI.splitClipboardText('  写周报  '), { title: '写周报', details: '' });
});

test('splitClipboardText: 多行首行进标题，其余进详情', () => {
  const r = CI.splitClipboardText('修复登录问题\r\n\r\n- 复现步骤\r\n- 期望结果');
  assert.equal(r.title, '修复登录问题');
  assert.equal(r.details, '- 复现步骤\n- 期望结果');
});

test('splitClipboardText: 空文本与纯空白', () => {
  assert.deepEqual(CI.splitClipboardText(''), { title: '', details: '' });
  assert.deepEqual(CI.splitClipboardText(' \r\n\t '), { title: '', details: '' });
  assert.deepEqual(CI.splitClipboardText(null), { title: '', details: '' });
});

test('splitClipboardText: 超长文本截断，首行余量并入详情', () => {
  const long = 'x'.repeat(500);
  const r = CI.splitClipboardText(long + '\n' + 'y'.repeat(9000));
  assert.equal(r.title.length, CI.TITLE_MAX);
  assert.equal(r.details.indexOf('x'), 0);
  assert.equal(r.details.length, CI.DETAILS_MAX);
});

test('appendPathsToDetails: 不修改传入的路径数组', () => {
  const paths = ['D:\\a.txt'];
  CI.appendPathsToDetails('', paths);
  assert.deepEqual(paths, ['D:\\a.txt']);
});

test('appendPathsToDetails: 追加路径并去重', () => {
  const out = CI.appendPathsToDetails('', ['D:\\a.txt', 'D:\\b\\', '']);
  assert.equal(out, '· D:\\a.txt\n· D:\\b\\');
  const again = CI.appendPathsToDetails(out, ['D:\\a.txt', 'D:\\c.txt']);
  assert.equal(again, '· D:\\a.txt\n· D:\\b\\\n· D:\\c.txt');
});

test('appendPathsToDetails: 保留原有详情且不修改入参', () => {
  const original = '背景说明';
  const out = CI.appendPathsToDetails(original, ['D:\\a.txt']);
  assert.equal(out, '背景说明\n· D:\\a.txt');
  assert.equal(original, '背景说明');
  assert.equal(CI.appendPathsToDetails('', []), '');
});
