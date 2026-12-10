# Changelog

语义化版本（SemVer）。每个版本记录 Added / Changed / Fixed。

## [Unreleased]

### Added
- 同步冲突中心：冲突发生时保存被覆盖的本地版本到 `conflicts.json`，设置页可查看、恢复本地版本、忽略或清空；恢复后自动标脏并重新同步。
- 同步健康面板：状态 / 上次同步 / 待推送 / 最近错误分项显示；托盘 tooltip 跟随同步状态。
- `doc/04-测试/同步可信度验收矩阵.md`：协议、引擎、冲突中心与 GUI 的验收读数，未执行项明确标注。
- `doc/03-设计/2026-12-10-v2.16.0同步可信度-设计.md`：冲突快照、恢复语义、健康面板与模块划分。

### v2.17.0（开发中）
- 速记本地自然语言解析：`#分类`、`!优先级`、`今天/明天/后天/周X/下周一/M月D日`，主速记条与速记小窗均支持预览与应用。
- 托盘新增「快速记一条」「今日任务」；更多菜单补 `role` 与 `Esc` 关闭；设置页信息架构重排（外观 → 分类 → 常驻 → 同步 → 冲突 → 备份）。
- 速记小窗支持 `Ctrl+Enter` 保存。
- `doc/03-设计/2026-12-10-v2.17.0捕获速度与UI收口-设计.md`。

## [2.15.0] - 2026-12-09 · 代码签名接入

### Added
- Windows 代码签名接入：`scripts/sign.js` + `scripts/sign-lib.js`，支持本地证书（PFX / Windows 证书存储，含 LocalMachine `/sm`）与 SignPath 两种模式；无凭据时保持未签名构建。
- 发布签名闸门：`scripts/release.js` 默认对未签名产物告警放行，`--require-signature` 或 `REQUIRE_SIGNATURE=1` 时未签名/签名无效即阻断发布。

### Changed
- SignPath 凭据半配置或非法签名模式改为显式报错，不再静默降级为未签名构建。
- `build.win.signtoolOptions.sign` 接线到自定义签名钩子，签名发生在 blockmap / latest.yml 生成之前。

### 说明
- 本版安装包仍未签名（当前无证书）；签名能力已交付，拿到证书后以 `--require-signature` 验证。

## [2.14.0] - 2026-12-08 · Phase 2 工程健康

### Added
- 主进程与渲染层引入 ESM 模块承载拆分逻辑，新增 17 个模块与 16 个测试文件（169 → 280 条单测）：
  `main/{timeUtils,reminders,tray,window,ipc-window,ipc-app,ipc-data,ipc-backup,ipc-sync}.mjs`、
  `src/{dateUtils,toast,settingsMerge,ipcBridge,daily,weekly,backupDisplay,headerDisplay}.mjs`。
- `main.js` 全部 32 个 IPC handler 迁入 5 个工厂模块（窗口 / 应用 / 数据 / 备份 / 同步），
  依赖经工厂注入，可单测；恢复流程抽出 `reloadAfterRestore` 消除重复。
- 新增 `doc/03-设计/2026-12-06-Phase2-ESM加载可行性-spike结论.md`：ESM 加载可行性实测、
  打包白名单门禁、烟测抓错实证与后续切片建议。
- 窗口安全配置（`contextIsolation` / `nodeIntegration` / `sandbox`）与挂件尺寸、
  高度钳制、工作区居中计算等约束落为单测锁定。
- 提示去重能力抽为 `src/toast.mjs` 的 `createThrottle()` 工厂，可注入时钟并单测。

### Changed
- `main.js` 由 930 行降至 556 行，`src/styles.css`（1648 行）按原顺序机械拆为 7 个片段
  （最大 312 行，拼接后与原文件逐字一致）；`src/renderer.js` 由 2092 行降至 1746 行，
  已抽出 9 个渲染/工具模块。
- 提示条、设置合并、IPC 包装、日报、周报、备份与顶栏显示等渲染层逻辑改为
  「依赖注入工厂 + 保留调用接口」，既有调用点零改动。
