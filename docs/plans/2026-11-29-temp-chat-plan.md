# 临时对话插件（dsh-temp-chat）实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在 DSH 已有会话里一键开一个浮动临时对话，可选带/不带上下文，不进侧栏、不落盘，关闭即销毁。

**Architecture:** 一个 DSH 本地插件（host + client 两半）。host 负责会话生命周期与四通道隔离（会话持久化、投影缓存、工作区记录、请求日志字段），client 负责会话头部按钮与右栏浮动面板。M1 先做 B 模式（落盘但隐藏，关闭即删）以保证可用；M2 在验证通过后切换 A 模式（纯内存）。

**Tech Stack:** Node ≥22（ESM）、Cordis 插件（`ctx.effect` / `ctx.inject` / `ctx.get`）、DSH 右栏停靠面板（`ctx.sidebarRightTabs` / `sidebar.right.pane.tab`）、React（客户端插槽）、`node --test`。

**Spec:** `D:\dsh_test\dsh-temp-chat\docs\2026-11-29-temp-chat-design.md`

## Global Constraints

- DSH 版本：**0.2.2-rc.5**（Desktop / web profile 同一套代码）。
- 不复用 `dsh-incognito-chat` 的附件层（该层在 rc.5 上不兼容）；**不碰** `tools.dispatchScheduledExecution`（rc.5 已无此方法）。
- 临时会话 id 前缀固定 `tchat_`，全链路以此识别。
- **禁止**在临时会话里启动子代理或后台任务；拒绝必须可读，不得静默吞掉。
- 权限、工作区、预设、模型**全部继承主会话**；浮窗内不提供模型切换。
- "零残留"指四通道：`sessions` 目录、`storages/session_projcache/`、`workspace.json`、主会话日志事件数。
- 单实例：一个父会话同时只有一个临时对话。
- 页面刷新 = 关闭并强清。
- 浮窗位置按**父会话 id** 记录，不是临时会话 id。
- 任何一层装配失败必须 **fail closed**（按钮变灰 + 显示原因），不得假装可用。
- 所有界面文案走客户端 locale 服务，不硬编码在组件里。

## Review Focus

按最可能踩到排序，每条都在对应任务的测试里钉住：

1. **刷新页面的那一刻**：host 还活着、内存会话还在，客户端却丢了浮窗 → 后台 agent 继续烧 token。期望：刷新后旧临时会话被关闭，再点按钮是新会话。
2. **关闭时正挂着审批**（沿用主会话权限必然出现）：期望关闭流程先取消挂起审批，不留下永远的 loading。
3. **带上下文时的工具结果**：快照只复制 user/assistant 文本，若主会话最近几轮只有工具调用和结果，快照可能为空。期望：跳过纯工具轮次继续往前取，取不满 N 轮就取到多少算多少，并在浮窗里如实标注带入的轮数。
4. **多显示器 / 窗口缩放后重开**：记住的浮窗矩形落在屏幕外。期望：打开时钳制到当前可见区域。
5. **隔离装配失败**（某个服务在 rc.5 上改名）：期望按钮变灰并给出原因，而不是开出一个假装无痕的会话。

---

## Task 1: 插件骨架与加载自检

**Files:**
- Create: `dsh-temp-chat/package.json`
- Create: `dsh-temp-chat/cordis.patch.yml`
- Create: `dsh-temp-chat/src/host/plugin.js`
- Create: `dsh-temp-chat/src/client/client.js`
- Test: `dsh-temp-chat/tests/manifest.test.mjs`

**Interfaces:**
- Consumes: 无
- Produces: 包名 `dsh-temp-chat`；host 入口导出 `name` 与 `apply(ctx)`；client 入口导出 `apply(ctx)`；`plugin.js` 在加载时打印 `[temp-chat] loaded`。

- [ ] **Step 1: 写失败测试**（校验清单契约）

