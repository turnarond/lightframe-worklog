# 光影工作志 · 项目工程指令

本工程已接入工程手册（`.engineering-playbook.json`，画像 `web`）。写代码、准备发布或部署前，
先按 `engineering-playbook` 技能执行；本文件是本地采用副本，可按本工程实际调整。

## 一、项目定位与当前进度

- 产品：常驻 Windows 桌面的半透明工作挂件（Electron），核心链路为「速记 → 分类 → 完成 → 日报 → 周报 → 复制」。
- 默认形态：**单机单用户、纯本地**；可选的「同步码多设备同步」由用户显式配置后才联网，不引入账号体系。
- 产品边界与需求以 `doc/01-蓝图/产品规格-光影工作志.md` 为准。
- 当前阶段（2026-12）：原始需求已全部交付，重心在发布可信度与工程健康。最近版本 **v2.20.0**（2026-12-14，晨间提醒）；最新版本始终以 `CHANGELOG.md` 顶部与 GitHub Releases 为准。
- 进行中：Windows 代码签名。`scripts/sign.js` 已接线，证书/签名服务尚未确定；方案、顺序约束与验收判据见 `doc/05-运维/2026-12-08-Windows代码签名方案.md`。
- `doc/00-总览/2026-12-05-整体进度开发交接.md` 与 `文档总览.md` 是历史快照，可能滞后于代码；冲突时以 `CHANGELOG.md`、`doc/05-运维/` 发布记录和实际配置为准。

## 二、架构与入口

- `main.js`：Electron 主进程入口（CommonJS）；窗口、托盘、提醒与 IPC handler 已拆入 `main/*.mjs`（ESM 工厂，依赖注入、可单测）。
- `preload.js`：唯一 context bridge；`src/renderer.js`：渲染层入口；三个窗口页面为 `index.html`（主挂件）、`quick-add.html`（速记小窗）与 `focus.html`（专注小窗）。
- 核心逻辑 `src/taskModel.js` / `src/report.js` / `src/store.js` 与界面解耦，可脱离 Electron 单测。
- `server-lite/`：现行同步服务端（零 npm 依赖，按同步码分空间）；`server/`：已放弃的 v3.0 账号制 Go 实现，**不部署、不进安装包**，仅作接口语义参考。
- 用户数据在 `%APPDATA%\lightframe-worklog`（`tasks.json` / `dailyLogs.json` / `settings.json` / `syncmeta.json` / `backups/`）；调试时不要清空或覆盖。
- 打包白名单在 `package.json` 的 `build.files`：运行时只收 `main.js`、`preload.js`、`main/**`、`src/**`（排除 `*.test.js`）、`assets/**`、`index.html`、`quick-add.html`、`focus.html`。新增顶层目录或运行时文件必须同步白名单（v2.14.0 曾因漏掉 `main/` 导致 asar 缺模块）。
- 模块制式混用：`.mjs` 是 ESM，`.js` 默认 CommonJS（无 `"type": "module"`）；不要把 `require` 写进 `.mjs`。

## 三、交互与文档

- 交流、提交信息、文档正文一律中文；专有名词与代码标识符保留原文。
- 文档唯一入口为 `doc/`，一级目录沿用采用方骨架：
  `00-总览 / 01-蓝图 / 02-需求分析 / 03-设计 / 04-测试 / 05-运维 / 06-参考 / 07-知识产权`，
  历史废弃文档入 `08-历史归档`。
- 文档与代码不一致视为缺陷：改功能必须同笔改文档，或在变更卡写明「无文档影响」。
- 根目录 `README.md` 仅保留用户使用入口；规格、计划、设计稿一律放 `doc/`。

## 四、版本与分支

- **版本三件套**：`package.json` 的 `version`、`VERSION`、`CHANGELOG.md` 头部必须同值；
  发布节点打附注 tag `vX.Y.Z`，tag 打在 `release/vX.Y.Z` 合入 `main` 的提交上。
- 分支模型：
  - `main`：只接受已验收的合入，不直接开发；
  - `release/vX.Y.Z`：版本收口与发版验证，合入后删除；
  - `feat/<主题>`、`fix/<主题>`、`docs/<主题>`：单一切片，寿命不超过 3 天。