- 清理死代码：`completedCountOn`、重复的 `WIDGET_SIZE` / `QUICK_ADD_SIZE` 声明。

### Fixed
- 修复打包白名单遗漏 `main/` 目录导致新模块未进 asar 的问题。
- 修复同步冲突提示失效：`conflictToastCache` 在拆分中被误判为死代码删除，而
  `bridge.onSyncConflict` 回调仍在使用，ESM 严格模式下会抛 `ReferenceError`，
  导致「已被另一台设备更新」提示不再弹出；改由 `createThrottle()` 承载去重逻辑。

### 说明
- 本版为内部重构，无数据格式变更、无同步协议变更。

## [2.13.0] - 2026-12-06 · 混合 UI 正式收口

### Added
- 暖纸手账混合皮肤：今日刊头、扁平任务行与分类元信息、`<details>` 已完成分组、展开态去重、字号缩放兼容。
- 手柄新增「隐藏到托盘」一键按钮（复用 `bridge.hideWindow()`），「更多」菜单收敛为「设置 / 退出应用」两项。

### Fixed
- 设置弹窗关闭按钮命中区由 24×24px 扩展到约 40×40px（视觉尺寸不变）。

## [2.12.1] - 2026-12-05 · 日期选择器修复

### Fixed
- 修复任务截止日日期选择弹层空白且无法关闭：按 `monthGridMon` 的对象字段消费月历格，恢复 42 格渲染、选中回写与外部点击关闭。

## [2.12.0] - 2026-11-22 · 发布可信度

### Added
- `scripts/release.js` 发布脚本：预检、干净 worktree `npm ci`、全量门禁、NSIS 构建、
  `release_gate` 双检与发布材料生成；只打印 `git push` / `tag` / `gh release create`，不自动发布。
- `tools/verify-update.js` 本地更新下载验证：在解包副本与隔离缓存上演练，断言
  `UPDATE_DOWNLOADED` 且安装包哈希一致。
- CI 增加发布预检步骤；新增 `doc/05-运维/` 发布检查单。

### Changed
- Windows 发布由手工步骤改为脚本驱动，版本三件套与 tag 缺失在预检阶段拦截。
- 无业务逻辑、数据格式与同步协议变更。

## [2.11.1] - 2026-11-22 · 运行时完整性修复

### Fixed
- 恢复 Electron 运行时 `ffmpeg.dll` 与 `dxcompiler.dll`。v2.11.0 裁剪后，
  无 GPU / 软件渲染环境会出现渲染进程无响应；v2.11.0 已标记为预发布并由本版替代。
- UI 烟测增加 CDP 超时、进度日志与 180 秒看门狗，避免 CI 无输出悬挂。
- CI 改为断言运行时 DLL 存在、仅裁剪 `resources/default_app.asar`，防止再次误删。

### Changed
- 放弃 v2.10.2 引入的运行时 DLL 瘦身；安装包体积回到约 108.6 MiB。

## [2.11.0] - 2026-11-22 · 数据安全闭环

### Added
- 写盘前自动快照；保留最近 10 份 + 每日 7 份。
- 设置页「数据与备份」：立即备份、整份恢复、导入/导出、打开备份目录。
- JSON 损坏时不再静默清空，提供恢复/导出原文件。
- 恢复后自动暂停同步，重新启用时全量拉取。

### Changed
- 新增 `settings.syncPaused` 与 `settings.backup.enabled`。
- 恢复整份快照时 `syncmeta` 清空，避免旧游标造成错误增量。

### Fixed
- 自动备份开关真正生效；关闭后仅手动备份。
- 导入改为摘要 + 二次确认，提示可能清空同步码。
- 恢复/导出前校验恢复点 meta 内文件哈希与大小。
- 同步相关设置写盘失败不再假成功，损坏设置不可被同步写入绕过。
- 恢复/导入期间阻止同步与写盘，避免竞态。
- 同步心跳不再占用最近 10 份业务快照。

