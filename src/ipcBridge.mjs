// renderer IPC 包装（Phase 2 切片）：依赖注入工厂，逻辑可单测。
export function createIpcBridge({ bridge, showToast, API_LABEL, createWriter, consoleError }) {
  const logError = consoleError || ((...a) => console.error(...a));

  async function apiCall(method, fallback) {
    const fn = bridge[method];
    if (typeof fn !== 'function') return fallback;
    const args = Array.prototype.slice.call(arguments, 2);
    try {
      const out = await fn.apply(bridge, args);
      return out === undefined ? fallback : out;
    } catch (err) {
      logError('[光影] ' + method + ' 调用失败', err);
      showToast((API_LABEL[method] || '操作') + '失败', 'error');
      return fallback;
    }
  }

  const writeApi = createWriter
    ? createWriter(bridge, {
        onError: function (method, err) {
          logError('[光影] ' + method + ' 写入失败', err);
          showToast((API_LABEL[method] || '保存') + '失败，改动可能未保存，请重试', 'error');
        }
      })
    : function () { return Promise.resolve(true); };

  async function copyText(text, okMessage) {
    if (typeof bridge.copyText !== 'function') {
      showToast('当前环境不支持复制', 'error');
      return;
    }
    try {
      await bridge.copyText(text);
      showToast(okMessage || '已复制', 'ok');
    } catch (err) {
      logError('[光影] 复制失败', err);
      showToast('复制失败', 'error');
    }
  }

  // 打开专注小窗：桥缺失时静默跳过（旧 preload / 专注窗口不可用的环境）
  function openFocusWindow() {
    const focus = bridge && bridge.focus;
    if (!focus || typeof focus.openWindow !== 'function') return undefined;
    return focus.openWindow();
  }

  // 打开闹钟小窗：桥缺失时静默跳过（旧 preload / 闹钟窗口不可用的环境）
  function openAlarmWindow() {
    const alarms = bridge && bridge.alarms;
    if (!alarms || typeof alarms.openWindow !== 'function') return undefined;
    return alarms.openWindow();
  }

  // 订阅专注完成：桥缺失时返回空退订函数
  function onFocusCompleted(cb) {
    const focus = bridge && bridge.focus;
    if (!focus || typeof focus.onCompleted !== 'function') return function () {};
    return focus.onCompleted(cb);
  }

  // 读取专注会话列表：桥缺失时返回空数组（周报统计按空集渲染）
  function getFocusSessions() {
    const focus = bridge && bridge.focus;
    if (!focus || typeof focus.getSessions !== 'function') return Promise.resolve([]);
    return focus.getSessions();
  }

  return Object.assign({}, bridge, {
    apiCall, writeApi, copyText, openFocusWindow, openAlarmWindow, onFocusCompleted, getFocusSessions
  });
}
