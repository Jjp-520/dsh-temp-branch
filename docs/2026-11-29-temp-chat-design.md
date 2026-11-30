# 临时对话插件（dsh-temp-chat）设计文档

- 日期：2026-11-29
- 状态：**待批准**（批准后才进入实现计划）
- 目标 DSH 版本：0.2.2-rc.5（Desktop，`web` profile 同样适用）
- 参考实现：`dsh-incognito-chat@0.1.0`（已装，但其附件层在 rc.5 上不兼容）

---

## 1. 背景与意图

DSH 的每个会话都是事件溯源的持久日志，且全部出现在左侧会话列表里。用户的真实痛点不是"隐私"，而是**一次性对话把侧栏塞乱、把磁盘塞满**。用户明确说过：

> "我就是想做成 gpt 那种视图里面不留（不然侧栏会比较杂乱）"

参考对象是 ChatGPT 的 Temporary chat：不进历史、不用于训练，但**服务端仍保留最多 30 天**。本插件不承诺"服务端无痕"，只承诺**本地不留档、侧栏不出现**。

已有的 `dsh-incognito-chat` 解决的方向对，但形态不合：它只能在**新建对话页**开启，用户想要的是**在已经聊到一半的对话里随时开一个临时旁支**，以浮窗形式存在，关掉即销毁。

---

## 2. 目标

| 编号 | 目标 |
|---|---|
| G1 | 在**任意已开始的会话**里，一键开一个临时对话 |
| G2 | 开的时候可选**带 / 不带当前上下文** |
| G3 | 临时对话**不出现在左侧会话列表** |
| G4 | 临时对话**不写入 `~/.dsh/sessions`** |
| G5 | 关闭即销毁：停回合、释放 agent、清内存，**主会话零新增** |
| G6 | 以**浮窗**出现（可直接拖动/缩放），可**拖回右栏**停靠 |
| G7 | 浮窗位置与尺寸**按会话记住** |
| G8 | 退出 DSH 自动消失，不残留 |

---

## 3. 非目标

| 不做 | 原因 |
|---|---|
| 服务器端无痕 | 请求仍发给模型服务商，保留策略由服务商条款决定 |
| 撤销工具副作用 | 文件被改就是被改，回滚是另一个量级的工作 |
| 拖到 DSH 窗口外的独立系统小窗 | 需要 Electron 主进程创建 `BrowserWindow`，客户端插件做不到 |
| 在同一会话里"聊到一半就地转临时" | 违反 DSH 的日志不变量（见 §5） |
| 附件上传 | 兼容性风险最高（现有插件的附件层就挂在 rc.5 上），第一版不做 |
| 跨会话搜索/导出临时对话 | 与"不留档"直接冲突 |
| 转为正式会话（保存下来） | 关闭即不可恢复；第一版不做，空状态文案必须写明 |

---

## 4. 反目标（出现即判定失败）

- 关闭临时对话后，`~/.dsh/sessions` 下**文件数量或字节数有任何增加**；
- 关闭后主会话的会话日志**事件数增加**；
- 左栏会话列表**出现**临时对话条目；
- DSH 崩溃/强退后，`workspace.json` 或 sessions 目录里留下临时会话 id 或文件；
- 关闭时释放失败，但界面**显示为已关闭**（假装删干净）。

---

## 5. 约束

1. **日志不变量**：`docs/architecture.zh.md:134` 规定"模型可见即已记录"——每个模型请求都必须能从会话日志重建。所以临时内容**不能插进已有会话的日志中间**，只能是一个**独立的派生会话**。
2. **只有经 agent-loop 发布的会话才会持久化**（`docs/architecture.zh.md:171`）——这是 A 方案（真内存会话）的理论依据，但**必须在 rc.5 上实测**（见 §8）。
3. **ds 接口漂移**：rc.5 里 `tools.dispatchScheduledExecution` 已不存在（全库 0 命中），`dsh-incognito-chat` 的附件层正是死在这里。本插件**不碰工具分发**，也不做附件。
4. **浮层层级**：右栏浮动面板的层级低于菜单与对话框，浮窗可能被菜单压住。已与用户确认接受。
5. **插件边界**：客户端插件不能读别的插件的 DOM/样式，只能通过插槽与公开服务。

