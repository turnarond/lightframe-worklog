# Phase 2 · ESM 加载可行性 Spike 结论

- 日期：2026-12-06
- 状态：已验证（ESM 可行）
- 分支：`feat/phase2-esm-spike`（不合入 main、不发布）
- 设计依据：`doc/03-设计/2026-12-06-Phase2-ESM加载可行性-spike-设计.md`

> **行数口径说明**：本文所有行数均以 `wc -l` 实测为准（按换行符计数）。
> 修订记录：2026-12-08 独立评审发现初版行数取自 PowerShell `Measure-Object -Line`
> （不统计末尾无换行的行），导致 main.js / renderer.js 的数字系统性偏小，
> 已按 `wc -l` 全量更正；涉及 main.js 930 → 556、renderer.js 2092 → 1746。

## 一、结论

**ES modules 在 `file://` + 当前 CSP 下可以加载，设计 §9 的「ESM 加载失败」风险未发生。**

Phase 2 后续切片可以采用 ESM 路线（`.mjs` + `import`），无需回退到 UMD 经典脚本 + 全局命名空间。这是本次 spike 的核心产出。

## 二、Phase A：隔离 ESM probe

**实验构造**：临时 `spike/esm-probe.html` 复制 `index.html:5` 的 CSP（`script-src 'self' 'unsafe-inline'`），用 `<script type="module">` 动态 import `spike/esm-probe.mjs`，成功则设 `document.body.dataset.esmSpike='ok'`。通过 Electron `loadFile`（与主窗口同 `file://` 协议）打开，CDP 读取结果。

**实测结果**：

```
PROBE_RESULT={"marker":"esm-ok","out":"ok:3"}
CONSOLE_ERRORS=[]
```

`marker=esm-ok` 且 console 无任何 CORS/CSP 错误 → ESM 模块在 `file://` 下可正常 import。

**执行顺序 probe**（补充实验）：

```
classicAtParse=true, moduleAtParse=false
moduleAtDomReady=true
moduleSeesWindow=true
```

说明：ES module 默认 deferred，在经典脚本解析时尚未执行，但在 `DOMContentLoaded` 前完成，且能看到经典脚本（UMD）设置的 `window` 全局。因此 renderer.js 改为 `type="module"` 后仍可访问 `window.TaskModel` 等 UMD 模块。

## 三、Phase B：日期纯函数切片落地

**切片**：从 `src/renderer.js` 抽出 `WEEKDAYS`、`pad2`、`mmdd`、`weekdayOf`、`dateLongCN`，新建 `src/dateUtils.mjs`（19 行，ESM 导出）。

**挂载改动**：
- `index.html:380`：`src/renderer.js` 由普通 `<script>` 改为 `<script type="module" src="src/renderer.js">`。
- `src/renderer.js:4`：顶部 `import { WEEKDAYS, pad2, mmdd, weekdayOf, dateLongCN } from './dateUtils.mjs'`；删除本地 5 处定义（WEEKDAYS + 4 函数，共 23 行）。
- `main.js` / `preload.js` 无改动。

**行数变化**：`src/renderer.js` 2092 → 2071 行（-21），`src/dateUtils.mjs` 19 行，远低于 600 行阈值。

## 四、验证证据

| 项目 | 结果 |
|---|---|
| `npm test` | 278/278 PASS（main 侧 65 + renderer 侧 78 条单测） |
| 逐文件 `node --check` | 48 文件全 PASS（Node 24 可解析 ESM 语法） |
| `npm run smoke:boot` | PASS，页面 ready（曾抓到托盘遗漏调用与窗口常量重复声明并修复） |
| 打包版 UI 烟测（便携包 `dist-spike21`） | 全 PASS，含日期选择器 42 格、外部关闭、字体加载、撤销提示、设置合并、IPC 包装、日报、周报、备份显示、顶栏显示、全部日期相关断言；无 console.error |

## 五、追加切片：main.js 时间纯函数（主进程 ESM 验证）

spike 完成后追加一个切片，验证主进程 ESM 链路（spike 只覆盖 renderer）：

