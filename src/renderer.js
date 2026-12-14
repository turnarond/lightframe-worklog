/* 光影工作志 · 渲染层
   纯原生 JS，无框架。所有 IPC 调用都包在 try/catch 里：
   任何一步失败只弹一条短提示，界面本身不崩。 */
import { WEEKDAYS, pad2, mmdd, weekdayOf, dateLongCN } from './dateUtils.mjs';
import { createToast, createThrottle } from './toast.mjs';
import { mergeSettings as mergeSettingsRaw } from './settingsMerge.mjs';
import { createIpcBridge } from './ipcBridge.mjs';
import { createDaily } from './daily.mjs';
import { createWeekly } from './weekly.mjs';
import { fmtBackupTime, backupStatusText, backupItemMeta, corruptKeys, corruptText } from './backupDisplay.mjs';
import { clockText, headerDateText, pinButtonAttrs, validTab, categoryFallback } from './headerDisplay.mjs';
import { conflictTypeLabel, rowSummary } from './conflictStore.mjs';
import { parseQuickInput } from './quickParse.mjs';
import { appendPathsToDetails } from './captureInput.mjs';
import { buildCommands, rankCommands } from './commandPalette.mjs';
import { shouldShowDailyPrompt } from './engagement.mjs';
import { applyDayRollover } from './dayRollover.mjs';

