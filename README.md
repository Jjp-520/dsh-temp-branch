# dsh-temp-chat

在**已经开始的对话里**开一个临时旁支：浮在右栏、不进侧栏列表、不写会话历史、关掉即销毁。

- 设计文档：`docs/2026-11-29-temp-chat-design.md`
- 实现计划：`docs/plans/2026-11-29-temp-chat-plan.md`

## 状态

| 部分 | 状态 |
|---|---|
| Host：隔离、生命周期、RPC、文件清理 | 已实现，单测覆盖 |
| 客户端：按钮、资源、右栏 tab、嵌入式会话 | 已实现，**未在运行中的 DSH 上验证** |
| 完整聊天界面 | 复用官方 `conversation.content`（embedded），不自绘 |

单测：10 个测试文件 / 38 条用例，全部通过。运行方式：

```powershell
Get-ChildItem tests\*.test.mjs | ForEach-Object { node $_.FullName }
```

（不要用 `node --test`：本机沙箱禁止 node 以 piped stdio spawn 子进程。）

## 安装

```powershell
dsh plugin --profile desktop add link:D:\dsh_test\dsh-temp-chat
```

装完**必须重启 DSH**（新 bundle 不会热加载）。

## 用法

1. 打开任意一个已有对话；
2. 会话头部点「临时」；
3. 选「带上下文（最近 6 轮）」或「不带上下文」；
4. 右栏浮出临时对话，正常聊；
5. 再点「临时」→「关闭当前临时对话」，或直接退出 DSH——不留记录。

## 重启后要验证的四件事

1. **按钮出现**：会话头部有「临时」；若是灰的，说明 host 自检没过，看日志里的 `[temp-chat]`。
2. **能开**：点「带上下文」后右栏出现浮窗，且**能发消息、能看到回答**（这一步验证 `sessionController.create` 与 `sessions.retain` 的签名是否正确）。
3. **不进列表**：左侧会话列表数量不变。
4. **关掉无残留**：
   ```powershell
   powershell -NoProfile -File scripts/measure-baseline.ps1 > before.json
   # 开一个临时对话、聊两句、关掉
   powershell -NoProfile -File scripts/measure-baseline.ps1 > after.json
   ```
   判据：`sessionsDirs`、`tempArtifacts`、`projcacheEntries`、`workspaceTempIds` 四项一致（`sessionsBytes` 会因当前对话本身增长而变化，只看趋势）。

## 已知未验证点

- `sessionController.create({ sessionId, cwd })` 的真实签名；
- `sessions.retain()` 接受非子代理地址时的行为；
- `renderFactorySlot('conversation.content', …, { slots })` 的 props 形状；
- `openResource(address, { destination: 'float' })` 在 rc.5 是否支持（不支持会退化为普通停靠）。

任何一条不成立，插件都会 fail closed（按钮变灰或报错），不会假装工作。
