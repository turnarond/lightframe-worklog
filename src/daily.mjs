// 日报渲染与自动保存（Phase 2 切片）：依赖注入工厂，逻辑可单测。
export function createDaily({
  getState, getD, RP, el, clear, dateLongCN, writeApi, copyText, showToast,
  markUsage, onSaved,
  document: doc, setTimeout: schedule, clearTimeout: cancel, consoleError
}) {
  const setTimer = schedule || ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = cancel || ((id) => clearTimeout(id));
  const logError = consoleError || ((...a) => console.error(...a));
  let dailyTimer = null;
  let dailyDirty = false;
  let dailyHintTimer = null;

  function setSaveHint(node, text, saved) {
    node.textContent = text;
    node.classList.toggle('saved', !!saved);
  }

  function renderDailySummary() {
    const state = getState();
    const D = getD();
    const data = RP.buildDaily(state.tasks, state.logs[state.dailyDate], state.dailyDate);
    D['daily-total'].textContent = String(data.total);
    D['daily-ai'].textContent = RP.buildDailySummary(state.tasks, state.logs[state.dailyDate], state.dailyDate);

    const box = D['daily-summary'];
    clear(box);
    if (!data.completedByCategory.length) {
      box.appendChild(el('p', { class: 'empty', text: '今天还没有完成的任务，完成一项后会出现在这里' }));
      return;
    }
    data.completedByCategory.forEach(function (group) {
      group.tasks.forEach(function (task) {
        box.appendChild(el('div', { class: 'sum-line' }, [
          el('span', { class: 'sum-dot', text: '·' }),
          el('span', { class: 'sum-cat', text: '[' + group.category + ']' }),
          el('span', { class: 'sum-title', text: task.title })
        ]));
      });
    });
  }

  function renderDaily() {
    const state = getState();
    const D = getD();
    D['daily-label'].textContent = dateLongCN(state.dailyDate);
    const entry = state.logs[state.dailyDate] || {};
    if (doc.activeElement !== D['daily-progress']) D['daily-progress'].value = entry.progress || '';
    if (doc.activeElement !== D['daily-issues']) D['daily-issues'].value = entry.issues || '';
    if (doc.activeElement !== D['daily-plan']) D['daily-plan'].value = entry.plan || '';
    renderDailySummary();
    setSaveHint(D['daily-hint'], '输入后自动保存', false);
  }

  function scheduleDailySave() {
    dailyDirty = true;
    if (dailyTimer) clearTimer(dailyTimer);
    dailyTimer = setTimer(function () {
      dailyTimer = null;
      flushDailySave();
    }, 600);
  }

  async function flushDailySave() {
    if (dailyTimer) { clearTimer(dailyTimer); dailyTimer = null; }
    if (!dailyDirty) return;
    dailyDirty = false;

    const state = getState();
    const D = getD();
    const date = state.dailyDate;
    const entry = {
      date: date,
      progress: D['daily-progress'].value,
      issues: D['daily-issues'].value,
      plan: D['daily-plan'].value,
      updatedAt: new Date().toISOString()
    };

    // 三栏全空且此前没有记录 -> 不制造空日志
    const blank = !entry.progress.trim() && !entry.issues.trim() && !entry.plan.trim();
    if (blank && !state.logs[date]) return;

    state.logs[date] = entry;
    if (!await writeApi('saveLogs', state.logs)) {
      setSaveHint(D['daily-hint'], '保存失败，请重试', false);
      return;
    }

    setSaveHint(D['daily-hint'], '已自动保存', true);
    if (date === state.today && entry.progress.trim() && markUsage) markUsage('daily-close');
    if (onSaved) onSaved(entry);
    if (dailyHintTimer) clearTimer(dailyHintTimer);
    dailyHintTimer = setTimer(function () {
      setSaveHint(getD()['daily-hint'], '输入后自动保存', false);
      dailyHintTimer = null;
    }, 2000);
  }

  async function goDaily(dateStr) {
    const state = getState();
    if (!dateStr || dateStr === state.dailyDate) return;
    await flushDailySave();
    state.dailyDate = dateStr;
    renderDaily();
  }

  async function copyDaily() {
    const state = getState();
    await flushDailySave();
    try {
      const data = RP.buildDaily(state.tasks, state.logs[state.dailyDate], state.dailyDate);
      const summary = RP.buildDailySummary(state.tasks, state.logs[state.dailyDate], state.dailyDate);
      await copyText(summary + '\n\n' + RP.formatDaily(data), '已复制日报');
    } catch (err) {
      logError('[光影] 生成日报失败', err);
      showToast('生成日报失败', 'error');
    }
  }

  async function saveInlineProgress(text) {
    await flushDailySave();
    const state = getState();
    const value = String(text || '').trim();
    if (!value) return false;

    const date = state.today;
    const current = state.logs[date] || {};
    const entry = {
      date: date,
      progress: value,
      issues: current.issues || '',
      plan: current.plan || '',
      updatedAt: new Date().toISOString()
    };
    state.logs[date] = entry;
    if (!await writeApi('saveLogs', state.logs)) {
      showToast('保存失败，请重试', 'error');
      return false;
    }
    if (markUsage) markUsage('daily-close');
    if (onSaved) onSaved(entry);
    showToast('已记录今日进展', 'ok');
    return true;
  }

  async function appendProgressLine(line) {
    const text = String(line || '').trim();
    if (!text) return false;
    await flushDailySave();
    const state = getState();
    const date = state.today;
    const current = state.logs[date] || {};
    const prev = String(current.progress || '').replace(/\s+$/, '');
    state.logs[date] = Object.assign({}, current, {
      date: date,
      progress: (prev ? prev + '\n' : '') + text,
      issues: current.issues || '',
      plan: current.plan || '',
      updatedAt: new Date().toISOString()
    });
    if (!await writeApi('saveLogs', state.logs)) return false;
    if (state.dailyDate === date) {
      renderDaily();
      // renderDaily 对聚焦框按约定不回写；这里必须同步，否则后续 flush 会用旧值覆盖追加行
      const progressBox = getD()['daily-progress'];
      if (doc.activeElement === progressBox) progressBox.value = state.logs[date].progress;
    }
    return true;
  }

  return { renderDaily, renderDailySummary, setSaveHint, scheduleDailySave, flushDailySave, goDaily, copyDaily, saveInlineProgress, appendProgressLine };
}
