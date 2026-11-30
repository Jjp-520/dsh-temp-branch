const MODES = new Set(['with-context', 'fresh'])
const DEFAULT_TURNS = 6
const MAX_TURNS = 50

/**
 * 把两条 RPC 的入参校验与转发拆成纯函数，便于单测；HTTP 适配在 plugin.js。
 * open(body) -> { sessionId, turns }
 * close(body) -> { closed, reason? }
 */
export function createHandlers({ open, close }) {
  return {
    async open(body) {
      const mode = body?.mode
      if (!MODES.has(mode)) throw new Error(`invalid mode: ${String(mode)}`)
      const raw = Number(body?.turns)
      const turns = Number.isInteger(raw) ? Math.min(Math.max(raw, 1), MAX_TURNS) : DEFAULT_TURNS
      const parentSessionId = typeof body?.parentSessionId === 'string' && body.parentSessionId
        ? body.parentSessionId
        : undefined
      return open({ mode, turns, parentSessionId })
    },
    async close(body) {
      const sessionId = body?.sessionId
      if (typeof sessionId !== 'string' || sessionId.length === 0) {
        throw new Error('sessionId is required')
      }
      return close(sessionId)
    },
  }
}