- **切片**：`main.js:94-106` 的 `pad2` / `todayString` / `hhmmString` → `main/timeUtils.mjs`（ESM 导出）。
- **挂载**：`main.js` 用 `require('./main/timeUtils.mjs')` 同步引入。实测 Node 24 / Electron 45 内置 Node 支持 CommonJS `require(esm)`（`REQUIRE_OK`），无需改 `main.js` 的 CommonJS 形态或动态 `import()`。
- **TDD**：新增 `src/timeUtils.test.js` 三条单测；先红（模块不存在，1 fail）后绿（169 → 172 PASS）。
- **行数**：`main.js` 减少 14 行。

**关键发现（打包白名单）**：首次打包烟测失败（CDP 页面未就绪），根因是 `package.json` 的 `build.files` 白名单不含 `main/**/*`，导致 `main/timeUtils.mjs` 未进 asar，启动 require 失败。已在 `build.files` 加入 `main/**/*`，重打包后 asar 含 `\main\timeUtils.mjs`，烟测全 PASS。**这是 Phase 2 后续所有新增目录必须留意的门禁点。**

## 六、追加切片：main.js 提醒模块（有状态模块验证）

时间函数切片后再抽 `main.js` 提醒逻辑，验证"有状态模块 + 依赖注入"的 ESM 切片模式：

- **切片**：`main.js` 的 `checkReminders` / 死代码 `completedCountOn` → `main/reminders.mjs`。
- **设计**：导出纯函数 `shouldRemind({hour,dateStr,lastReminded,tasks,log})`（返回 `{remind,parts}`）与工厂 `createReminders({isReady,getSettings,getTasks,getLogs,notify,persistSettings,now})`；`main.js` 保留 `notify`（依赖 Electron Notification，属窗口层），通过回调注入状态访问。
- **TDD**：新增 `src/reminders.test.js` 七条单测（时间窗、去重、日报空白、到期/逾期汇总、注入回调），先红后绿，`npm test` 172 → 179 PASS。
- **行数**：`main.js` 减少约 45 行逻辑；死代码 `completedCountOn` 顺带删除（定向清理）。
- **打包验证**：`dist-spike4` 的 asar 含 `\main\reminders.mjs`，UI 烟测全 PASS。

这验证了 Phase 2 可以继续用 ESM + 依赖注入抽取有状态模块，不必全部是纯函数。

## 七、追加切片：main.js 托盘模块（启动烟测抓遗漏）

第 4 个切片抽 `main.js` 托盘逻辑：

- **切片**：`buildTrayMenu` / `createTray` → `main/tray.mjs`，导出 `buildTrayTemplate()` 纯函数（菜单模板）与 `createTray()` 依赖注入工厂（Tray/Menu/loadIcon/getMainWindow/onShow/onOpenTab/onQuit/buildMenu）。
- **TDD**：新增 `src/tray.test.js` 四条单测（菜单顺序与回调、click focus、double-click hide、构造失败回调），先红后绿，`npm test` 179 → 183 PASS。
- **启动烟测抓到遗漏**：首次替换后 `smoke:boot` 失败——`ReferenceError: buildTrayMenu is not defined`，根因是 `applyAllSettings()` 中还有一处菜单重建调用（`main.js:301`）未在抽取时迁移。修复：main.js 定义 `makeTrayMenu()` 供 `initTray` 与 `applyAllSettings` 共用。**这验证了启动烟测是防止"抽取遗漏调用"的关键门禁，不能只靠单测。**
- **打包验证**：`dist-spike5` asar 含 `\main\tray.mjs`，UI 烟测全 PASS。

## 八、追加切片：main.js 窗口配置纯函数（安全配置锁定）

第 5 个切片抽窗口 options 构造：

