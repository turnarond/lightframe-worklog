// composeView.mjs —— 速记条：分类下拉、优先级、日期同步、解析预览与提交。
// 依赖由 appShell 注入；不 import 其它视图模块。

import { requireDeps } from './requireDeps.mjs';

const COMPOSE_DEPS = ['getState', 'D', 'TM', 'el', 'clear', 'parseQuickInput', 'appendPathsToDetails',
  'showToast', 'writeApi', 'persistSettings', 'categoryFallback', 'markUsage',
  'refreshUsageSummaryIfOpen', 'renderTasks', 'renderWidget', 'document'];

export function createComposeView(deps) {
  requireDeps(deps, COMPOSE_DEPS, 'composeView');
  const {
    getState, D, TM, el, clear, parseQuickInput, appendPathsToDetails,
    showToast, writeApi, persistSettings, categoryFallback, markUsage,
    refreshUsageSummaryIfOpen, renderTasks, renderWidget, paintQaDateTrigger, document
  } = deps;
  const PRIORITY_TEXT = { high: '高', mid: '中', low: '低' };

  function renderCategorySelect() {
    const state = getState();
    const select = D['qa-category'];
    clear(select);
    state.settings.categories.forEach(function (name) {
      select.appendChild(el('option', { value: name, text: name }));
    });
    select.value = state.settings.lastCategory;
  }

  function renderPriorityButtons() {
    const state = getState();
    const buttons = D['qa-priority'].querySelectorAll('button');
    Array.prototype.forEach.call(buttons, function (btn) {
      btn.setAttribute('aria-pressed', String(btn.getAttribute('data-p') === state.addPriority));
    });
  }

  function onPriorityClick(event) {
    const target = event.target;
    if (!target || typeof target.closest !== 'function') return;
    const btn = target.closest('button[data-p]');
    if (!btn) return;
    getState().addPriority = btn.getAttribute('data-p');
    renderPriorityButtons();
  }

  // 收起态让速记的日期框跟「当前查看日」保持一致，避免用户以为没记上
  function syncQuickDate() {
    const state = getState();
    if (!D['qa-date']) return;
    if (state.settings.widget.expanded) return;
    D['qa-date'].value = state.viewDay || state.today;
    if (paintQaDateTrigger) paintQaDateTrigger();
  }

  // 速记解析预览：只显示显式命中的 token，不改变控件值
  function renderQuickParse() {
    const state = getState();
    if (!D['qa-parse'] || !D['qa-title']) return;
    const parsed = parseQuickInput(D['qa-title'].value, { categories: state.settings.categories });
    const labels = [];
    if (parsed.dueDate) labels.push('截止 ' + parsed.dueDate.slice(5));
    if (parsed.category) labels.push('分类 ' + parsed.category);
    if (parsed.priority) labels.push('优先级 ' + (PRIORITY_TEXT[parsed.priority] || parsed.priority));
    D['qa-parse'].textContent = '';
    labels.forEach(function (text) {
      const chip = document.createElement('span');
      chip.className = 'qa-chip';
      chip.textContent = text;
      D['qa-parse'].appendChild(chip);
    });
    (state.qaAttachments || []).forEach(function (filePath) {
      const chip = document.createElement('span');
      chip.className = 'qa-chip qa-chip-file';
      chip.textContent = '📎 ' + String(filePath).split(/[\\/]/).pop();
      chip.title = filePath;
      D['qa-parse'].appendChild(chip);
    });
    D['qa-parse'].hidden = labels.length === 0 && (state.qaAttachments || []).length === 0;
  }

  async function handleAdd(event) {
    if (event) event.preventDefault();
    const state = getState();
    const titleInput = D['qa-title'];
    const raw = titleInput.value.trim();
    if (!raw) {
      showToast('先写点内容吧');
      titleInput.focus();
      return;
    }

    // 本地自然语言 token：#分类、!优先级、日期词。显式 token 覆盖控件值。
    const parsed = parseQuickInput(raw, { categories: state.settings.categories });
    const title = parsed.title;
    const category = parsed.category || D['qa-category'].value || categoryFallback(state.settings.categories, '未分类');
    // 收起态速记默认记在「当前查看的那一天」，避免新任务无截止日而从挂件消失
    let due = parsed.dueDate || D['qa-date'].value;
    if (!due && !state.settings.widget.expanded) due = state.viewDay || state.today;
    const task = TM.createTask({
      title: title,
      category: category,
      priority: parsed.priority || state.addPriority,
      dueDate: due || null,
      details: appendPathsToDetails('', state.qaAttachments)
    });
    if (!task) return;

    state.tasks.push(task);
    state.settings.lastCategory = category;

    titleInput.value = '';
    state.qaAttachments = [];
    if (D['qa-category']) D['qa-category'].value = category;
    if (D['qa-parse']) { D['qa-parse'].hidden = true; D['qa-parse'].textContent = ''; }
    if (state.settings.widget.expanded) D['qa-date'].value = '';
    else syncQuickDate();
    state.addPriority = 'mid';
    renderPriorityButtons();

    renderTasks();
    renderWidget();
    const saved = await writeApi('saveTasks', state.tasks);
    await persistSettings();
    if (saved) {
      showToast('已记下');
      markUsage('capture').then(refreshUsageSummaryIfOpen);
    }
    titleInput.focus();
  }

  return {
    renderCategorySelect,
    renderPriorityButtons,
    onPriorityClick,
    syncQuickDate,
    renderQuickParse,
    handleAdd
  };
}
