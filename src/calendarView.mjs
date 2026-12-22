// calendarView.mjs —— 挂件迷你月历、周导航与自定义日期弹层。
// 依赖由 appShell 注入；不 import 其它视图模块。

import { requireDeps } from './requireDeps.mjs';
import { createHolidayCalendar } from './holidays.mjs';

const CALENDAR_DEPS = ['getState', 'D', 'TM', 'el', 'clear', 'pad2', 'mmdd', 'document', 'window',
  'renderWidget', 'setViewDay', 'switchTab', 'openNewTask'];

// 休班标记文案；普通日返回空串
function dayTypeLabel(t) {
  if (t === 'holiday') return '休息日';
  if (t === 'makeup') return '调休上班日';
  return '';
}

export function createCalendarView(deps) {
  requireDeps(deps, CALENDAR_DEPS, 'calendarView');
  const {
    getState, D, TM, el, clear, pad2, mmdd, document, window,
    renderWidget, setViewDay, switchTab, openNewTask
  } = deps;
  let datePopover = null;
  let qaDateTrigger = null;
  let teDateTrigger = null;

  function shiftMonth(delta) {
    const state = getState();
    let month = state.calMonth + delta;
    let year = state.calYear;
    if (month < 1) { month = 12; year -= 1; }
    if (month > 12) { month = 1; year += 1; }
    state.calMonth = month;
    state.calYear = year;
    renderWidget();
  }

  // 周一为首的 7 天（含 anchor 所在周）
  function weekDates(anchorStr) {
    const parts = String(anchorStr).split('-');
    const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    const dow = (d.getDay() + 6) % 7; // 0=周一
    const monday = new Date(d.getFullYear(), d.getMonth(), d.getDate() - dow);
    const out = [];
    for (let i = 0; i < 7; i++) {
      const x = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i);
      out.push(x.getFullYear() + '-' + pad2(x.getMonth() + 1) + '-' + pad2(x.getDate()));
    }
    return out;
  }

  function shiftWeek(delta) {
    const state = getState();
    const first = weekDates(state.weekAnchor)[0].split('-');
    const d = new Date(Number(first[0]), Number(first[1]) - 1, Number(first[2]));
    d.setDate(d.getDate() + delta * 7);
    state.weekAnchor = d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
    renderWidget();
  }

  // 周一起的 42 格（直接按周一为首生成，避免「行内旋转」在 1 号为周日时错位）
  function monthCellsMonFirst(year, month) {
    const state = getState();
    return TM.monthGridMon ? TM.monthGridMon(year, month, state.today) : TM.monthGrid(year, month, state.today);
  }

  function closeDatePopover() {
    if (datePopover) {
      if (datePopover._close) document.removeEventListener('mousedown', datePopover._close, true);
      datePopover.remove();
      datePopover = null;
    }
  }

  function openDatePopover(anchor, currentISO, onPick) {
    closeDatePopover();
    const state = getState();
    const pop = el('div', { class: 'date-pop' });
    const d = (currentISO && currentISO.split('-')) || state.today.split('-');
    let vy = Number(d[0]);
    let vm = Number(d[1]);

    const head = el('div', { class: 'dp-head' });
    const prev = el('button', { type: 'button', class: 'dp-nav', 'aria-label': '上个月', text: '‹' });
    const title = el('span', { class: 'dp-title' });
    const next = el('button', { type: 'button', class: 'dp-nav', 'aria-label': '下个月', text: '›' });
    head.appendChild(prev); head.appendChild(title); head.appendChild(next);

    const week = el('div', { class: 'dp-week' });
    ['一', '二', '三', '四', '五', '六', '日'].forEach(function (w) { week.appendChild(el('span', { text: w })); });

    const grid = el('div', { class: 'dp-grid' });
    const foot = el('div', { class: 'dp-foot' });
    const todayBtn = el('button', { type: 'button', class: 'dp-soft', text: '今天' });
    const clearBtn = el('button', { type: 'button', class: 'dp-soft', text: '清除' });
    foot.appendChild(todayBtn); foot.appendChild(clearBtn);

    function paint() {
      title.textContent = vy + ' 年 ' + vm + ' 月';
      clear(grid);
      const cal = createHolidayCalendar(getState().settings.holidays);
      monthCellsMonFirst(vy, vm).forEach(function (cell) {
        const b = el('button', { type: 'button', class: 'dp-day' + (cell.inMonth ? '' : ' muted'), text: String(cell.day) });
        const t = cal.dayType(cell.dateStr);
        const label = dayTypeLabel(t);
        if (t === 'holiday') b.classList.add('is-holiday');
        else if (t === 'makeup') b.classList.add('is-makeup');
        const baseTitle = '单击选择这一天';
        const baseAria = cell.dateStr + '，单击选择';
        b.title = label ? label + '，' + baseTitle : baseTitle;
        b.setAttribute('aria-label', label ? label + '，' + baseAria : baseAria);
        if (cell.isToday) b.classList.add('today');
        if (cell.dateStr === currentISO) b.classList.add('sel');
        b.addEventListener('click', function () { onPick(cell.dateStr); closeDatePopover(); });
        grid.appendChild(b);
      });
    }
    prev.addEventListener('click', function () { vm--; if (vm < 1) { vm = 12; vy--; } paint(); });
    next.addEventListener('click', function () { vm++; if (vm > 12) { vm = 1; vy++; } paint(); });
    todayBtn.addEventListener('click', function () { onPick(getState().today); closeDatePopover(); });
    clearBtn.addEventListener('click', function () { onPick(null); closeDatePopover(); });

    pop.appendChild(head); pop.appendChild(week); pop.appendChild(grid); pop.appendChild(foot);
    document.body.appendChild(pop);

    const r = anchor.getBoundingClientRect();
    const ph = pop.offsetHeight;
    const pw = pop.offsetWidth;
    let top = r.bottom + 6;
    if (top + ph > window.innerHeight) top = Math.max(6, r.top - ph - 6);
    let left = r.left;
    if (left + pw > window.innerWidth) left = Math.max(6, window.innerWidth - pw - 6);
    pop.style.top = top + 'px';
    pop.style.left = left + 'px';
    paint();

    datePopover = pop;
    pop._close = function (e) { if (pop && !pop.contains(e.target)) closeDatePopover(); };
    setTimeout(function () { document.addEventListener('mousedown', pop._close, true); }, 0);
  }

  function createDateTrigger(getVal, setVal, opts) {
    const o = opts || {};
    const btn = el('button', { type: 'button', class: 'date-trigger' });
    if (o.ariaLabel) btn.setAttribute('aria-label', o.ariaLabel);
    function paint() {
      const v = getVal();
      btn.textContent = v ? v : (o.placeholder || '设日期');
      btn.classList.toggle('empty', !v);
      btn.classList.toggle('overdue', !!(o.overdue && v));
    }
    paint();
    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      openDatePopover(btn, getVal(), function (iso) { setVal(iso); paint(); });
    });
    btn._paint = paint;
    return btn;
  }

  // 返回本次创建的触发器，供 appShell 保存（速记条 / 任务详情各一个）
  function setupDateFields() {
    if (D['qa-date']) {
      D['qa-date'].style.display = 'none';
      qaDateTrigger = createDateTrigger(
        function () { return D['qa-date'].value || ''; },
        function (iso) { D['qa-date'].value = iso || ''; },
        { ariaLabel: '截止日期', placeholder: '截止日(可空)' }
      );
      D['qa-date'].parentNode.insertBefore(qaDateTrigger, D['qa-date']);
    }
    if (D['te-date']) {
      D['te-date'].style.display = 'none';
      teDateTrigger = createDateTrigger(
        function () { return D['te-date'].value || ''; },
        function (iso) { D['te-date'].value = iso || ''; },
        { ariaLabel: '截止日期', placeholder: '设截止日' }
      );
      D['te-date'].parentNode.insertBefore(teDateTrigger, D['te-date'].nextSibling);
    }
    return { qa: qaDateTrigger, te: teDateTrigger };
  }

  function renderWidgetCalendar() {
    const state = getState();
    const expanded = !!state.settings.widget.expanded;
    const grid = D['w-cal-grid'];
    if (!grid) return;
    if (D['w-calTitle']) {
      if (expanded) {
        D['w-calTitle'].textContent = state.calYear + ' 年 ' + state.calMonth + ' 月';
      } else {
        const wk = weekDates(state.weekAnchor);
        D['w-calTitle'].textContent = mmdd(wk[0]) + ' – ' + mmdd(wk[6]);
      }
    }
    clear(grid);
    const cal = createHolidayCalendar(state.settings.holidays);

    const countsCache = {};
    function countsFor(dateStr) {
      const p = dateStr.split('-');
      const key = p[0] + '-' + p[1];
      if (!countsCache[key]) countsCache[key] = TM.countsByDate(state.tasks, Number(p[0]), Number(p[1]));
      return countsCache[key];
    }

    function buildCell(dateStr, o) {
      const p = dateStr.split('-');
      const count = countsFor(dateStr)[dateStr] || 0;
      const cell = el('button', {
        type: 'button',
        class: 'w-cell' + (o.muted ? ' muted' : '') + (o.today ? ' today' : '') + (o.sel ? ' sel' : '')
      });
      const t = cal.dayType(dateStr);
      if (t === 'holiday') cell.classList.add('is-holiday');
      else if (t === 'makeup') cell.classList.add('is-makeup');
      cell.textContent = o.day;
      const label = dayTypeLabel(t);
      const baseTitle = '单击查看这一天 · 双击新建任务';
      const baseAria = Number(p[1]) + '月' + Number(p[2]) + '日' + (count ? '，' + count + ' 项待办' : '') + '，双击新建任务';
      cell.title = label ? label + '，' + baseTitle : baseTitle;
      cell.setAttribute('aria-label', label ? label + '，' + baseAria : baseAria);
      if (count) cell.appendChild(el('span', { class: 'w-dot' }));
      cell.addEventListener('click', function () { onWidgetDayClick(dateStr); });
      cell.addEventListener('dblclick', function (event) { event.stopPropagation(); openNewTask(dateStr); });
      return cell;
    }

    if (expanded) {
      monthCellsMonFirst(state.calYear, state.calMonth).forEach(function (c) {
        grid.appendChild(buildCell(c.dateStr, {
          muted: !c.inMonth, today: c.isToday, sel: c.dateStr === state.viewDay, day: c.day
        }));
      });
    } else {
      weekDates(state.weekAnchor).forEach(function (dateStr) {
        const p = dateStr.split('-');
        grid.appendChild(buildCell(dateStr, {
          muted: false, today: dateStr === state.today, sel: dateStr === state.viewDay, day: Number(p[2])
        }));
      });
    }
  }

  function onWidgetDayClick(dateStr) {
    const state = getState();
    const p = dateStr.split('-');
    state.calYear = Number(p[0]);
    state.calMonth = Number(p[1]);
    setViewDay(dateStr);
    // 展开态点日历格时回到任务 Tab，让该日筛选结果可见
    if (state.settings.widget.expanded && state.tab !== 'task') switchTab('task');
  }

  return {
    shiftMonth, weekDates, shiftWeek, monthCellsMonFirst,
    closeDatePopover, openDatePopover, createDateTrigger, setupDateFields,
    renderWidgetCalendar, onWidgetDayClick
  };
}