## [2.10.2] - 2026-11-21 · 安装包温和瘦身

### Changed
- 打包后移除本应用不使用的 `dxcompiler.dll`（WebGPU/DXC）与 `ffmpeg.dll`（音视频解码），
  以及未使用的 `resources/default_app.asar`。
- 保留 Vulkan / SwiftShader / d3dcompiler / icudtl / 许可证与三语言包，维持 GPU/RDP 兼容。
- 无业务逻辑、数据格式与同步协议变更。

## [2.10.1] - 2026-11-21 · 头部同步按钮收敛

### Changed
- 移除手柄倒数第二个同步按钮：它与设置按钮都打开同一设置弹窗，容易误解。
- 同步配置与状态保留在设置页「多设备同步」；手柄变为展开/隐藏/退出/设置 4 个按钮。
- 产品规格 §12 同步订正头部描述，清理 👁/clickThrough 旧口径。
- 无数据格式与同步协议变更。

## [2.10.0] - 2026-11-21 · 依赖安全升级（Electron 45）

### Changed
- Electron 33 → 45、electron-builder 25 → 26、dompurify 3.4.18；`npm audit` 的 critical/high 清零，
  剩余 6 项 moderate 仅在构建链。
- 安装包体积 75.4 → 113.9 MB（Electron 运行时代际增长）；语言包仍仅中英三个。
- 发布构建必须从干净 worktree `npm ci` 完成；本机混合 `node_modules` 会静默产出旧 Electron。
- 无业务逻辑、数据格式与同步协议变更。

## [2.9.0] - 2026-11-21 · UI P1 视觉与可读性

### Changed
- 手柄 5 个字形按钮改为统一 16px 线性 SVG；点击区保持 24px，拖拽区不变。
- 必要文字对比度提升到 WCAG AA：新增 `--accent-ink`，弱文字改用 `--ink-soft`；装饰性 `--ink-faint` 不再承载必要信息。
- 元信息字号下限统一到 11px；v2.6 缩放块同步。
- 空态改为「没有数据 + 下一步」引导；同步状态增加状态圆点；设置页「收至托盘」文案修正。
- 设置开关去掉系统原生绘制，统一为火漆色。
- 无业务逻辑、数据格式与同步协议变更。

## [2.8.2] - 2026-11-21 · 安装包瘦身与语言包裁剪

### Changed
- 打包仅保留 `zh-CN` / `zh-TW` / `en-US` 三个 Electron 语言包，安装包由 82.7 MB 降至 75.5 MB（-7.2 MB，-8.7%）；解包体积 275→236 MB。
- 打包排除 `src/**/*.test.js`；应用运行时代码与行为不变。

## [2.8.1] - 2026-11-21 · 启动自动同步修复与透明度口径订正

### Fixed
- **启动自动同步失效**：`runSync` / `updateLastSyncAt` 原定义在 `registerIpc()` 内，`bootstrap` 引用时抛 `ReferenceError: runSync is not defined`，导致启动补同步与 30s 周期同步从未建立。已移至模块作用域，并新增 `tools/smoke-boot.js` 启动回归烟测（`npm run smoke:boot`）。
- **透明度文档口径订正**：v2.5.1 曾记载默认透明度改为 0.55，但代码实际一直保持 0.9；经确认以 **0.9** 为准，更新产品规格与挂件设计稿。历史设计稿保留原文并加实现偏差说明。

## [2.8.0] - 2026-11-20 · 同步码多设备同步与部署收口

> v2.6 / v2.7 为未单独发版的内部里程碑，按时间保留在下方，便于追溯。

