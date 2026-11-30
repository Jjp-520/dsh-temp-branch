import { isTempId, newTempId } from './ids.js'
import { buildSnapshot } from './context.js'

/**
 * 打开一个临时会话。deps 全部可注入，便于单测：
 * { persistence, readMessages?, seed?, attach?, agents, sessions, busStop, release, detach }
 */
export async function openTempSession(deps, { parentSessionId, mode, turns, workspaceId }) {
  const sessionId = newTempId()
  let seed = []
  let used = 0
  if (mode === 'with-context') {
    const messages = typeof deps.readMessages === 'function' ? deps.readMessages(parentSessionId) : []
    const snapshot = buildSnapshot(messages, turns)
    seed = snapshot.seed
    used = snapshot.turns
  }
  // 优先按 workspaceId 创建：官方会自己解析 cwd 并挂进工作区
  await deps.persistence.create(sessionId, seed, workspaceId)
  if (Array.isArray(seed) && seed.length > 0 && typeof deps.seed === 'function') {
    try {
      await deps.seed(sessionId, seed)
    } catch (error) {
      // 上下文没写进去就别把一个"号称带了上下文"的会话留给用户
      try {
        await closeTempSession(deps, sessionId)
      } catch (_e) {}
      throw error
    }
  }
  if (!workspaceId) {
    // 没拿到工作区时才手动挂；失败不阻断（前端会提示选择工作区）
    try {
      await deps.attach?.(sessionId, parentSessionId)
    } catch (error) {
      deps.warn?.(`attach failed: ${String(error)}`)
    }
  }
  return { sessionId, turns: used }
}

/**
 * 关闭并释放一个临时会话。只有确认 agent 与 session 都已从内存消失才算成功。
 */
export async function closeTempSession(deps, sessionId) {
  if (!isTempId(sessionId)) return { closed: false, reason: 'not-temp' }

  // 每一步都尝试，失败不中断后续：否则会停在"停了一半"的状态里
  const steps = { stopped: false, released: false, detached: false }
  const errors = []

  try {
    await deps.busStop?.(sessionId)
    steps.stopped = true
  } catch (error) {
    errors.push(`stop: ${String(error)}`)
  }

  try {
    await deps.release?.(sessionId)
    steps.released = true
  } catch (error) {
    errors.push(`release: ${String(error)}`)
  }

  try {
    await deps.detach?.(sessionId)
    steps.detached = true
  } catch (error) {
    errors.push(`detach: ${String(error)}`)
  }

  const canVerify = typeof deps.agents?.get === 'function' || typeof deps.sessions?.get === 'function'
  if (!canVerify) {
    // 校验手段缺失时不能当作"已释放"——宁可报失败，也不谎报成功
    return { closed: false, reason: 'cannot-verify-release', steps, errors }
  }

  const stillHeld = deps.agents?.get?.(sessionId) !== undefined || deps.sessions?.get?.(sessionId) !== undefined
  if (errors.length > 0) {
    return { closed: false, reason: errors.join('; '), steps, errors }
  }
  if (stillHeld) return { closed: false, reason: 'still-held', steps, errors }
  return { closed: true, steps }
}