```js
// tests/manifest.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
test('declares bundle patch and web client', () => {
  assert.equal(pkg.name, 'dsh-temp-chat')
  assert.ok(pkg.dsh?.bundle?.patch)
  assert.equal(pkg.dsh?.client?.platform, 'web')
  assert.ok(pkg.engines?.dsh, 'engines.dsh must be declared')
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `node --test tests/manifest.test.mjs`
Expected: FAIL（`ENOENT`，package.json 不存在）

- [ ] **Step 3: 写 `package.json` / `cordis.patch.yml` / 两个入口**

`package.json` 关键字段：`"type": "module"`、`"main": "./src/host/plugin.js"`、`"exports": { ".": "./src/host/plugin.js", "./client": "./src/client/client.js" }`、`"engines": { "dsh": ">=0.2.2-rc.1" }`、`"dsh": { "bundle": { "patch": "./cordis.patch.yml" }, "client": { "platform": "web" } }`。

`cordis.patch.yml` 插入一行 `id: dsh-temp-chat`、`name: 'dsh-temp-chat'`、`config: {}`。

`plugin.js`：`export const name = 'dsh-temp-chat'`；`export function apply(ctx) { ctx.logger?.info?.('[temp-chat] loaded') }`。
`client.js`：`export function apply() {}`。

- [ ] **Step 4: 运行测试确认通过**

Run: `node --test tests/manifest.test.mjs`
Expected: PASS（1 passing）

- [ ] **Step 5: 装进隔离环境验证加载**

Run: `dsh plugin --profile <临时 profile> add ./` 后启动该 profile 的 DSH，确认日志出现 `[temp-chat] loaded` 且无报错。
Expected: 出现该行日志；DSH 正常启动。

- [ ] **Step 6: Commit**

```bash
git add package.json cordis.patch.yml src tests
git commit -m "feat: scaffold dsh-temp-chat plugin"
```

---

## Task 2: id 与配置

**Files:**
- Create: `dsh-temp-chat/src/host/ids.js`
- Create: `dsh-temp-chat/src/host/config.js`
- Test: `dsh-temp-chat/tests/ids.test.mjs`

**Interfaces:**
- Consumes: 无
- Produces:
  - `TEMP_PREFIX: 'tchat_'`
  - `isTempId(id: unknown): boolean`
  - `newTempId(): string`（`tchat_<uuid>`）
  - `readConfig(raw: unknown): { defaultTurns: number, isolationMode: 'auto' | 'a' | 'b' }`，默认 `{ defaultTurns: 6, isolationMode: 'auto' }`，非法值回落默认

- [ ] **Step 1: 写失败测试**

```js
// tests/ids.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { isTempId, newTempId, TEMP_PREFIX } from '../src/host/ids.js'
import { readConfig } from '../src/host/config.js'

test('newTempId carries the prefix and is recognised', () => {
  const id = newTempId()
  assert.ok(id.startsWith(TEMP_PREFIX))
  assert.equal(isTempId(id), true)
  assert.equal(isTempId('session-123'), false)
  assert.equal(isTempId(undefined), false)
})
test('two ids differ', () => assert.notEqual(newTempId(), newTempId()))
test('config falls back on garbage', () => {
  assert.deepEqual(readConfig(undefined), { defaultTurns: 6, isolationMode: 'auto' })
  assert.deepEqual(readConfig({ defaultTurns: -3, isolationMode: 'x' }), { defaultTurns: 6, isolationMode: 'auto' })
  assert.deepEqual(readConfig({ defaultTurns: 10, isolationMode: 'b' }), { defaultTurns: 10, isolationMode: 'b' })
})
```

- [ ] **Step 2: 运行确认失败**

Run: `node --test tests/ids.test.mjs`
Expected: FAIL（模块不存在）

- [ ] **Step 3: 实现两个模块**

`ids.js` 用 `node:crypto` 的 `randomUUID()`；`config.js` 对 `defaultTurns` 只接受 1–50 的整数，`isolationMode` 只接受 `auto|a|b`。

- [ ] **Step 4: 运行确认通过**

Run: `node --test tests/ids.test.mjs`
Expected: PASS（3 passing）

- [ ] **Step 5: Commit**

```bash
git add src/host/ids.js src/host/config.js tests/ids.test.mjs
git commit -m "feat: temp session ids and config parsing"
```

---

## Task 3: 上下文快照

**Files:**
- Create: `dsh-temp-chat/src/host/context.js`
- Test: `dsh-temp-chat/tests/context.test.mjs`

**Interfaces:**
- Consumes: 无
- Produces: `buildSnapshot(messages: {role: string, text: string}[], turns: number): { seed: {role: string, text: string}[], turns: number }`
  - 只保留 `role` 为 `user` / `assistant` 且 `text` 非空的消息；
  - 从末尾往前取，凑满 `turns` 轮（一轮 = 一条 user 开始到下一个 user 之前）或取完为止；
  - 返回实际带入的轮数。

- [ ] **Step 1: 写失败测试**

```js
// tests/context.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { buildSnapshot } from '../src/host/context.js'