- **切片**：`main.js` 的 `WIDGET_SIZE` / `QUICK_ADD_SIZE` 常量与两处内联 `BrowserWindow` options → `main/window.mjs`，导出 `buildMainWindowOptions({iconPath,preloadPath,settings})` 与 `buildQuickAddOptions(...)` 纯函数。
- **价值**：把安全敏感配置（`contextIsolation=true` / `nodeIntegration=false` / `sandbox=false`）与挂件行为（transparent/frame/skipTaskbar）锁进单测，防止手误改变导致安全退化或渲染降级。
- **TDD**：新增 `src/windowConfig.test.js` 五条单测（尺寸、挂件行为、展开态、安全配置、速记窗），先红后绿，`npm test` 183 → 188 PASS。
- **启动烟测再次抓错**：首次替换后 `node --check` 与 `smoke:boot` 均失败——`Identifier 'QUICK_ADD_SIZE' has already been declared`，根因是本地常量与 import 同名。删除两个本地常量声明后修复。**再次印证 `smoke:boot` 是抽取切片不可跳过的门禁。**
- **打包验证**：`dist-spike6` asar 含 `\main\window.mjs`，UI 烟测全 PASS。

## 九、追加切片：IPC 中的窗口数值纯函数

第 6 个切片从 IPC 块中抽出两个数值纯函数到 `main/window.mjs`：

- **切片**：`widget:setHeight` 的高度钳制 → `clampWidgetHeight(h)`（360–820，四舍五入）；`widget:resetPosition` 的工作区居中计算 → `centerInWorkArea(size, workArea)`（不为负）。
- **策略**：IPC 有 32 个 handler、耦合最重，整块搬迁风险高。先抽其中可单测的纯数值逻辑，验证"从 IPC 块中提取纯函数"的模式可行。
- **TDD**：新增 2 条单测（钳制边界/字符串/小数、居中正常/负坐标），先红后绿，`npm test` 188 → 190 PASS。
- **打包验证**：`dist-spike7` UI 烟测全 PASS。

这验证了即使是最重的 IPC 块，也能先以"纯函数提取"方式渐进拆分，不必一次性搬迁全部 handler。

## 十、追加切片：窗口类 IPC handler 整块工厂化

第 7 个切片把 IPC 中的窗口类 handler 整块抽出：

- **切片**：`window:hide` / `window:show` / `widget:setExpanded` / `widget:setHeight` / `widget:resetPosition` / `app:open-tab` 六个 handler → `main/ipc-window.mjs`，导出 `registerWindowIpc({ipcMain,BrowserWindow,getMainWindow,showMainWindow,sendToMain,getSettings,getWorkArea,persistSettings})` 依赖注入工厂。
- **价值**：这是 IPC 块中耦合最低的一组（只依赖窗口函数与状态 getter），整块工厂化后 6 个 handler 全部可单测，验证了"IPC handler 整块抽取"的模式，而不只是纯函数提取。
- **TDD**：新增 `src/ipcWindow.test.js` 八条单测（注册完整性、hide/show、空操作、高度钳制、位置复位、open-tab 转发、窗口销毁边界），先红后绿，`npm test` 190 → 198 PASS。
- **打包验证**：`dist-spike8` asar 含 `\main\ipc-window.mjs`，UI 烟测全 PASS。

这验证了 IPC 可以分块工厂化：先抽窗口类（低耦合），后续可照此处理设置类、同步类、备份类 handler。

## 十一、追加切片：应用类 IPC handler 整块工厂化

第 8 个切片把 IPC 中的应用类 handler 整块抽出：

- **切片**：`data:status` / `app:copy` / `app:quit` / `app:set-always-on-top` / `app:set-launch-at-login` / `app:set-hotkey` / `app:refresh` / `app:getVersion` / `app:checkUpdate` 九个 handler → `main/ipc-app.mjs`，导出 `registerAppIpc({ipcMain,app,clipboard,autoUpdater,getDataStatus,getSettings,applyAlwaysOnTop,applyLoginItem,applyHotkey,persistSettings,sendToMain})` 工厂。
- **价值**：窗口类之后再验证一组 IPC 整块工厂化；设置类 handler 的"更新设置→应用→持久化→回传"模式被完整锁进单测，自动更新降级逻辑也可测。
- **TDD**：新增 `src/ipcApp.test.js` 十条单测（注册完整性、状态/版本读取、copy 转换、quit、三个 set-* 持久化、hotkey 回传、checkUpdate 降级/触发、refresh），先红后绿，`npm test` 198 → 208 PASS。
- **打包验证**：`dist-spike9` asar 含 `\main\ipc-app.mjs`，UI 烟测全 PASS。

