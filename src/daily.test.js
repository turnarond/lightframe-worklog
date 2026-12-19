'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('./daily.mjs');

function fakeNode() {
  return {
    textContent: '', value: '', children: [], classes: {},
    classList: { toggle(name, on) { this._owner.classes[name] = on; } },
    appendChild(c) { this.children.push(c); }
  };
}

function harness(overrides) {
  const nodes = {};
  ['daily-total', 'daily-ai', 'daily-summary', 'daily-label',
    'daily-progress', 'daily-issues', 'daily-plan', 'daily-hint'].forEach((k) => {
    const n = fakeNode();
    n.classList._owner = n;
    nodes[k] = n;
  });
  const state = {
    tasks: [], logs: {}, dailyDate: '2026-12-07',
    settings: { weeklyPlans: {} }
  };
  const RP = {
    buildDaily: () => ({ total: 3, completedByCategory: [] }),
    buildDailySummary: () => 'AI 摘要',
    formatDaily: (d) => '日报 ' + d.total
  };
  const writes = [];
  const copies = [];
  const timers = [];
  const doc = { activeElement: (overrides && overrides.activeElement) || null };
  const opts = Object.assign({
    getState: () => state,
    getD: () => nodes,
    RP: RP,
    el: (tag, attrs, children) => ({ tag, attrs, children }),
    clear: (n) => { n.children.length = 0; },
    dateLongCN: (s) => s,
    writeApi: async (m, v) => { writes.push({ m, v }); return true; },
    copyText: async (t, ok) => { copies.push({ t, ok }); },
    showToast: () => {},
    document: doc,
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    clearTimeout: () => {},
    consoleError: () => {}
  }, overrides || {});
  return { mod: D.createDaily(opts), nodes, state, writes, copies, timers, doc };
}

test('renderDaily: 渲染标签、汇总与空态', () => {
  const h = harness();
  h.mod.renderDaily();
  assert.equal(h.nodes['daily-label'].textContent, '2026-12-07');
  assert.equal(h.nodes['daily-total'].textContent, '3');
  assert.equal(h.nodes['daily-ai'].textContent, 'AI 摘要');
  assert.equal(h.nodes['daily-summary'].children[0].attrs.class, 'empty');
  assert.equal(h.nodes['daily-hint'].textContent, '输入后自动保存');
});

test('renderDaily: 聚焦时不回写、失焦时回写', () => {
  // 失焦：activeElement 为 null，回写已保存值
  const h = harness();
  h.state.logs['2026-12-07'] = { progress: '原值', issues: '', plan: '' };
  h.nodes['daily-progress'].value = '正在输入';
  h.mod.renderDaily();
  assert.equal(h.nodes['daily-progress'].value, '原值', '失焦时回写已保存值');

  // 聚焦：activeElement 为输入框，保留用户输入
  const focused = harness();
  focused.state.logs['2026-12-07'] = { progress: '原值', issues: '', plan: '' };
  focused.nodes['daily-progress'].value = '正在输入';
  const modFocused = D.createDaily({
    getState: () => focused.state, getD: () => focused.nodes,
    RP: { buildDaily: () => ({ total: 0, completedByCategory: [] }), buildDailySummary: () => '' },
    el: () => ({}), clear: () => {}, dateLongCN: (s) => s,
    writeApi: async () => true, copyText: async () => {}, showToast: () => {},
    document: { activeElement: focused.nodes['daily-progress'] }
  });
  modFocused.renderDaily();
  assert.equal(focused.nodes['daily-progress'].value, '正在输入', '聚焦时保留用户输入');
});

test('flushDailySave: 三栏全空且无原记录时不制造空日志', async () => {
  const h = harness();
  h.nodes['daily-progress'].value = '';
  h.nodes['daily-issues'].value = '';
  h.nodes['daily-plan'].value = '';
  await h.mod.flushDailySave();
  assert.equal(h.writes.length, 0);
});

test('flushDailySave: 有内容时落盘并提示已保存', async () => {
  const h = harness();
  h.mod.scheduleDailySave();
  h.nodes['daily-progress'].value = '进展';
  await h.mod.flushDailySave();
  assert.equal(h.writes.length, 1);
  assert.equal(h.writes[0].v['2026-12-07'].progress, '进展');
  assert.equal(h.nodes['daily-hint'].textContent, '已自动保存');
});

test('flushDailySave: 落盘失败时提示', async () => {
  const h = harness({ writeApi: async () => false });
  h.mod.scheduleDailySave();
  h.nodes['daily-progress'].value = '进展';
  await h.mod.flushDailySave();
  assert.match(h.nodes['daily-hint'].textContent, /保存失败/);
});

test('goDaily: 切换日期前先 flush 再 rerender', async () => {
  const h = harness();
  h.mod.scheduleDailySave();
  h.nodes['daily-progress'].value = '进展';
  await h.mod.goDaily('2026-12-08');
  assert.equal(h.state.dailyDate, '2026-12-08');
  assert.equal(h.nodes['daily-label'].textContent, '2026-12-08');
  assert.equal(h.writes.length, 1);
});

