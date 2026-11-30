# 交接：temp-chat 当前状态与待办（2026-11-30 12:58）

来源：临时会话 `tchat_1a2cb135-77…`（12:52 完全重启后，点「临时」验证通过）
目的：把这一轮结论与剩余事项带回主对话。

## 一、已确认可用（有证据，不是推测）

- **带上下文跑通**：本临时会话 id 为 `tchat_1a2cb135-…`；首条消息即 `session.append` 写入的「以下是此前对话的记录…」块；模型能接着上文回答 → `surfaceOp: 'append'` 语义正确。
- **host 是新代码**：进程启动 `12:52:56` 晚于源码写入 `12:50`；「带上下文功能尚未实现」的拒绝逻辑已不在源码。
- **接口一一对应**：客户端 `/open` `/close` `/close-all` `/status` ↔ host 同名四个；死接口 `/rect/get` `/rect/set`、`readRects/writeRects`、启动标记、多余 `fs` 导入已删。
- **关闭时收起右侧栏**：保留。
- **测试**：`dsh-temp-chat` 下 9 个测试文件 / 43 条用例全绿（沙箱内用 `node <文件>` 逐个跑，`node --test` 会 EPERM）。

## 二、待办（按建议顺序）

1. **启动清扫残留 `tchat_` 会话（建议先做）**
   - 证据：`~/.dsh/sessions` 下已有 **79** 个 `tchat_*` 目录、79 个 `session.v4.jsonl.zstd`、约 **326 KB**，最早 `08:36`。
   - 现状：只靠「客户端加载时 `/close-all`」兜底，没走到加载流程就漏。
   - 做法：插件 ready 后列出本 workspace 的 `tchat_` 会话，非本进程活跃的一律 release + 删除；顺手删掉 `DSH_HOME` 下遗留的 `temp-chat-boot.json`、`temp-chat-rects.json`（旧代码产物，现已无用）。

2. **关闭时能否真正取消审批（I1）**
   - `cancelApprovals` 这条路径一直没核实官方 API 是否存在。需在 rc.5 上实测；验证不到就改成 abort turn signal，并把结论写进 ledger 的 ruling。

3. **部分关闭状态（I3）**
   - `stop` 成功但 `release` 失败时没有中间态：现在报 `cannot-verify-release`，但会话可能仍在内存/磁盘。需要建模或至少明确回滚。

4. **端到端装配测试**
   - 现在全是单元级（lifecycle / context / rpc / files / messages / release / ids / isolation-b / manifest），缺一条 `open → append → close` 的整链用例。

## 三、不要重做的事（已按用户要求回退）

- 拖出侧栏自动收起 —— 副作用是「点临时没面板」的最大嫌疑，不做。
- 面板内「加载失败红字」与「3 秒自动关空标签」 —— 同上，一起回退。

## 四、已知限制（写在纸上，别当 bug 查）

- 临时会话与主会话之间没有跨会话写消息的 API：`session.append` 只作用于本会话处理器。要把结论带回主对话，目前只能靠文件 + 一句指路（就是这份文档）。

## 五、四项待办的完成情况（2026-11-30 13:10）

1. ✅ 启动清扫：新增 `src/host/sweep.js`（6 条测试），RPC 就绪后清扫非活跃 `tchat_` 会话，并删除 `temp-chat-boot.json` / `temp-chat-rects.json`。
2. ✅ 审批取消（I1）：核实 `ApprovalService` **没有 cancel**；审批随回合 signal 中止为 `cancelled`。已删除假的 `cancelApprovals` 路径。
3. ✅ 部分关闭（I3）：`stop/release/detach` 各自独立执行并记录 `steps`，失败返回 `closed:false` + 全部原因；客户端区分“已停止未释放”与“完全没关”。
4. ✅ 端到端测试：`tests/e2e.test.mjs`（4 条）串起 isolation + lifecycle + context + rpc，覆盖 open→seed→close、fresh 模式、seed 失败回滚、隔离可逆。

当前：**11 个测试文件 / 55 条用例**全绿。