### Added
- **同步可信度增强**：设置页同步区显示状态机（在线/离线/同步中/已同步·时间/失败）+ 待推送条数；新增「立即同步」按钮；纯客户端冲突检测（快照未确认本地改动、拉取后比对被覆盖项）经 `onConflict` 弹出「X 已被另一台设备更新」（同冲突 60s 去重）；`lastSyncAt` 持久化到 `syncmeta.json` 重启后保留。不动服务端协议、保持 LWW。
- `server-lite/`：零 npm 依赖的 Node 极简同步服务端（单文件 JSON 存储、temp+rename 原子写、请求串行化、记录级 LWW、服务端单调逻辑时钟游标）。
- `src/syncCode.js`：80 bit 同步码生成 / 规范化 / 展示（Crockford Base32，UMD 前后端共用）。
- 设置页「多设备同步」区：服务器地址、同步码、启用 / 生成 / 复制 / 退出；移除邮箱密码账号体系。
- 启动 `syncNow()` + 30s 周期同步 + 在线判断；同步失败不再静默，界面显示原因与最近成功时间。
- 服务端单测、双设备端到端联调与打包版烟测断言。
- **Windows 内网离线部署包**：`npm run pack:sync` → `dist/lightframe-sync-server.zip`，含 `install.ps1`（Node 检测、数据目录权限、计划任务开机自启/崩溃重启、防火墙仅 Private/Domain）、`uninstall.ps1` 与中文 `deploy/windows/README.md`；已解压实测 health + push/pull 可用。
- **SSH 自动部署**：`npm run deploy:ssh -- -Target <IP>`，用专用 ed25519 密钥（`BatchMode=yes`，不经手明文口令）完成 scp 上传、远端解压安装、目标机自检与跨机 health 验证；部署包默认自带 `runtime/node.exe`，目标机无需预装 Node 或调用 winget。
- **外网访问（Cloudflare Tunnel / H3）**：`npm run fetch:cloudflared` 预下载二进制（不入库），`pack:sync` 把 `cloudflared.exe` + `enable-tunnel.ps1` / `disable-tunnel.ps1` 打进包；Quick 模式零配置拿临时 HTTPS 域名（重启会变），Named 模式支持固定域名；`deploy:ssh -EnableTunnel` 一键启用并回显地址。
- **局域网端到端验证**：`tools/verify-lan.js` 用两个独立 `SyncEngine` 走真实 HTTP 验证双向同步 / LWW / 隔离 / 三类记录往返；`--self-host` 可未经局域网网卡 IP 自测（9 项已通过）；`deploy:ssh` 部署末尾自动执行，`-SkipVerify` 可跳过。
- 修复 SSH 远端执行隐患：原用 `powershell -Command -` + stdin，实测 PowerShell 5.1 会在 stdin 开头写入 BOM 导致首条命令无法识别；改为随包分发 `remote-install.ps1`、以 `-File` 执行。
- **局域网部署实测通过**（`192.168.31.32`，2026-11-08）：修复目标机网络位置为「公用」而防火墙规则只覆盖 Private/Domain 导致跨机超时——规则改为覆盖全部 profile 且 `-RemoteAddress LocalSubnet` 限制本地子网；修复重部署时旧 `node.exe` 被进程锁占用导致 `Remove-Item` 失败（先注销任务、释放 8080、带重试删目录，再解压安装）；SSH 远端/本地统一 UTF-8 输出解决中文乱码。最终 `LAN_HEALTH_OK` + `LAN_E2E_OK`，计划任务 `Running`。

### Changed
- `src/sync.js` 的 pull/push 网络失败由静默 `continue` 改为 `onError` 上报。
- 服务端 pull 增量游标改用服务端接收时刻 `_storedAt`，不再混用客户端 `updatedAt` 与服务端 `server_time` 两个时钟域。
- 删除 `src/authClient.js` 及 5 个 auth IPC；`settings.account` 由 `settings.syncCode` 取代，启动时清理历史账号字段。
- **工程治理接入**：`playbook.py adopt` 安装 marker、检查器与中文文档骨架；`AGENTS.md` 落地本地分支、版本与门禁约定。
- **文档迁移**：SPEC / PLAN / 设计稿迁入 `doc/` 中文序号目录；账号制云同步验收矩阵移入 `doc/08-历史归档` 并标注废弃。
- **版本三件套收口**：`package.json`、`VERSION`、`CHANGELOG.md` 对齐 2.8.0。