IPC 已从 32 个内联 handler 抽出 15 个（窗口类 6 + 应用类 9），剩余 17 个（数据 6 / 同步 4 / 备份 7）可照此模式继续。

## 十二、追加切片：数据类 IPC 工厂化

第 9 个切片把 IPC 中的数据类 handler 整块抽出：

- **切片**：`tasks:load/save`、`logs:load/save`、`settings:load/save` 六个 handler → `main/ipc-data.mjs`，导出 `registerDataIpc({ipcMain,assertWritable,getTasks,setTasks,getLogs,setLogs,getSettings,setSettings,saveTasks,saveLogs,persistSettingsStrict,applyAllSettings,getSyncBridge})` 工厂。
- **关键技术点**：`tasksCache` / `logsCache` / `settings` 是模块级 `let` 变量，通过 **getter/setter 注入**实现可变状态的可测性；`settings:save` 的"合并→清理废弃字段→持久化→失败回滚→应用设置→标记 dirty"全流程锁进单测。
- **TDD**：新增 `src/ipcData.test.js` 七条单测（注册完整性、load 返回缓存、tasks/logs save 与非法入参、settings 合并清理、持久化失败回滚），先红后绿，`npm test` 208 → 215 PASS。
- **打包验证**：`dist-spike10` asar 含 `\main\ipc-data.mjs`，UI 烟测全 PASS。
- **行数**：`main.js` 702 → 663 行，距 600 行阈值还差 63 行。

IPC 已从 32 个内联 handler 抽出 21 个（窗口 6 + 应用 9 + 数据 6），剩余 11 个（同步 4 / 备份 7）。

## 十三、追加切片：备份类 IPC 工厂化（main.js 跌破 600 行）

第 10 个切片把 IPC 中最大的备份类 handler 整块抽出：

- **切片**：8 个 `backup:*` handler → `main/ipc-backup.mjs`，导出 `registerBackupIpc({...})` 工厂（20 个注入依赖）。
- **消除重复**：`backup:restore` 与 `backup:import` 原本各有一份"恢复后重载状态"流程（重载 settings→暂停同步→清 meta→重载 tasks/logs→推送 refresh/data:status/sync:status），抽出共用内部函数 `reloadAfterRestore()`，两处复用。
- **TDD**：新增 `src/ipcBackup.test.js` 十一条单测（注册完整性、list/create、忙碌拒绝、export 取消/写文件、previewImport、restore 成功/失败回滚、import、exportCorrupt 无损坏、openDir），先红后绿，`npm test` 215 → 226 PASS。
- **打包验证**：`dist-spike11` asar 含 `\main\ipc-backup.mjs`，UI 烟测全 PASS。
- **里程碑**：`main.js` 663 → **601 行**，成功跌破工程手册 600 行阈值。

IPC 已从 32 个内联 handler 抽出 29 个（窗口 6 + 应用 9 + 数据 6 + 备份 8），剩余 3 个同步类（`sync:apply/clear/now/resume` 中除 apply 相关外的 3 个；`sync:apply` 因含同步码校验逻辑较多，或已在同步切片中处理）。

## 十四、追加切片：同步类 IPC（main.js IPC 迁移完成）

第 11 个切片把最后 4 个同步类 handler 抽出：

- **切片**：`sync:apply/clear/now/resume` → `main/ipc-sync.mjs`，导出 `registerSyncIpc({ipcMain,assertWritable,SyncCode,getSettings,persistSettingsStrict,getSyncBridge,runSync,sendToMain})` 工厂。
- **TDD**：新增 `src/ipcSync.test.js` 八条单测（注册完整性、apply 校验失败/正常写入/持久化回滚、clear、now、resume 正常/回滚），先红后绿，`npm test` 226 → 234 PASS。
- **打包验证**：`dist-spike12` asar 含 `\main\ipc-sync.mjs`，UI 烟测全 PASS。
- **里程碑**：`main.js` 601 → **556 行**；`ipcMain.handle` 在 main.js 中**归零**，32/32 个 handler 全部迁入 5 个 IPC 模块（window/app/data/backup/sync）。

