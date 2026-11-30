import { isTempId } from './ids.js'

/**
 * 启动时清扫上一次进程遗留的临时会话。
 * 只靠"客户端加载时 /close-all"会漏——用户不开界面就不会触发。
 *
 * 依赖注入，便于单测：
 *   { listSessions, release, removeFiles, isLive?, warn? }
 */
export async function sweepStaleSessions(deps) {
  const warn = typeof deps.warn === 'function' ? deps.warn : () => {}
  const isLive = typeof deps.isLive === 'function' ? deps.isLive : () => false

  let rows
  try {
    const result = deps.listSessions()
    rows = result && typeof result.then === 'function' ? await result : result
  } catch (error) {
    warn(`sweep: cannot list sessions: ${String(error)}`)
    return { found: 0, removed: 0 }
  }

  const ids = (Array.isArray(rows) ? rows : [])
    .map((row) => row?.header?.id ?? row?.id)
    .filter((id) => isTempId(id) && !isLive(id))

  let removed = 0
  for (const id of ids) {
    try {
      await deps.release(id)
    } catch (error) {
      warn(`sweep: release ${id} failed: ${String(error)}`)
    }
    try {
      const paths = deps.removeFiles(id)
      if (Array.isArray(paths) && paths.length > 0) removed += 1
    } catch (error) {
      warn(`sweep: delete ${id} failed: ${String(error)}`)
    }
  }

  return { found: ids.length, removed }
}