- 提交信息格式：`<类型>(<范围>): <中文摘要>`；一个逻辑变更一个提交，不夹带无关改动。
- 推送、打 tag、GitHub Release 均需单独授权；未经授权只做本地提交。

## 五、质量门禁

| 门禁 | 命令 | 通过判据 |
|---|---|---|
| 单元/集成测试 | `npm test` | 全部通过，无失败用例（= `node --test src/*.test.js server-lite/*.test.js`） |
| 语法检查 | `for f in main.js preload.js src/*.js tools/*.js server-lite/*.js scripts/*.js; do node --check "$f" \|\| exit 1; done` | 每个文件退出码 0（`node --check` 多参数只校验首参，必须逐文件跑；该循环不覆盖 `.mjs`，改动 ESM 时自行补 `node --check main/*.mjs src/*.mjs`） |
| 局域网同步自测 | `node tools/verify-lan.js --self-host` | 输出全项通过 |
| 启动烟测 | `npm run smoke:boot` | 启动日志无 `[boot] 启动失败`，页面 ready |
| UI 烟测 | `npm run smoke` | 无 console.error，断言全 PASS；默认跑 `dist/win-unpacked/光影工作志.exe`，需先 `npm run pack:dir`（或设 `SMOKE_EXE`），端口用 `SMOKE_PORT` 避免复用 |
| 发布脚本测试 | `npm run test:release` | 全部通过（= `scripts/*.test.js` + `tools/*-lib.test.js` + `tools/verify-update.test.js`） |
| 发布预检 | `node scripts/release.js --check` | 输出 `release preflight OK`，不构建、不联网、不执行远端操作 |
| 发布门 | `python scripts/release_gate.py <产物> --marker <标记> ...` | PASS，且旧产物不含标记 |
| 变更卡 | `python scripts/check_change_card.py <卡> --json` | ok=true，无占位符 |
| 评审证据 | `python scripts/check_review_evidence.py <证据> --json --require-second` | ok=true |
| CI | GitHub Actions `.github/workflows/ci.yml` | push/PR 的 Windows 门禁全绿（Node 24） |

- 只跑单个测试文件：`node --test src/taskModel.test.js`（`npm test` 不含 `scripts/` 与 `tools/` 的测试）。
- 发布是本地手动流程：`scripts/release.js` 在干净 worktree（默认 `../lightframe-worklog-clean`）构建、验证并打印 push/tag/gh 命令，绝不自动执行；CI 只跑门禁，不构建、不发布。完整步骤见 `doc/05-运维/2026-11-22-发布检查单.md`。
- 代码行为变更按风险选 `tdd:浅/中/深`；仅文档/版本元数据可选 `tdd:免` 并写明理由。
- 作者自审不算第二签；独立评审优先派独立会话，通道不可用时须在证据中标注「无独立评审席」。

## 六、关键约束与已知债务

- `completedOn` 与 `dueDate` 必须分离：日报/周报按实际完成日期统计，逾期判定按截止日。
- 关窗不退出：`close` 改为 `hide`，只有托盘「退出」才真正结束进程；`before-quit` 设置 `isQuitting`。
- 渲染层所有 IPC 调用包 try/catch；全局快捷键注册失败必须回退默认键，不得崩溃。
- `ffmpeg.dll`、`dxcompiler.dll` 必须保留在安装包中，不得再作为「瘦身」对象（v2.11.0 事故）。
- 引入代码签名时**先不要设置 `publisherName`**：否则仍是旧发布者的存量安装会立即无法自动更新；待存量用户升级完再收紧（见签名方案 §3，不可逆）。
- 已知债务：`main.js`（719 行）仍超过手册「单文件 > 600 行 = 腐朽」阈值，重构须单独立项、先提案后实施；`src/renderer.js` 已于 v2.21.0 第二阶段降至 596 行（≤600）；`src/styles/*.css`（最大 350 行）在阈值内。
- CI 已接入：`.github/workflows/ci.yml` 在 push（main / tag）与 PR 运行 Windows 门禁；本地命令仍可复跑。
- 分支保护尚未配置；建议在 GitHub 把 `Windows gates` 设为 required status check。
- 完整安装/升级验收优先在 Windows Sandbox 或专用测试用户中手工执行；Sandbox 不可用且用户明确授权时，可先备份用户数据再在本机覆盖安装，并在发布记录标注限制（v2.19.1 先例）。