## 十五、追加切片：styles.css 机械拆分（CSS 达标）

第 12 个切片把 `styles.css`（1648 行）机械拆成 7 个连续片段：

- **拆分**：`src/styles/{base,components,tasks,reports,settings,widget,extras}.css`，按原文件行号连续切分，**拼接后与原文件完全一致**（44,574 字符逐字相同），不做任何格式化或死代码清理。
- **加载**：`index.html` 按原顺序加载 7 个 `<link>`，层叠顺序与单文件完全相同。
- **测试适配**：`src/cleanup.test.js` 改为读 `src/styles/` 下全部 CSS 片段拼接，断言语义不变。
- **打包 UI 烟测抓错**：首次打包烟测失败——「自托管字体真实加载成功」，根因是 `base.css` 从 `src/` 移到 `src/styles/` 后，字体相对路径 `../assets/fonts/` 少一层，应为 `../../assets/fonts/`。修正后重打包全 PASS。**这是打包版 UI 烟测第三次抓到单测/启动烟测覆盖不到的迁移错误（相对路径），印证其对资源类切片不可替代。**
- **结果**：7 个 CSS 文件 113–312 行，均 < 600 行；`styles.css` 已删除。

## 十六、追加切片：renderer toast 提示模块

第 13 个切片从 renderer.js 抽出提示系统：

- **切片**：`showToast` + `toastTimer`（30 行）→ `src/toast.mjs`，导出 `createToast({getNode,document,setTimeout,clearTimeout})` 工厂；renderer 用工厂创建实例并保留 `showToast()` 包装函数，约 30 处调用点无需改动。
- **死代码清理**：未使用的 `conflictToastCache` 顺带删除。
- **TDD**：新增 `src/toast.test.js` 六条单测（无节点静默、内容与 kind、action 按钮、点击后移除 show、2200ms/6000ms 超时），先红后绿，`npm test` 234 → 240 PASS。
- **打包验证**：`dist-spike15` asar 含 `\src\toast.mjs`，UI 烟测全 PASS（含「撤销提示可点」「撤销后任务恢复」两条依赖 toast 的断言）。
- **行数**：`renderer.js` 2071 → 2045 行。

这是 renderer 层的首个切片，验证了 renderer 也能沿用"依赖注入工厂 + 保留调用接口"的渐进模式。

## 十七、追加切片：renderer 设置合并纯函数

第 14 个切片从 renderer.js 抽出 `mergeSettings`：

- **切片**：本地 42 行 `mergeSettings(raw)` → `src/settingsMerge.mjs`，导出 `mergeSettings(raw, defaults)`（默认值参数注入、不修改入参）；renderer 保留 1 行包装函数，调用点不变。
- **TDD**：新增 `src/settingsMerge.test.js` 六条单测（默认补全、非法分类清理、widget 类型校验、sync/backup 保留、weeklyPlans 数组回退、不改入参），先红后绿，`npm test` 240 → 246 PASS。
- **打包验证**：`dist-spike16` asar 含 `\src\settingsMerge.mjs`，UI 烟测全 PASS。
- **行数**：`renderer.js` 2045 → 2005 行。

## 十八、追加切片：renderer IPC 包装工厂

第 15 个切片从 renderer.js 抽出 IPC 包装：

- **切片**：`apiCall` / `writeApi` / `copyText`（37 行）→ `src/ipcBridge.mjs`，导出 `createIpcBridge({bridge,showToast,API_LABEL,createWriter,consoleError})` 工厂；renderer 保留三个包装函数，大量调用点零改动。
- **TDD**：新增 `src/ipcBridge.test.js` 八条单测（方法缺失 fallback、参数透传、undefined 回退、失败提示、标签回退、copyText 支持/正常/失败），先红后绿，`npm test` 246 → 254 PASS。
- **打包验证**：`dist-spike17` asar 含 `\src\ipcBridge.mjs`，UI 烟测全 PASS。
- **行数**：`renderer.js` 2005 → 1980 行。