---

## 6. 方案比较

### A. 真内存会话 + 浮动面板（推荐）

临时会话的持久化被包装成内存实现，`list()` 里根本不出现，磁盘零写入。UI 用右栏的 tab + 浮动面板。

- ✅ 同时满足 G3/G4/G5，最干净的形态；
- ⚠️ 依赖 §8 的 V1 验证：seeded 会话若被自动发布落盘，则 A 不成立。

### B. 落盘但隐藏 + 浮动面板（兜底）

照常落盘，但在 `sessionPersistence.list()` 层过滤掉临时 id，侧栏不显示；关闭时删除对应目录。

- ✅ 几乎不碰内部接口，rc.5 上一定能跑；
- ⚠️ 关闭前的这段时间磁盘上确实存在；崩溃可能留残留（需要启动清理）；
- ⚠️ "关闭即删"要自己删文件，且要处理锁文件。

### C. 临时子代理（不选）

用 subagent 承载临时对话。

- ✅ 天然独立、不写父会话；
- ❌ 子代理的流式/工具卡片/追问体验远不如真会话；默认不共享父上下文；要做"带上下文"还得额外 seed。
- 结论：体验对不上用户预期，放弃。

**选择：先按 A 做验证；A 不成立则自动退到 B。** 两者的 UI 层完全相同，只有隔离层不同，因此可以做成同一份实现里的两个 `IsolationMode`。

### 6.5 决策记录（已与用户确认）

| 决策 | 结论 | 理由 |
|---|---|---|
| 带上下文的语义 | **一次性快照**（打开时取最近 N 轮） | 简单、可预期；不订阅主会话，不做去重续接 |
| 权限/审批策略 | **沿用主会话**（同一工作区、同一策略） | 用户要求"顺手"；浮窗内显示当前权限模式 |
| 模型选择 | **沿用当前默认模型，浮窗内不切换** | 减少 UI 与状态复杂度 |
| 子代理/后台任务 | **禁止**，并让失败**可读** | 子会话是普通 id，会落盘并出现在侧栏，直接破功 |
| "不留记录"的范围 | **全通道**：sessions + 投影缓存 + workspace.json + 请求日志字段 | 只有 sessions 干净不算数（见 §7.2） |
| 并发 | **单实例**：一个主会话同时只一个临时对话，再点聚焦已有 | 状态模型简单 |
| 页面刷新 | **视为关闭并强清** | 避免留下无人可见、仍在烧 token 的后台会话 |
| 浮窗位置记忆 | **按父会话 id 记** | 临时 id 关闭即销毁，按其记永远不会命中 |
| 重启后的残留 tab | **视为失败，客户端剔除** | 指向已死会话的空标签属于"假装还在" |
| 与 `dsh-incognito-chat` | **卸载它**，本插件独立实现 | 它在 rc.5 上已不可用；两者会争抢同一层持久化包装 |
| 转为正式会话 | **不做** | 空状态文案写明"关闭后不可恢复" |

---

## 7. 详细设计

### 7.1 组成

```
dsh-temp-chat/
├─ package.json          # dsh.bundle + dsh.client
├─ cordis.patch.yml      # 插入插件行
├─ src/host/plugin.js    # 装配：持久化包装、RPC、清理
├─ src/host/isolation.js # A/B 两种隔离实现
├─ src/host/lifecycle.js # 创建 / 关闭 / 释放
├─ src/host/context.js   # 上下文快照（带上下文模式）
├─ src/client/client.js  # 按钮 + tab 类型 + 浮窗 UI
└─ docs/                 # 本文件
```

