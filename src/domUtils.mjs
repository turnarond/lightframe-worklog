// domUtils.mjs —— 通用 DOM 小工具与任务查找。
// 依赖由 appShell 注入；不 import 其它视图模块。

import { requireDeps } from './requireDeps.mjs';

const DOM_DEPS = ['getState', 'document'];

export function createDomUtils(deps) {
  requireDeps(deps, DOM_DEPS, 'domUtils');
  const { getState, document } = deps;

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
    var tasks = getState().tasks;
    for (var i = 0; i < tasks.length; i++) {
      if (tasks[i].id === id) return i;
    }
    return -1;
  }

  return { $: $, el: el, clear: clear, findIndex: findIndex };
}
