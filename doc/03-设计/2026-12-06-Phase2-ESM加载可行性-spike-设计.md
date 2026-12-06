# Phase 2 · ESM 加载可行性 Spike 设计

- 日期：2026-12-06
- 状态：已确认（头脑风暴三节逐节通过）
- 上游：`doc/03-设计/2026-11-22-发布可信度与工程健康-设计.md` §8/§9；交接文档 P2
- 下游：`feat/phase2-esm-spike` 分支实施与 spike 结论文档

## 1. 目标

做 Phase 2 的最小切片 spike，实测验证「ES modules 能否在 `file://` + 当前 CSP 下加载」这个最大技术风险，为三个大文件的拆分选定模块机制；产出结论文档供后续 Phase 2 参考。代码留在 `feat/phase2-esm-spike` 分支，**不并入 main、不发布、不打 tag**。

## 2. 已确认决策

| 决策 | 结论 |
|---|---|
| 启动范围 | 先做一个切片 spike（不一次性规划全部切片） |
| 切片选择 | `src/renderer.js` 日期纯函数组：`WEEKDAYS`（:21）、`pad2`/`mmdd`/`weekdayOf`/`dateLongCN`（:118-137），命名 `src/dateUtils` |
| 模块机制 | 先试 ESM，失败则回退 UMD（真正验证设计 §9 风险） |
| spike 终点 | 留在 feat 分支，不并入 main；出结论文档，代码供后续参考 |
| 门禁 | tdd:中；`npm test` + `smoke:boot` + 打包版 UI 烟测全 PASS |
| 排除 | 不升版、不建变更卡/评审证据、不做 release_gate、不推送、不合 main |

## 3. 切片选择理由

- 日期函数组**无 DOM、无 IPC、无 state、无 Electron 依赖**，只依赖 `Date`，回退成本最低。
- 位于渲染层，能真实经过 `file://` + CSP 加载链路；主进程模块（如 `main.js` 时间函数）验证不了这个。
- 现有代码机制已核实：`index.html:373-380` 全是普通 `<script>`（无 `type="module"`），renderer 是 IIFE 从 `window` 读全局（`src/renderer.js:4-12`），各模块用 UMD（Node 下 `module.exports`，浏览器挂全局）。
- 回退路径清晰：ESM 失败则改 UMD 挂 `window.DateUtils`，在经典脚本顺序中加载。

## 4. Phase A：隔离 ESM probe

1. 新增临时 `spike/esm-probe.html`：复制 `index.html:5` 的 CSP（`<meta http-equiv="Content-Security-Policy" content="default-src 'self'; ... script-src 'self' 'unsafe-inline'">`）。
2. 新增临时 `spike/esm-probe.mjs`：导出一个可检测标记。
3. HTML 用 `<script type="module">` 导入 mjs，成功则设 `document.body.dataset.esmSpike='ok'`。
4. 通过 `loadFile` 打开（与主窗口同协议），用现有 CDP 手段读 `dataset.esmSpike` 与 console 错误。
5. 这一步只验证机制，不碰产品代码。

## 5. Phase B：切片落地（按 Phase A 结果二选一）

- **ESM 成功**：新增 `src/dateUtils.mjs`；`index.html` 在 renderer 前加载（module 入口 import 后挂 `window.DateUtils`）；renderer.js 的 IIFE 改为从 `window.DateUtils` 取函数，删除本地定义。
- **ESM 失败（预期大概率）**：新增 `src/dateUtils.js`（UMD：Node 下 `module.exports`，浏览器挂 `window.DateUtils`）；按经典脚本顺序加载；renderer.js 同样改从全局取函数。保留 console 错误证据。

**成功判据**：

- Phase A：`dataset.esmSpike='ok'` 或捕获明确 CORS/CSP 错误（两种结果都是有效结论）。
- 行为不变：`npm test` 169/169、打包版 UI 烟测全 PASS（含日期选择器与所有日期断言）、`smoke:boot` PASS。
- 切片有效：`dateUtils` 文件 ≤ 600 行（实际约 20 行），renderer.js 行数下降。
- 结论文档写明 ESM 是否可行、采用机制、证据与后续建议。

## 6. 文档与交付物

- 新增 `doc/03-设计/2026-12-06-Phase2-ESM加载可行性-spike结论.md`：Phase A 实测结果、Phase B 采用机制、行为不变证据、对 Phase 2 后续切片的建议。
- 修正 `doc/03-设计/2026-11-22-发布可信度与工程健康-设计.md` 的版本号漂移：第 3/55 行 `v2.13.0（Phase 2，建议）` → `v2.14.0（Phase 2；v2.13.0 已发布）`。
- `doc/00-总览/文档总览.md` 登记 spike 结论文档。
- 交付物：`feat/phase2-esm-spike` 分支（结论后删除 `spike/` 实验文件）、`src/dateUtils.*` 切片、挂载改动、结论文档；门禁读数。

明确排除：不升版三件套、不建变更卡/评审证据、不做 release_gate、不推送远端、不合入 main。
