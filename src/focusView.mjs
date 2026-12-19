// focusView.mjs —— 专注小窗纯显示：订阅主进程状态并渲染按钮。
// 依赖由 appShell 注入；不 import 其它视图模块。

const PHASE_LABEL = { idle: '待开始', focus: '专注', shortBreak: '短休', longBreak: '长休' };

export function createFocusView({ getD, bridge, document }) {
  const D = getD();
  let last = null;

  function fmt(ms) {
    const total = Math.max(0, Math.round((ms || 0) / 1000));
    const m = Math.floor(total / 60);
    const s = total % 60;
    return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
  }

  function render(state) {
    last = state;
    const paused = state.phase === 'paused';
    const phase = paused ? state.pausedPhase : state.phase;
    D['focus-phase'].textContent = (PHASE_LABEL[phase] || phase) + (paused ? '（已暂停）' : '');
    D['focus-time'].textContent = fmt(state.remainingMs);
    D['focus-task'].textContent = state.taskTitle || '';
    const round = ((state.round || 0) - 1) % 4 + 1;
    D['focus-dots'].textContent = '●'.repeat(state.phase === 'idle' ? 0 : round) + '○'.repeat(state.phase === 'idle' ? 4 : 4 - round);
    const running = !paused && state.phase !== 'idle';
    D['focus-start'].hidden = state.phase !== 'idle';
    D['focus-pause'].hidden = !running;
    D['focus-resume'].hidden = !paused;
    D['focus-skip'].hidden = state.phase === 'idle';
    D['focus-stop'].hidden = state.phase === 'idle';
  }

  function bind(id, fn) {
    const node = document.getElementById(id);
    if (node) node.addEventListener('click', fn);
  }

  async function init() {
    bridge.onState(render);
    const select = document.getElementById('focus-task-select');
    const tasks = await bridge.listTasks();
    (tasks || []).forEach(function (t) {
      const opt = document.createElement('option');
      opt.value = t.id;
      opt.textContent = t.title;
      select.appendChild(opt);
    });
    render(await bridge.getState());
    bind('focus-start', async function () {
      const taskId = select && select.value ? select.value : null;
      const taskTitle = taskId && select.selectedIndex >= 0 ? select.options[select.selectedIndex].textContent : '';
      render(await bridge.start({ taskId: taskId, taskTitle: taskTitle }));
    });
    bind('focus-pause', async () => render(await bridge.pause()));
    bind('focus-resume', async () => render(await bridge.resume()));
    bind('focus-skip', async () => render(await bridge.skip()));
    bind('focus-stop', async () => render(await bridge.stop()));
  }

  return { init, render };
}