const m = (role, text) => ({ role, text })

test('keeps the last N turns and drops tool noise', () => {
  const messages = [
    m('user', 'u1'), m('assistant', 'a1'), m('tool', 't1'),
    m('user', 'u2'), m('assistant', 'a2'),
    m('user', 'u3'), m('assistant', 'a3'),
  ]
  const { seed, turns } = buildSnapshot(messages, 2)
  assert.deepEqual(seed.map(x => x.text), ['u2', 'a2', 'u3', 'a3'])
  assert.equal(turns, 2)
})
test('empty history yields an empty snapshot', () => {
  assert.deepEqual(buildSnapshot([], 6), { seed: [], turns: 0 })
})
test('fewer turns than asked reports what it actually took', () => {
  const { seed, turns } = buildSnapshot([m('user', 'u1'), m('assistant', 'a1')], 6)
  assert.equal(turns, 1)
  assert.equal(seed.length, 2)
})
test('a history of only tool messages yields an empty snapshot', () => {
  assert.deepEqual(buildSnapshot([m('tool', 't1'), m('assistant', '')], 6), { seed: [], turns: 0 })
})
```

- [ ] **Step 2: 运行确认失败**

Run: `node --test tests/context.test.mjs`
Expected: FAIL（模块不存在）

- [ ] **Step 3: 实现 `buildSnapshot`**

扫描一次，记录每个 user 消息的下标，据此切轮；从最后一个 user 往前数 `turns` 个，截取到末尾；再过滤空文本。不复制工具结果。

- [ ] **Step 4: 运行确认通过**

Run: `node --test tests/context.test.mjs`
Expected: PASS（4 passing）

- [ ] **Step 5: Commit**

```bash
git add src/host/context.js tests/context.test.mjs
git commit -m "feat: context snapshot builder"
```

---

## Task 4: B 模式隔离层

**Files:**
- Create: `dsh-temp-chat/src/host/isolation-b.js`
- Test: `dsh-temp-chat/tests/isolation-b.test.mjs`

**Interfaces:**
- Consumes: `isTempId`（Task 2）
- Produces: `installIsolationB({ persistence, projcache }, warn: (msg: string) => void): { restore(): void, mode: 'b' }`
  - 包装 `persistence.list()`：过滤掉 `isTempId` 的条目；
  - 包装 `projcache.put()`：`isTempId(sessionId)` 时直接返回；
  - 包装与还原都必须幂等：重复安装不叠加，`restore()` 只还原一次。

- [ ] **Step 1: 写失败测试**（用假服务）

```js
// tests/isolation-b.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { installIsolationB } from '../src/host/isolation-b.js'

function fake() {
  const put = []
  return {
    put,
    persistence: { list: () => [{ id: 'session-1' }, { id: 'tchat_x' }] },
    projcache: { put: (id) => put.push(id) },
  }
}

