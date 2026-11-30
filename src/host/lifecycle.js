import { isTempId, newTempId } from './ids.js'
import { buildSnapshot } from './context.js'

/**
 * 打开一个临时会话。deps 全部可注入，便于单测：
 * { persistence, readMessages?, agents, sessions, busStop, cancelApprovals, release, detach }
 */
export async function openTempSession(deps, { parentSessionId, mode, turns }) {
  const sessionId = newTempId()
  let seed = []
  let used = 0
  if (mode === 'with-context') {
    const messages = typeof deps.readMessages === 'function' ? deps.readMessages(parentSessionId) : []
    const snapshot = buildSnapshot(messages, turns)
    seed = snapshot.seed
    used = snapshot.turns
  }
  await deps.persistence.create(sessionId, seed)
  // 必须挂进父会话的工作区，否则前端会要求"选择工作区"，一选就把主视图导航走
  await deps.attach?.(sessionId, parentSessionId)
  return { sessionId, turns: used }
}

/**
 * 关闭并释放一个临时会话。只有确认 agent 与 session 都已从内存消失才算成功。
 */
export async function closeTempSession(deps, sessionId) {
  if (!isTempId(sessionId)) return { closed: false, reason: 'not-temp' }

  await deps.cancelApprovals?.(sessionId)
  await deps.busStop?.(sessionId)
  await deps.release?.(sessionId)
  await deps.detach?.(sessionId)

  const stillHeld = deps.agents?.get?.(sessionId) !== undefined || deps.sessions?.get?.(sessionId) !== undefined
  if (stillHeld) return { closed: false, reason: 'still-held' }
  return { closed: true }
}
