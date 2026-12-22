'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const W = require('./weekly.mjs');

function fakeNode() {
  return { textContent: '', value: '', hidden: false, children: [], style: {}, appendChild(c) { this.children.push(c); } };
}

function harness(overrides) {
  const nodes = {};
  ['weekly-label', 'weekly-total', 'weekly-workdays', 'weekly-ai', 'weekly-completed', 'weekly-progress',
    'weekly-issues', 'weekly-plan', 'weekly-overview', 'weekly-focus', 'weekly-hint'].forEach((k) => { nodes[k] = fakeNode(); });
  const state = {
    tasks: [], logs: {}, weekStart: '2026-12-07',
    settings: { weeklyPlans: {} }
  };
  const RP = {
    weekStartOf: () => '2026-12-07',
    isoWeekKey: (s) => s,
    addDays: (s, d) => '2026-12-' + (7 + d * 7),
    buildWeekly: () => ({
      weekKey: '2026-W50', rangeText: '12/07 – 12/13', total: 3,
      completedByCategory: [], progress: [], issues: [],
      nextPlan: '下周计划', distribution: []
    }),
    buildWeeklySummary: () => '周的 AI 摘要',
    formatWeekly: (d) => '周报 ' + d.total
  };
  const hints = [];
  const copies = [];
  let persists = 0;
  const defaults = {
    getState: () => state, getD: () => nodes, RP: RP, TM: { todayString: () => '2026-12-07' },
    el: (tag, attrs, children) => {
      const n = { tag, attrs, children: children || [], style: {}, appendChild(c) { this.children.push(c); } };
      return n;
    },
    clear: (n) => { n.children.length = 0; },
    mmdd: (s) => s.slice(5),
    persistSettings: async () => { persists++; return true; },
    copyText: async (t, ok) => { copies.push({ t, ok }); },
    showToast: () => {},
    setSaveHint: (n, t, s) => { hints.push({ t, s }); n.textContent = t; },
    document: { activeElement: null },
    setTimeout: (fn) => 1, clearTimeout: () => {}, consoleError: () => {}
  };
  const opts = Object.assign({}, defaults, overrides || {});
  if (overrides && overrides.RP) opts.RP = Object.assign({}, defaults.RP, overrides.RP);
  return {
    mod: W.createWeekly(opts), nodes, state, hints, copies,
    getPersists: () => persists, opts
  };
}

test('workdayLine: 口径与 0 工作日', () => {
  assert.equal(W.workdayLine({ total: 7, workdays: 5 }), '完成 7 项 / 工作日 5 天 · 日均 1.4');
  assert.equal(W.workdayLine({ total: 1, workdays: 3 }), '完成 1 项 / 工作日 3 天 · 日均 0.3');
  assert.equal(W.workdayLine({ total: 2, workdays: 0 }), '完成 2 项 / 工作日 0 天 · 日均 —');
});

test('renderWeekly: 渲染标签、汇总与空态', () => {
  const h = harness();
  h.mod.renderWeekly();
  assert.equal(h.nodes['weekly-label'].textContent, '2026-W50 · 12/07 – 12/13');
  assert.equal(h.nodes['weekly-total'].textContent, '3');
  assert.equal(h.nodes['weekly-workdays'].textContent, '完成 3 项 / 工作日 5 天 · 日均 0.6');
  assert.equal(h.nodes['weekly-ai'].textContent, '周的 AI 摘要');
  assert.equal(h.nodes['weekly-completed'].children[0].attrs.class, 'empty');
  assert.equal(h.nodes['weekly-progress'].children[0].attrs.class, 'empty');
  assert.equal(h.nodes['weekly-issues'].children[0].attrs.class, 'empty');
});

test('renderWeekly: 工作日数按节假日设置计算', () => {
  const h = harness();
  h.state.settings.holidays = { enabled: true, overrides: [{ date: '2026-12-11', type: 'holiday' }] };
  h.mod.renderWeekly();
  assert.equal(h.nodes['weekly-workdays'].textContent, '完成 3 项 / 工作日 4 天 · 日均 0.8');
});

test('renderWeekly: 关闭节假日时隐藏工作日行，开启时显示', () => {
  const off = harness();
  off.state.settings.holidays = { enabled: false, overrides: [] };
  off.mod.renderWeekly();
  assert.equal(off.nodes['weekly-workdays'].hidden, true);
  assert.equal(off.nodes['weekly-workdays'].textContent, '');

  const on = harness();
  on.state.settings.holidays = { enabled: true, overrides: [] };
  on.mod.renderWeekly();
  assert.equal(on.nodes['weekly-workdays'].hidden, false);
  assert.equal(on.nodes['weekly-workdays'].textContent, '完成 3 项 / 工作日 5 天 · 日均 0.6');
});

test('copyWeekly: 关闭节假日时复制文本不含工作日行，开启时含', async () => {
  const off = harness();
  off.state.settings.holidays = { enabled: false, overrides: [] };
  await off.mod.copyWeekly();
  assert.doesNotMatch(off.copies.at(-1).t, /工作日/);

  const on = harness();
  on.state.settings.holidays = { enabled: true, overrides: [] };
  await on.mod.copyWeekly();
  assert.match(on.copies.at(-1).t, /完成 3 项 \/ 工作日 5 天 · 日均 0\.6/);
});

