# 2026-12-18 settings 写盘竞态修复 独立评审证据

- reviewer_type: ai-independent
- reviewer_context: independent
- date: 2026-12-18

## 验证了什么

独立评审席（独立会话，只读）对 `c9db94d`（`fix(store): 串行化同路径写盘并唯一化临时文件`）做实质评审，未修改任何文件。评审依据：`git show c9db94d`（3 文件：`src/store.js` +35/−6、`src/store.test.js` +27、变更卡 +45，无夹带）、`src/store.js:124-151` 逐行、`main/ipc-data.mjs:41-65`、`main.js:328-339`。实测：`node --test src/store.test.js` 连跑两次 34/34；`npm test` 439/439；`npm run test:release` 83/83。

- **根因**：栈 `settings:save → persistSettingsStrict → save → writeJson`；旧实现并发写共享固定 `<file>.tmp`，先 rename 者吃掉临时文件，后 rename 者失败。RED 复现了同一机制的另一 errno（`ENOENT ... rename settings.json.tmp -> settings.json`）。
- **对症性**：删除共享资源（唯一 tmp 名）+ 同目标排序；错误仍如实抛出（`ipc-data.mjs:57-60` 回滚内存并 rethrow），未吞异常、未盲目重试或加 sleep。
- **串行化实现**：`prev.then(job, job)` 保证同路径单 job 在跑且前一失败不阻塞后续；队尾条件清理无泄漏；无死锁、无未处理 rejection。未发现实现缺陷。
- **多实例**：`<file>.<pid>.<seq>.tmp` 跨进程唯一；rename 失败会 unlink 清理。
- **测试质量**：patch 打在 `fs.promises` 同一对象上，失效时 `maxInFlight` 断言会红不会空过；每用例独立 mkdtemp；旧实现实测必红。

## 风险点

- **【中】EPERM 归因未实证**：RED 是 ENOENT；外部句柄（杀毒/索引器/同步盘）导致的 EPERM 无有界退避，可能复发。
- **【中】新错误分支缺测试**：`catch → unlink → throw` 与「失败后续写」在评审时点未覆盖（已按条件补测）。
- **【中】版本/文档不一致**：CHANGELOG `[2.21.0]` 缺本修复条目；2.21.0 曾用旧构建验证，tag 前必须重建重验（R25）。
- **【低】崩溃残留 tmp**：writeFile 与 rename 之间被杀会留下唯一名 tmp，无启动清理。
- **【低】`settings:save` 回滚竞态**（既有）：失败回滚可能覆盖另一个已排队保存的内存态。

## 结论与整改

- 结论: 有条件通过（条件：① CHANGELOG 补 Fixed 条目并重建发布产物、重跑打包版 smoke、回填变更卡；② 补两个最小测试：首个写失败后第二个写仍成功、rename 失败后无 .tmp 残留；③ 回填评审记录并跑 `check_review_evidence.py --require-second` 与 `check_change_card.py`；④ 建议另立技术债：EPERM/EBUSY 有界退避、启动清理陈旧 tmp、`settings:save` 回滚竞态）
- 整改结果：条件 ②③ 当场执行；条件 ① 在合入 `release/v2.21.0` 后重建发布产物时执行；条件 ④ 记为技术债。