test('list hides temp sessions, put skips them', () => {
  const f = fake()
  const iso = installIsolationB(f, () => {})
  assert.deepEqual(f.persistence.list().map(x => x.id), ['session-1'])
  f.projcache.put('tchat_x'); f.projcache.put('session-1')
  assert.deepEqual(f.put, ['session-1'])
  iso.restore()
  assert.equal(f.persistence.list().length, 2)
})
test('restore is idempotent', () => {
  const f = fake()
  const iso = installIsolationB(f, () => {})
  iso.restore(); iso.restore()
  assert.equal(f.persistence.list().length, 2)
})
test('installing twice does not double-wrap', () => {
  const f = fake()
  const a = installIsolationB(f, () => {})
  const b = installIsolationB(f, () => {})
  a.restore(); a.restore()
  assert.equal(f.persistence.list().length, 2)
  b.restore()
})
```

- [ ] **Step 2: 运行确认失败**

Run: `node --test tests/isolation-b.test.mjs`
Expected: FAIL（模块不存在）

- [ ] **Step 3: 实现包装**

每个被包装的方法挂一个 `Symbol.for('dsh-temp-chat.wrapped')` 标记；`install` 时若已标记则返回共享句柄，不重复包装。`restore` 用引用计数或一次性布尔。

- [ ] **Step 4: 运行确认通过**

Run: `node --test tests/isolation-b.test.mjs`
Expected: PASS（3 passing）

- [ ] **Step 5: Commit**

```bash
git add src/host/isolation-b.js tests/isolation-b.test.mjs
git commit -m "feat: B-mode isolation filters list and projection cache"
```

---

## Task 5: 生命周期（开 / 关 / 校验）

**Files:**
- Create: `dsh-temp-chat/src/host/lifecycle.js`
- Test: `dsh-temp-chat/tests/lifecycle.test.mjs`

**Interfaces:**
- Consumes: `isTempId` / `newTempId`（Task 2）、`buildSnapshot`（Task 3）
- Produces:
  - `openTempSession(deps, opts): Promise<{ sessionId: string, turns: number }>`，`opts = { parentSessionId, mode: 'fresh' | 'with-context', turns: number }`
  - `closeTempSession(deps, sessionId): Promise<{ closed: boolean, reason?: string }>`
  - `deps` 形状：`{ agents, sessions, persistence, store, busStop, cancelApprovals, release, detach }`，均为可注入函数，便于测试

- [ ] **Step 1: 写失败测试**（覆盖关闭成功与关闭失败两条路径）

```js
// tests/lifecycle.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { openTempSession, closeTempSession } from '../src/host/lifecycle.js'

function deps(overrides = {}) {
  const created = []
  const d = {
    created,
    agents: { get: () => undefined },
    sessions: { get: () => undefined },
    persistence: { create: (id, seed) => { created.push({ id, seed }) } },
    busStop: async () => {},
    cancelApprovals: async () => {},
    release: async () => 'released',
    detach: async () => ['tchat_x'],
    ...overrides,
  }
  return d
}

test('open creates a tchat session and returns the turn count', async () => {
  const d = deps()
  const r = await openTempSession(d, { parentSessionId: 's1', mode: 'with-context', turns: 2 })
  assert.ok(r.sessionId.startsWith('tchat_'))
  assert.equal(r.turns, 0)
  assert.equal(d.created.length, 1)
})
test('close reports success when the agent is gone', async () => {
  const d = deps()
  assert.deepEqual(await closeTempSession(d, 'tchat_x'), { closed: true })
})
test('close cancels pending approvals first', async () => {
  const calls = []
  const d = deps({ cancelApprovals: async (id) => { calls.push(id) } })
  await closeTempSession(d, 'tchat_x')
  assert.deepEqual(calls, ['tchat_x'])
})
test('close reports failure when the session is still held', async () => {
  const d = deps({ agents: { get: (id) => ({ id }) } })
  const r = await closeTempSession(d, 'tchat_x')
  assert.equal(r.closed, false)
  assert.ok(r.reason)
})
test('close refuses non-temp ids', async () => {
  const d = deps()
  assert.equal((await closeTempSession(d, 'session-1')).closed, false)
})
```

- [ ] **Step 2: 运行确认失败**

Run: `node --test tests/lifecycle.test.mjs`
Expected: FAIL（模块不存在）

- [ ] **Step 3: 实现**

`openTempSession`：生成 id → 若 `with-context` 调 `buildSnapshot`（消息由 `deps.readMessages(parentSessionId)` 提供，测试里缺省返回 `[]`）→ `persistence.create()` → 返回。
`closeTempSession`：非临时 id 直接拒绝 → `cancelApprovals(id)` → `busStop` → `release` → `detach` → 校验 `agents.get` 与 `sessions.get` 均可为 `undefined` → 返回。

- [ ] **Step 4: 运行确认通过**

Run: `node --test tests/lifecycle.test.mjs`
Expected: PASS（5 passing）

- [ ] **Step 5: Commit**

```bash
git add src/host/lifecycle.js tests/lifecycle.test.mjs
git commit -m "feat: temp session open/close lifecycle"
```

---

## Task 6: Host 装配与 RPC

**Files:**
- Create: `dsh-temp-chat/src/host/rpc.js`
- Modify: `dsh-temp-chat/src/host/plugin.js`
- Test: `dsh-temp-chat/tests/rpc.test.mjs`

**Interfaces:**
- Consumes: Task 4 的 `installIsolationB`、Task 5 的 `openTempSession` / `closeTempSession`
- Produces: 两个路由处理器
  - `POST /api/temp-chat/open` → `{ ok: true, value: { sessionId, turns } }`
  - `POST /api/temp-chat/close` → `{ ok: true, value: { closed, reason? } }`
  - `createHandlers(deps): { open(body): Promise<object>, close(body): Promise<object> }`

- [ ] **Step 1: 写失败测试**

```js
// tests/rpc.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { createHandlers } from '../src/host/rpc.js'