### Fixed
- **首屏入场动画卡在 `opacity:0`**：`body.ready` 原仅靠双重 `requestAnimationFrame` 添加，后台/隐藏窗口下 rAF 被节流导致 `.reveal` 内容永不显示；新增 `setTimeout` 兜底，保证 `ready` 始终生效。
- 修正 README 的 `task-desktop/` 错误路径、过期测试数与数据文件数。
- 修正 `cleanup.test.js` 中已迁移的规划文档路径。

## [2.7.0] - 2026-11-06 · Markdown 富文本（内部里程碑，未单独发版）

### Added
- 任务备注与日志支持 Markdown 渲染（markdown-it + DOMPurify 双层净化，禁用原始 HTML；链接强制 `target=_blank rel=noopener noreferrer`）。
- 编辑区「预览 / 编辑」切换，默认源码态；任务列表显示备注首行渲染结果。
- 前端视觉：衬线标题、火漆列表记号、链接下划线、代码块贴纸、引用左侧火漆规。

### Fixed
- `renderMarkdown` 调用补 try/catch，渲染失败降级纯文本，不拖垮 IPC 桥接。
- 预览容器限高可滚动；预览切换复用渲染逻辑，避免重复实现。

## [2.6.0] - 2026-11-06 · 本地增强包（内部里程碑，未单独发版）

### Added
- 自动更新：electron-updater + GitHub Releases（publish 指向 `turnarond/lightframe-worklog`），设置页显示版本号与「检查更新」。
- 原子写入：store 改为 temp + rename，防止半写损坏。
- 界面字号缩放；字体改为本地自托管，移除 Google Fonts 外链。
- 挂件：穿透态可拖手柄、自定义日历（禁手填）、壁纸态背景区分、标题加粗、弹窗入场。

### Fixed
- 安装版启动默认穿透导致整窗不可点击；启动强制可交互并提供托盘逃生口。
- 首屏 init 断链导致空白；写盘失败不再谎报成功；删除可撤销；设置字段不丢失。

## [2.5.1] - 2026-11-02 · 每日待办提醒合并 + 挂件壁纸态

### Added
- 设置页「外观 → 面板透明度」滑块（0.2–1.0，拖动实时预览，默认 0.55），面板亮度/透明度现在可调。

### Changed
- **每日待办提醒合并为单条**：原「日报 17:30」「到期 09:00」两套合并，每天 17:00–21:59 每小时一次，22:00 后停；移除对应设置项。`widget.opacity` 默认 0.9 → 0.55。

### Fixed
- **收起面板后界面「消失」**：原收起态会强制开启 OS 鼠标穿透，半透明面板看似消失；现穿透与展开/收起解耦，仅由 👁 按钮控制。

## [2.5.0] - 2026-11-01 · 月历对齐修复 + 密度 B

### Fixed
- **月历错位（P0）**：`monthGrid` 是周日起，渲染层用「行内旋转」硬转周一，遇到 1 号为周日的月份（如 2026-11）会把 11/01 排到 11/02–11/07 之后。新增 `TM.monthGridMon()` 直接按周一为首生成 42 格，首行正确为 `10/26–10/31 + 11/01`，11/02 另起一行。
- **展开态选中日不高亮**：原来按 `viewDay` 判断、点击却写 `filterDate`，改为按 `filterDate` 高亮。
- **点相邻月灰格会误筛选**：现在点击灰格自动跳到该月再筛选，不再留在原月。
- **速记日期框不同步**：收起态点某天后，`#qa-date` 同步为该日（`syncQuickDate`），新增任务不再让人以为没记上。
- **月历随 Tab 消失**：`#panel-cal-slot` 从「任务」视图移到 `.app-main` 底部，日报/周报 Tab 下也能看到「月历 · 参考」。

