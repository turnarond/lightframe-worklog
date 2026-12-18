// appInit.mjs —— 应用初始化编排：载入数据、绑定事件、首屏渲染。
// 依赖由 appShell 注入；不 import 其它视图模块。

import { requireDeps } from './requireDeps.mjs';

const INIT_DEPS = [
  'getState', 'D', 'document', 'apiCall', 'cacheDom', 'sessionData', 'appEvents',
  'markdownFields', 'compose', 'taskView', 'widgetView', 'dailyView', 'weeklyView',
  'settingsView', 'renderHeader', 'renderPinButton', 'applyTabUI', 'clock', 'setupDateFields'
];

export function createAppInit(deps) {
  requireDeps(deps, INIT_DEPS, 'appInit');
  const {
    getState, D, document, apiCall, cacheDom, sessionData, appEvents,
    markdownFields, compose, taskView, widgetView, dailyView, weeklyView,
    settingsView, renderHeader, renderPinButton, applyTabUI, clock, setupDateFields
  } = deps;

  async function init() {
    cacheDom();
    sessionData.initDates();
    await sessionData.loadAll();

    appEvents.bindEvents();
    appEvents.subscribeBridge();

    renderHeader();
    clock.startClock();
    renderPinButton();
    compose.renderCategorySelect();
    compose.renderPriorityButtons();
    setupDateFields();
    taskView.renderTasks();
    widgetView.renderWidget();
    dailyView.renderDaily();
    weeklyView.renderWeekly();
    settingsView.renderSettings();
    markdownFields.setupMarkdownFields();
    applyTabUI();

    const state = getState();
    // 桌面挂件：应用形态（透明/折叠）+ 初次渲染迷你月历与今日任务
    widgetView.applyWidgetStyle();
    D['w-panel'].hidden = !state.settings.widget.expanded;
    // 若以展开态启动，月历应已在面板底部，避免被隐藏的挂件主区带走
    if (state.settings.widget.expanded && D['w-cal'] && D['panel-cal-slot']) {
      D['panel-cal-slot'].appendChild(D['w-cal']);
    }
    compose.syncQuickDate();
    widgetView.renderWidget();

    // 让入场动画在首屏渲染后启动。优先用 rAF 保证先绘制初始态；
    // 但后台/隐藏窗口下 rAF 可能被节流，故加 setTimeout 兜底，
    // 否则 body.ready 永不添加、首屏 .reveal 内容会停在 opacity:0。
    function markReady() { document.body.classList.add('ready'); }
    requestAnimationFrame(function () { requestAnimationFrame(markReady); });
    setTimeout(markReady, 300);

    // 主进程若未在启动时恢复置顶状态，这里补一次（失败也不影响使用）
    if (state.settings.alwaysOnTop) apiCall('setAlwaysOnTop', null, true);
  }

  return { init: init };
}