test('open rejects an unknown mode', async () => {
  const h = createHandlers({ open: async () => ({}) , close: async () => ({}) })
  await assert.rejects(() => h.open({ mode: 'strange' }), /mode/)
})
test('open passes a valid request through', async () => {
  let seen
  const h = createHandlers({ open: async (req) => { seen = req; return { sessionId: 'tchat_1', turns: 0 } }, close: async () => ({}) })
  const r = await h.open({ mode: 'fresh', turns: 3 })
  assert.equal(seen.mode, 'fresh')
  assert.equal(r.sessionId, 'tchat_1')
})
test('close requires a sessionId', async () => {
  const h = createHandlers({ open: async () => ({}), close: async () => ({ closed: true }) })
  await assert.rejects(() => h.close({}), /sessionId/)
})
```

- [ ] **Step 2: 运行确认失败**

Run: `node --test tests/rpc.test.mjs`
Expected: FAIL（模块不存在）

- [ ] **Step 3: 实现 `createHandlers` 并接进 `plugin.js`**

`plugin.js`：`ctx.inject(['sessionPersistence','sessionProjectionCache','sessionController','connection'], ...)` 里安装隔离、注册路由；任一注入失败 → 记 `state.ready = false` 并把原因存进 `state.reason`（client 端据此变灰）。`ctx.effect` 收尾还原包装。

- [ ] **Step 4: 运行全部单测**

Run: `node --test tests/`
Expected: 全部 PASS（Task 1–6 累计）

- [ ] **Step 5: Commit**

```bash
git add src/host/plugin.js src/host/rpc.js tests/rpc.test.mjs
git commit -m "feat: host wiring and temp-chat RPC"
```

---

## Task 7: 客户端按钮、tab 类型与浮窗

**Files:**
- Create: `dsh-temp-chat/src/client/client.js`（替换 Task 1 的空实现）
- Create: `dsh-temp-chat/src/client/temp-chat-panel.js`
- Test: 手工验收（客户端无单测框架，按 V2 步骤）

**Interfaces:**
- Consumes: Task 6 的两个 RPC
- Produces: tab 类型 id `dsh-temp-chat`；会话头部按钮（locale key `tempChat.button`）；浮窗组件 `TempChatPanel({ sessionId })`

- [ ] **Step 1: 注册 tab 类型与内容体**

`ctx.sidebarRightTabs.register({ id: 'dsh-temp-chat', kind: 'temp-chat', title: () => t('tempChat.title') })`；`ctx.slots.register({ name: 'sidebar.right.pane.tab', key: 'dsh-temp-chat' }, TempChatPanel)`。

- [ ] **Step 2: 会话头部按钮**

注册到会话头部插槽，点击后：
1. 弹模式选择（`with-context` / `fresh`，带上下文时显示轮数）；
2. 调 `open`；
3. `openTab('temp-chat', { destination: 'float' })`；若该参数在 rc.5 不被接受，退化为 `openTab` 后立即 `float(tabId, rect)`。

- [ ] **Step 3: 浮窗内容**

标题栏：`⚖ 临时对话` + 模式标记（如「已带入 2 轮」）+ 关闭按钮（停靠控件由 dock kit 提供）。
消息区：复用主会话消息渲染；工具调用折叠为一行。
输入区：文本框 + 发送；空状态文案写明「关闭后不可恢复」。

- [ ] **Step 4: 失败态**

`state.ready === false` 时按钮**变灰**，悬停显示 `state.reason`（fail closed）。

- [ ] **Step 5: 手工验证 V2**

在独立 profile 启动 → 打开某会话 → 点按钮 → 观察：浮窗直接出现、右栏不展开、无闪烁。
Expected: 符合；若有一帧闪动，记录并改用先建壳方案。

- [ ] **Step 6: Commit**

```bash
git add src/client
git commit -m "feat: temp chat button, tab type and floating panel"
```

---

## Task 8: 刷新清理与残留剔除

**Files:**
- Modify: `dsh-temp-chat/src/client/client.js`
- Modify: `dsh-temp-chat/src/host/plugin.js`
- Test: `dsh-temp-chat/tests/residue.test.mjs`

**Interfaces:**
- Consumes: Task 7 的 tab 注册
- Produces: `pickStaleTabs(tabs: {kind: string}[], isTemp: (id) => boolean): number[]`（纯函数，便于测）

- [ ] **Step 1: 写失败测试**

```js
// tests/residue.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { pickStaleTabs } from '../src/client/stale-tabs.js'

