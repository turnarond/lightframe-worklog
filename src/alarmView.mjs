// alarmView.mjs —— 闹钟小窗纯显示：订阅主进程状态、渲染列表并处理表单与按钮。
// 依赖由 alarm.html 注入；不直接触碰全局 window，可在 node:test 中用假 DOM 驱动。
import { effectiveAt, formatCountdown } from './alarmEngine.mjs';

const ACTION = {
  resend: 'alarm-resend',
  dismiss: 'alarm-dismiss',
  snooze: 'alarm-snooze',
  remove: 'alarm-remove'
};

function pad2(n) { return String(n).padStart(2, '0'); }

function fmtTime(ts) {
  const d = new Date(ts);
  return pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
}

export function createAlarmView({ getD, bridge, document, now }) {
  const doc = document || (getD ? getD() : null);
  const clock = now || function () { return Date.now(); };

  // 统一经注入的 document 按 id 取元素：真实页面上 document 没有 id→元素的命名属性。
  function byId(id) { return doc.getElementById(id); }

  function setStatus(text) {
    const node = byId('alarm-status');
    if (node) node.textContent = text || '';
  }

  // IPC 统一兜底：失败记录警告并把可读原因写到状态区，避免未处理拒绝导致小窗白屏。
  async function safe(fn, failText) {
    try {
      return { ok: true, data: await fn() };
    } catch (err) {
      console.warn('[光影] 闹钟窗 IPC 失败', err);
      setStatus((err && err.message) || failText || '操作失败');
      return { ok: false };
    }
  }

  function node(tag, className) {
    const n = document.createElement(tag);
    n.className = className || '';
    return n;
  }

  function actionButton(label, action, id) {
    const btn = node('button', 'alarm-btn');
    btn.textContent = label;
    btn.dataset.action = action;
    btn.dataset.id = id;
    return btn;
  }

  function fillList(id, rows, emptyText) {
    const list = byId(id);
    if (!list) return;
    if (rows.length) {
      list.replaceChildren.apply(list, rows);
    } else {
      const empty = node('li', 'alarm-empty');
      empty.textContent = emptyText || '';
      list.replaceChildren(empty);
    }
  }

  function messageLine(alarm, metaText) {
    const main = node('div', 'alarm-main');
    const msg = node('span', 'alarm-msg');
    msg.textContent = alarm.message || '';
    const meta = node('span', 'alarm-meta');
    meta.textContent = metaText;
    main.appendChild(msg);
    main.appendChild(meta);
    return main;
  }

  function pendingRow(alarm) {
    const li = node('li', 'alarm-item');
    const rest = Math.max(0, effectiveAt(alarm) - clock());
    li.appendChild(messageLine(alarm, formatCountdown(rest) + ' · ' + fmtTime(alarm.at)));
    const actions = node('div', 'alarm-actions');
    actions.appendChild(actionButton('贪睡 5 分钟', ACTION.snooze, alarm.id));
    actions.appendChild(actionButton('删除', ACTION.remove, alarm.id));
    li.appendChild(actions);
    return li;
  }

  function missedRow(alarm) {
    const li = node('li', 'alarm-item');
    li.appendChild(messageLine(alarm, '错过 · ' + fmtTime(alarm.at)));
    const actions = node('div', 'alarm-actions');
    actions.appendChild(actionButton('补发', ACTION.resend, alarm.id));
    actions.appendChild(actionButton('忽略', ACTION.dismiss, alarm.id));
    li.appendChild(actions);
    return li;
  }

  function historyRow(alarm) {
    const li = node('li', 'alarm-item');
    li.appendChild(messageLine(alarm, fmtTime(alarm.firedAt || alarm.at)));
    return li;
  }

  function render(state) {
    const s = state || {};
    const pending = Array.isArray(s.pending) ? s.pending : [];
    const history = Array.isArray(s.history) ? s.history : [];
    const missed = Array.isArray(s.missed) ? s.missed : [];
    const missedSection = byId('alarm-missed');
    if (missedSection) missedSection.hidden = missed.length === 0;
    fillList('alarm-missed-list', missed.map(missedRow), '');
    fillList('alarm-pending-list', pending.map(pendingRow), '暂无待触发闹钟');
    fillList('alarm-history-list', history.map(historyRow), '暂无历史');
  }

  async function call(fn) {
    const r = await safe(fn, '操作失败');
    if (r.ok && r.data) render(r.data);
    return r;
  }

  function bindList(id, actions) {
    const list = byId(id);
    if (!list) return;
    list.addEventListener('click', function (event) {
      const target = event && event.target;
      const data = (target && target.dataset) || {};
      const fn = actions[data.action];
      if (fn && data.id) return fn(data.id);
      return undefined;
    });
  }

  async function submit(event) {
    if (event && typeof event.preventDefault === 'function') event.preventDefault();
    const dateEl = byId('alarm-date');
    const timeEl = byId('alarm-time');
    const msgEl = byId('alarm-message');
    const advanceEl = byId('alarm-advance');
    const date = dateEl ? dateEl.value : '';
    const time = timeEl ? timeEl.value : '';
    const message = String(msgEl ? msgEl.value : '').trim();
    const advanceMin = Number(advanceEl ? advanceEl.value : 0) || 0;
    const at = new Date(date + 'T' + time).getTime();
    if (!message) { setStatus('先写提醒的事由'); return; }
    if (!Number.isFinite(at)) { setStatus('请选择日期和时间'); return; }
    const r = await safe(() => bridge.add({ message: message, at: at, advanceMin: advanceMin }), '添加失败');
    if (!r.ok) return;
    if (r.data) render(r.data);
    if (msgEl) msgEl.value = '';
    setStatus('已添加');
  }

  async function init() {
    if (bridge && typeof bridge.onState === 'function') bridge.onState(render);
    const initial = await safe(() => bridge.list(), '读取闹钟失败');
    if (initial.ok && initial.data) render(initial.data);
    const form = document.getElementById('alarm-form');
    if (form) form.addEventListener('submit', submit);
    bindList('alarm-missed-list', {
      [ACTION.resend]: (id) => call(() => bridge.resend(id)),
      [ACTION.dismiss]: (id) => call(() => bridge.dismiss(id))
    });
    bindList('alarm-pending-list', {
      [ACTION.snooze]: (id) => call(() => bridge.snooze(id, 5)),
      [ACTION.remove]: (id) => call(() => bridge.remove(id))
    });
  }

  return { init, render };
}
