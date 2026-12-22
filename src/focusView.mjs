// focusView.mjs —— 专注小窗纯显示：订阅主进程状态并渲染按钮。
// 依赖由 appShell 注入；不 import 其它视图模块。

const PHASE_LABEL = { idle: '待开始', focus: '专注', shortBreak: '短休', longBreak: '长休' };

export function createFocusView({ getD, bridge, document }) {
  const doc = document || (getD ? getD() : null);
  // 统一按 document.getElementById 取节点：页面实际传入的是 document 本身，
  // 不是 id→元素的映射表（真实 DOM 上 document['focus-phase'] 恒为 undefined）。
  function byId(id) {
    return doc && typeof doc.getElementById === 'function' ? doc.getElementById(id) : null;
  }

  function fmt(ms) {
    const total = Math.max(0, Math.round((ms || 0) / 1000));
    const m = Math.floor(total / 60);
    const s = total % 60;
    return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
  }

  function render(state) {
    const paused = state.phase === 'paused';
    const phase = paused ? state.pausedPhase : state.phase;
    byId('focus-phase').textContent = (PHASE_LABEL[phase] || phase) + (paused ? '（已暂停）' : '');
    byId('focus-time').textContent = fmt(state.remainingMs);
    byId('focus-task').textContent = state.taskTitle || '';
    const round = ((state.round || 0) - 1) % 4 + 1;
    byId('focus-dots').textContent = '●'.repeat(state.phase === 'idle' ? 0 : round) + '○'.repeat(state.phase === 'idle' ? 4 : 4 - round);
    const running = !paused && state.phase !== 'idle';
    byId('focus-start').hidden = state.phase !== 'idle';
    byId('focus-pause').hidden = !running;
    byId('focus-resume').hidden = !paused;
    byId('focus-skip').hidden = state.phase === 'idle';
    byId('focus-stop').hidden = state.phase === 'idle';
  }

  function bind(id, fn) {
    const node = byId(id);
    if (node) node.addEventListener('click', fn);
  }

  // IPC 统一兜底：被拒绝时记录警告并返回 null，避免未处理拒绝导致小窗白屏
  async function safe(fn) {
    try {
      return await fn();
    } catch (err) {
      console.warn('[光影] 专注窗 IPC 失败', err);
      return null;
    }
  }

  // 调用桥接并渲染返回的新状态；失败时保持当前界面不动
  async function call(fn) {
    const next = await safe(fn);
    if (next) render(next);
  }

  async function init() {
    bridge.onState(render);
    const select = byId('focus-task-select');
    const tasks = await safe(() => bridge.listTasks());
    if (select) {
      (tasks || []).forEach(function (t) {
        const opt = doc.createElement('option');
        opt.value = t.id;
        opt.textContent = t.title;
        select.appendChild(opt);
      });
    }
    const initial = await safe(() => bridge.getState());
    if (initial) render(initial);
    bind('focus-start', function () {
      const taskId = select && select.value ? select.value : null;
      const taskTitle = taskId && select.selectedIndex >= 0 ? select.options[select.selectedIndex].textContent : '';
      return call(() => bridge.start({ taskId: taskId, taskTitle: taskTitle }));
    });
    bind('focus-pause', () => call(() => bridge.pause()));
    bind('focus-resume', () => call(() => bridge.resume()));
    bind('focus-skip', () => call(() => bridge.skip()));
    bind('focus-stop', () => call(() => bridge.stop()));
  }

  return { init, render };
}