test('drops temp tabs on restore', () => {
  const tabs = [{ kind: 'temp-chat', id: 1 }, { kind: 'files', id: 2 }]
  assert.deepEqual(pickStaleTabs(tabs), [1])
})
test('nothing to drop when there are none', () => {
  assert.deepEqual(pickStaleTabs([{ kind: 'files', id: 2 }]), [])
})
```

- [ ] **Step 2: 运行确认失败 / 实现 / 确认通过**

Run: `node --test tests/residue.test.mjs` → FAIL → 实现 `src/client/stale-tabs.js` → 再次运行 → PASS。

- [ ] **Step 3: 接到启动流程**

客户端启动时剔除 temp tab；host 启动时通过 `workspaceRegistry` 清理所有 `tchat_` 残留 id，并记录清理条数。

- [ ] **Step 4: 手工验证**

刷新页面 → 观察旧浮窗消失、再点按钮是新的临时对话 → 重启 DSH → 不出现空标签。

- [ ] **Step 5: Commit**

```bash
git add src/client/stale-tabs.js src/client/client.js src/host/plugin.js tests/residue.test.mjs
git commit -m "feat: drop stale temp tabs and residue on startup"
```

---

## Task 9: 验收脚本（V3 可重复）

**Files:**
- Create: `dsh-temp-chat/scripts/measure-baseline.ps1`
- Test: 手工执行

**Interfaces:**
- Consumes: 无
- Produces: 输出四项基线的 JSON：`sessions` 文件数与字节、projcache 条目数、`workspace.json` 中的 `tchat_` 计数、主会话日志事件数

- [ ] **Step 1: 写脚本**

参数：`-DshHome`（默认 `$env:USERPROFILE\.dsh`）、`-SessionDir`。输出 `ConvertTo-Json` 的四个数字。

- [ ] **Step 2: 采集基线**

Run: `pwsh -File scripts/measure-baseline.ps1 > before.json`

- [ ] **Step 3: 开临时对话、聊 3 轮、关闭，再采集**

Run: `pwsh -File scripts/measure-baseline.ps1 > after.json`
Expected: `Compare-Object` 无差异。

- [ ] **Step 4: Commit**

```bash
git add scripts/measure-baseline.ps1
git commit -m "test: baseline measurement script for no-residue check"
```

---

## Task 10（M2）: A 模式隔离

**Files:**
- Create: `dsh-temp-chat/src/host/memory-persistence.js`
- Create: `dsh-temp-chat/src/host/isolation-a.js`
- Modify: `dsh-temp-chat/src/host/plugin.js`
- Test: `dsh-temp-chat/tests/memory-persistence.test.mjs`、`tests/isolation-a.test.mjs`

**Interfaces:**
- Consumes: Task 4 的包装思路、Task 2 的 `isTempId`
- Produces:
  - `MemoryPersistence`：`create/open/stat/list/export` 全内存；`list()` 恒为空；`dispose()`
  - `installIsolationA({ persistence, projcache, workspace, requestFields }, warn)`：四通道包装，返回 `{ restore, mode: 'a' }`

- [ ] **Step 1: 先做 V1 验证**（spec §8）

在隔离 profile 里 seed 一个 `tchat_` 会话、聊两轮、检查 `sessions` 目录：
- 无新增 → A 可行，继续；
- 有新增 → **停止**，把 spec 的 M2 标记为不可达，保持 B 模式并记录原因。

- [ ] **Step 2: 写失败测试**（内存实现 + 四通道包装）

断言：`list()` 为空、`stat()` 对临时 id 抛 `not-found`、`projcache.put` 被跳过、`workspace` 登记可逆、请求字段被剔除。

- [ ] **Step 3: 实现并接进 `plugin.js`**

`isolationMode` 为 `a` 或 `auto`（且 V1 通过）时安装 A；否则 B。

- [ ] **Step 4: 全量单测 + V3 复测**

Run: `node --test tests/` 与 Task 9 的基线脚本。
Expected: 全绿；四项基线无变化。

- [ ] **Step 5: Commit**

```bash
git add src/host/isolation-a.js src/host/memory-persistence.js tests
git commit -m "feat: A-mode memory-only isolation across four channels"
```

---

## Task 11（M3）: 位置记忆与钳制

**Files:**
- Create: `dsh-temp-chat/src/client/rect.js`
- Modify: `dsh-temp-chat/src/client/client.js`
- Test: `dsh-temp-chat/tests/rect.test.mjs`

**Interfaces:**
- Produces:
  - `rectKey(parentSessionId: string): string`（`tempChat.rect.<parentSessionId>`）
  - `clampRect(rect, viewport): rect`（保证至少 200×150 在可见区内）

- [ ] **Step 1: 写失败测试**

```js
// tests/rect.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { rectKey, clampRect } from '../src/client/rect.js'

