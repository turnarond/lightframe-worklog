// 提示条逻辑（Phase 2 切片）：依赖注入工厂，可单测。
export function createToast({ getNode, document: doc, setTimeout: schedule, clearTimeout: cancel }) {
  const setTimer = schedule || ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = cancel || ((id) => clearTimeout(id));
  let toastTimer = null;

  function showToast(message, kind, action) {
    const node = getNode();
    if (!node) return;
    // 带可点动作的提示需要 actionable 类，否则被 .toast 的 pointer-events:none 吞掉
    const cls = 'toast' + (kind ? ' ' + kind : '') + (action ? ' actionable' : '');
    node.textContent = '';
    node.appendChild(doc.createTextNode(message));
    if (action && action.label && typeof action.run === 'function') {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'toast-action';
      btn.textContent = action.label;
      btn.addEventListener('click', function () {
        if (toastTimer) clearTimer(toastTimer);
        toastTimer = null;
        node.className = cls;
        action.run();
      });
      node.appendChild(btn);
    }
    node.className = cls + ' show';
    if (toastTimer) clearTimer(toastTimer);
    toastTimer = setTimer(function () {
      node.className = cls;
      toastTimer = null;
    }, action ? 6000 : 2200);
  }

  return { showToast };
}

// 提示去重：同一 key 在时间窗内只放行一次（如同步冲突轮询去重）。
export function createThrottle({ windowMs, now }) {
  const clock = now || (() => Date.now());
  const cache = {};
  return {
    shouldNotify(key) {
      const t = clock();
      if (cache[key] && t - cache[key] < windowMs) return false;
      cache[key] = t;
      return true;
    }
  };
}