host 与 client 通过两条 RPC 通信（沿用 `connection.fetch.register`，路径 `/api/temp-chat/*`）：

- `POST /api/temp-chat/open` → `{ mode: 'with-context' | 'fresh', turns?: number }` → `{ sessionId, tabId }`
- `POST /api/temp-chat/close` → `{ sessionId }` → `{ closed: boolean, reason?: string }`

### 7.2 隔离层

**A 模式**

"零落盘"指**全通道**，不只是 `sessions` 目录。参考实现（`dsh-incognito-chat`）为下列四处各打了补丁，本插件沿用同一思路并补齐：

1. **会话持久化**：在 `ctx.inject(['sessionPersistence'])` 里包装：
   - `create` / `open` / `stat` / `list` / `export` 对 `tchat_` 前缀走 `MemoryPersistence`，其余透传；
   - 包装**可逆**（`ctx.effect` 返回 restore），带幂等标记，避免重复包装；
   - 内存实现需支持：追加事件、按 seq 读回、`list()` 返回空、`dispose`，并订阅 `session/event` 把实时事件收进内存缓冲、在 `session/disposed` 时关闭缓冲。
2. **投影缓存**：包装 `sessionProjectionCache.put`，`tchat_` 会话直接跳过（否则标题/用量会写进 `~/.dsh/storages/session_projcache/`）。
3. **工作区记录**：`workspace.json` 必须登记会话 id 才能发消息；因此要做**可逆包装**——打开时登记，关闭时摘除；崩溃残留由启动清理兜底。
4. **请求日志字段**：拦截 `session-log-deepseek` 的额外字段提供者，`tchat_` 会话不给请求附带会话日志字段。

**B 模式**

- 会话持久化照常，但包装 `list()` 过滤 `tchat_` 前缀；
- 投影缓存同样过滤，避免隐藏会话在 `storages/` 留条目；
- 关闭时删除会话目录（先确认无锁）；启动时清理残留。

### 7.3 打开流程

1. client 点「临时」→ 弹出模式选择（带上下文 / 不带；带上下文时可调轮数，默认 6）；
2. client 调 `open` RPC；
3. host：
   - 分配 `tchat_` id；
   - 若带上下文：**一次性快照**——读当前会话最近 N 轮的 user/assistant 文本，构造 seed 事件（不复制工具结果，不订阅后续变化）；不带则 seed 为空；
   - 工作区、预设、模型、权限策略全部**继承主会话**（不新建配置）；浮窗内显示当前权限模式，不提供模型切换；
   - 安装子代理守卫：父会话是 `tchat_` 时拒绝 `subagents.startActivation`，错误信息必须可读（不能静默吞掉）；
   - `ctx.agents.create({ sessionId, seed, inheritedEventCount, meta: { isSeeded: true } })`；
   - 返回 id；
4. client 打开 tab 并立即浮动：
   - 首选 `openTab(kind, { destination: 'float' })`（**待验证是否支持**）；
   - 退路：`openTab(kind)` 后立刻 `float(tabId, rect)`；若有一帧闪动，改为先建浮窗壳再挂内容；
   - 若当前父会话已有一个临时对话，则不新建，直接聚焦已有浮窗。

### 7.4 浮窗 UI

**实现方式（2026-11-30 修订）**：不自己写聊天界面，改为**复用官方的嵌入式会话渲染**——官方 `dsh-client-ui-subagent` 的 sidebar-chat 已经证明右栏可以承载一个真实会话：

1. 注册资源 `dsh-resource://tempchat/session/<id>?parent=<pid>`，`open()` 里 `sessions.retain()` 拿到 `SessionReference`，tab 关闭时释放；
2. 注册右栏 tab 类型，`patterns: ['dsh-resource://tempchat/session/**']`、`priority: 'builtin'`；
3. tab 正文用 `SessionProvider` 包住该 reference，渲染自有的 `tempchat.conversation` 子插槽；
4. 该子插槽里调 `renderFactorySlot('conversation.content', { variant: 'embedded', phase, hero }, { slots: { views: FixedChat } })`。