test('rect is keyed by parent session', () => assert.equal(rectKey('s1'), 'tempChat.rect.s1'))
test('an off-screen rect is pulled back', () => {
  const r = clampRect({ x: 5000, y: 5000, w: 400, h: 500 }, { w: 1280, h: 800 })
  assert.ok(r.x < 1280 && r.y < 800)
  assert.ok(r.x + r.w > 0 && r.y + r.h > 0)
})
test('a visible rect is left alone', () => {
  const r = { x: 100, y: 100, w: 400, h: 500 }
  assert.deepEqual(clampRect(r, { w: 1280, h: 800 }), r)
})
```

- [ ] **Step 2: 运行确认失败 → 实现 → 确认通过**

Run: `node --test tests/rect.test.mjs`

- [ ] **Step 3: 接进浮窗**（打开时读父会话键、拖动后写回）

- [ ] **Step 4: 手工验证**：拖到屏幕边缘 → 关闭 → 重开（应在钳制后的位置）。

- [ ] **Step 5: Commit**

```bash
git add src/client/rect.js tests/rect.test.mjs
git commit -m "feat: remember and clamp floating panel rect per parent session"
```

---

## Self-Review 记录

- **Spec 覆盖**：G1–G8 分别落在 Task 7（G1/G6）、2（G7 键）、3（G2）、4+10（G3/G4）、5（G5）、8（G8）；四通道隔离在 Task 4/10；验收脚本在 Task 9。
- **类型一致性**：`isTempId` / `newTempId`（T2）在 T4、T5、T10 复用；`buildSnapshot`（T3）只在 T5 用；`createHandlers`（T6）签名在 plugin 与测试中一致。
- **Review Focus 对应**：第 1 条 → T8；第 2 条 → T5 Step 3（关闭前 `busStop`，审批取消在 T5 实现里补 `cancelApprovals`）；第 3 条 → T3 的"跳过纯工具轮次"测试；第 4 条 → T11 的 `clampRect`；第 5 条 → T6 的 fail-closed 状态。