(function () {
  'use strict';

  var TM = window.TaskModel;
  var RP = window.Report;
  var DC = window.DefaultCategories;
  var SC = window.SyncCode;
  var Editor = window.Editor || { autoBulletOnEnter: function (v, c) { return { value: v, caret: c }; }, cleanDetails: function (t) { return (t || '').trim(); } };
  var bridge = window.api || {};

  if (!TM || !RP || !DC || !SC) {
    document.addEventListener('DOMContentLoaded', function () {
      document.body.textContent = '核心模块加载失败，请检查 taskModel / report / defaultCategories / syncCode。';
    });
    return;
  }

  // 分组顺序与圆点样式（与 SPEC §4 一致）
  var GROUP_DEFS = [
    { key: 'overdue', name: '逾期', dot: 'over' },
    { key: 'today', name: '今天', dot: 'today' },
    { key: 'upcoming', name: '即将到来', dot: 'soon' },
    { key: 'unscheduled', name: '未安排', dot: 'none' },
    { key: 'done', name: '已完成', dot: 'done' }
  ];

  // 设置读取失败时的兜底（与 SPEC §3 默认值一致）
  var DEFAULT_SETTINGS = {
    categories: DC.slice(),
    lastCategory: DC[0],
    launchAtLogin: true,
    alwaysOnTop: true,
    closeToTray: true,
    morningReminder: true,
    hotkey: 'Ctrl+Shift+Space',
    weeklyPlans: {},
    syncCode: '',
    serverUrl: '',
    widget: {
      opacity: 0.9,
      blur: 14,
      scale: 1,
      expanded: false,
      rect: null
    }
  };

  var API_LABEL = {
    loadSettings: '读取设置',
    saveSettings: '保存设置',
    loadTasks: '读取任务',
    saveTasks: '保存任务',
    loadLogs: '读取日志',
    saveLogs: '保存日志',
    copyText: '复制',
    quit: '退出',
    setAlwaysOnTop: '置顶',
    setLaunchAtLogin: '开机自启',
    getVersion: '读取版本',
    checkUpdate: '检查更新'
  };

  var state = {
    settings: null,
    syncError: '',
    lastSyncAt: '',
    syncState: '',        // configuring | offline | syncing | synced | error
    syncPending: 0,       // 待推送本地改动条数
    conflicts: [],        // 同步冲突快照（conflicts.json）
    qaAttachments: [],    // 速记条拖入的文件/文件夹路径（提交时写入任务详情）
    paletteIndex: 0,      // 命令面板当前选中项
    paletteItems: [],     // 命令面板当前候选
    paletteReturn: null,  // 命令面板打开前的焦点元素
    tasks: [],
    logs: {},
    today: TM.todayString(),
    tab: 'task',
    calYear: 0,
    calMonth: 0,
    dailyDate: '',
    weekStart: '',
    addPriority: 'mid',
    viewDay: '',          // 唯一的「当前查看日」：驱动挂件列表、日历选中态与任务 Tab 筛选
    weekAnchor: '',       // 收起态周视图的锚点（周一所在那周）
    doneGroupOpen: false  // 已完成分组开合状态，跨重渲染保留
  };

  var D = {};            // DOM 缓存
  var tabs = [];
  var sections = {};

  /* ============ 小工具 ============ */

  function $(id) { return document.getElementById(id); }

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (key) {
        var value = attrs[key];
        if (value === null || value === undefined) return;
        if (key === 'class') node.className = value;
        else if (key === 'text') node.textContent = value;
        else if (key === 'value') node.value = value;
        else node.setAttribute(key, value);
      });
    }
    (children || []).forEach(function (child) {
      if (child === null || child === undefined) return;
      node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
    });
    return node;
  }

  function clear(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function findIndex(id) {
    for (var i = 0; i < state.tasks.length; i++) {
      if (state.tasks[i].id === id) return i;
    }
    return -1;
  }

  /* ============ 提示（逻辑在 src/toast.mjs） ============ */

  var toast = createToast({ getNode: () => D.toast, document: document });
  function showToast(message, kind, action) { toast.showToast(message, kind, action); }
  // 同步冲突轮询去重：同一冲突 60s 内只提示一次
  var conflictThrottle = createThrottle({ windowMs: 60000 });

  /* ============ IPC 包装（逻辑在 src/ipcBridge.mjs） ============ */

  var ipc = createIpcBridge({
    bridge: bridge,
    showToast: showToast,
    API_LABEL: API_LABEL,
    createWriter: window.ApiWrite && window.ApiWrite.createWriter
  });
  function apiCall(method, fallback) {
    return ipc.apiCall.apply(ipc, arguments);
  }
  var writeApi = ipc.writeApi;
  function copyText(text, okMessage) { return ipc.copyText(text, okMessage); }

  // 使用度计数只是统计，不阻塞主流程；失败静默丢弃，不产生 console.error
  function markUsage(type) {
    if (typeof bridge.markUsage !== 'function') return Promise.resolve();
    try {
      var result = bridge.markUsage(type);
      if (result && typeof result.then === 'function') return result.catch(function () {});
      return Promise.resolve();
    } catch (e) { return Promise.resolve(); }
  }

  /* ============ 设置读写 ============ */

  function mergeSettings(raw) {
    return mergeSettingsRaw(raw, DEFAULT_SETTINGS);
  }

  async function persistSettings() {
    return writeApi('saveSettings', state.settings);
  }

  async function patchSettings(partial) {
    state.settings = Object.assign({}, state.settings, partial);
    await persistSettings();
  }

  /* ============ 渲染 · 顶栏与 Tab ============ */

  function renderHeader() {
    state.today = TM.todayString();
    if (D['head-date']) D['head-date'].textContent = headerDateText(state.today);
  }

  // 顶栏实时时钟（HH:MM），每秒刷新一次；分钟变化时重算日终条（17:00 后才可能出现）
  var lastClockMinute = '';
  var dayRolloverBusy = false;

  // 跨天滚动是异步的（先落盘旧今天的日报），用 busy 标记防止下一秒的重叠触发
  async function rolloverDayOnce() {
    if (dayRolloverBusy) return;
    dayRolloverBusy = true;
    try {
      var changed = await applyDayRollover({
        today: TM.todayString(),
        state: state,
        flushDailySave: flushDailySave
      });
      if (!changed) return;
      renderHeader();
      renderTasks();
      renderWidget();
      renderDailyNudge();
      if (state.tab === 'daily') renderDaily();
    } finally {
      dayRolloverBusy = false;
    }
  }

  function tickClock() {
    var text = clockText(new Date());
    if (D['head-clock']) D['head-clock'].textContent = text;
    if (D['w-clock']) D['w-clock'].textContent = text;
    if (dayRolloverBusy) return;
    if (TM.todayString() !== state.today) {
      lastClockMinute = text;
      rolloverDayOnce().catch(function (err) {
        console.error('[光影] 跨天刷新失败', err);
      });
      return;
    }
    if (text !== lastClockMinute) {
      lastClockMinute = text;
      renderDailyNudge();
    }
  }

  function startClock() {
    tickClock();
    setInterval(tickClock, 1000);
  }

  function renderPinButton() {
    if (!D['btn-pin']) return;
    var attrs = pinButtonAttrs(state.settings.alwaysOnTop);
    D['btn-pin'].setAttribute('aria-pressed', attrs.ariaPressed);
    D['btn-pin'].setAttribute('title', attrs.title);
  }

  async function togglePin() {
    if (!D['btn-pin']) return;
    var next = !state.settings.alwaysOnTop;
    state.settings.alwaysOnTop = next;
    await apiCall('setAlwaysOnTop', null, next);
    await persistSettings();
    renderPinButton();
    showToast(next ? '窗口已置顶' : '已取消置顶');
  }

  function applyTabUI() {
    tabs.forEach(function (btn) {
      var on = btn.getAttribute('data-tab') === state.tab;
      btn.setAttribute('aria-selected', String(on));
      btn.tabIndex = on ? 0 : -1;
    });
    Object.keys(sections).forEach(function (key) {
      sections[key].hidden = key !== state.tab;
    });
  }

  async function switchTab(name) {
    if (!validTab(name)) return;
    // 切走之前先把待保存的输入落盘，避免丢字
    await flushDailySave();
    await flushWeeklyPlan();
    state.tab = name;
    applyTabUI();
    if (name === 'task') {
      renderTasks();
      renderWidget();
    } else if (name === 'daily') {
      renderDaily();
    } else {
      renderWeekly();
    }
    D['app-main'].scrollTop = 0;
  }

  // 从收起态一步进入某个视图：先展开面板，再切 Tab。
  // 手柄快捷入口与托盘/主进程的 open-tab 共用，避免「点了没反应」。
  async function openView(tab) {
    if (tab === 'quickadd') {
      if (!state.settings.widget.expanded) await toggleExpand();
      await switchTab('task');
      if (D['qa-title']) D['qa-title'].focus();
      return;
    }
    if (!validTab(tab)) return;
    if (!state.settings.widget.expanded) await toggleExpand();
    await switchTab(tab);
  }

  /* ============ 渲染 · 速记条 ============ */

  function renderCategorySelect() {
    var select = D['qa-category'];
    clear(select);
    state.settings.categories.forEach(function (name) {
      select.appendChild(el('option', { value: name, text: name }));
    });
    select.value = state.settings.lastCategory;
  }

  function renderPriorityButtons() {
    var buttons = D['qa-priority'].querySelectorAll('button');
    Array.prototype.forEach.call(buttons, function (btn) {
      btn.setAttribute('aria-pressed', String(btn.getAttribute('data-p') === state.addPriority));
    });
  }

  function onPriorityClick(event) {
    var target = event.target;
    if (!target || typeof target.closest !== 'function') return;
    var btn = target.closest('button[data-p]');
    if (!btn) return;
    state.addPriority = btn.getAttribute('data-p');
    renderPriorityButtons();
  }

  // 收起态让速记的日期框跟「当前查看日」保持一致，避免用户以为没记上
  function syncQuickDate() {
    if (!D['qa-date']) return;
    if (state.settings.widget.expanded) return;
    D['qa-date'].value = state.viewDay || state.today;
    if (qaDateTrigger) qaDateTrigger._paint();
  }

  var PRIORITY_TEXT = { high: '高', mid: '中', low: '低' };

  // 速记解析预览：只显示显式命中的 token，不改变控件值
  function renderQuickParse() {
    if (!D['qa-parse'] || !D['qa-title']) return;
    var parsed = parseQuickInput(D['qa-title'].value, { categories: state.settings.categories });
    var labels = [];
    if (parsed.dueDate) labels.push('截止 ' + parsed.dueDate.slice(5));
    if (parsed.category) labels.push('分类 ' + parsed.category);
    if (parsed.priority) labels.push('优先级 ' + (PRIORITY_TEXT[parsed.priority] || parsed.priority));
    D['qa-parse'].textContent = '';
    labels.forEach(function (text) {
      var chip = document.createElement('span');
      chip.className = 'qa-chip';
      chip.textContent = text;
      D['qa-parse'].appendChild(chip);
    });
    (state.qaAttachments || []).forEach(function (filePath) {
      var chip = document.createElement('span');
      chip.className = 'qa-chip qa-chip-file';
      chip.textContent = '📎 ' + String(filePath).split(/[\\/]/).pop();
      chip.title = filePath;
      D['qa-parse'].appendChild(chip);
    });
    D['qa-parse'].hidden = labels.length === 0 && (state.qaAttachments || []).length === 0;
  }

  async function handleAdd(event) {
    if (event) event.preventDefault();
    var titleInput = D['qa-title'];
    var raw = titleInput.value.trim();
    if (!raw) {
      showToast('先写点内容吧');
      titleInput.focus();
      return;
    }

    // 本地自然语言 token：#分类、!优先级、日期词。显式 token 覆盖控件值。
    var parsed = parseQuickInput(raw, { categories: state.settings.categories });
    var title = parsed.title;
    var category = parsed.category || D['qa-category'].value || categoryFallback(state.settings.categories, '未分类');
    // 收起态速记默认记在「当前查看的那一天」，避免新任务无截止日而从挂件消失
    var due = parsed.dueDate || D['qa-date'].value;
    if (!due && !state.settings.widget.expanded) due = state.viewDay || state.today;
    var task = TM.createTask({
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
    var saved = await writeApi('saveTasks', state.tasks);
    await persistSettings();
    if (saved) {
      showToast('已记下');
      markUsage('capture').then(refreshUsageSummaryIfOpen);
    }
    titleInput.focus();
  }

  /* ============ 渲染 · 任务列表 ============ */

  function renderFilterBar() {
    var bar = D['filter-bar'];
    // viewDay === today 表示「不额外筛选」；选了别的日子才显示筛选条
    if (!state.viewDay || state.viewDay === state.today) {
      bar.hidden = true;
      return;
    }
    bar.hidden = false;
    D['filter-text'].textContent = '筛选：' + TM.formatDateCN(state.viewDay);
  }

  // 单一日期状态：viewDay 同时驱动挂件今日列表、日历选中态与任务 Tab 筛选。
  // 回到今天即清除筛选，不再有第二份日期状态。
  function setViewDay(dateStr) {
    state.viewDay = dateStr || state.today;
    syncQuickDate();
    renderTasks();
    renderWidget();
  }

  function buildTaskRow(task) {
    var row = el('div', { class: 'task' + (task.done ? ' done' : '') });
    row.setAttribute('data-id', task.id);

    var check = el('button', { type: 'button', class: 'check' });
    check.setAttribute('aria-label', task.done ? '标记为未完成' : '标记完成');
    check.setAttribute('aria-pressed', String(!!task.done));
    check.addEventListener('click', function () { toggleTask(task.id); });

    var body = el('div', { class: 'body' });
    body.appendChild(el('div', { class: 't', text: task.title }));

    // 详细信息预览：只展示首行非空内容（Markdown 渲染），完整内容在详情弹窗里看
    if (task.details && task.details.trim()) {
      var firstLine = task.details.split('\n').filter(function (l) { return l.trim(); })[0] || '';
      firstLine = firstLine.replace(/^\s*·\s*/, '');
      var noteEl = el('div', { class: 'note' });
      var safeHtml = window.api.renderMarkdown(firstLine);
      if (safeHtml) {
        noteEl.innerHTML = safeHtml;          // 渲染成功：展示 Markdown
      } else {
        noteEl.textContent = firstLine;        // 降级：渲染失败时回退纯文本，信息不丢失
      }
      body.appendChild(noteEl);
    }

    var meta = el('div', { class: 'meta' });
    meta.appendChild(el('span', { class: 'cat', text: task.category }));

    // 截止日：行内可改，但禁止手填——点击只弹日历选择器
    var dateTrigger = createDateTrigger(
      function () { return task.dueDate || ''; },
      function (iso) { updateTask(task.id, { dueDate: iso || null }); },
      { ariaLabel: '截止日期', placeholder: '设截止日', overdue: TM.isOverdue(task, state.today) }
    );

    // 优先级：行内可直接改
    var prio = el('select', { class: 'prio-mini' });
    prio.setAttribute('aria-label', '优先级');
    prio.setAttribute('data-p', task.priority);
    TM.PRIORITIES.forEach(function (p) {
      var option = el('option', { value: p, text: TM.PRIORITY_LABEL[p] });
      if (p === task.priority) option.selected = true;
      prio.appendChild(option);
    });
    prio.addEventListener('change', function () {
      updateTask(task.id, { priority: prio.value });
    });

    meta.appendChild(dateTrigger);
    meta.appendChild(prio);
    body.appendChild(meta);

    var del = el('button', { type: 'button', class: 'del', text: '✕' });
    del.setAttribute('aria-label', '删除任务');
    del.addEventListener('click', function () { deleteTask(task.id); });

    var edit = el('button', { type: 'button', class: 'edit', text: '✎' });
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
    state.today = TM.todayString();
    renderHeader();          // 跨天时顺手把顶栏日期也刷新
    renderFilterBar();

    var list = state.tasks.filter(function (task) { return !task.deletedAt; });
    if (state.viewDay && state.viewDay !== state.today) {
      list = list.filter(function (task) { return task.dueDate === state.viewDay; });
    }

    var groups = TM.groupTasks(list, state.today);
    var wrap = D['task-groups'];
    clear(wrap);

    var shown = 0;
    GROUP_DEFS.forEach(function (def) {
      var items = groups[def.key] || [];
      if (!items.length) return;                 // 空分组不占地方
      items = def.key === 'done' ? TM.sortCompleted(items) : TM.sortTasks(items);
      shown += items.length;

      var isDone = def.key === 'done';
      var group = el(isDone ? 'details' : 'div', { class: 'group' + (isDone ? ' group-done' : '') });
      var headChildren = [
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
    var index = findIndex(id);
    if (index < 0) return;
    var task = state.tasks[index];
    var completing = !task.done;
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
    var index = findIndex(id);
    if (index < 0) return;
    var merged = TM.normalizeTask(Object.assign({}, state.tasks[index], patch));
    if (!merged) return;
    state.tasks[index] = merged;
    renderTasks();
    renderWidget();
    if (state.tab === 'weekly') renderWeekly();
    writeApi('saveTasks', state.tasks);
  }

  function deleteTask(id) {
    var index = findIndex(id);
    if (index < 0) return;
    var task = state.tasks[index];
    // 软删：保留墓碑行（deletedAt），让 SyncEngine 把删除同步到云端；UI 通过 deletedAt 过滤隐藏
    state.tasks = TM.deleteTask(state.tasks, id);
    renderTasks();
    renderWidget();
    if (state.tab === 'daily') renderDailySummary();
    if (state.tab === 'weekly') renderWeekly();

    writeApi('saveTasks', state.tasks).then(function (saved) {
      if (!saved) return;   // 失败提示由 writeApi 统一给出，不谎报成功
      var title = task ? task.title : '';
      showToast('已删除「' + title + '」', 'ok', {
        label: '撤销',
        run: function () {
          // 只清这一条的墓碑，保留删除后用户可能新增的任务
          var ts = Date.now();
          var next = state.tasks.map(function (t) {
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

  /* ============ 任务详情编辑 ============ */

  function openEditor(id) {
    var index = findIndex(id);
    if (index < 0) return;
    var task = state.tasks[index];
    D['task-editor'].removeAttribute('data-new');   // 非新建流程

    var cat = D['te-category'];
    clear(cat);
    state.settings.categories.forEach(function (name) {
      cat.appendChild(el('option', { value: name, text: name }));
    });

    D['te-title'].value = task.title;
    D['te-category'].value = task.category;
    D['te-priority'].value = task.priority;
    D['te-date'].value = task.dueDate || '';
    if (teDateTrigger) teDateTrigger._paint();
    // 有详情则展示；空白则预置一个圆点，省得每次自己打
    D['te-details'].value = (task.details && task.details.trim()) ? task.details : '· ';
    if (D['te-details']._resetMd) D['te-details']._resetMd();   // 打开编辑器时回到编辑态

    var len = D['te-details'].value.length;
    try { D['te-details'].setSelectionRange(len, len); } catch (e) { /* 某些浏览器对 setRangeText 不支持 */ }

    D['task-editor'].setAttribute('data-editing', id);
    D['task-editor'].hidden = false;
    D['te-title'].focus();
    D['te-title'].select();
  }

  function closeEditor() {
    // 新建草稿：若取消且尚未填写标题，直接丢弃
    if (D['task-editor'].getAttribute('data-new')) {
      var newId = D['task-editor'].getAttribute('data-editing');
      var idx = findIndex(newId);
      if (idx >= 0 && !state.tasks[idx].title.trim()) {
        state.tasks.splice(idx, 1);
        renderTasks();
        renderWidget();
        renderWidget();
      }
      D['task-editor'].removeAttribute('data-new');
    }
    D['task-editor'].hidden = true;
    D['task-editor'].removeAttribute('data-editing');
  }

  async function saveEditor() {
    var id = D['task-editor'].getAttribute('data-editing');
    if (!id) return;
    var wasNew = !!D['task-editor'].getAttribute('data-new');
    var title = D['te-title'].value.trim();
    if (!title) {
      showToast('标题不能为空');
      D['te-title'].focus();
      return;
    }
    var patch = {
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
    var id = D['task-editor'].getAttribute('data-editing');
    if (!id) return;
    closeEditor();
    deleteTask(id);
  }

  // 详情框：回车换行自动在行首加 “· ”
  function onDetailsKeydown(event) {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    var ta = D['te-details'];
    var result = Editor.autoBulletOnEnter(ta.value, ta.selectionStart);
    ta.value = result.value;
    try { ta.setSelectionRange(result.caret, result.caret); } catch (e) { /* noop */ }
  }

  /* ============ 渲染 · 迷你月历（挂件唯一月历） ============ */

  function shiftMonth(delta) {
    var month = state.calMonth + delta;
    var year = state.calYear;
    if (month < 1) { month = 12; year -= 1; }
    if (month > 12) { month = 1; year += 1; }
    state.calMonth = month;
    state.calYear = year;
    renderWidget();
  }

  /* ============ 桌面挂件：迷你月历 + 今日任务 ============ */

  // 周一为首的 7 天（含 anchor 所在周）
  function weekDates(anchorStr) {
    var parts = String(anchorStr).split('-');
    var d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    var dow = (d.getDay() + 6) % 7; // 0=周一
    var monday = new Date(d.getFullYear(), d.getMonth(), d.getDate() - dow);
    var out = [];
    for (var i = 0; i < 7; i++) {
      var x = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i);
      out.push(x.getFullYear() + '-' + pad2(x.getMonth() + 1) + '-' + pad2(x.getDate()));
    }
    return out;
  }

  function shiftWeek(delta) {
    var first = weekDates(state.weekAnchor)[0].split('-');
    var d = new Date(Number(first[0]), Number(first[1]) - 1, Number(first[2]));
    d.setDate(d.getDate() + delta * 7);
    state.weekAnchor = d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
    renderWidget();
  }

  // 周一起的 42 格（直接按周一为首生成，避免「行内旋转」在 1 号为周日时错位）
  function monthCellsMonFirst(year, month) {
    return (TM.monthGridMon ? TM.monthGridMon(year, month, state.today) : TM.monthGrid(year, month, state.today));
  }

  /* ============ 自定义日历选择器（禁止手填，只弹日历） ============ */
  var datePopover = null;
  function closeDatePopover() {
    if (datePopover) {
      if (datePopover._close) document.removeEventListener('mousedown', datePopover._close, true);
      datePopover.remove();
      datePopover = null;
    }
  }
  function openDatePopover(anchor, currentISO, onPick) {
    closeDatePopover();
    var pop = el('div', { class: 'date-pop' });
    var d = (currentISO && currentISO.split('-')) || state.today.split('-');
    var vy = Number(d[0]), vm = Number(d[1]);

    var head = el('div', { class: 'dp-head' });
    var prev = el('button', { type: 'button', class: 'dp-nav', 'aria-label': '上个月', text: '‹' });
    var title = el('span', { class: 'dp-title' });
    var next = el('button', { type: 'button', class: 'dp-nav', 'aria-label': '下个月', text: '›' });
    head.appendChild(prev); head.appendChild(title); head.appendChild(next);

    var week = el('div', { class: 'dp-week' });
    ['一', '二', '三', '四', '五', '六', '日'].forEach(function (w) { week.appendChild(el('span', { text: w })); });

    var grid = el('div', { class: 'dp-grid' });
    var foot = el('div', { class: 'dp-foot' });
    var todayBtn = el('button', { type: 'button', class: 'dp-soft', text: '今天' });
    var clearBtn = el('button', { type: 'button', class: 'dp-soft', text: '清除' });
    foot.appendChild(todayBtn); foot.appendChild(clearBtn);

    function paint() {
      title.textContent = vy + ' 年 ' + vm + ' 月';
      clear(grid);
      monthCellsMonFirst(vy, vm).forEach(function (cell) {
        var b = el('button', { type: 'button', class: 'dp-day' + (cell.inMonth ? '' : ' muted'), text: String(cell.day) });
        if (cell.isToday) b.classList.add('today');
        if (cell.dateStr === currentISO) b.classList.add('sel');
        b.addEventListener('click', function () { onPick(cell.dateStr); closeDatePopover(); });
        grid.appendChild(b);
      });
    }
    prev.addEventListener('click', function () { vm--; if (vm < 1) { vm = 12; vy--; } paint(); });
    next.addEventListener('click', function () { vm++; if (vm > 12) { vm = 1; vy++; } paint(); });
    todayBtn.addEventListener('click', function () { onPick(state.today); closeDatePopover(); });
    clearBtn.addEventListener('click', function () { onPick(null); closeDatePopover(); });

    pop.appendChild(head); pop.appendChild(week); pop.appendChild(grid); pop.appendChild(foot);
    document.body.appendChild(pop);

    var r = anchor.getBoundingClientRect();
    var ph = pop.offsetHeight, pw = pop.offsetWidth;
    var top = r.bottom + 6;
    if (top + ph > window.innerHeight) top = Math.max(6, r.top - ph - 6);
    var left = r.left;
    if (left + pw > window.innerWidth) left = Math.max(6, window.innerWidth - pw - 6);
    pop.style.top = top + 'px';
    pop.style.left = left + 'px';
    paint();

    datePopover = pop;
    pop._close = function (e) { if (pop && !pop.contains(e.target)) closeDatePopover(); };
    setTimeout(function () { document.addEventListener('mousedown', pop._close, true); }, 0);
  }

  function createDateTrigger(getVal, setVal, opts) {
    opts = opts || {};
    var btn = el('button', { type: 'button', class: 'date-trigger' });
    if (opts.ariaLabel) btn.setAttribute('aria-label', opts.ariaLabel);
    function paint() {
      var v = getVal();
      btn.textContent = v ? v : (opts.placeholder || '设日期');
      btn.classList.toggle('empty', !v);
      btn.classList.toggle('overdue', !!(opts.overdue && v));
    }
    paint();
    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      openDatePopover(btn, getVal(), function (iso) { setVal(iso); paint(); });
    });
    btn._paint = paint;
    return btn;
  }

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
  }

  function renderWidgetCalendar() {
    var expanded = !!state.settings.widget.expanded;
    var grid = D['w-cal-grid'];
    if (!grid) return;
    if (D['w-calTitle']) {
      if (expanded) {
        D['w-calTitle'].textContent = state.calYear + ' 年 ' + state.calMonth + ' 月';
      } else {
        var wk = weekDates(state.weekAnchor);
        D['w-calTitle'].textContent = mmdd(wk[0]) + ' – ' + mmdd(wk[6]);
      }
    }
    clear(grid);

    var countsCache = {};
    function countsFor(dateStr) {
      var p = dateStr.split('-');
      var key = p[0] + '-' + p[1];
      if (!countsCache[key]) countsCache[key] = TM.countsByDate(state.tasks, Number(p[0]), Number(p[1]));
      return countsCache[key];
    }

    function buildCell(dateStr, opts) {
      var p = dateStr.split('-');
      var count = countsFor(dateStr)[dateStr] || 0;
      var cell = el('button', {
        type: 'button',
        class: 'w-cell' + (opts.muted ? ' muted' : '') + (opts.today ? ' today' : '') + (opts.sel ? ' sel' : '')
      });
      cell.textContent = opts.day;
      cell.title = '单击查看这一天 · 双击新建任务';
      cell.setAttribute('aria-label',
        Number(p[1]) + '月' + Number(p[2]) + '日' + (count ? '，' + count + ' 项待办' : '') + '，双击新建任务');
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
        var p = dateStr.split('-');
        grid.appendChild(buildCell(dateStr, {
          muted: false, today: dateStr === state.today, sel: dateStr === state.viewDay, day: Number(p[2])
        }));
      });
    }
  }

  function onWidgetDayClick(dateStr) {
    var p = dateStr.split('-');
    state.calYear = Number(p[0]);
    state.calMonth = Number(p[1]);
    setViewDay(dateStr);
    // 展开态点日历格时回到任务 Tab，让该日筛选结果可见
    if (state.settings.widget.expanded && state.tab !== 'task') switchTab('task');
  }

  function renderWidgetToday() {
    var box = D['w-tlist'];
    if (!box) return;
    clear(box);
    var day = state.viewDay || state.today;
    var list = TM.sortTasks(state.tasks.filter(function (t) {
      return !t.done && !t.deletedAt && t.dueDate === day;
    }));
    if (D['w-todayLabel']) {
      D['w-todayLabel'].textContent = (day === state.today) ? '今日任务' : (mmdd(day) + ' ' + weekdayOf(day) + ' 任务');
    }
    D['w-todayCount'].textContent = list.length ? '(' + list.length + ')' : '';
    var MONTHS = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二'];
    var dayDate = new Date(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)));
    if (D['w-dateBig']) D['w-dateBig'].textContent = String(dayDate.getDate()).padStart(2, '0');
    if (D['w-dateMeta']) D['w-dateMeta'].textContent = MONTHS[dayDate.getMonth()] + '月 · ' + weekdayOf(day);
    if (D['w-dateCount']) D['w-dateCount'].textContent = String(list.length).padStart(2, '0') + ' 件';
    if (!list.length) {
      box.appendChild(el('p', { class: 'empty', text: (day === state.today) ? '今天还没有任务，在上方随手记一笔' : (mmdd(day) + ' 没有到期任务') }));
      return;
    }
    list.forEach(function (task) {
      var row = el('div', { class: 'w-task' });
      row.appendChild(el('span', { class: 'dot ' + task.priority }));
      row.appendChild(el('span', { class: 'wt', text: task.title }));
      if (task.category) row.appendChild(el('span', { class: 'w-meta', text: task.category }));
      if (task.details && task.details.trim()) row.appendChild(el('span', { class: 'w-note', text: '📝' }));
      var edit = el('button', { type: 'button', class: 'w-edit', text: '✎' });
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
    var w = state.settings.widget;
    var root = document.documentElement;
    root.style.setProperty('--w-opacity', String(w.opacity));
    root.style.setProperty('--w-blur', w.blur + 'px');
    root.style.setProperty('--w-scale', String(w.scale || 1));
    document.body.classList.toggle('expanded', !!w.expanded);
    if (D['w-expand']) D['w-expand'].setAttribute('aria-pressed', String(!!w.expanded));
  }

  async function toggleExpand() {
    var next = !state.settings.widget.expanded;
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
    if (typeof bridge.setWidgetExpanded === 'function') {
      try { await bridge.setWidgetExpanded(next); } catch (e) { /* 忽略 */ }
    }
    await apiCall('saveSettings', null, state.settings);
  }

  var teDateTrigger = null;
  var qaDateTrigger = null;

  // 2.5.1：按内容高度自适应窗口（临时放开 body 高度量出真实内容高度）
  function fitWidgetHeight() {
    if (typeof bridge.setHeight !== 'function' || !document.body) return;
    var body = document.body;
    var prev = body.style.height;
    body.style.height = 'auto';
    var h = body.scrollHeight;
    body.style.height = prev;
    if (h > 0) bridge.setHeight(h);
  }

  // 以某天为截止日新建任务（草稿态，取消且未填写则丢弃）
  function openNewTask(dueDate) {
    var t = {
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

  /* ============ 渲染 · 日报（逻辑在 src/daily.mjs） ============ */

  function setSaveHint(node, text, saved) {
    node.textContent = text;
    node.classList.toggle('saved', !!saved);
  }

  var daily = createDaily({
    getState: () => state, getD: () => D, RP: RP, el: el, clear: clear,
    dateLongCN: dateLongCN, writeApi: writeApi, copyText: copyText,
    showToast: showToast, document: document,
    markUsage: markUsage, onSaved: onDailySaved
  });
  function renderDailySummary() { return daily.renderDailySummary(); }
  function renderDaily() { return daily.renderDaily(); }
  function scheduleDailySave() { return daily.scheduleDailySave(); }
  function flushDailySave() { return daily.flushDailySave(); }
  function goDaily(dateStr) { return daily.goDaily(dateStr); }
  function copyDaily() { return daily.copyDaily(); }

  /* ============ 收起态日终条（一句话日报） ============ */

  var lastNudgeVisible = false;
  function renderDailyNudge() {
    var node = D['w-daily-nudge'];
    if (!node) return;
    var entry = state.logs[state.today] || {};
    var last = state.settings.lastReminded || {};
    var show = shouldShowDailyPrompt({
      now: new Date(), today: state.today, progress: entry.progress || '',
      dismissedDate: last.inlineDismissedDate || '', expanded: !!state.settings.widget.expanded
    });
    var changed = show !== lastNudgeVisible;
    lastNudgeVisible = show;
    node.hidden = !show;
    // 供样式收窄今日块高度；展开态或隐藏时一律移除
    document.body.classList.toggle('has-daily-nudge', show);
    if (!show) {
      // 时刻切换（如 tickClock）也需要按新高度重排窗口，否则日历会被裁掉
      if (changed) fitWidgetHeight();
      return;
    }
    var count = state.tasks.filter(function (task) {
      return !task.deletedAt && task.completedOn === state.today;
    }).length;
    D['w-daily-nudge-text'].textContent = count
      ? '今天完成 ' + count + ' 件，写一句进展'
      : '写一句今日进展';
    if (changed) fitWidgetHeight();
  }

  async function saveInlineDaily() {
    var input = D['w-daily-progress'];
    if (!input) return;
    // 空输入不触发保存，也就不会顺带把日报面板里的未落盘内容冲掉
    if (!String(input.value || '').trim()) return;
    var ok = await daily.saveInlineProgress(input.value);
    if (ok) {
      input.value = '';
      renderDailyNudge();
    }
  }

  // 日报保存回调：一句话写入的永远是今天；日报视图正停在今天且可见时同步刷新
  function onDailySaved() {
    renderDailyNudge();
    if (state.tab === 'daily' && state.dailyDate === state.today) renderDaily();
  }

  function dismissDailyNudge() {
    var date = state.today;
    // 只改本地这一个去重字段用于立即隐藏；落盘走独立 IPC，避免拿旧 settings 覆盖主进程状态
    state.settings.lastReminded = Object.assign({}, state.settings.lastReminded, {
      inlineDismissedDate: date
    });
    renderDailyNudge();
    if (typeof bridge.dismissInlineNudge === 'function') {
      try {
        var result = bridge.dismissInlineNudge(date);
        if (result && typeof result.catch === 'function') result.catch(function () {});
      } catch (e) { /* 忽略 */ }
    }
  }

  /* ============ 渲染 · 周报（逻辑在 src/weekly.mjs） ============ */

  var weekly = createWeekly({
    getState: () => state, getD: () => D, RP: RP, TM: TM,
    el: el, clear: clear, mmdd: mmdd, persistSettings: persistSettings,
    copyText: copyText, showToast: showToast, setSaveHint: setSaveHint,
    document: document
  });
  function renderWeekly() { return weekly.renderWeekly(); }
  function scheduleWeeklyPlanSave() { return weekly.scheduleWeeklyPlanSave(); }
  function flushWeeklyPlan() { return weekly.flushWeeklyPlan(); }
  function goWeek(delta) { return weekly.goWeek(delta); }
  function copyWeekly() { return weekly.copyWeekly(); }

  /* ============ 设置弹窗 ============ */

  function renderVersion() {
    if (!D['app-version']) return;
    D['app-version'].textContent = 'v' + (state.appVersion || '…');
    if (!state.appVersionFetched) {
      state.appVersionFetched = true;
      apiCall('getVersion', null).then(function (v) {
        if (!v) { if (D['app-version']) D['app-version'].textContent = 'v—'; return; }
        state.appVersion = v;
        if (D['app-version']) D['app-version'].textContent = 'v' + v;
      });
    }
  }

  function checkForUpdate() {
    apiCall('checkUpdate', { available: false, message: '检查更新失败，请稍后重试' }).then(function (res) {
      var msg = (res && res.message) ? res.message : '已是最新版本';
      showToast(msg, res && res.available ? 'ok' : 'info');
    });
  }

  async function renderBackupArea() {
    if (!D['backup-list']) return;
    var enabled = state.settings.backup ? state.settings.backup.enabled !== false : true;
    D['backup-enabled'].checked = enabled;
    try {
      var res = await apiCall('listBackups', { ok: false, items: [], usage: 0 });
      if (!res || res.ok === false) throw new Error((res && res.error) || '读取失败');
      var list = D['backup-list'];
      clear(list);
      D['backup-status'].textContent = backupStatusText(enabled, res.usage);
      if (!res.items.length) {
        list.appendChild(el('p', { class: 'empty', text: '还没有恢复点，先点「立即备份」' }));
        return;
      }
      res.items.forEach(function (item) {
        var restore = el('button', { class: 'btn-mini', type: 'button', text: '恢复' });
        var exportBtn = el('button', { class: 'btn-mini ghost', type: 'button', text: '导出' });
        restore.addEventListener('click', function () { restoreBackup(item.id, item); });
        exportBtn.addEventListener('click', function () { exportBackup(item.id); });
        list.appendChild(el('div', { class: 'backup-row' }, [
          el('div', { class: 'backup-meta' }, [
            el('strong', { text: fmtBackupTime(item.createdAt) }),
            el('span', { text: backupItemMeta(item) })
          ]),
          el('div', { class: 'backup-actions' }, [restore, exportBtn])
        ]));
      });
    } catch (e) {
      D['backup-status'].textContent = '备份列表读取失败：' + (e && e.message || e);
    }
  }

  async function restoreBackup(id, item) {
    var info = item
      ? '任务 ' + item.taskCount + ' 项、日志 ' + item.logDays + ' 天' +
        (item.hasSyncCode ? '、含同步码' : '、不含同步码')
      : '任务、日报与设置';
    if (!window.confirm('将恢复 ' + info + '；同步会暂停。继续？')) return;
    var res = await apiCall('restoreBackup', { ok: false }, id);
    if (!res || !res.ok) { showToast((res && res.error) || '恢复失败', 'error'); return; }
    state.settings.syncPaused = true;
    showToast('已恢复；同步已暂停，请在设置中确认后恢复同步', 'ok');
    await reloadAllData();
  }

  async function exportBackup(id) {
    var include = window.confirm('导出是否包含同步码？选择“取消”将脱敏导出。');
    var res = await apiCall('exportBackup', { ok: false }, id, include);
    if (!res || !res.ok) { showToast((res && res.error) || '导出失败', 'error'); return; }
    showToast('备份已导出', 'ok');
  }

  async function importBackupFile(file) {
    var text = await file.text();
    var preview = await apiCall('previewImport', { ok: false }, text);
    if (!preview || !preview.ok) { showToast((preview && preview.error) || '导入文件校验失败', 'error'); return; }
    var s = preview.summary || {};
    var msg = '将覆盖任务（' + (s.taskCount || 0) + ' 项）与日报（' + (s.logDays || 0) + ' 天），同步会暂停。';
    if (!s.hasSyncCode) msg += ' 该备份未包含同步码，导入后会清空当前同步码。';
    if (!window.confirm(msg + ' 继续？')) return;
    var res = await apiCall('importBackup', { ok: false }, text);
    if (!res || !res.ok) { showToast((res && res.error) || '导入失败', 'error'); return; }
    state.settings.syncPaused = true;
    showToast('导入完成；同步已暂停', 'ok');
    await reloadAllData();
  }

  async function reloadAllData() {
    state.settings = mergeSettings(await apiCall('loadSettings', state.settings));
    state.tasks = normalizeTasks(await apiCall('loadTasks', state.tasks));
    state.logs = (await apiCall('loadLogs', state.logs)) || {};
    renderHeader();
    renderTasks();
    renderWidget();
    renderDaily();
    renderWeekly();
    renderSettings();
    applyWidgetStyle();
    renderSyncArea();
  }

  function applyDataStatus(status) {
    if (!D['data-error']) return;
    var corrupt = corruptKeys(status);
    D['data-error'].hidden = corrupt.length === 0;
    if (corrupt.length) {
      D['data-error-text'].textContent = corruptText(corrupt);
    }
  }

  function refreshUsageSummaryIfOpen() {
    if (D['settings-modal'] && !D['settings-modal'].hidden) renderUsageSummary();
  }

  async function renderUsageSummary() {
    var node = D['usage-summary'];
    if (!node) return;
    try {
      var s = await bridge.getUsageSummary();
      if (!s) throw new Error('no summary');
      node.textContent = '近 7 天使用 ' + s.last7.activeDays + ' 天 · 捕获 ' +
        s.last7.captures + ' 条 · 日终收口 ' + s.last7.dailyCloses +
        ' 天；近 28 天使用 ' + s.last28.activeDays + ' 天';
    } catch (err) {
      node.textContent = '暂无使用记录';
    }
  }

  function renderSettings() {
    var settings = state.settings;

    var chips = D['cat-chips'];
    clear(chips);
    settings.categories.forEach(function (name) {
      var chip = el('span', { class: 'cat-chip' }, [name]);
      var btn = el('button', { type: 'button', text: '✕' });
      btn.setAttribute('aria-label', '删除分类 ' + name);
      btn.addEventListener('click', function () { removeCategory(name); });
      chip.appendChild(btn);
      chips.appendChild(chip);
    });

    D['set-launch'].checked = !!settings.launchAtLogin;
    D['set-tray'].checked = !!settings.closeToTray;
    if (D['set-morning-reminder']) {
      D['set-morning-reminder'].checked = settings.morningReminder !== false;
    }
    D['set-hotkey'].value = settings.hotkey || 'Ctrl+Shift+Space';
    if (D['set-capture-clipboard']) {
      D['set-capture-clipboard'].checked = !!(settings.capture && settings.capture.clipboardPrefill);
    }
    if (D['set-opacity']) {
      D['set-opacity'].value = settings.widget.opacity;
      if (D['set-opacity-val']) D['set-opacity-val'].textContent = Math.round(settings.widget.opacity * 100) + '%';
      D['set-opacity'].style.setProperty('--fill', (settings.widget.opacity * 100) + '%');
    }
    if (D['set-scale']) {
      var s = settings.widget.scale || 1;
      D['set-scale'].value = s;
      if (D['set-scale-val']) D['set-scale-val'].textContent = Math.round(s * 100) + '%';
      D['set-scale'].style.setProperty('--fill', ((s - 0.85) / (1.4 - 0.85) * 100) + '%');
    }
    renderVersion();
    renderSyncArea();
    renderBackupArea();
    renderUsageSummary();
  }

  // ---------- 多设备同步（同步码） ----------
  function fmtTime(ts) {
    if (!ts) return '';
    try {
      return new Date(ts).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
    } catch (e) {
      return String(ts);
    }
  }

  function syncStatusText() {
    if (!state.settings.syncCode || !state.settings.serverUrl) return '未配置同步';
    if (state.settings.syncPaused) return '同步已暂停（恢复备份后）';
    var pendingTxt = state.syncPending > 0 ? ('（待推送 ' + state.syncPending + ' 条）') : '';
    if (state.syncState === 'syncing') return '同步中…' + pendingTxt;
    if (state.syncState === 'offline') return '离线' + pendingTxt;
    if (state.syncState === 'error') return '同步失败：' + state.syncError;
    if (state.lastSyncAt) return '已同步 · ' + fmtTime(state.lastSyncAt) + pendingTxt;
    return '已启用，等待首次同步';
  }

  function renderSyncArea() {
    if (!D['sync-code']) return;
    D['sync-server'].value = state.settings.serverUrl || '';
    D['sync-code'].value = state.settings.syncCode
      ? SC.displaySyncCode(state.settings.syncCode) : '';
    D['sync-status'].textContent = syncStatusText();
    var cls = 'set-tip';
    if (state.settings.syncPaused) cls += ' sync-paused';
    else if (state.syncState === 'error') cls += ' sync-err';
    else if (state.syncState === 'syncing') cls += ' sync-busy';
    else if (state.syncState === 'offline') cls += ' sync-offline';
    else if (state.lastSyncAt) cls += ' sync-ok';
    D['sync-status'].className = cls;
    D['sync-clear'].hidden = !state.settings.syncCode;
    if (D['sync-resume']) {
      D['sync-resume'].hidden = !state.settings.syncPaused || !state.settings.syncCode;
    }
    if (D['sync-now']) D['sync-now'].disabled = (state.syncState === 'syncing');
    if (D['sync-health-state']) {
      var healthState = (!state.settings.syncCode || !state.settings.serverUrl) ? '未配置'
        : state.settings.syncPaused ? '已暂停'
          : state.syncState === 'syncing' ? '同步中'
            : state.syncState === 'offline' ? '离线'
              : state.syncState === 'error' ? '失败'
                : state.lastSyncAt ? '已同步' : '已启用';
      D['sync-health-state'].textContent = healthState;
      D['sync-health-last'].textContent = state.lastSyncAt ? fmtTime(state.lastSyncAt) : '—';
      D['sync-health-pending'].textContent = (state.syncPending || 0) + ' 条';
      D['sync-health-error'].textContent = state.syncError || '—';
      D['sync-health-error'].className = 'v' + (state.syncError ? ' sync-err' : '');
    }
  }

  async function onManualSync() {
    if (state.syncState === 'syncing') return;
    showToast('正在同步…');
    await apiCall('syncNow', null);
  }

  async function applySyncCode() {
    var serverUrl = (D['sync-server'].value || '').trim().replace(/\/$/, '');
    var raw = (D['sync-code'].value || '').trim();
    if (!serverUrl) { showToast('请填写服务器地址', 'error'); return; }
    if (!SC.isValidSyncCode(raw)) { showToast('同步码格式不正确（16 位）', 'error'); return; }
    var code = SC.normalizeSyncCode(raw);
    state.settings.serverUrl = serverUrl;
    state.settings.syncCode = code;
    state.syncError = '';
    await persistSettings();
    var result = await apiCall('syncApply', { ok: false }, { code: code, serverUrl: serverUrl });
    if (!result || !result.ok) {
      state.syncError = (result && result.error) || '同步启用失败';
      showToast(state.syncError, 'error');
    } else {
      showToast('同步已启用', 'ok');
    }
    renderSyncArea();
  }

  function generateSyncCode() {
    D['sync-code'].value = SC.displaySyncCode(SC.generateSyncCode());
    D['sync-code'].focus();
  }

  async function copySyncCode() {
    var code = SC.normalizeSyncCode(D['sync-code'].value);
    if (!code) { showToast('请先生成或填写同步码', 'error'); return; }
    await copyText(SC.displaySyncCode(code), '同步码已复制，请妥善保存');
  }

  async function clearSyncCode() {
    state.settings.syncCode = '';
    state.syncError = '';
    await persistSettings();
    await apiCall('syncClear', { ok: false });
    renderSyncArea();
    showToast('已退出同步（云端数据保留）');
  }

  // ---------- 冲突中心 ----------
  function conflictTime(ts) {
    if (!ts) return '';
    try {
      return new Date(ts).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
    } catch (e) {
      return String(ts);
    }
  }

  function renderConflictArea() {
    if (!D['conflict-list'] || !D['conflict-status']) return;
    var items = state.conflicts || [];
    D['conflict-status'].textContent = items.length
      ? ('共 ' + items.length + ' 条待处理冲突')
      : '暂无冲突';
    D['conflict-list'].textContent = '';
    items.forEach(function (item) {
      var row = document.createElement('div');
      row.className = 'conflict-item';

      var head = document.createElement('div');
      head.className = 'conflict-head';
      head.textContent = conflictTypeLabel(item.type) + ' · ' + (item.title || item.key) + ' · ' + conflictTime(item.at);

      var diff = document.createElement('div');
      diff.className = 'conflict-diff';
      diff.textContent = '本地：' + rowSummary(item.type, item.local) +
        ' ／ 远端：' + rowSummary(item.type, item.remote);

      var actions = document.createElement('div');
      actions.className = 'conflict-actions';
      var restoreBtn = document.createElement('button');
      restoreBtn.type = 'button';
      restoreBtn.className = 'btn-mini primary';
      restoreBtn.textContent = '恢复本地版本';
      restoreBtn.addEventListener('click', function () { restoreConflict(item.id); });
      var ignoreBtn = document.createElement('button');
      ignoreBtn.type = 'button';
      ignoreBtn.className = 'btn-mini';
      ignoreBtn.textContent = '忽略';
      ignoreBtn.addEventListener('click', function () { ignoreConflict(item.id); });
      actions.appendChild(restoreBtn);
      actions.appendChild(ignoreBtn);

      row.appendChild(head);
      row.appendChild(diff);
      row.appendChild(actions);
      D['conflict-list'].appendChild(row);
    });
    if (D['conflict-clear']) D['conflict-clear'].disabled = !items.length;
  }

  async function loadConflicts() {
    if (typeof bridge.listConflicts !== 'function') return;
    try {
      var items = await bridge.listConflicts();
      state.conflicts = Array.isArray(items) ? items : [];
    } catch (e) {
      state.conflicts = [];
    }
    renderConflictArea();
  }

  async function restoreConflict(id) {
    var item = (state.conflicts || []).find(function (x) { return x.id === id; });
    var msg = '恢复本地版本会用旧快照覆盖当前数据，确定继续？';
    if (item) {
      msg += '\n\n' + conflictTypeLabel(item.type) + ' · ' + (item.title || item.key) +
        '\n本地：' + rowSummary(item.type, item.local) +
        '\n远端：' + rowSummary(item.type, item.remote);
    }
    if (!window.confirm(msg)) return;
    var res = await apiCall('restoreConflict', { ok: false }, id);
    if (!res || !res.ok) {
      showToast((res && res.error) || '恢复失败', 'error');
      return;
    }
    if (res.warning) showToast(res.warning, 'warn');
    else showToast('已恢复本地版本，正在同步', 'ok');
    await loadConflicts();
  }

  async function ignoreConflict(id) {
    await apiCall('removeConflict', { ok: false }, id);
    await loadConflicts();
  }

  async function clearConflicts() {
    await apiCall('clearConflicts', { ok: false });
    await loadConflicts();
  }

  // ---------- 命令面板（Ctrl+K） ----------
  function paletteCommands() {
    return buildCommands({ tasks: state.tasks });
  }

  function renderPalette() {
    if (!D['palette-list'] || !D['palette-input']) return;
    var items = rankCommands(D['palette-input'].value, paletteCommands(), 10);
    state.paletteItems = items;
    if (state.paletteIndex >= items.length) state.paletteIndex = Math.max(0, items.length - 1);
    D['palette-list'].textContent = '';
    items.forEach(function (cmd, i) {
      var row = document.createElement('button');
      row.type = 'button';
      row.className = 'palette-item' + (i === state.paletteIndex ? ' active' : '');
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', String(i === state.paletteIndex));
      var label = document.createElement('span');
      label.className = 'palette-label';
      label.textContent = cmd.label;
      var hint = document.createElement('span');
      hint.className = 'palette-hint-text';
      hint.textContent = cmd.hint || '';
      row.appendChild(label);
      row.appendChild(hint);
      row.addEventListener('click', function () { runPalette(cmd); });
      D['palette-list'].appendChild(row);
    });
    if (!items.length) {
      var empty = document.createElement('p');
      empty.className = 'set-tip';
      empty.textContent = '没有匹配的命令';
      D['palette-list'].appendChild(empty);
    }
  }

  function openPalette() {
    if (!D['palette']) return;
    state.paletteReturn = document.activeElement;
    D['palette'].hidden = false;
    D['palette-input'].value = '';
    state.paletteIndex = 0;
    renderPalette();
    D['palette-input'].focus();
  }

  function closePalette() {
    if (!D['palette']) return;
    D['palette'].hidden = true;
    var back = state.paletteReturn;
    state.paletteReturn = null;
    if (back && typeof back.focus === 'function') back.focus();
  }

  function runPalette(cmd) {
    if (!cmd) return;
    closePalette();
    var action = cmd.action || {};
    if (action.type === 'tab') switchTab(action.tab);
    else if (action.type === 'today') { setViewDay(state.today); switchTab('task'); }
    else if (action.type === 'settings') openSettings();
    else if (action.type === 'expand') toggleExpand();
    else if (action.type === 'task') openEditor(action.id);
  }

  function openSettings() {
    renderSettings();
    D['settings-modal'].hidden = false;
    D['cat-input'].value = '';
    D['settings-close'].focus();
    loadConflicts();
  }

  function closeSettings() {
    D['settings-modal'].hidden = true;
    if (D['w-settings']) D['w-settings'].focus();
  }

  async function addCategory() {
    var input = D['cat-input'];
    var name = input.value.trim();
    if (!name) {
      input.focus();
      return;
    }
    if (state.settings.categories.indexOf(name) >= 0) {
      showToast('这个分类已经存在');
      input.select();
      return;
    }
    state.settings.categories.push(name);
    input.value = '';
    await persistSettings();
    renderSettings();
    renderCategorySelect();
    showToast('已添加分类「' + name + '」');
    input.focus();
  }

  async function removeCategory(name) {
    if (state.settings.categories.length <= 1) {
      showToast('至少保留一个分类');
      return;
    }
    state.settings.categories = state.settings.categories.filter(function (c) { return c !== name; });
    if (state.settings.lastCategory === name) {
      state.settings.lastCategory = state.settings.categories[0];
    }
    await persistSettings();
    renderSettings();
    renderCategorySelect();
    showToast('已删除分类「' + name + '」');
  }

  // 修改全局快捷键：主进程注册失败会回退默认键，这里按实际生效值回写输入框
  async function applyHotkey(rawValue) {
    var value = String(rawValue || '').trim();
    var current = state.settings.hotkey || DEFAULT_SETTINGS.hotkey;
    if (!value || value === current) {
      D['set-hotkey'].value = current;
      return;
    }
    var result = await apiCall('setHotkey', { key: current, ok: false }, value);
    var applied = result && typeof result.key === 'string' ? result.key : current;
    state.settings.hotkey = applied;
    D['set-hotkey'].value = applied;
    if (result && result.ok) showToast('快捷键已更新：' + applied, 'ok');
    else showToast('该组合键无效或被占用，已退回 ' + applied, 'error');
  }

  /* ============ 事件绑定 ============ */

  function bindEvents() {
    // 速记
    D['quickadd'].addEventListener('submit', handleAdd);
    D['qa-priority'].addEventListener('click', onPriorityClick);
    D['qa-category'].addEventListener('change', function () {
      state.settings.lastCategory = D['qa-category'].value;
      persistSettings();
    });

    // Tab
    tabs.forEach(function (btn) {
      btn.addEventListener('click', function () { switchTab(btn.getAttribute('data-tab')); });
    });
    D.tabs.addEventListener('keydown', function (event) {
      if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
      event.preventDefault();
      var order = tabs.map(function (b) { return b.getAttribute('data-tab'); });
      var current = order.indexOf(state.tab);
      var next = (current + (event.key === 'ArrowRight' ? 1 : -1) + order.length) % order.length;
      switchTab(order[next]);
      tabs[next].focus();
    });

    // 顶栏（已并入手柄：置顶按钮随 app-head 移除，挂件默认常驻最前）

    // 任务详情编辑弹窗
    D['te-save'].addEventListener('click', saveEditor);
    D['te-cancel'].addEventListener('click', closeEditor);
    D['te-close'].addEventListener('click', closeEditor);
    D['te-backdrop'].addEventListener('click', closeEditor);
    D['te-delete'].addEventListener('click', deleteFromEditor);
    D['te-details'].addEventListener('keydown', onDetailsKeydown);
    D['te-title'].addEventListener('keydown', function (event) {
      if (event.key === 'Enter') {
        event.preventDefault();
        saveEditor();
      }
    });

    // 桌面挂件：手柄控件
    D['w-expand'].addEventListener('click', toggleExpand);
    if (D['w-more'] && D['w-menu']) {
      D['w-more'].addEventListener('click', function (event) {
        event.stopPropagation();
        D['w-menu'].hidden = !D['w-menu'].hidden;
        D['w-more'].setAttribute('aria-expanded', String(!D['w-menu'].hidden));
        if (!D['w-menu'].hidden) {
          var first = D['w-menu'].querySelector('button');
          if (first) first.focus();
        }
      });
      D['w-menu'].addEventListener('click', function () {
        D['w-menu'].hidden = true;
        D['w-more'].setAttribute('aria-expanded', 'false');
      });
      // 菜单键盘语义：上下/Home/End 在菜单项间移动，Tab 离开即关闭
      D['w-menu'].addEventListener('keydown', function (event) {
        var items = Array.prototype.slice.call(D['w-menu'].querySelectorAll('[role="menuitem"], button'));
        if (!items.length) return;
        var idx = items.indexOf(document.activeElement);
        if (event.key === 'ArrowDown') {
          event.preventDefault();
          items[(idx + 1) % items.length].focus();
        } else if (event.key === 'ArrowUp') {
          event.preventDefault();
          items[(idx - 1 + items.length) % items.length].focus();
        } else if (event.key === 'Home') {
          event.preventDefault();
          items[0].focus();
        } else if (event.key === 'End') {
          event.preventDefault();
          items[items.length - 1].focus();
        } else if (event.key === 'Tab') {
          D['w-menu'].hidden = true;
          D['w-more'].setAttribute('aria-expanded', 'false');
        }
      });
      document.addEventListener('click', function (event) {
        if (D['w-menu'].hidden) return;
        if (event.target.closest('.w-more-wrap')) return;
        D['w-menu'].hidden = true;
        D['w-more'].setAttribute('aria-expanded', 'false');
      });
    }
    D['w-tray'].addEventListener('click', function () {
      if (typeof bridge.hideWindow === 'function') { try { bridge.hideWindow(); } catch (e) { /* 忽略 */ } }
      // P2-#12：明确告知「还在跑，只是收进托盘」
      showToast('已隐藏到托盘，点托盘图标可唤回');
    });
    D['w-quit'].addEventListener('click', function () {
      if (!window.confirm('确定退出 光影工作志？')) return;
      if (typeof bridge.quit === 'function') { try { bridge.quit(); } catch (e) { /* 忽略 */ } }
    });
    D['w-settings'].addEventListener('click', openSettings);
    if (D['w-daily-nudge']) {
      D['w-daily-save'].addEventListener('click', saveInlineDaily);
      D['w-daily-progress'].addEventListener('keydown', function (event) {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        saveInlineDaily();
      });
      D['w-daily-detail'].addEventListener('click', function () { openView('daily'); });
      D['w-daily-dismiss'].addEventListener('click', dismissDailyNudge);
    }
    D['sync-apply'].addEventListener('click', applySyncCode);
    D['sync-generate'].addEventListener('click', generateSyncCode);
    D['sync-copy'].addEventListener('click', copySyncCode);
    D['sync-clear'].addEventListener('click', clearSyncCode);
    if (D['sync-now']) D['sync-now'].addEventListener('click', onManualSync);
    if (D['sync-resume']) {
      D['sync-resume'].addEventListener('click', async function () {
        var res = await apiCall('resumeSync', { ok: false });
        if (!res || !res.ok) { showToast('恢复同步失败', 'error'); return; }
        state.settings.syncPaused = false;
        renderSyncArea();
        showToast('同步已恢复', 'ok');
      });
    }
    if (D['conflict-clear']) D['conflict-clear'].addEventListener('click', clearConflicts);

    if (D['palette-input']) {
      D['palette-input'].addEventListener('input', function () {
        state.paletteIndex = 0;
        renderPalette();
      });
      D['palette-input'].addEventListener('keydown', function (event) {
        if (event.key === 'ArrowDown') {
          event.preventDefault();
          state.paletteIndex = Math.min(state.paletteIndex + 1, Math.max(0, state.paletteItems.length - 1));
          renderPalette();
        } else if (event.key === 'ArrowUp') {
          event.preventDefault();
          state.paletteIndex = Math.max(state.paletteIndex - 1, 0);
          renderPalette();
        } else if (event.key === 'Enter') {
          event.preventDefault();
          runPalette(state.paletteItems[state.paletteIndex]);
        }
      });
    }
    if (D['palette-backdrop']) D['palette-backdrop'].addEventListener('click', closePalette);
    document.addEventListener('keydown', function (event) {
      if ((event.ctrlKey || event.metaKey) && String(event.key).toLowerCase() === 'k') {
        event.preventDefault();
        if (D['palette'] && D['palette'].hidden) openPalette();
        else closePalette();
      }
    });

    if (D['qa-title']) D['qa-title'].addEventListener('input', renderQuickParse);
    if (D['quickadd']) {
      // 只拦截文件拖入：普通文本拖放保留原生行为
      var hasFiles = function (event) {
        var dt = event.dataTransfer;
        return !!(dt && Array.prototype.indexOf.call(dt.types || [], 'Files') >= 0);
      };
      document.addEventListener('dragover', function (event) { if (hasFiles(event)) event.preventDefault(); });
      document.addEventListener('drop', function (event) { if (hasFiles(event)) event.preventDefault(); });
      D['quickadd'].addEventListener('dragover', function (event) {
        if (hasFiles(event)) event.preventDefault();
      });
      D['quickadd'].addEventListener('drop', function (event) {
        if (!hasFiles(event)) return;
        event.preventDefault();
        var files = event.dataTransfer && event.dataTransfer.files
          ? Array.prototype.slice.call(event.dataTransfer.files) : [];
        var paths = files.map(function (file) {
          return typeof bridge.getPathForFile === 'function' ? bridge.getPathForFile(file) : '';
        }).filter(Boolean);
        if (!paths.length) return;
        var merged = (state.qaAttachments || []).slice();
        paths.forEach(function (p) { if (merged.indexOf(p) < 0) merged.push(p); });
        state.qaAttachments = merged;
        renderQuickParse();
      });
    }

    D['backup-enabled'].addEventListener('change', async function () {
      state.settings.backup = Object.assign({}, state.settings.backup, {
        enabled: D['backup-enabled'].checked
      });
      await apiCall('saveSettings', null, state.settings);
      renderBackupArea();
    });
    D['backup-create'].addEventListener('click', async function () {
      var res = await apiCall('createBackup', { ok: false });
      if (!res || !res.ok) { showToast((res && res.error) || '备份失败', 'error'); return; }
      showToast(res.created ? '已创建恢复点' : '内容未变化，跳过', 'ok');
      renderBackupArea();
    });
    D['backup-import'].addEventListener('click', function () { D['backup-file'].click(); });
    D['backup-file'].addEventListener('change', function () {
      if (D['backup-file'].files[0]) importBackupFile(D['backup-file'].files[0]);
      D['backup-file'].value = '';
    });
    D['backup-open'].addEventListener('click', function () { apiCall('openBackupDir', null); });
    D['data-error-restore'].addEventListener('click', async function () {
      var res = await apiCall('listBackups', { ok: false, items: [] });
      if (!res || !res.items.length) { showToast('没有可用备份', 'error'); return; }
      restoreBackup(res.items[0].id, res.items[0]);
    });
    D['data-error-export'].addEventListener('click', async function () {
      var res = await apiCall('exportCorrupt', { ok: false });
      if (!res || !res.ok) { showToast((res && res.error) || '导出失败', 'error'); return; }
      showToast('损坏文件已导出', 'ok');
    });

    D['w-prev'].addEventListener('click', function () {
      if (state.settings.widget.expanded) shiftMonth(-1); else shiftWeek(-1);
    });
    D['w-next'].addEventListener('click', function () {
      if (state.settings.widget.expanded) shiftMonth(1); else shiftWeek(1);
    });
    // P2-#13：回到今天（展开态回本月、收起态回本周，并选中今天）
    D['w-today'].addEventListener('click', function () {
      var today = TM.todayString();
      var parts = today.split('-');
      state.today = today;
      state.calYear = Number(parts[0]);
      state.calMonth = Number(parts[1]);
      state.weekAnchor = today;
      setViewDay(today);   // 单一状态：回到今天即清除筛选
    });

    // 筛选
    D['filter-clear'].addEventListener('click', function () { setViewDay(state.today); });

    // 月历（任务 Tab 内的旧月历已移除，单一月历即挂件主区月历）

    // 日报
    D['daily-prev'].addEventListener('click', function () { goDaily(RP.addDays(state.dailyDate, -1)); });
    D['daily-next'].addEventListener('click', function () { goDaily(RP.addDays(state.dailyDate, 1)); });
    D['daily-today'].addEventListener('click', function () { goDaily(TM.todayString()); });
    D['daily-copy'].addEventListener('click', copyDaily);
    [D['daily-progress'], D['daily-issues'], D['daily-plan']].forEach(function (box) {
      box.addEventListener('input', scheduleDailySave);
      box.addEventListener('blur', function () { flushDailySave(); });
    });

    // 周报
    D['weekly-prev'].addEventListener('click', function () { goWeek(-7); });
    D['weekly-next'].addEventListener('click', function () { goWeek(7); });
    D['weekly-this'].addEventListener('click', async function () {
      await flushWeeklyPlan();
      state.weekStart = RP.weekStartOf(TM.todayString());
      renderWeekly();
    });
    D['weekly-copy'].addEventListener('click', copyWeekly);
    D['weekly-plan'].addEventListener('input', scheduleWeeklyPlanSave);
    D['weekly-plan'].addEventListener('blur', function () { flushWeeklyPlan(); });

    // 设置
    D['settings-close'].addEventListener('click', closeSettings);
    D['settings-backdrop'].addEventListener('click', closeSettings);
    D['cat-add'].addEventListener('click', addCategory);
    D['cat-input'].addEventListener('keydown', function (event) {
      if (event.key === 'Enter') {
        event.preventDefault();
        addCategory();
      }
    });

    D['set-launch'].addEventListener('change', function () {
      var next = this.checked;
      state.settings.launchAtLogin = next;
      apiCall('setLaunchAtLogin', null, next);
      persistSettings();
    });
    D['set-tray'].addEventListener('change', function () {
      patchSettings({ closeToTray: this.checked });
    });
    if (D['set-morning-reminder']) {
      D['set-morning-reminder'].addEventListener('change', async function () {
        var box = this;
        var previous = state.settings.morningReminder !== false;
        state.settings.morningReminder = box.checked;
        var saved = await apiCall('saveSettings', null, state.settings);
        if (!saved) {
          box.checked = previous;
          state.settings.morningReminder = previous;
        }
      });
    }
    if (D['set-capture-clipboard']) {
      D['set-capture-clipboard'].addEventListener('change', async function () {
        var box = this;
        var previous = !!(state.settings.capture && state.settings.capture.clipboardPrefill);
        state.settings.capture = Object.assign({ clipboardPrefill: false }, state.settings.capture, {
          clipboardPrefill: box.checked
        });
        var saved = await apiCall('saveSettings', null, state.settings);
        if (!saved) {
          box.checked = previous;
          state.settings.capture.clipboardPrefill = previous;
          showToast('保存设置失败', 'error');
        }
      });
    }
    if (D['set-opacity']) {
      D['set-opacity'].addEventListener('input', function () {
        var v = parseFloat(this.value);
        if (!(v > 0)) v = 0.9;
        state.settings.widget.opacity = v;
        if (D['set-opacity-val']) D['set-opacity-val'].textContent = Math.round(v * 100) + '%';
        applyWidgetStyle();
      });
      D['set-opacity'].addEventListener('change', function () {
        apiCall('saveSettings', null, state.settings);
      });
    }
    if (D['set-scale']) {
      D['set-scale'].addEventListener('input', function () {
        var v = parseFloat(this.value);
        if (!(v > 0)) v = 1;
        state.settings.widget.scale = v;
        if (D['set-scale-val']) D['set-scale-val'].textContent = Math.round(v * 100) + '%';
        this.style.setProperty('--fill', ((v - 0.85) / (1.4 - 0.85) * 100) + '%');
        applyWidgetStyle();
      });
      D['set-scale'].addEventListener('change', function () {
        apiCall('saveSettings', null, state.settings);
      });
    }
    var hotkeyInput = D['set-hotkey'];
    hotkeyInput.addEventListener('keydown', function (event) {
      if (event.key === 'Enter') {
        event.preventDefault();
        applyHotkey(this.value);
      }
    });
    hotkeyInput.addEventListener('blur', function () { applyHotkey(this.value); });
    D['btn-quit'].addEventListener('click', function () {
      if (!window.confirm('确定退出 光影工作志？')) return;
      apiCall('quit', null);
    });
    D['set-reset-pos'].addEventListener('click', async function () {
      if (typeof bridge.resetWidgetPosition === 'function') {
        try { await bridge.resetWidgetPosition(); } catch (e) { /* 忽略 */ }
      }
      showToast('已复位挂件位置');
    });
    if (D['check-update']) {
      D['check-update'].addEventListener('click', function () { checkForUpdate(); });
    }

    // Esc 关弹窗 / 菜单 / 命令面板
    document.addEventListener('keydown', function (event) {
      if (event.key !== 'Escape') return;
      if (D['palette'] && !D['palette'].hidden) {
        closePalette();
      } else if (D['w-menu'] && !D['w-menu'].hidden) {
        D['w-menu'].hidden = true;
        D['w-more'].setAttribute('aria-expanded', 'false');
        D['w-more'].focus();
      } else if (!D['task-editor'].hidden) {
        closeEditor();
      } else if (!D['settings-modal'].hidden) {
        closeSettings();
      }
    });

    // 离开前尽量落盘
    window.addEventListener('blur', function () {
      flushDailySave();
      flushWeeklyPlan();
    });
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) {
        flushDailySave();
        flushWeeklyPlan();
      }
    });

    // v2.6 自动更新：接收主进程推送的更新状态并提示
    if (typeof bridge.onUpdate === 'function') {
      bridge.onUpdate(function (p) {
        if (p && p.message) showToast(p.message, p.type || 'info');
      });
    }
  }

  /* ============ 启动 ============ */

  function cacheDom() {
    [
      'view-task', 'view-daily', 'view-weekly', 'app-main',
      'quickadd', 'qa-title', 'qa-category', 'qa-date', 'qa-priority', 'qa-parse',
      'filter-bar', 'filter-text', 'filter-clear',
      'task-groups',
      'daily-prev', 'daily-next', 'daily-today', 'daily-label',
      'daily-total', 'daily-summary', 'daily-ai', 'daily-progress', 'daily-issues', 'daily-plan',
      'daily-copy', 'daily-hint',
      'weekly-prev', 'weekly-next', 'weekly-this', 'weekly-label', 'weekly-total',
      'weekly-completed', 'weekly-progress', 'weekly-issues', 'weekly-plan',
      'weekly-overview', 'weekly-ai', 'weekly-copy', 'weekly-hint',
      'settings-modal', 'settings-close', 'settings-backdrop', 'settings-title',
      'cat-chips', 'cat-input', 'cat-add',
      'task-editor', 'te-title', 'te-category', 'te-priority', 'te-date', 'te-details',
      'te-save', 'te-cancel', 'te-delete', 'te-close', 'te-backdrop',
      'w-handle', 'w-clock', 'w-expand', 'w-tray', 'w-more', 'w-menu', 'w-quit', 'w-settings',
      'w-body', 'w-cal', 'panel-cal-slot', 'w-calTitle', 'w-prev', 'w-next', 'w-today', 'w-cal-grid', 'w-todayLabel',
      'w-todayCount', 'w-tlist', 'w-panel', 'w-dateBig', 'w-dateMeta', 'w-dateCount',
      'w-daily-nudge', 'w-daily-nudge-text', 'w-daily-progress', 'w-daily-save', 'w-daily-detail', 'w-daily-dismiss',
      'usage-summary',
      'set-launch', 'set-tray', 'set-morning-reminder', 'set-hotkey', 'set-capture-clipboard', 'set-reset-pos', 'set-opacity', 'set-opacity-val', 'set-scale', 'set-scale-val', 'btn-quit', 'toast',
      'palette', 'palette-backdrop', 'palette-input', 'palette-list',
      'app-version', 'check-update',
      'sync-block', 'sync-server', 'sync-code', 'sync-status',      'sync-apply', 'sync-generate', 'sync-copy', 'sync-clear', 'sync-now', 'sync-resume',
      'sync-health-state', 'sync-health-last', 'sync-health-pending', 'sync-health-error',
      'conflict-block', 'conflict-status', 'conflict-list', 'conflict-clear',
      'backup-block', 'backup-enabled', 'backup-status', 'backup-create', 'backup-import',
      'backup-open', 'backup-list', 'backup-file',
      'data-error', 'data-error-text', 'data-error-restore', 'data-error-export'
    ].forEach(function (id) {
      D[id] = $(id);
    });

    tabs = Array.prototype.slice.call(document.querySelectorAll('.tab'));
    sections = {
      task: D['view-task'],
      daily: D['view-daily'],
      weekly: D['view-weekly']
    };
    D.tabs = document.querySelector('.tabs');
  }

  function initDates() {
    state.today = TM.todayString();
    var parts = state.today.split('-');
    state.calYear = Number(parts[0]);
    state.calMonth = Number(parts[1]);
    state.viewDay = state.today;
    state.weekAnchor = state.today;
    state.dailyDate = state.today;
    state.weekStart = RP.weekStartOf(state.today);
  }

  function normalizeTasks(raw) {
    if (!Array.isArray(raw)) return [];
    return raw.map(TM.normalizeTask).filter(Boolean);
  }

  async function loadAll() {
    var results = await Promise.all([
      apiCall('loadSettings', null),
      apiCall('loadTasks', null),
      apiCall('loadLogs', null)
    ]);

    state.settings = mergeSettings(results[0]);
    state.tasks = normalizeTasks(results[1]);
    state.logs = results[2] && typeof results[2] === 'object' && !Array.isArray(results[2])
      ? results[2]
      : {};

    // 分类兜底：lastCategory 必须落在枚举内
    if (state.settings.categories.indexOf(state.settings.lastCategory) < 0) {
      state.settings.lastCategory = state.settings.categories[0];
    }
  }

  function subscribeBridge() {
    if (typeof bridge.onSyncStatus === 'function') {
      bridge.onSyncStatus(function (s) {
        if (!s) return;
        if (s.state) {
          state.syncState = s.state;
          if (s.state === 'paused') {
            state.settings.syncPaused = true;
          } else if (s.state === 'idle') {
            state.settings.syncPaused = false;
          } else if (s.state === 'synced') {
            state.syncError = '';
            state.settings.syncPaused = false;
            if (s.lastSyncAt) state.lastSyncAt = s.lastSyncAt;
          } else if (s.state === 'error') {
            state.syncError = s.error || '同步失败';
          }
          state.syncPending = (typeof s.pending === 'number') ? s.pending : 0;
        } else if (typeof s.ok === 'boolean') {
          // 兼容旧格式（理论上已不再产生）
          if (s.ok) {
            state.syncState = 'synced';
            state.syncError = '';
            if (!state.lastSyncAt) state.lastSyncAt = Date.now();
          } else {
            state.syncState = 'error';
            state.syncError = s.error || '同步失败';
          }
        }
        renderSyncArea();
      });
    }

    // 冲突提示：纯客户端检测到的「未确认本地改动被另一台设备覆盖」
    if (typeof bridge.onDataStatus === 'function') {
      bridge.onDataStatus(applyDataStatus);
    }
    if (typeof bridge.getDataStatus === 'function') {
      bridge.getDataStatus().then(applyDataStatus).catch(function () {});
    }
    if (typeof bridge.onSyncConflict === 'function') {
      bridge.onSyncConflict(function (info) {
        if (!info) return;
        loadConflicts();
        var key = (info.type || '') + ':' + (info.key || '');
        // 同一冲突 60s 内只提示一次，避免 30s 轮询重复打扰
        if (!conflictThrottle.shouldNotify(key)) return;
        showToast('「' + (info.title || '条目') + '」已被另一台设备更新', 'warn');
      });
    }
    loadConflicts();
    if (typeof bridge.onRefresh === 'function') {
      bridge.onRefresh(async function () {
        try {
          // 数据可能被外部整份替换（备份恢复）或回写（冲突恢复）：三类都重载
          state.settings = mergeSettings(await apiCall('loadSettings', state.settings));
          state.tasks = normalizeTasks(await apiCall('loadTasks', state.tasks));
          state.logs = (await apiCall('loadLogs', state.logs)) || {};
          state.today = TM.todayString();
          renderHeader();
          renderTasks();
          renderWidget();
          renderDaily();
          renderWeekly();
          if (D['settings-modal'] && !D['settings-modal'].hidden) renderSettings();
          await loadConflicts();
        } catch (err) {
          console.error('[光影] 刷新失败', err);
        }
      });
    }
    if (typeof bridge.onOpenTab === 'function') bridge.onOpenTab(openView);
  }

  /* ============ v2.7 Markdown 渲染（预览切换） ============ */
  function setupMdField(textareaId) {
    var ta = D[textareaId];
    if (!ta) return;
    var preview = document.getElementById(textareaId + '-md');
    var btn = document.querySelector('.md-toggle[data-target="' + textareaId + '"]');
    if (!preview || !btn) return;

    function toEdit() {
      ta.hidden = false; preview.hidden = true; btn.textContent = '预览';
    }
    function toPreview() {
      var src = ta.value;
      if (!src.trim()) {
        preview.innerHTML = '<p class="md-empty">（空）</p>';
      } else {
        var html = window.api.renderMarkdown(src);
        preview.innerHTML = (html && html.trim()) ? html : '<p class="md-empty">（空）</p>';
      }
      ta.hidden = true; preview.hidden = false; btn.textContent = '编辑';
    }

    toEdit();                                 // 默认编辑态
    btn.addEventListener('click', function () {
      if (ta.hidden) toEdit(); else toPreview();
    });
    ta._resetMd = toEdit;                     // 打开任务详情时复位为编辑态
  }
  function setupMarkdownFields() {
    ['te-details', 'daily-progress', 'daily-issues', 'daily-plan', 'weekly-plan'].forEach(setupMdField);
  }

  async function init() {
    cacheDom();
    initDates();
    await loadAll();

    bindEvents();
    subscribeBridge();

    renderHeader();
    startClock();
    renderPinButton();
    renderCategorySelect();
    renderPriorityButtons();
    setupDateFields();
    renderTasks();
    renderWidget();
    renderDaily();
    renderWeekly();
    renderSettings();
    setupMarkdownFields();
    applyTabUI();

    // 桌面挂件：应用形态（透明/折叠）+ 初次渲染迷你月历与今日任务
    applyWidgetStyle();
    D['w-panel'].hidden = !state.settings.widget.expanded;
    // 若以展开态启动，月历应已在面板底部，避免被隐藏的挂件主区带走
    if (state.settings.widget.expanded && D['w-cal'] && D['panel-cal-slot']) {
      D['panel-cal-slot'].appendChild(D['w-cal']);
    }
    syncQuickDate();
    renderWidget();

    // 让入场动画在首屏渲染后启动。优先用 rAF 保证先绘制初始态；
    // 但后台/隐藏窗口下 rAF 可能被节流，故加 setTimeout 兜底，
    // 否则 body.ready 永不添加、首屏 .reveal 内容会停在 opacity:0。
    function markReady() { document.body.classList.add('ready'); }
    requestAnimationFrame(function () { requestAnimationFrame(markReady); });
    setTimeout(markReady, 300);

    // 主进程若未在启动时恢复置顶状态，这里补一次（失败也不影响使用）
    if (state.settings.alwaysOnTop) apiCall('setAlwaysOnTop', null, true);
  }

  document.addEventListener('DOMContentLoaded', function () {
    init().catch(function (err) {
      console.error('[光影] 初始化失败', err);
      if (window.InitError) window.InitError.showInitError(document, err);
    });
  });
})();