于是浮窗里就是**真正的对话界面**：消息流、输入框、工具卡片、审批全部由官方渲染，我们只负责“会话从哪来、什么时候销毁”。

- 标题栏：`⚖ 临时对话` + 模式标记（带上下文时显示"已带入 N 轮"）+ 关闭按钮；停靠/缩放控件由 dock kit 提供；
- 关闭：从会话头部「临时」菜单里的「关闭当前临时对话」触发（关闭后不留下 tab）；
- 空状态：一句提示"这里是临时对话，关闭后不会留下记录"。

### 7.5 关闭流程

1. 取消该会话所有**挂起中的审批请求**（沿用主会话策略意味着可能正等着用户点确认）；
2. `workspace/session-stop` 停掉在跑的回合；
3. `releaseSession` 释放 agent 与 session 注册项；
4. 关闭内存 store，清空缓冲；
5. 从 `workspaceRegistry` 摘除该 id；
6. 校验 `agents.get(id) === undefined && sessions.get(id) === undefined`：
   - 通过 → 关闭浮窗，返回 `{ closed: true }`；
   - 不通过 → **保留浮窗**，返回 `{ closed: false, reason }`，界面明确提示"仍在运行，未完全释放"。

### 7.6 崩溃与残留清理

- 启动时（`ctx.inject(['workspaceRegistry'])`）：扫描 registry 与 sessions 目录里的 `tchat_` 残留，逐条清理；清理失败记录警告，不阻断启动；
- A 模式下内存会话随进程消失，残留只可能是 registry 里的一行 id。

### 7.7 降级与错误处理

- V1 验证失败 → host 以 B 模式启动，并在设置项里显示"当前为兼容模式（会短暂落盘）"；
- 任何一层装配失败 → **fail closed**：按钮变灰并显示原因，不假装可用（沿用 `dsh-incognito-chat` 的准则）。

### 7.8 状态

- **浮窗位置/尺寸按父会话记**：临时 id 关闭即销毁，按其记永远不命中。打开时用父会话的键写入浮窗矩形，拖动/缩放后写回父会话的键；越界（换显示器、窗口缩放）要钳制回可见区域；
- 本插件自己的配置：`defaultTurns`（默认 6）与 `isolationMode`（auto/a/b）。

### 7.9 页面刷新与残留 tab

- **刷新 = 关闭**：客户端启动时若发现 localStorage 里有指向 `tchat_` 的旧 tab 记录，直接剔除，并调一次 `close` 确保 host 侧内存会话被释放；
- 停靠回右栏的临时 tab 不参与布局持久化（恢复时一律丢弃），避免重启后出现指向已死会话的空标签；
- host 侧启动时清理 registry 中所有 `tchat_` 残留 id。

---

## 8. 验证计划（动工前必须先跑）

**V1 —— seeded 会话会不会落盘（决定 A/B）**

1. 在隔离的 `DSH_HOME` 里 seed 一个 `tchat_` 会话，聊两轮；
2. 检查 `sessions/<workspace>/` 是否新增目录/文件；
3. 重启 DSH，确认该会话不再出现。

判定：无新增文件 → A 可行；有新增 → 走 B。

**V2 —— 打开即浮窗会不会闪**

1. 点击按钮，录屏或逐帧检查右栏是否先展开一帧；
2. 若闪：改用 `destination: 'float'` 或先建壳。

**V3 —— 关闭后零残留（分通道核对）**

1. 记录关闭前四项基线：`sessions` 目录文件数与总字节、`storages/session_projcache/` 条目、`workspace.json` 内容、主会话日志事件数；
2. 开临时对话、聊 3 轮、关闭；
3. 再次记录：**四项必须与基线完全一致**。

---

## 9. 验收标准

