'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('./measure_renderer_split.js');

const MAP = { version: 1, shards: { calendarView: ['f'], composeView: ['h'] }, lateMigrations: ['g'] };
const TEXT = [
  'const x = 1;',
  '  function f() {',
  '  }',
  '  async function g() {',
  '  }',
  '  function h() {',
  '  }',
  ''
].join('\n');

test('measure: 按函数跨度计算投影', () => {
  const r = M.measure({ text: TEXT, map: MAP });
  assert.equal(r.lines, 7); // wc -l：7 个换行
  // f 跨度 2（行2→4），g 跨度 2（行4→6），h 跨度 2（行6→EOF）
  assert.equal(r.remainingMigratableSpan, 6);
  assert.equal(r.projection, 1);
  assert.equal(r.stop, false);
  assert.deepEqual(r.absent, []);
});

test('measure: 缺失函数计 0 并列入 absent', () => {
  const map = { version: 1, shards: { calendarView: ['f', 'gone'] }, lateMigrations: [] };
  const r = M.measure({ text: TEXT, map });
  assert.deepEqual(r.absent, ['gone']);
  assert.equal(r.remainingMigratableSpan, 2);
});

test('measure: 停止阈值 800', () => {
  const big = '  function f() {\n' + 'x\n'.repeat(900) + '  }\n';
  const r = M.measure({ text: big, map: { version: 1, shards: { calendarView: ['f'] } } });
  assert.equal(r.lines, 902);
  assert.equal(r.projection, 0);
  assert.equal(r.stop, false);
  const over = M.measure({ text: big, map: { version: 1, shards: { calendarView: [] } } });
  assert.equal(over.projection, 902);
  assert.equal(over.stop, true);
});

test('validateMap: 重复归属、未知分片与非法版本报错', () => {
  assert.ok(M.validateMap({ version: 2, shards: {} }).length > 0);
  const dup = { version: 1, shards: { calendarView: ['f'], composeView: ['f'] } };
  assert.match(M.validateMap(dup).join('\n'), /函数重复归属/);
  assert.throws(() => M.measure({ text: TEXT, map: dup }), /函数重复归属/);
  assert.match(M.validateMap({ version: 1, shards: { nope: ['f'] } }).join('\n'), /未知分片/);
});

test('parseArgs: 解析 --file / --map / --json，缺值报错', () => {
  assert.deepEqual(M.parseArgs(['--file', 'a.js', '--map', 'm.json', '--json']),
    { file: 'a.js', map: 'm.json', json: true });
  assert.throws(() => M.parseArgs(['--file']), /缺少参数值/);
  assert.throws(() => M.parseArgs(['--map', '--json']), /缺少参数值/);
});