### Changed
- **月历密度取 B**：`《.w-cell》` 统一 `height:32px`（不再用 `aspect-ratio:1:1`），6 行约 210px，比原正方形矮约 70px；收起态与展开态一致。
- 日历格补 `aria-label`（如「11月1日，2 项待办」），读屏可用。

## [2.4.0] - 2026-11-01 · 任务优先布局（UX 重排）

### Changed
- **速记条提到全局最顶部**：`#quickadd` 从「任务」Tab 内移出，收起/展开两种形态下都位于手柄正下方，创建任务成为第一眼可见的主要动作。
- **日历降级**：挂件主区改为「任务列表在前、周导航在最后」；展开态把整月月历下沉到任务列表之后的「月历 · 参考」卡片，不再压在界面上方。
- **收起态速记默认记在当前查看日**：未填截止日时自动落到 `viewDay`，避免新任务因无日期而从挂件列表消失。
- **空间随之自适应**：主区 `flex:1`，任务列表填充剩余高度，周导航贴底；速记条在挂件内收紧内边距、隐藏次要提示。

### Fixed
- 展开/收起时月历节点在「挂件主区」与「面板底部槽位」之间移动，展开以持久化状态启动时也会正确归位，避免月历被隐藏的挂件主区带走。

## [2.3.0] - 2026-11-01 · 前端口碑评审修复（P0/P1/P2）

### Changed
- **默认不再穿透**：首屏挂件以「可交互」姿态出现（`widget.clickThrough` 默认 `false`），消除「打开却点不动」的首屏陷阱；若已是穿透态，启动时给一次提示「点手柄 👁 切回可交互」。
- **退出二次确认**：手柄 ✕ 与设置「退出应用」均先确认，避免误触退出。
- **穿透态下展开面板始终可交互**：`body.ct-mode` 仅冻结挂件主区，`#w-panel` 保持 `pointer-events:auto`。
- **展开时上下文连贯**：收起态选中的日期会带入展开面板「任务」Tab 的筛选。
- **收起态周格收矮**：本周 7 格不再强制正方形（`height:30px`），降低贴墙挂件高度。
- **中文字体回退栈**：`--display` 补 `Noto Serif SC / STSong / SimSun`，`--body` 补 `Hiragino Sans GB`，跨平台标题气质更一致。

### Added
- 月历新增「今天」快捷按钮，翻月/翻周后一键回到今天。

### Fixed
- **清理死 CSS**（约 170 行）：移除已删除的 `app-head`/`seal`/`head-date`/`head-actions`/`head-clock`、旧「任务 Tab 月历」`cal-*`/`day`、冗余 `.w-cell.has::after`，并把失效的窄屏媒体查询改到仍用元素。
- **挂件列表材质统一**：`.w-task` 复用面板 `.task` 的纸片 token（白底/描边/阴影/hover 抬升）。
- **隐藏到托盘反馈**：隐藏后 toast「已隐藏到托盘，点托盘图标可唤回」，避免误以为已退出。

## [2.2.0] - 2026-11-01 · 挂件交互与可达性修复

### Added
- 手柄成为唯一控制栏，新增「隐藏到托盘」(`window:hide`) 与「退出应用」按钮，解决挂件无最小化/关闭入口的问题。
- 设置新增「复位挂件位置」（居中并清空保存坐标，`widget:resetPosition` IPC），避免拖出屏幕后找不回。
- 单月历：移除「任务」Tab 内的重复月历，全挂件统一由挂件主区月历做日期筛选。

### Changed
- 月历周起始统一为**周一**（此前挂件主区为周日、任务 Tab 为周一，不一致）。
- 收起态月历改为**仅显示本周 7 天**（标题显示周区间，如 `10/26 – 11/01`）；展开态仍为整月 6×7。
- 收起态点某天**就地切换下方列表到该天**（列表标题显示所选日期），不再强制弹开面板；双击某天仍以该天为截止日新建。
- 移除展开面板内冗余的 `app-head`（品牌/时钟/置顶/设置），与手柄去重，消除双重标题栏。
- 穿透开关改为二态图标（👁 穿透中 / ✋ 可交互），降低"点不动以为坏了"的困惑。

