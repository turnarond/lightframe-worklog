# Change Card: 2026-12-18-settings-write-race

- 日期: 2026-12-18
- 负责人: 闫朝东（AI 代理执行）
- TDD 深度: tdd:中（写盘并发属业务分支/持久化风险类；最小黑盒测试：并发保存全部成功、写入不重叠、最终内容为最后一次写入）
- 基线冻结: `release/v2.21.0` `f8c51ce`（`npm test` 438/438 可复现）

## 问题与影响

- 并发保存同一 JSON 文件时 `writeJson` 共享固定临时文件名 `<file>.tmp`，随后各自 `rename`。
- 实锤证据（v2.21.0 发布构建 UI 烟测 9761）：
  `Error: EPERM: operation not permitted, rename '...\settings.json.tmp' -> '...\settings.json'`，
  栈：`src/store.js:127 writeJson` ← `store.js:227 save` ← `main.js:330 persistSettingsStrict` ← `main/ipc-data.mjs:56`。
- 影响真实用户：设置保存可能失败（提示「saveSettings 调用失败」），并发写还可能互相覆盖内容。

## 设计决策

- `writeJson` 按目标路径串行化（进程内 Promise 队列，按路径隔离，队列尾部完成后清理，避免 Map 无限增长）。
- 临时文件名唯一化：`<file>.<pid>.<序号>.tmp`，避免两个写者共用同一临时文件（也覆盖同机多实例场景）。
- 不改数据格式、不改 IPC 协议、不加全局锁；读路径不动。

## 验收判据

- 新增测试：同路径 8 个并发 `save` 全部成功；`fs.promises.writeFile` 的最大并发为 1；最终文件内容等于最后一次写入；无 `.tmp` 残留。
- `npm test` 全过（438+1）、`npm run test:release` 83/83、`smoke:boot`、打包版 `smoke` 全 PASS。

## 测试证据

- RED：`node --test src/store.test.js` → 33/34，新用例失败：
  `Error: ENOENT: no such file or directory, rename '...\settings.json.tmp' -> '...\settings.json'`
  （`src/store.js:127 writeJson` ← `store.js:227 save` ← `Promise.all (index 2)` ← `store.test.js:147`）。
  与发布烟测的 EPERM 同根因：并发写共享同一临时文件并互相 rename。
- GREEN：`node --test src/store.test.js` 34/34；`npm test` **439/439**；`npm run smoke:boot` PASS；打包版 `smoke` 待回填。
- 评审补测：①「前一个写失败不阻塞后续写」；②「rename 失败时清理临时文件并如实抛错」。旧实现实测 33/36（3 红），修复后 **36/36** 全绿。
- 结果: PASS（`node --test src/store.test.js` 36/36、`npm test` 439/439、`npm run smoke:boot` PASS）
- 打包版烟测：发布构建连续 3 次（端口 9761/9762/9763）全部 PASS，均 `PASS 无 console.error`（修复前同一流程在 9761 实锤 EPERM）。

## 文档影响

- 无用户文档变更；CHANGELOG 随 v2.21.0 记录（内部修复）。

## 评审记录

- reviewer_type: ai-independent
- 证据: `doc/03-设计/reviews/2026-12-18-settings-write-race评审.md`
- 验证了什么: `git show c9db94d` 只含 3 个文件无夹带；根因机制与 RED（ENOENT rename 共享 tmp）同源；串行队列在失败后继续、队尾清理不泄漏、无死锁/未处理 rejection；唯一 tmp 覆盖多实例；并发测试确定性且错误实现下必红（旧实现实测 33/36，修复后 36/36）。
- 风险点: EPERM 的外部句柄来源未实证、无有界退避；新增错误分支已补测试；崩溃残留 tmp 无启动清理；`settings:save` 回滚与并发保存的内存态竞态（既有）。
- 结论: 有条件通过（条件：CHANGELOG 记录并重建发布产物重跑烟测；补两个最小测试；回填评审记录；退避重试/启动清理另立技术债）

## 发布/部署影响

- 修复后 v2.21.0 发布构建可重跑；无数据迁移。
