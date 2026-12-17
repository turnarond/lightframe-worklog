// requireDeps.mjs —— 工厂依赖校验：缺失时立即抛出明确错误。
// 防止 v2.14.0 `conflictToastCache` 那类「漏注入 → 运行时 ReferenceError」的模糊故障。

export function requireDeps(deps, names, label) {
  const src = deps && typeof deps === 'object' ? deps : {};
  const missing = (names || []).filter(function (n) {
    return src[n] === undefined || src[n] === null;
  });
  if (missing.length) {
    throw new Error((label || '模块') + ' 缺少依赖: ' + missing.join(', '));
  }
  return src;
}
