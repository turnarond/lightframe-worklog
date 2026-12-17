// taskView.mjs —— 任务列表渲染、完成/更新/删除与任务详情编辑器。
// 依赖由 appShell 注入；不 import 其它视图模块。

import { requireDeps } from './requireDeps.mjs';

const TASK_DEPS = ['getState', 'D', 'TM', 'el', 'clear', 'findIndex', 'GROUP_DEFS',
  'createDateTrigger', 'paintTeDateTrigger',
  'renderHeader', 'renderFilterBar', 'renderDailySummary', 'renderWeekly', 'renderWidget',
  'writeApi', 'showToast', 'markUsage', 'refreshUsageSummaryIfOpen', 'Editor', 'renderMarkdown'];

export function createTaskView(deps) {
  requireDeps(deps, TASK_DEPS, 'taskView');
  const {
    getState, D, TM, el, clear, findIndex, GROUP_DEFS,
    createDateTrigger, paintTeDateTrigger,
    renderHeader, renderFilterBar, renderDailySummary, renderWeekly, renderWidget,
    writeApi, showToast, markUsage, refreshUsageSummaryIfOpen, Editor, renderMarkdown
  } = deps;
  function buildTaskRow(task) {
    const state = getState();
    const row = el('div', { class: 'task' + (task.done ? ' done' : '') });
    row.setAttribute('data-id', task.id);

    const check = el('button', { type: 'button', class: 'check' });
    check.setAttribute('aria-label', task.done ? '标记为未完成' : '标记完成');
    check.setAttribute('aria-pressed', String(!!task.done));
    check.addEventListener('click', function () { toggleTask(task.id); });

    const body = el('div', { class: 'body' });
    body.appendChild(el('div', { class: 't', text: task.title }));

    // 详细信息预览：只展示首行非空内容（Markdown 渲染），完整内容在详情弹窗里看
    if (task.details && task.details.trim()) {
      let firstLine = task.details.split('\n').filter(function (l) { return l.trim(); })[0] || '';
      firstLine = firstLine.replace(/^\s*·\s*/, '');
      const noteEl = el('div', { class: 'note' });
      const safeHtml = renderMarkdown(firstLine);
      if (safeHtml) {
        noteEl.innerHTML = safeHtml;          // 渲染成功：展示 Markdown
      } else {
        noteEl.textContent = firstLine;        // 降级：渲染失败时回退纯文本，信息不丢失
      }
      body.appendChild(noteEl);
    }

    const meta = el('div', { class: 'meta' });
    meta.appendChild(el('span', { class: 'cat', text: task.category }));

    // 截止日：行内可改，但禁止手填——点击只弹日历选择器
    const dateTrigger = createDateTrigger(
      function () { return task.dueDate || ''; },
      function (iso) { updateTask(task.id, { dueDate: iso || null }); },
      { ariaLabel: '截止日期', placeholder: '设截止日', overdue: TM.isOverdue(task, state.today) }
    );

    // 优先级：行内可直接改
    const prio = el('select', { class: 'prio-mini' });
    prio.setAttribute('aria-label', '优先级');
    prio.setAttribute('data-p', task.priority);
    TM.PRIORITIES.forEach(function (p) {
      const option = el('option', { value: p, text: TM.PRIORITY_LABEL[p] });
      if (p === task.priority) option.selected = true;
      prio.appendChild(option);
    });
    prio.addEventListener('change', function () {
      updateTask(task.id, { priority: prio.value });
    });

    meta.appendChild(dateTrigger);
    meta.appendChild(prio);
    body.appendChild(meta);

    const del = el('button', { type: 'button', class: 'del', text: '✕' });
    del.setAttribute('aria-label', '删除任务');
    del.addEventListener('click', function () { deleteTask(task.id); });

    const edit = el('button', { type: 'button', class: 'edit', text: '✎' });
    edit.setAttribute('aria-label', '编辑任务详情');
    edit.addEventListener('click', function () { openEditor(task.id); });

    row.appendChild(check);
    row.appendChild(body);
    row.appendChild(edit);
    row.appendChild(del);

    // 双击任务（非交互按钮区域）即打开详情编辑；保留 ✎ 按钮作为显式入口
    row.addEventListener('dblclick', function (event) {
      if (event.target.closest('.del, .edit, .check')) return;
      openEditor(task.id);
    });

    return row;
  }

  function renderTasks() {
    const state = getState();
    state.today = TM.todayString();
    renderHeader();          // 跨天时顺手把顶栏日期也刷新
    renderFilterBar();

    let list = state.tasks.filter(function (task) { return !task.deletedAt; });
    if (state.viewDay && state.viewDay !== state.today) {
      list = list.filter(function (task) { return task.dueDate === state.viewDay; });
    }

    const groups = TM.groupTasks(list, state.today);
    const wrap = D['task-groups'];
    clear(wrap);

    let shown = 0;
    GROUP_DEFS.forEach(function (def) {
      let items = groups[def.key] || [];
      if (!items.length) return;                 // 空分组不占地方
      items = def.key === 'done' ? TM.sortCompleted(items) : TM.sortTasks(items);
      shown += items.length;

      const isDone = def.key === 'done';
      const group = el(isDone ? 'details' : 'div', { class: 'group' + (isDone ? ' group-done' : '') });
      const headChildren = [
        el('span', { class: 'mk ' + def.dot }),
        el('h2', { text: def.name }),
        el('span', { class: 'group-line' }),
        el('span', { class: 'group-count', text: String(items.length) })
      ];
      if (isDone) headChildren.push(el('span', { class: 'group-arrow', text: '›' }));
      group.appendChild(el(isDone ? 'summary' : 'div', { class: 'group-head' }, headChildren));
      items.forEach(function (task) { group.appendChild(buildTaskRow(task)); });
      if (isDone) {
        group.open = state.doneGroupOpen;
        group.addEventListener('toggle', function () {
          state.doneGroupOpen = group.open;
        });
      }
      wrap.appendChild(group);
    });

    if (!shown) {
      wrap.appendChild(el('p', {
        class: 'empty',
        text: (state.viewDay && state.viewDay !== state.today) ? '这一天没有任务' : '还没有任务，随手记一笔吧'
      }));
    }
  }

  function toggleTask(id) {
    const state = getState();
    const index = findIndex(id);
    if (index < 0) return;
    const task = state.tasks[index];
    const completing = !task.done;
    // 完成时写入 completedOn（日报按它统计），不是 dueDate
    state.tasks[index] = task.done
      ? TM.uncompleteTask(task)
      : TM.completeTask(task, state.today);
    renderTasks();
    renderWidget();
    if (state.tab === 'daily') renderDailySummary();
    if (state.tab === 'weekly') renderWeekly();
    writeApi('saveTasks', state.tasks).then(function (saved) {
      if (!saved || !completing) return;
      markUsage('completion').then(refreshUsageSummaryIfOpen);
    });
  }

  function updateTask(id, patch) {
    const state = getState();
    const index = findIndex(id);
    if (index < 0) return;
    const merged = TM.normalizeTask(Object.assign({}, state.tasks[index], patch));
    if (!merged) return;
    state.tasks[index] = merged;
    renderTasks();
    renderWidget();
    if (state.tab === 'weekly') renderWeekly();
    writeApi('saveTasks', state.tasks);
  }

  function deleteTask(id) {
    const state = getState();
    const index = findIndex(id);
    if (index < 0) return;
    const task = state.tasks[index];
    // 软删：保留墓碑行（deletedAt），让 SyncEngine 把删除同步到云端；UI 通过 deletedAt 过滤隐藏
    state.tasks = TM.deleteTask(state.tasks, id);
    renderTasks();
    renderWidget();
    if (state.tab === 'daily') renderDailySummary();
    if (state.tab === 'weekly') renderWeekly();

    writeApi('saveTasks', state.tasks).then(function (saved) {
      if (!saved) return;   // 失败提示由 writeApi 统一给出，不谎报成功
      const title = task ? task.title : '';
      showToast('已删除「' + title + '」', 'ok', {
        label: '撤销',
        run: function () {
          // 只清这一条的墓碑，保留删除后用户可能新增的任务
          const ts = Date.now();
          const next = state.tasks.map(function (t) {
            return t && t.id === id
              ? Object.assign({}, t, { deletedAt: null, updatedAt: ts })
              : t;
          });
          writeApi('saveTasks', next).then(function (ok) {
            if (!ok) return;
            state.tasks = next;
            renderTasks();
            renderWidget();
            if (state.tab === 'daily') renderDailySummary();
            if (state.tab === 'weekly') renderWeekly();
            showToast('已恢复「' + title + '」', 'ok');
          });
        }
      });
    });
  }

  function openEditor(id) {
    const state = getState();
    const index = findIndex(id);
    if (index < 0) return;
    const task = state.tasks[index];
    D['task-editor'].removeAttribute('data-new');   // 非新建流程

    const cat = D['te-category'];
    clear(cat);
    state.settings.categories.forEach(function (name) {
      cat.appendChild(el('option', { value: name, text: name }));
    });

    D['te-title'].value = task.title;
    D['te-category'].value = task.category;
    D['te-priority'].value = task.priority;
    D['te-date'].value = task.dueDate || '';
    paintTeDateTrigger();
    // 有详情则展示；空白则预置一个圆点，省得每次自己打
    D['te-details'].value = (task.details && task.details.trim()) ? task.details : '· ';
    if (D['te-details']._resetMd) D['te-details']._resetMd();   // 打开编辑器时回到编辑态

    const len = D['te-details'].value.length;
    try { D['te-details'].setSelectionRange(len, len); } catch (e) { /* 某些浏览器对 setRangeText 不支持 */ }

    D['task-editor'].setAttribute('data-editing', id);
    D['task-editor'].hidden = false;
    D['te-title'].focus();
    D['te-title'].select();
  }

  function closeEditor() {
    const state = getState();
    // 新建草稿：若取消且尚未填写标题，直接丢弃
    if (D['task-editor'].getAttribute('data-new')) {
      const newId = D['task-editor'].getAttribute('data-editing');
      const idx = findIndex(newId);
      if (idx >= 0 && !state.tasks[idx].title.trim()) {
        state.tasks.splice(idx, 1);
        renderTasks();
        renderWidget();
      }
      D['task-editor'].removeAttribute('data-new');
    }
    D['task-editor'].hidden = true;
    D['task-editor'].removeAttribute('data-editing');
  }

  async function saveEditor() {
    const state = getState();
    const id = D['task-editor'].getAttribute('data-editing');
    if (!id) return;
    const wasNew = !!D['task-editor'].getAttribute('data-new');
    const title = D['te-title'].value.trim();
    if (!title) {
      showToast('标题不能为空');
      D['te-title'].focus();
      return;
    }
    const patch = {
      title: title,
      category: D['te-category'].value || state.settings.categories[0] || '未分类',
      priority: D['te-priority'].value,
      dueDate: D['te-date'].value || null,
      details: Editor.cleanDetails(D['te-details'].value)
    };
    state.tasks = TM.updateTask(state.tasks, id, patch);
    D['task-editor'].removeAttribute('data-new');
    closeEditor();
    renderTasks();
    renderWidget();
    if (state.tab === 'daily') renderDailySummary();
    if (state.tab === 'weekly') renderWeekly();
    if (await writeApi('saveTasks', state.tasks)) {
      showToast('已保存');
      // 日历双击新建走的是编辑器保存路径，成功落盘后同样计一次捕获
      if (wasNew) markUsage('capture').then(refreshUsageSummaryIfOpen);
    }
  }

  async function deleteFromEditor() {
    const id = D['task-editor'].getAttribute('data-editing');
    if (!id) return;
    closeEditor();
    deleteTask(id);
  }

  // 详情框：回车换行自动在行首加 “· ”
  function onDetailsKeydown(event) {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    const ta = D['te-details'];
    const result = Editor.autoBulletOnEnter(ta.value, ta.selectionStart);
    ta.value = result.value;
    try { ta.setSelectionRange(result.caret, result.caret); } catch (e) { /* noop */ }
  }

  return {
    buildTaskRow, renderTasks, toggleTask, updateTask, deleteTask,
    openEditor, closeEditor, saveEditor, deleteFromEditor, onDetailsKeydown
  };
}
