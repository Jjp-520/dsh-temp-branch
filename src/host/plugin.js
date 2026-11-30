import { readConfig } from './config.js'
import { installIsolationB } from './isolation-b.js'
import { openTempSession, closeTempSession } from './lifecycle.js'
import { createHandlers } from './rpc.js'
import { releaseSession } from './release.js'
import { toTextMessages, userMessagePayload } from './messages.js'
import { formatContextBlock } from './context.js'
import { chooseBringBack } from './bringback.js'
import { buildSummaryPrompt } from './summarize.js'
import { randomUUID } from 'node:crypto'
import { sweepStaleSessions } from './sweep.js'
import { rmSync } from 'node:fs'
import { isTempId } from './ids.js'
import { removeSessionFiles, listTempSessionIds } from './files.js'
import { homedir } from 'node:os'
import { join } from 'node:path'

export const name = 'dsh-temp-branch'
export const API_PREFIX = '/api/temp-chat'

/**
 * 临时对话插件入口。
 *
 * M1 用 B 模式：会话照常落盘，但列表与投影缓存里过滤掉；关闭时释放会话并删除文件。
 * 任何一层装配失败都 fail closed：state.ready=false，客户端把按钮变灰并显示原因。
 */
export function apply(ctx, rawConfig = {}) {
  const config = readConfig(rawConfig)
  const state = { ready: false, reason: null, isolation: 'missing', rpc: 'missing', mode: config.isolationMode }

  const fail = (reason) => {
    state.reason = reason
    ctx.logger?.warn?.(`[temp-chat] ${reason}`)
  }

  // fail closed：隔离层与 RPC 都就绪才算可用；只装好一层时按钮必须是灰的
  const recompute = () => {
    state.ready = state.isolation === 'ok' && state.rpc === 'ok'
    if (state.isolation === 'failed') state.reason = state.reason ?? '隔离层不可用'
    if (!state.ready && !state.reason) state.reason = '临时对话尚未就绪'
  }

  const dshHome = () => ctx.get('homePaths')?.home ?? process.env.DSH_HOME ?? join(homedir(), '.dsh')
  const sessionsRoot = () => join(dshHome(), 'sessions')

  /** 父会话所在的工作区；找不到就用第一个。 */
  const workspaceFor = (parentSessionId) => {
    const list = ctx.get('workspaceRegistry')?.list?.() ?? []
    if (list.length === 0) return undefined
    const owns = parentSessionId
      ? list.find((workspace) => Array.isArray(workspace?.record?.sessionIds)
        && workspace.record.sessionIds.includes(parentSessionId))
      : undefined
    return owns ?? list[0]
  }
  const workspaceIdOf = (workspace) => workspace?.id ?? workspace?.record?.id ?? workspace?.workspaceId

  // ── 隔离层（B 模式）───────────────────────────────────────────────
  ctx.inject(['sessionPersistence', 'sessionProjectionCache'], (child) => {
    try {
      const iso = installIsolationB(
        { persistence: child.sessionPersistence, projcache: child.sessionProjectionCache },
        fail,
      )
      state.isolation = 'ok'
      recompute()
      child.effect(
        () => () => {
          iso.restore()
          state.isolation = 'missing'
        },
        'temp-chat.isolation',
      )
      ctx.logger?.info?.('[temp-chat] isolation ready (b)')
    } catch (error) {
      state.isolation = 'failed'
      fail(`isolation failed: ${String(error)}`)
    }
  })

  // ── 会话依赖：创建 / 读取 / 释放 ──────────────────────────────────
  const deps = {
    warn: (message) => fail(message),
    async createSession(sessionId, seed, workspaceId) {
      const controller = ctx.get('sessionController')
      if (typeof controller?.create !== 'function') throw new Error('sessionController.create is unavailable')
      if (workspaceId) {
        try {
          return await controller.create({ sessionId, workspaceId })
        } catch (error) {
          ctx.logger?.warn?.(`[temp-chat] create with workspaceId failed: ${String(error)}`)
        }
      }
      return controller.create({ sessionId, cwd: ctx.get('workingDirectory')?.current?.() ?? undefined })
    },
    readMessages(parentSessionId) {
      const session = ctx.get('sessions')?.get?.(parentSessionId)
      if (typeof session?.deriveMessages !== 'function') return []
      return toTextMessages(session.deriveMessages())
    },
    agents: { get: (id) => ctx.get('agents')?.get?.(id) },
    sessions: { get: (id) => ctx.get('sessions')?.get?.(id) },
    async busStop(id) {
      if (typeof ctx.parallel === 'function') await ctx.parallel('workspace/session-stop', { sessionId: id })
    },
    async release(id) {
      return releaseSession(ctx.registry ?? ctx.root?.registry, id)
    },
    async detach(id) {
      const registry = ctx.get('workspaceRegistry')
      const removed = []
      for (const workspace of registry?.list?.() ?? []) {
        if (workspace?.record?.sessionIds?.includes?.(id) && typeof workspace.detachSession === 'function') {
          await workspace.detachSession(id)
          removed.push(id)
        }
      }
      return removed
    },
    async attach(id, parentSessionId) {
      const registry = ctx.get('workspaceRegistry')
      const workspaces = registry?.list?.() ?? []
      if (workspaces.length === 0) return false
      const owns = (workspace) =>
        parentSessionId && Array.isArray(workspace?.record?.sessionIds)
          ? workspace.record.sessionIds.includes(parentSessionId)
          : false
      const target = workspaces.find(owns) ?? workspaces[0]
      if (typeof target?.attachSession !== 'function') return false
      await target.attachSession(id)
      return true
    },
    // 把上下文写成一条 user/message（助手消息要求内嵌 provider stream，风险太高）
    async seed(sessionId, seed) {
      const text = formatContextBlock(seed)
      if (!text) return
      const session = ctx.get('sessions')?.get?.(sessionId)
      if (!session || typeof session.append !== 'function') {
        throw new Error('无法写入上下文：会话不可写')
      }
      session.append(
        'user/message',
        userMessagePayload(text),
        { surfaceOp: 'append' },
      )
    },
  }

  const live = new Map() // 父会话 id → 当前临时会话 id（单实例约束）

  /** 让默认模型把整段讨论收敛成一段结论；拿不到模型路由就返回空串。 */
  const summarizeDiscussion = async (messages) => {
    const llm = ctx.get('llm')
    if (!llm || typeof llm.stream !== 'function') return ''
    const selection = ctx.get('agentDefaultModel')?.currentSelection?.()
    const provider = selection?.provider
    const model = selection?.model
    if (!provider || !model) return ''
    const { system, user } = buildSummaryPrompt(messages)
    let text = ''
    for await (const chunk of llm.stream({
      provider,
      model,
      messages: [{ id: randomUUID(), role: 'user', content: [{ type: 'text', text: user }] }],
      system,
      maxTokens: 700,
      signal: AbortSignal.timeout(60000),
    })) {
      if (chunk.type === 'text-delta') text += chunk.text
    }
    return text.trim()
  }

  /**
   * 真正关掉一个临时会话。内部路径（dispose、/close-all）只能直接调它。
   * handlers.close 是 RPC 入参校验层（src/host/rpc.js:22-28），要的是 { sessionId } 对象；
   * 传裸 id 必抛 "sessionId is required"，而在 cordis 的 disposal 链里抛错会被 DSH
   * 当成 fatal load failure、让 host 以退出码 1 退出（装/重载插件即崩）。
   */
  const closeLive = async (sessionId) => {
    const result = await closeTempSession(deps, sessionId)
    if (result.closed) {
      for (const [parent, id] of live) {
        if (id === sessionId) live.delete(parent)
      }
      const removed = removeSessionFiles(sessionsRoot(), sessionId)
      ctx.logger?.info?.(`[temp-chat] closed ${sessionId} (files removed: ${removed.length})`)
    } else {
      ctx.logger?.warn?.(`[temp-chat] close failed for ${sessionId}: ${result.reason}`)
    }
    return result
  }

  const handlers = createHandlers({
    open: async ({ mode, turns, parentSessionId }) => {
      if (!state.ready) throw new Error(state.reason ?? 'temp chat is not ready')
      const parent = parentSessionId ?? ctx.get('sessionController')?.activeSessionId?.() ?? undefined
      if (parent) {
        const existing = live.get(parent)
        if (existing && ctx.get('sessions')?.get?.(existing) !== undefined) {
          return { sessionId: existing, turns: 0, reused: true }
        }
        if (existing) live.delete(parent)
      }
      const workspace = workspaceFor(parent)
      const result = await openTempSession(
        {
          ...deps,
          persistence: { create: (id, seed, workspaceId) => deps.createSession(id, seed, workspaceId) },
        },
        { parentSessionId: parent, mode, turns, workspaceId: workspaceIdOf(workspace) },
      )
      ctx.logger?.info?.(`[temp-chat] opened ${result.sessionId} (${mode}, turns=${result.turns})`)
      if (parent) live.set(parent, result.sessionId)
      return result
    },
    close: closeLive,
  })

  // ── RPC ─────────────────────────────────────────────────────────
  ctx.inject(['connection'], (child) => {
    const route = (run) => async (request) => {
      try {
        const body = await request.json().catch(() => ({}))
        return Response.json({ ok: true, value: await run(body) }, { headers: { 'cache-control': 'no-store' } })
      } catch (error) {
        return Response.json({ ok: false, error: String(error?.message ?? error) }, { status: 500 })
      }
    }
    const register = (path, run) =>
      child.connection.fetch.register({
        path: `${API_PREFIX}${path}`,
        methods: ['POST'],
        requestBody: 'buffered',
        fetch: route(run),
      })

    register('/open', (body) => handlers.open(body))
    register('/close', (body) => handlers.close(body))
    register('/close-all', async () => {
      const ids = [...live.values()]
      let closed = 0
      for (const id of ids) {
        try {
          const result = await closeLive(id)
          if (result.closed) closed += 1
        } catch (error) {
          ctx.logger?.warn?.(`[temp-chat] close-all failed for ${id}: ${String(error)}`)
        }
      }
      return { total: ids.length, closed }
    })
    register('/bring-back', async (body) => {
      const parentSessionId = body?.parentSessionId
      const sessionId = body?.sessionId
      // raw = 原样带回最后一条回答（不调模型）；默认 summary = 让模型先总结
      const mode = body?.mode === 'raw' ? 'raw' : 'summary'
      if (!parentSessionId || !sessionId) throw new Error('缺少会话 id')
      const sessions = ctx.get('sessions')
      const temp = sessions?.get?.(sessionId)
      const parent = sessions?.get?.(parentSessionId)
      if (!temp || !parent) throw new Error('会话不可用（可能已关闭）')
      const messages = toTextMessages(temp.deriveMessages())
      let summary = ''
      if (mode === 'summary') {
        try {
          summary = await summarizeDiscussion(messages)
        } catch (error) {
          ctx.logger?.warn?.(`[temp-chat] summarize failed: ${String(error)}`)
        }
      }
      const picked = chooseBringBack(mode, messages, summary)
      if (!picked) throw new Error('还没有可带回的内容')
      const text = picked.text

      // 用 append 而不是 prompt：从插件上下文投递 prompt 会被网关拒绝（prompt rejected）。
      // 代价：不会自动触发一轮回复，模型下次发言时才会读到它。
      if (typeof parent.append !== 'function') throw new Error('主会话不可写')
      parent.append(
        'user/message',
        userMessagePayload(text),
        { surfaceOp: 'append' },
      )
      ctx.logger?.info?.(`[temp-chat] brought back ${text.length} chars into ${parentSessionId} (${picked.mode})`)
      return { ok: true, length: text.length, mode: picked.mode }
    })
    register('/status', () => ({
      ready: state.ready,
      reason: state.reason,
      isolation: state.isolation,
      mode: state.mode,
    }))

    state.rpc = 'ok'
    recompute()
    ctx.logger?.info?.(`[temp-chat] rpc ready (ready=${state.ready})`)

    // 启动清扫：上一次进程遗留的临时会话（只靠客户端 /close-all 会漏）
    void sweepStaleSessions({
      listSessions: () => listTempSessionIds(sessionsRoot()).map((id) => ({ header: { id } })),
      release: (id) => releaseSession(ctx.registry ?? ctx.root?.registry, id),
      removeFiles: (id) => removeSessionFiles(sessionsRoot(), id),
      isLive: (id) => [...live.values()].includes(id),
      warn: (message) => fail(message),
    }).then((result) => {
      if (result.found > 0) {
        ctx.logger?.info?.(`[temp-chat] swept ${result.removed}/${result.found} stale temp session(s)`)
      }
    }).catch((error) => fail(`sweep failed: ${String(error)}`))

    // 旧版本的调试产物，已无用
    for (const name of ['temp-chat-boot.json', 'temp-chat-rects.json']) {
      try {
        rmSync(join(dshHome(), name), { force: true })
      } catch {
        // 删不掉不影响功能
      }
    }
  })

  ctx.effect(() => () => {
    state.ready = false
    // 插件卸载/重载时把所有临时会话关掉，避免留下无人可见的后台会话。
    // 必须走 closeLive：handlers.close 是 RPC 校验层，传裸 id 会抛，而 disposal 里的
    // 抛错会让 host 退出（这就是装插件时 "dsh desktop host exited with 1" 的根因）。
    const ids = [...live.values()]
    live.clear()
    for (const id of ids) {
      closeLive(id).catch((error) => {
        ctx.logger?.warn?.(`[temp-chat] shutdown close failed for ${id}: ${String(error)}`)
      })
    }
  }, 'temp-chat.state')
}

export { isTempId }