test('renderWeekly: 有数据时渲染分组与分布条', () => {
  const h = harness({
    RP: Object.assign({}, require('./weekly.mjs').__testRP || {}, {
      weekStartOf: () => '2026-12-07', isoWeekKey: (s) => s, addDays: (s, d) => s,
      buildWeekly: () => ({
        weekKey: '2026-W50', rangeText: 'r', total: 2,
        completedByCategory: [{ category: '工作', tasks: [{ title: 't1' }] }],
        progress: [{ date: '2026-12-07', text: '进展' }],
        issues: [], nextPlan: 'plan',
        distribution: [{ category: '工作', count: 2 }]
      }),
      buildWeeklySummary: () => 's', formatWeekly: (d) => 'w' + d.total
    })
  });
  h.mod.renderWeekly();
  assert.ok(h.nodes['weekly-completed'].children.length > 0);
  assert.ok(h.nodes['weekly-progress'].children.length > 0);
  assert.ok(h.nodes['weekly-overview'].children.length > 0);
});

test('renderWeekly: 聚焦时不回写计划框', () => {
  const h = harness();
  h.nodes['weekly-plan'].value = '正在编辑';
  const modFocused = W.createWeekly(Object.assign({}, h.opts, {
    document: { activeElement: h.nodes['weekly-plan'] }
  }));
  modFocused.renderWeekly();
  assert.equal(h.nodes['weekly-plan'].value, '正在编辑');
});

test('flushWeeklyPlan: 保存计划并提示', async () => {
  const h = harness();
  h.mod.scheduleWeeklyPlanSave();
  h.nodes['weekly-plan'].value = '我的计划';
  await h.mod.flushWeeklyPlan();
  assert.equal(h.state.settings.weeklyPlans['2026-12-07'], '我的计划');
  assert.equal(h.getPersists(), 1);
  assert.ok(h.hints.some((x) => /已保存/.test(x.t)));
});

test('flushWeeklyPlan: 保存失败时标记重试', async () => {
  const h = harness({ persistSettings: async () => false });
  h.mod.scheduleWeeklyPlanSave();
  await h.mod.flushWeeklyPlan();
  assert.ok(h.hints.some((x) => /保存失败/.test(x.t)));
});

test('goWeek: 先 flush 再切换', async () => {
  const h = harness();
  h.mod.scheduleWeeklyPlanSave();
  await h.mod.goWeek(1);
  assert.equal(h.state.weekStart, '2026-12-14');
  assert.equal(h.getPersists(), 1);
});

test('copyWeekly: 生成摘要并复制', async () => {
  const h = harness();
  await h.mod.copyWeekly();
  assert.equal(h.copies.length, 1);
  assert.match(h.copies[0].t, /周的 AI 摘要/);
  assert.match(h.copies[0].t, /完成 3 项 \/ 工作日 5 天 · 日均 0\.6/);
  assert.equal(h.copies[0].ok, '已复制周报');
});

test('copyWeekly: 工作日行紧跟合计行、位于数据概览之前', async () => {
  const h = harness({
    RP: {
      formatWeekly: (d) => [
        '【周报】2026-W50（12/07 – 12/13）',
        '一、本周完成（共 ' + d.total + ' 项）',
        '· [工作] 共 1 项',
        '二、本周进展',
        '五、数据概览',
        '完成 ' + d.total + ' 项'
      ].join('\n')
    }
  });
  await h.mod.copyWeekly();
  const t = h.copies.at(-1).t;
  const line = '完成 3 项 / 工作日 5 天 · 日均 0.6';
  const totalIdx = t.indexOf('一、本周完成');
  const lineIdx = t.indexOf(line);
  const overviewIdx = t.indexOf('五、数据概览');
  assert.ok(totalIdx >= 0, '合计行存在');
  assert.ok(lineIdx > totalIdx, '工作日行在合计行之后');
  assert.ok(lineIdx < overviewIdx, '工作日行在数据概览之前');
  assert.equal(t.split(line).length - 1, 1, '工作日行只出现一次');
});

test('renderWeekly: 有专注会话时渲染专注小节，无数据时隐藏', () => {
  const h = harness();
  h.state.weekStart = '2026-12-14';
  h.state.focusSessions = [
    { taskId: 'a', taskTitle: '写代码', endedAt: new Date(2026, 11, 14, 9).getTime(), durationMs: 1500000 }
  ];
  h.mod.renderWeekly();
  assert.equal(h.nodes['weekly-focus'].hidden, false);
  assert.match(h.nodes['weekly-focus'].textContent, /专注 25 分钟/);
  assert.match(h.nodes['weekly-focus'].textContent, /写代码 25′/);

  h.state.focusSessions = [];
  h.mod.renderWeekly();
  assert.equal(h.nodes['weekly-focus'].hidden, true);
});

test('copyWeekly: 专注小节与界面同口径', async () => {
  const h = harness();
  h.state.weekStart = '2026-12-14';
  h.state.focusSessions = [
    { taskId: null, taskTitle: '', endedAt: new Date(2026, 11, 15, 9).getTime(), durationMs: 600000 }
  ];
  await h.mod.copyWeekly();
  assert.match(h.copies.at(-1).t, /专注 10 分钟/);
  assert.match(h.copies.at(-1).t, /未关联任务 10′/);
});
