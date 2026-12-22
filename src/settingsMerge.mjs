// 设置合并纯函数（Phase 2 切片）：入参注入默认值，不修改原始对象。
export function mergeSettings(raw, defaults) {
  var source = raw && typeof raw === 'object' ? raw : {};

  var categories = Array.isArray(source.categories)
    ? source.categories.filter(function (c) { return typeof c === 'string' && c.trim(); })
      .map(function (c) { return c.trim(); })
    : [];
  if (!categories.length) categories = defaults.categories.slice();

  var last = typeof source.lastCategory === 'string' && categories.indexOf(source.lastCategory) >= 0
    ? source.lastCategory
    : categories[0];

  var sw = source.widget && typeof source.widget === 'object' ? source.widget : {};
  var dw = defaults.widget;
  var widget = {
    opacity: typeof sw.opacity === 'number' ? sw.opacity : dw.opacity,
    blur: typeof sw.blur === 'number' ? sw.blur : dw.blur,
    scale: typeof sw.scale === 'number' ? sw.scale : dw.scale,
    expanded: typeof sw.expanded === 'boolean' ? sw.expanded : dw.expanded,
    rect: (sw.rect && typeof sw.rect.x === 'number' && typeof sw.rect.y === 'number') ? sw.rect : null
  };

  return {
    categories: categories,
    lastCategory: last,
    launchAtLogin: typeof source.launchAtLogin === 'boolean' ? source.launchAtLogin : defaults.launchAtLogin,
    alwaysOnTop: typeof source.alwaysOnTop === 'boolean' ? source.alwaysOnTop : defaults.alwaysOnTop,
    closeToTray: typeof source.closeToTray === 'boolean' ? source.closeToTray : defaults.closeToTray,
    morningReminder: typeof source.morningReminder === 'boolean'
      ? source.morningReminder : defaults.morningReminder !== false,
    hotkey: source.hotkey || defaults.hotkey,
    lastReminded: source.lastReminded && typeof source.lastReminded === 'object' ? source.lastReminded : {},
    weeklyPlans: source.weeklyPlans && typeof source.weeklyPlans === 'object' && !Array.isArray(source.weeklyPlans)
      ? source.weeklyPlans : {},
    syncCode: typeof source.syncCode === 'string' ? source.syncCode : defaults.syncCode,
    serverUrl: typeof source.serverUrl === 'string' ? source.serverUrl : defaults.serverUrl,
    syncPaused: typeof source.syncPaused === 'boolean' ? source.syncPaused : false,
    backup: {
      enabled: source.backup && typeof source.backup.enabled === 'boolean'
        ? source.backup.enabled : true
    },
    capture: {
      clipboardPrefill: source.capture && typeof source.capture.clipboardPrefill === 'boolean'
        ? source.capture.clipboardPrefill : false
    },
    holidays: {
      enabled: source.holidays && typeof source.holidays.enabled === 'boolean'
        ? source.holidays.enabled : true,
      overrides: source.holidays && Array.isArray(source.holidays.overrides)
        ? source.holidays.overrides : []
    },
    widget: widget
  };
}
