import { readConfig } from './config.js'
import { installIsolationB } from './isolation-b.js'
import { openTempSession, closeTempSession } from './lifecycle.js'
import { createHandlers } from './rpc.js'
import { releaseSession } from './release.js'
import { toTextMessages } from './messages.js'
import { isTempId } from './ids.js'
import { removeSessionFiles } from './files.js'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { readFileSync, writeFileSync } from 'node:fs'

export const name = 'dsh-temp-chat'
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

  // 浮窗矩形存 host 侧文件：localStorage 按端口隔离，DSH 每次启动端口都变
  const rectsPath = () => join(dshHome(), 'temp-chat-rects.json')
  const bootPath = () => join(dshHome(), 'temp-chat-boot.json')
  // 启动标记：用来确认"运行的到底是不是这份代码"
  try {
    writeFileSync(bootPath(), `${JSON.stringify({ at: new Date().toISOString(), pid: process.pid }, null, 2)}\n`, 'utf8')
  } catch {
    // 标记写不了不影响功能
  }
  const readRects = () => {
    try {
      const parsed = JSON.parse(readFileSync(rectsPath(), 'utf8'))
      return parsed && typeof parsed === 'object' ? parsed : {}
    } catch {
      return {}
    }
  }
  const writeRects = (map) => {
    try {
      writeFileSync(rectsPath(), `${JSON.stringify(map, null, 2)}\n`, 'utf8')
    } catch (error) {
      fail(`cannot persist rects: ${String(error)}`)
    }
  }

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
    async cancelApprovals(id) {
      const approval = ctx.get('approval')
      if (typeof approval?.cancel === 'function') await approval.cancel({ sessionId: id })
    },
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
    async attach(id, parentSessionId) {      const registry = ctx.get('workspaceRegistry')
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
  }

  const live = new Map() // 父会话 id → 当前临时会话 id（单实例约束）

  const handlers = createHandlers({
    open: async ({ mode, turns, parentSessionId }) => {
      if (!state.ready) throw new Error(state.reason ?? 'temp chat is not ready')
      if (mode === 'with-context') {
        // create 之后没有写入历史事件的接口（SessionCreateRequest 无 seed 字段），
        // 先明确拒绝，而不是开一个"号称带了上下文"的空会话
        throw new Error('带上下文功能尚未实现，请使用不带上下文')
      }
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
    close: async (sessionId) => {
      const result = await closeTempSession(deps, sessionId)
      if (result.closed) {
        for (const [parent, id] of live) {
          if (id === sessionId) live.delete(parent)
        }
        const removed = removeSessionFiles(dshHome(), sessionId)
        ctx.logger?.info?.(`[temp-chat] closed ${sessionId} (files removed: ${removed.length})`)
      } else {
        ctx.logger?.warn?.(`[temp-chat] close failed for ${sessionId}: ${result.reason}`)
      }
      return result
    },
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
    register('/close-all', async () => {      const ids = [...live.values()]
      let closed = 0
      for (const id of ids) {
        try {
          const result = await handlers.close(id)
          if (result.closed) closed += 1
        } catch (error) {
          ctx.logger?.warn?.(`[temp-chat] close-all failed for ${id}: ${String(error)}`)
        }
      }
      return { total: ids.length, closed }
    })
    register('/current', (body) => {
      const parentSessionId = body?.parentSessionId
      if (!parentSessionId) return { sessionId: null }
      const sessionId = live.get(parentSessionId)
      if (!sessionId) return { sessionId: null }
      const alive = ctx.get('sessions')?.get?.(sessionId) !== undefined
      if (!alive) {
        live.delete(parentSessionId)
        return { sessionId: null }
      }
      return { sessionId }
    })
    register('/rect/get', (body) => {
      const parentSessionId = body?.parentSessionId
      if (!parentSessionId) return { rect: null }
      const rect = readRects()[parentSessionId] ?? null
      return { rect }
    })
    register('/rect/set', (body) => {
      const parentSessionId = body?.parentSessionId
      const rect = body?.rect
      if (!parentSessionId || !rect || typeof rect !== 'object') throw new Error('bad rect request')
      const map = readRects()
      map[parentSessionId] = {
        x: Number(rect.x) || 0,
        y: Number(rect.y) || 0,
        w: Number(rect.w) || 0,
        h: Number(rect.h) || 0,
      }
      writeRects(map)
      return { ok: true }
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
  })

  ctx.effect(() => () => {
    state.ready = false
    // 插件卸载/重载时把所有临时会话关掉，避免留下无人可见的后台会话
    for (const id of [...live.values()]) {
      try {
        handlers.close(id)
      } catch (error) {
        ctx.logger?.warn?.(`[temp-chat] shutdown close failed for ${id}: ${String(error)}`)
      }
    }
    live.clear()
  }, 'temp-chat.state')
}

export { isTempId }
