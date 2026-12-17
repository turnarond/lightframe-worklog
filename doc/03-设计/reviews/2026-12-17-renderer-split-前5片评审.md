# 2026-12-17 renderer 拆分前 5 片 独立评审证据

- reviewer_type: ai-independent
- reviewer_context: independent
- date: 2026-12-17

## 验证了什么

独立评审席（独立会话）对 `refactor/renderer-split` 的前 5 片做只读评审，基线 `e6e0d87`，范围 `e6e0d87..HEAD`（5 个提交、14 文件、+1644/−677）。

- **行为等价**：逐函数对照 `git show e6e0d87:src/renderer.js`，calendarView 10、composeView 6、taskView 10、dailyView 10、weeklyView 5 共 41 个函数逻辑、调用顺序与返回值一致（仅 `var`→`const/let`、`state`→`getState()` 的等价改写）。renderer.js 的 823 行 diff 只含 import、装配、同名包装与被搬走的代码。
- **唯一偏差**：`closeEditor` 原实现连续调用两次 `renderWidget()`，迁移后只调一次。评审判定**可接受**（`renderWidget` 同步且无累积副作用），但此前未记录；本证据即记录。
- **依赖注入完整性**：评审自写词法扫描器（剥离注释/字符串/正则、扣除参数与局部声明、排除内置全局），5 个模块无 `import`，所有自由标识符均为工厂参数、模块内声明或浏览器全局。**未发现 `conflictToastCache` 式漏声明**（此为本条条件的扫描结论）。
- **初始化顺序**：工厂构造期只解构参数；`GROUP_DEFS`、`writeApi` 先于装配；`createDateTrigger`、`renderWeekly` 等为函数声明可提升；调用点零改动。
- **共享状态**：`datePopover`、`lastNudgeVisible` 各只有一份；`qaDateTrigger/teDateTrigger` 两处变量指向同一 DOM 对象，不是两份状态。
- **测试有效性**：5 个新测试文件共 24 条（5/6/7/5/1），均为真实行为断言。
- **投影度量**：基线 `2257/1752/505` 与提案一致；当时 `1700/1147/553/stop=false`。wc-l、跨度、absent、800 阈值均按提案实现；映射 83 名与源文件核对无遗漏。
- **门禁实跑**：`npm test` 396/396、`npm run test:release` 79/79、13 个改动文件 `node --check` 全过、`smoke:boot` PASS、打包版烟测 3 次（首次「无 console.error」失败，后两次全 PASS）。

## 风险点

- **【中】缺依赖契约未落地**：5 个工厂没有「缺少依赖: <name>」校验，也没有契约测试，漏注入只会得到模糊 TypeError。
- **【中】证据链缺口**：5 个提交 body 为空，每片的 `pack:dir + smoke + smoke:boot` 执行记录未留痕。
- **【低】`closeEditor` 双 `renderWidget` 的删减未记录**：无用户可见差异，但纯重构分支应留痕。
- **【低】度量脚本缺未知分片校验**：提案 §2 要求非零退出；`--file` 缺值会直接 TypeError。
- **【低】「迁移前后同一投影」不成立**：实测 505 → 553（+48），来自包装、装配与段注释。
- **【低】测试覆盖偏薄**：calendarView 10 个迁移函数只覆盖 5 个；taskView 的 `updateTask`、`deleteFromEditor` 无直接用例；测试内有少量死代码。
- **【信息】打包烟测首次 console.error 不可复现**：后两次全绿，无法归因于本次重构；若再现需抓原文。

## 结论与整改

- 结论: 有条件通过（条件：① 在合并前记录 `closeEditor` 偏差与自由变量扫描结论；② 提案 §3.3 的依赖校验/契约测试要么实现、要么显式修订；③ `measure_renderer_split.js` 补齐未知分片校验或修订 §2 口径）

整改（提交前完成）：

- ① 本证据记录了偏差与扫描结论。
- ② 新增 `src/requireDeps.mjs` 并接入 5 个工厂，每个工厂补一条「缺少依赖时抛出明确错误」契约测试（29/29 通过）。
- ③ `measure_renderer_split.js` 增加 11 个已知分片校验与 `--file/--map` 缺值报错，测试同步更新。
- 另按实测把提案 §2 的投影示例由「505 恒等」修订为「505 → 553，不承诺恒等，800 为唯一停止门禁」。

剩余未闭项：calendarView 部分函数无直接单测、测试内死代码（已顺手清理两处）、真实双设备与触屏/读屏体验未验证。