## 十九、追加切片：renderer 日报模块工厂化

第 16 个切片从 renderer.js 抽出日报逻辑：

- **切片**：日报渲染 + 自动保存 + 切换 + 复制（约 107 行）→ `src/daily.mjs`，导出 `createDaily({getState,getD,RP,el,clear,dateLongCN,writeApi,copyText,showToast,document,setTimeout,clearTimeout,consoleError})` 工厂；renderer 保留 6 个包装函数，`setSaveHint` 保留供周报复用。
- **TDD**：新增 `src/daily.test.js` 七条单测（渲染空态、聚焦/失焦回写、空日志不落盘、落盘成功/失败、goDaily、copyDaily），先红后绿，`npm test` 254 → 261 PASS。
- **工具教训**：用 Python 按行号替换大区块时残留了一个孤立 `}`，`node --check` 竟未报错，但 Chromium 加载 ESM 时报 `SyntaxError: Unexpected token 'var'`、body.ready 未添加。`smoke:boot` 抓到异常，再用临时 CDP 脚本读 `Runtime.exceptionThrown` 定位并修复。**结论：大区块替换后必须跑打包烟测；CDP 异常读取是定位 renderer ESM 语法错误的有效手段。**
- **打包验证**：`dist-spike18` asar 含 `\src\daily.mjs`，UI 烟测全 PASS。
- **行数**：`renderer.js` 1980 → 1890 行（-90）。

## 二十、追加切片：renderer 周报模块工厂化

第 17 个切片从 renderer.js 抽出周报逻辑：

- **切片**：周报渲染 + 计划保存 + 切换 + 复制（约 145 行）→ `src/weekly.mjs`，导出 `createWeekly({...})` 工厂，与 `daily.mjs` 同构；renderer 保留 5 个包装函数，`setSaveHint` 继续复用。
- **TDD**：新增 `src/weekly.test.js` 七条单测（空态/有数据渲染、聚焦不回写、保存成功/失败、goWeek、copyWeekly），先红后绿，`npm test` 261 → 268 PASS。
- **行号替换改进**：吸取日报切片的教训，这次用 Python 替换前先断言起止行内容（`周报` 注释头 / 非 `设置弹窗` 行），替换后立即 `node --check` + 人工读取边界 + `smoke:boot`，一次成功。
- **打包验证**：`dist-spike19` asar 含 `\src\weekly.mjs`，UI 烟测全 PASS。
- **行数**：`renderer.js` 1890 → 1757 行（-133）。

日报/周报同构切片的成功，验证了 renderer 的"渲染 + 自动保存"类模块可标准化工厂化。

## 二十一、追加切片：备份区显示纯函数

第 18 个切片从 renderer.js 抽出备份显示逻辑：

- **切片**：`fmtBackupTime` / 备份状态文案 / 备份项元数据 / 损坏文件提取与提示 → `src/backupDisplay.mjs`（5 个纯函数），renderer 替换本地实现。
- **TDD**：新增 `src/backupDisplay.test.js` 五条单测（时间格式化回退、状态文案、项元数据含/不含同步码、损坏键提取、损坏提示文案），先红后绿，`npm test` 268 → 273 PASS。
- **打包验证**：`dist-spike20` asar 含 `\src\backupDisplay.mjs`，UI 烟测全 PASS。
- **行数**：`renderer.js` 1757 → 1746 行。

## 二十二、追加切片：顶栏显示纯函数

第 19 个切片从 renderer.js 抽出顶栏/速记条显示逻辑：

- **切片**：时钟文案、顶栏日期文案、置顶按钮属性、Tab 校验、分类回退 → `src/headerDisplay.mjs`（5 个纯函数），renderer 替换 5 处内联表达式。
- **TDD**：新增 `src/headerDisplay.test.js` 五条单测，先红后绿，`npm test` 273 → 278 PASS。
- **打包验证**：`dist-spike21` UI 烟测全 PASS。
- **行数**：`renderer.js` 行数不变（1746 行）——这是纯表达式替换，价值在测试覆盖而非减行。