### Fixed
- 修复有任务日圆点不显示的问题（渲染层用 `<span class="w-dot">`，补上对应样式）。

## [2.1.0] - 2026-11-01 · 日报/周报智能摘要（#3，离线启发式）

> #3 落地方案：**内置启发式（离线）**，不联网、零依赖，契合「单机单用户、不做云同步」边界。大模型方案留作备选。

### Added
- `report.js` 新增纯函数 `buildDailySummary` / `buildWeeklySummary`：以「已完成任务 + 日志」做确定性拼装，自动产出可读摘要（完成数、类目分布、高优先级点名、进展/风险/计划拼接）。
- 日报/周报新增「智能摘要（自动生成）」卡片，实时跟随任务与日志刷新。
- 一键复制的日报/周报文本开头自动带上该启发式摘要段落。

### 边界
- 不引入联网、不接大模型；纯本地规则拼装，输出确定性、可复现。

## [2.0.0] - 2026-11-01 · 桌面挂件形态（Major）

> 形态级 pivot：应用整窗从「窄条工具」变为「半透明桌面挂件」，改写 `SPEC §1` 产品定位。

### Added
- 桌面挂件形态：Electron 窗口 `transparent + frame:false + alwaysOnTop + skipTaskbar`，玻璃拟态（模糊 + 半透明暖纸底色）、圆角无边框、可拖拽
- 迷你月历（6×7）为主视图：今日高亮、有任务日带圆点；单击某天展开面板并筛选该日，双击某天以该天为截止日新建任务（草稿态，取消未填则丢弃）
- 今日任务列表：优先级色点 + 标题 + 详情标记；双击任务打开详情编辑（复用 v1.1.0 弹窗）
- 折叠面板：点「▣」展开/收起原「任务 / 日报 / 周报」三 Tab（展开时窗口自动增高、穿透自动关闭）
- 顶部手柄：`HH:MM` 实时时钟、穿透开关、展开/收起、设置入口
- 设置项落盘：`widget.opacity`(0.4–1.0)、`widget.blur`、`widget.clickThrough`(默认开)、`widget.expanded`、上次停靠坐标
- 新增纯函数 `TaskModel.monthGrid`（单测覆盖跨月/跨年补位）

### Changed
- 默认 `alwaysOnTop` 改为 true（挂件常驻最前）
- `DEFAULT_SETTINGS` 新增 `widget` 配置块（`store.js` / `renderer.js` 同步）

### Fixed
- 双击任务行打开详情编辑（v1.1.0 已有「✎」按钮，本次补充双击入口）

## [1.1.0] - 2026-11-01 · 分批第一批

### Added
- 任务详情编辑：任务行「✎」打开详情弹窗，可改标题 / 分类 / 优先级 / 截止日（可留空）/ 详细信息；删除也可在弹窗发起
- 任务模型新增 `details` 字段（多行文本），保存走不可变 `updateTask`
- 详情编辑器：回车自动在换行处加 `· `，空圆点行再回车结束列表，保存自动清洗空行
- 任务行显示详情首行预览
- 顶栏实时时钟（`HH:MM`，每秒刷新）

### Changed
- 明确「创建任务可无截止日」为产品行为（模型原本即支持）

### 范围说明
- #1 桌面日历形态（半透明挂件）与 #3 大模型日报生成已对齐方向，列入 Next-Version，本期未做

## [1.0.0] - 2026-10-31

- 初始版本：速记（主界面 + 全局快捷键速记窗）、任务分组与排序、迷你月历、日报 / 周报聚合与一键复制、提醒、设置（分类 / 提醒 / 自启 / 收托盘 / 快捷键）、单实例常驻托盘、离线单机存储
- 修复交付前缺陷：速记窗 CSP、快捷键可在设置内修改、速记窗失焦隐藏误伤下拉、托盘左键响应、提醒轮询对齐 60s
