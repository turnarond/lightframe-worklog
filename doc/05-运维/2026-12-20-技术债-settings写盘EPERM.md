# 2026-12-20 技术债：settings 写盘 EPERM

## 现象

打包版 UI 烟测偶发 `FAIL 无 console.error`，原文：

```
[光影] saveSettings 调用失败 Error: Error invoking remote method 'settings:save':
Error: EPERM: operation not permitted, rename
  '...\lw-smoke-ui-<pid>\settings.json.<pid>.<seq>.tmp' -> '...\settings.json'
```

## 已完成的处置（v2.21.0）

1. 同路径写盘串行化（`src/store.js` 的 `enqueueWrite`），消除进程内并发 rename。
2. 临时文件名唯一化（`<file>.<pid>.<seq>.tmp`），消除多写者共用临时文件。
3. rename 对 `EPERM/EBUSY/EACCES` 做有界退避重试（5 次，20ms 递增）。
4. 失败时清理临时文件并如实抛错。

修复后 TDD：store 测试先红后绿；全量 491/491。

## 证据与结论

- 唯一临时名 + 串行写之后，构建烟测仍偶发 EPERM（每次复跑通过）。**推断（未实证）**：剩余失败可能不是逻辑竞态，而是 Windows 上目标文件被外部进程瞬时持锁（杀毒/索引器/同步盘）或跨进程 rename 竞争；目前没有句柄级证据，尚不能排除其它原因。
- 影响：保存失败会提示并回滚内存，数据文件因原子写不会损坏；不丢已有数据。
- 当前重试预算约 300ms，多数瞬时锁可覆盖。

## 未解决项（建议单独立项）

- 更长的有界指数退避（例如 1–2 秒上限），需用真实失败日志校准，避免盲目加长。
- 启动时清理陈旧的 `<file>.*.tmp`（崩溃残留）。
- settings 保存去抖/合并，降低写频率（需评估退出时丢写风险）。
- 把应用数据目录加入杀软排除（需用户/管理员操作，不由应用代做）。
- 跨进程文件锁（同机多实例场景，当前单实例运行，风险低）。
- `settings:save` 失败回滚与并发保存的内存态竞态（既有债务，见 2026-12-18 写盘竞态评审）。

## 建议

在仓库 Issue 中登记「技术债」标签（需推送授权）；在根因被外部手段确认前，不再改动重试策略。