- [ ] 在已有会话里点按钮 → 出现浮窗，右栏不展开
- [ ] 浮窗可拖动、可缩放、可拖回右栏、可全屏
- [ ] 带上下文模式下，临时对话能引用主对话里的内容
- [ ] 不带上下文模式下，临时对话对主对话一无所知
- [ ] 左栏会话列表数量在开启前后**不变**
- [ ] 关闭后 `sessions` 目录文件数与字节数**不变**（V3）
- [ ] 关闭后投影缓存、`workspace.json`、主会话日志事件数**均不变**（V3）
- [ ] 临时对话里尝试起子代理/后台任务 → **明确报错**，且四项基线不变
- [ ] 刷新页面后，不残留无人可见的后台会话；再点按钮是新的临时对话
- [ ] 重启 DSH 后不出现指向已死会话的空标签
- [ ] 关闭后主会话日志事件数**不变**
- [ ] 退出 DSH 再启动，临时对话不存在，且无 `tchat_` 残留
- [ ] 关闭失败时界面如实报错，且浮窗不消失

---

## 10. 分阶段交付

| 阶段 | 交付物 | 完成判据 |
|---|---|---|
| M1 | 浮窗骨架：按钮 → 浮窗 → 能聊 → 关闭销毁（B 模式兜底） | 验收 1、2、5、6 通过 |
| M2 | A 模式隔离（内存会话、不落盘） | V1 通过 + 验收 6、7 通过 |
| M3 | 上下文继承 + 位置记忆 + 残留清理 | 验收 3、4、8、9 通过 |

每个阶段结束都可以停：M1 已经是可用的产品。

---

## 11. 留给实现者的决定

- 消息渲染复用主会话组件到什么程度（复用 vs 自绘窄栏版本）；
- 上下文快照的具体裁剪策略（是否保留工具结果、是否只取 user/assistant 文本）；
- 多窗口同时开临时对话时的 id 冲突处理；
- 深色主题下浮窗的配色；
- 关闭确认框的文案与"不再询问"的存储位置。

---

## 12. 实施记录（2026-11-30 实测通过）

下面每一条都是踩过坑之后确认的，不是推测：

1. **客户端模块必须导出 `inject`**：`return { inject: ['slots', 'sidebarRight'], apply }`。只返回 `apply` 时 Cordis 不会调它，表现为「按钮根本没出现」且无任何报错。
2. **访问 `ctx.sidebarRight` 必须声明**，否则抛 `cannot get property "sidebarRight" without inject`。
3. **右栏 tab 的三件套**：`sidebarRightTabs.register({ id, kind, patterns, priority, title })` + `slots.register({ name: 'sidebar.right.pane.tab', key: <id>, children: {…} })` + 子插槽内容。
4. **`props.useResource(contentId)`** 直接传 contentId；写成 `useResource(protocol)(contentId)` 会得到 `use is not a function`（协议只是类型参数）。
5. **`sessions.retain(target, …)` 的 target 必须是普通会话 id 字符串**。传子代理地址 `{parentSessionId, childSessionId, mode}` 会让 UI 判定为子会话，输入框变成只读（"此子智能体暂时只读"）。
6. **创建临时会话必须 `sessionController.create({ sessionId, workspaceId })`**。只传 `cwd` 会让会话落到 profile 目录，随后 `workspace.attachSession` 以 "its cwd resolves to …" 拒绝挂载。
7. **会话本体渲染**：`renderFactorySlot('conversation.content', { variant: 'embedded', phase, hero }, { slots: { views } })`，复用官方的消息流、输入框、工具卡片与审批。
8. **关闭后**：`sessions/*/tchat_*` 目录被删除，`workspace.json` 与投影缓存无新增条目。

### 由此产生的实现约束

- 临时会话**必须先解析出父会话所在工作区**，再按 workspaceId 创建；拿不到工作区时应中止并报错，而不是退回 cwd 路径。
- 关闭流程必须是「取消审批 → 停回合 → 释放 agent → 摘工作区 → 删文件」，任一步失败都要如实报告。