**这是一次信号**：renderer 剩余代码中，"可无损提取且不减行"的纯函数已接近枯竭；再往下要么做大规模 DOM 层重构（收益不确定、风险高），要么接受 renderer 无法在合理成本内降到 600 行。

## 二十三、对 Phase 2 后续切片的建议

1. **采用 ESM 路线**：renderer 已验证 `type="module"` + `import`；main 已验证 `require(esm)`。后续 `main.js` 的窗口/托盘/提醒/IPC 切片可用 `.mjs` 模块 + `require(esm)` 同步引入，无需改 CommonJS 入口。
2. **打包白名单先行**：任何新增目录（如 `main/`）必须先加入 `package.json` 的 `build.files`，否则打包后启动崩溃；建议把"asar 内容断言"纳入切片门禁。
3. **保留 UMD 兼容层**：现有 `taskModel.js` / `report.js` 等 UMD 模块暂不急改，ESM 模块可直接读它们的 `window` 全局（已验证）。
4. **module 为 deferred**：重组脚本加载顺序时，注意 module 在 `DOMContentLoaded` 前完成、晚于经典脚本解析；renderer 的 `init()` 挂在 `DOMContentLoaded`，时序安全。
5. **每切片独立提交 + 烟测**：沿用既有约定，每片保持行为不变、单独评审、跑 UI 烟测；抽取函数后必须跑 `smoke:boot`，它能抓到单测覆盖不到的"遗漏调用点"（托盘切片实证）。
6. **CSS 拆分另行处理**：CSS 不涉及 ESM，按 `index.html` 原顺序加载即可，避免层叠变化。

## 二十四、独立评审发现与修复（2026-12-08）

独立评审（ai-independent，证据见 `doc/03-设计/reviews/2026-12-08-v2.14.0-Phase2工程健康.md`）在 v2.14.0 收口前发现两处问题，均已修复：

1. **同步冲突提示失效（真实缺陷，已修）**：`conflictToastCache` 在 toast 切片中被误判为死代码删除，
   而 `bridge.onSyncConflict` 回调仍在使用；renderer 自 v2.13.0 起以 ESM 严格模式加载，
   首次收到 `sync:conflict` 即抛 `ReferenceError`，「已被另一台设备更新」提示静默失效。
   修复：去重逻辑改由 `src/toast.mjs` 的 `createThrottle()` 工厂承载，并补 2 条单测。
   **教训**：判定死代码必须全量检索引用（`grep` 输出可能被 `head_limit` 截断而漏看后段），
   且该路径无测试覆盖——测试全绿并不能证明无死代码引用。
2. **行数统计不实（已修）**：本文与 CHANGELOG 的行数取自 PowerShell `Measure-Object -Line`，
   口径不统计末尾无换行的行，数字系统性偏小。已按 `wc -l` 全量更正：
   main.js 930 → **556**、renderer.js 2092 → **1746**、CSS 片段合计 1648（与原文件守恒）。
   **教训**：对外记录的工程数字必须用统一口径复测，不能沿用会话中的临时读数。

评审另提出 3 项低危/范围说明（CSS 行尾由 LF 变 CRLF 增加 diff 噪声；
`require(esm)` 隐式依赖 Node ≥ 22.12 未显式声明；部分端到端项未覆盖），
不影响本版发布，已如实记入评审证据。

## 二十五、边界与留档

- 本 spike 后续切片已作为 v2.14.0（Phase 2 工程健康）合入 `main` 并发布，
  `feat/phase2-esm-spike` 分支在合并后删除；本文的「不合入 main、不发布」为 spike 当期约束，
  已被 v2.14.0 收口取代。
- `spike/` 实验文件与 `tools/probe-esm.js` 已在验证完成后删除；保留的结论证据在本文件。
- `dist-spike*/` 为验证用构建产物，非正式发布材料。
- 本文只覆盖 ESM 加载可行性与其后的渐进切片过程；v2.14.0 的完整实施记录见
  `doc/02-需求分析/changes/2026-12-08-v2.14.0-Phase2工程健康.md`。
