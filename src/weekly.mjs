// 周报渲染与计划保存（Phase 2 切片）：依赖注入工厂，逻辑可单测。
import { buildFocusSection, formatFocusSection } from './focusStats.mjs';
import { createHolidayCalendar } from './holidays.mjs';

// 周报合计行：完成数为既有 data.total，工作日数由节假日/调休日历得出。
export function workdayLine({ total, workdays }) {
  const w = Number.isFinite(workdays) ? workdays : 0;
  const avg = w > 0 ? (total / w).toFixed(1) : '—';
  return '完成 ' + total + ' 项 / 工作日 ' + w + ' 天 · 日均 ' + avg;
}

// 节假日关闭（enabled=false）时周报完全恢复基线：不显示也不复制工作日行。
function holidaysEnabled(state) {
  const h = state.settings && state.settings.holidays;
  return !(h && h.enabled === false);
}

// 把工作日行插到「一、本周完成（共 N 项）」合计行之后；找不到合计行时追加到末尾。
function insertAfterTotal(body, line) {
  const lines = body.split('\n');
  const i = lines.findIndex(function (l) { return l.indexOf('一、本周完成') === 0; });
  if (i < 0) return body + '\n' + line;
  lines.splice(i + 1, 0, line);
  return lines.join('\n');
}