test('copyDaily: 生成摘要并复制', async () => {
  const h = harness();
  await h.mod.copyDaily();
  assert.equal(h.copies.length, 1);
  assert.match(h.copies[0].t, /AI 摘要/);
  assert.equal(h.copies[0].ok, '已复制日报');
});

test('saveInlineProgress: 保留 issues/plan 并记录 daily-close', async () => {
  const events = [];
  const h = harness({ markUsage: (type) => events.push(type) });
  h.state.today = '2026-12-12';
  h.state.dailyDate = '2026-12-12';
  h.state.logs['2026-12-12'] = { progress: '', issues: '风险', plan: '计划' };
  const ok = await h.mod.saveInlineProgress('今天完成 3 件');
  assert.equal(ok, true);
  assert.equal(h.writes[0].v['2026-12-12'].progress, '今天完成 3 件');
  assert.equal(h.writes[0].v['2026-12-12'].issues, '风险');
  assert.equal(h.writes[0].v['2026-12-12'].plan, '计划');
  assert.deepEqual(events, ['daily-close']);
});

test('saveInlineProgress: 空文本不写盘，失败不标记收口', async () => {
  const events = [];
  const h = harness({ markUsage: (type) => events.push(type) });
  h.state.today = '2026-12-12';
  assert.equal(await h.mod.saveInlineProgress('   '), false);
  assert.equal(h.writes.length, 0);

  const failed = harness({ writeApi: async () => false, markUsage: (type) => events.push(type) });
  failed.state.today = '2026-12-12';
  assert.equal(await failed.mod.saveInlineProgress('今天完成'), false);
  assert.deepEqual(events, []);
});

test('flushDailySave: 今日三栏落盘后记录一次 daily-close 并回传 onSaved', async () => {
  const events = [];
  const saved = [];
  const h = harness({ markUsage: (type) => events.push(type), onSaved: (entry) => saved.push(entry) });
  h.state.today = '2026-12-07';
  h.mod.scheduleDailySave();
  h.nodes['daily-progress'].value = '进展';
  await h.mod.flushDailySave();
  await h.mod.flushDailySave();
  assert.equal(h.writes.length, 1);
  assert.deepEqual(events, ['daily-close']);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].progress, '进展');

  const other = [];
  const past = harness({ markUsage: (type) => other.push(type) });
  past.state.today = '2026-12-08';
  past.mod.scheduleDailySave();
  past.nodes['daily-progress'].value = '补记';
  await past.mod.flushDailySave();
  assert.deepEqual(other, [], '非今日日报不计收口');
});

test('appendProgressLine: 追加到当日进展并落盘', async () => {
  const h = harness();
  h.state.today = '2026-12-07';
  h.state.logs['2026-12-07'] = { date: '2026-12-07', progress: '上午修了一个 bug', issues: '', plan: '' };
  h.nodes['daily-progress'].value = '上午修了一个 bug';
  const ok = await h.mod.appendProgressLine('· 专注 25 分钟：写计划');
  assert.equal(ok, true);
  assert.equal(h.state.logs['2026-12-07'].progress, '上午修了一个 bug\n· 专注 25 分钟：写计划');
  assert.equal(h.writes.at(-1).m, 'saveLogs');
  assert.equal(h.writes.at(-1).v['2026-12-07'].progress.includes('专注 25 分钟'), true);
});

test('appendProgressLine: 聚焦进展框时同步回写，避免后续 flush 丢行', async () => {
  const h = harness();
  h.state.today = '2026-12-07';
  h.state.dailyDate = '2026-12-07';
  h.state.logs['2026-12-07'] = { date: '2026-12-07', progress: '上午修了一个 bug', issues: '', plan: '' };
  h.nodes['daily-progress'].value = '上午修了一个 bug';
  h.doc.activeElement = h.nodes['daily-progress'];
  const ok = await h.mod.appendProgressLine('· 专注 25 分钟：写计划');
  assert.equal(ok, true);
  assert.match(h.nodes['daily-progress'].value, /专注 25 分钟/, '聚焦中的 textarea 也须同步追加行');
  // 模拟随后的一次自动保存：不得用 textarea 旧值覆盖掉追加行
  h.mod.scheduleDailySave();
  await h.mod.flushDailySave();
  assert.equal(h.state.logs['2026-12-07'].progress, '上午修了一个 bug\n· 专注 25 分钟：写计划');
});

test('saveInlineProgress: 写盘成功回调 onSaved，失败不回调', async () => {
  const saved = [];
  const h = harness({ onSaved: (entry) => saved.push(entry) });
  h.state.today = '2026-12-07';
  assert.equal(await h.mod.saveInlineProgress('今日进展'), true);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].date, '2026-12-07');
  assert.equal(saved[0].progress, '今日进展');

  const failed = [];
  const bad = harness({ writeApi: async () => false, onSaved: (entry) => failed.push(entry) });
  bad.state.today = '2026-12-07';
  assert.equal(await bad.mod.saveInlineProgress('今日进展'), false);
  assert.equal(failed.length, 0);
});
