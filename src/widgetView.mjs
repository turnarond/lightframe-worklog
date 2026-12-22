// widgetView.mjs —— 桌面挂件：今日任务、样式、展开/收起与窗口高度。
// 依赖由 appShell 注入；不 import 其它视图模块。

import { requireDeps } from './requireDeps.mjs';
import { createHolidayCalendar } from './holidays.mjs';
import { dayTypeBadgeText, upcomingText } from './headerDisplay.mjs';

// 严格 UTC 民用日期加法：'2026-12-31' + 1 -> '2027-01-01'（禁止 24h 毫秒加法）。
function addDaysStr(dateStr, n) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

const WIDGET_DEPS = ['getState', 'D', 'el', 'clear', 'TM', 'mmdd', 'weekdayOf', 'openEditor',
  'renderWidgetCalendar', 'renderDailyNudge', 'syncQuickDate', 'bridge', 'apiCall', 'document'];

export function createWidgetView(deps) {
  requireDeps(deps, WIDGET_DEPS, 'widgetView');
  const {
    getState, D, el, clear, TM, mmdd, weekdayOf, openEditor,
    renderWidgetCalendar, renderDailyNudge, syncQuickDate, bridge, apiCall, document
  } = deps;

  function renderWidgetToday() {
    const state = getState();
    const box = D['w-tlist'];
    if (!box) return;
    clear(box);
    const day = state.viewDay || state.today;
    const list = TM.sortTasks(state.tasks.filter(function (t) {
      return !t.done && !t.deletedAt && t.dueDate === day;
    }));
    if (D['w-todayLabel']) {
      D['w-todayLabel'].textContent = (day === state.today) ? '今日任务' : (mmdd(day) + ' ' + weekdayOf(day) + ' 任务');
    }
    D['w-todayCount'].textContent = list.length ? '(' + list.length + ')' : '';
    const MONTHS = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二'];
    const dayDate = new Date(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)));
    if (D['w-dateBig']) D['w-dateBig'].textContent = String(dayDate.getDate()).padStart(2, '0');
    if (D['w-dateMeta']) D['w-dateMeta'].textContent = MONTHS[dayDate.getMonth()] + '月 · ' + weekdayOf(day);
    if (D['w-dateCount']) D['w-dateCount'].textContent = String(list.length).padStart(2, '0') + ' 件';
    const cal = createHolidayCalendar(state.settings.holidays);
    const badge = dayTypeBadgeText(cal.dayType(day));
    if (D['w-daytype']) { D['w-daytype'].textContent = badge; D['w-daytype'].hidden = !badge; }
    const up = upcomingText(cal.dayType(state.today), cal.dayType(addDaysStr(state.today, 1)));
    if (D['w-upcoming']) { D['w-upcoming'].textContent = up; D['w-upcoming'].hidden = !up; }
    if (!list.length) {
      box.appendChild(el('p', { class: 'empty', text: (day === state.today) ? '今天还没有任务，在上方随手记一笔' : (mmdd(day) + ' 没有到期任务') }));
      return;
    }
    list.forEach(function (task) {
      const row = el('div', { class: 'w-task' });
      row.appendChild(el('span', { class: 'dot ' + task.priority }));
      row.appendChild(el('span', { class: 'wt', text: task.title }));
      if (task.category) row.appendChild(el('span', { class: 'w-meta', text: task.category }));
      if (task.details && task.details.trim()) row.appendChild(el('span', { class: 'w-note', text: '📝' }));
      const edit = el('button', { type: 'button', class: 'w-edit', text: '✎' });
      edit.setAttribute('aria-label', '编辑任务：' + task.title);
      edit.title = '编辑任务详情';
      edit.addEventListener('click', function (event) {
        event.stopPropagation();
        openEditor(task.id);
      });
      row.appendChild(edit);
      row.addEventListener('dblclick', function () { openEditor(task.id); });
      box.appendChild(row);
    });
  }

  function renderWidget() {
    renderWidgetCalendar();
    renderWidgetToday();
    renderDailyNudge();
    fitWidgetHeight();
  }

  // 透明/模糊/展开 的视觉应用
  function applyWidgetStyle() {
    const state = getState();
    const w = state.settings.widget;
    const root = document.documentElement;
    root.style.setProperty('--w-opacity', String(w.opacity));
    root.style.setProperty('--w-blur', w.blur + 'px');
    root.style.setProperty('--w-scale', String(w.scale || 1));
    document.body.classList.toggle('expanded', !!w.expanded);
    if (D['w-expand']) D['w-expand'].setAttribute('aria-pressed', String(!!w.expanded));
  }

  async function toggleExpand() {
    const state = getState();
    const next = !state.settings.widget.expanded;
    state.settings.widget.expanded = next;
    if (!next) state.weekAnchor = state.viewDay || state.today;
    // 展开：月历下沉到面板底部（任务列表之后），避免大月历压顶
    if (D['w-cal']) {
      if (next && D['panel-cal-slot']) D['panel-cal-slot'].appendChild(D['w-cal']);
      else if (!next && D['w-body']) D['w-body'].appendChild(D['w-cal']);
    }
    D['w-panel'].hidden = !next;
    applyWidgetStyle();
    if (next) { if (D['qa-date']) D['qa-date'].value = ''; }
    else syncQuickDate();
    renderWidget();
    if (bridge && typeof bridge.setWidgetExpanded === 'function') {
      try { await bridge.setWidgetExpanded(next); } catch (e) { /* 忽略 */ }
    }
    await apiCall('saveSettings', null, state.settings);
  }

  // 2.5.1：按内容高度自适应窗口（临时放开 body 高度量出真实内容高度）
  function fitWidgetHeight() {
    if (!bridge || typeof bridge.setHeight !== 'function' || !document.body) return;
    const body = document.body;
    const prev = body.style.height;
    body.style.height = 'auto';
    const h = body.scrollHeight;
    body.style.height = prev;
    if (h > 0) bridge.setHeight(h);
  }

  // 以某天为截止日新建任务（草稿态，取消且未填写则丢弃）
  function openNewTask(dueDate) {
    const state = getState();
    const t = {
      id: TM.makeId(),
      title: '',
      category: state.settings.lastCategory,
      priority: state.addPriority,
      dueDate: dueDate || null,
      details: '',
      done: false,
      createdAt: new Date().toISOString(),
      completedAt: null,
      completedOn: null
    };
    state.tasks.push(t);
    openEditor(t.id);
    D['task-editor'].setAttribute('data-new', '1');   // 须在 openEditor 之后（它会先清掉该标记）
  }

  return { renderWidgetToday, renderWidget, applyWidgetStyle, toggleExpand, fitWidgetHeight, openNewTask };
}