export function createWeekly({
  getState, getD, RP, TM, el, clear, mmdd, persistSettings, copyText,
  showToast, setSaveHint, document: doc, setTimeout: schedule, clearTimeout: cancel, consoleError
}) {
  const setTimer = schedule || ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = cancel || ((id) => clearTimeout(id));
  const logError = consoleError || ((...a) => console.error(...a));
  let weeklyTimer = null;
  let weeklyDirty = false;

  function focusText() {
    const state = getState();
    return formatFocusSection(buildFocusSection(state.focusSessions || [], state.weekStart));
  }

  function renderFocusSection() {
    const node = getD()['weekly-focus'];
    if (!node) return;
    const text = focusText();
    node.hidden = !text;
    node.textContent = text;
  }

  function renderWeekly() {
    const state = getState();
    const D = getD();
    const start = state.weekStart || RP.weekStartOf(TM.todayString());
    state.weekStart = start;

    const key = RP.isoWeekKey(start);
    const plans = state.settings.weeklyPlans || {};
    const override = typeof plans[key] === 'string' ? plans[key] : '';
    const data = RP.buildWeekly(state.tasks, state.logs, start, override);

    D['weekly-label'].textContent = data.weekKey + ' · ' + data.rangeText;
    D['weekly-total'].textContent = String(data.total);
    if (holidaysEnabled(state)) {
      D['weekly-workdays'].hidden = false;
      D['weekly-workdays'].textContent = workdayLine({
        total: data.total,
        workdays: createHolidayCalendar(state.settings.holidays).workdaysInWeek(start)
      });
    } else {
      D['weekly-workdays'].hidden = true;
      D['weekly-workdays'].textContent = '';
    }
    D['weekly-ai'].textContent = RP.buildWeeklySummary(state.tasks, state.logs, start, override);

    const doneBox = D['weekly-completed'];
    clear(doneBox);
    if (!data.completedByCategory.length) {
      doneBox.appendChild(el('p', { class: 'empty', text: '本周还没有完成的任务，完成后会自动汇总' }));
    } else {
      data.completedByCategory.forEach(function (group) {
        const block = el('div', { class: 'wk-group' });
        block.appendChild(el('div', { class: 'wk-cat' }, [
          el('span', { text: group.category }),
          el('span', { class: 'n', text: group.tasks.length + ' 项' })
        ]));
        group.tasks.forEach(function (task) {
          block.appendChild(el('div', { class: 'wk-item', text: task.title }));
        });
        doneBox.appendChild(block);
      });
    }

    const progressBox = D['weekly-progress'];
    clear(progressBox);
    if (!data.progress.length) {
      progressBox.appendChild(el('p', { class: 'empty', text: '这一周还没有填写进展，可在日报里补记' }));
    } else {
      data.progress.forEach(function (item) {
        progressBox.appendChild(el('div', { class: 'wk-entry' }, [
          el('span', { class: 'wk-date', text: '【' + mmdd(item.date) + '】' }), item.text
        ]));
      });
    }

    const issuesBox = D['weekly-issues'];
    clear(issuesBox);
    if (!data.issues.length) {
      issuesBox.appendChild(el('p', { class: 'empty', text: '这一周还没有记录问题，遇到卡点随手记下' }));
    } else {
      data.issues.forEach(function (item) {
        issuesBox.appendChild(el('div', { class: 'wk-entry' }, [
          el('span', { class: 'wk-date', text: '【' + mmdd(item.date) + '】' }), item.text
        ]));
      });
    }

    if (doc.activeElement !== D['weekly-plan']) D['weekly-plan'].value = data.nextPlan || '';

    const overview = D['weekly-overview'];
    clear(overview);
    overview.appendChild(el('div', { class: 'ov-total' }, [
      el('span', { class: 'n', text: String(data.total) }),
      el('span', { class: 'l', text: '项完成' })
    ]));
    if (!data.distribution.length) {
      overview.appendChild(el('p', { class: 'empty', text: '这一周还没有完成记录，先完成一项任务' }));
    } else {
      const max = data.distribution.reduce(function (m, item) { return Math.max(m, item.count); }, 1);
      data.distribution.forEach(function (item) {
        const row = el('div', { class: 'dist-row' });
        row.appendChild(el('span', { class: 'name', text: item.category }));
        const bar = el('div', { class: 'dist-bar' });
        const fill = el('i');
        fill.style.width = Math.round((item.count / max) * 100) + '%';
        bar.appendChild(fill);
        row.appendChild(bar);
        row.appendChild(el('span', { class: 'num', text: String(item.count) }));
        overview.appendChild(row);
      });
    }

    renderFocusSection();
  }

  function scheduleWeeklyPlanSave() {
    weeklyDirty = true;
    if (weeklyTimer) clearTimer(weeklyTimer);
    weeklyTimer = setTimer(function () { weeklyTimer = null; flushWeeklyPlan(); }, 600);
  }

  async function flushWeeklyPlan() {
    if (weeklyTimer) { clearTimer(weeklyTimer); weeklyTimer = null; }
    if (!weeklyDirty) return;
    weeklyDirty = false;

    const state = getState();
    const D = getD();
    const key = RP.isoWeekKey(state.weekStart);
    if (!state.settings.weeklyPlans || typeof state.settings.weeklyPlans !== 'object') {
      state.settings.weeklyPlans = {};
    }
    state.settings.weeklyPlans[key] = D['weekly-plan'].value;
    if (!await persistSettings()) {
      weeklyDirty = true;
      setSaveHint(D['weekly-hint'], '保存失败，请重试', false);
      return;
    }
    setSaveHint(D['weekly-hint'], '已保存', true);
    setTimer(function () { setSaveHint(getD()['weekly-hint'], '计划改动自动保存', false); }, 2000);
  }

  async function goWeek(delta) {
    await flushWeeklyPlan();
    const state = getState();
    state.weekStart = RP.addDays(state.weekStart, delta);
    renderWeekly();
  }

  async function copyWeekly() {
    await flushWeeklyPlan();
    const state = getState();
    try {
      const key = RP.isoWeekKey(state.weekStart);
      const plans = state.settings.weeklyPlans || {};
      const override = typeof plans[key] === 'string' ? plans[key] : '';
      const data = RP.buildWeekly(state.tasks, state.logs, state.weekStart, override);
      const summary = RP.buildWeeklySummary(state.tasks, state.logs, state.weekStart, override);
      const body = RP.formatWeekly(data);
      const line = holidaysEnabled(state)
        ? workdayLine({
            total: data.total,
            workdays: createHolidayCalendar(state.settings.holidays).workdaysInWeek(state.weekStart)
          })
        : '';
      const text = summary + '\n\n' + (line ? insertAfterTotal(body, line) : body);
      const focus = focusText();
      await copyText(focus ? text + '\n\n' + focus : text, '已复制周报');
    } catch (err) {
      logError('[光影] 生成周报失败', err);
      showToast('生成周报失败', 'error');
    }
  }

  return { renderWeekly, scheduleWeeklyPlanSave, flushWeeklyPlan, goWeek, copyWeekly };
}
