import { isTempId } from './ids.js'

const WRAP = Symbol.for('dsh-temp-chat.wrapped')

/**
 * B 模式隔离：会话照常落盘，但列表与投影缓存里看不到临时会话。
 * 安装与还原都幂等：重复安装返回同一个句柄。
 */
export function installIsolationB({ persistence, projcache }, _warn = () => {}) {
  const existing = persistence?.[WRAP]
  if (existing) return existing

  const originalList = persistence.list
  const originalPut = projcache.put
  let restored = false

  persistence.list = function listWithoutTemp(...args) {
    const rows = originalList.apply(this, args)
    return Array.isArray(rows) ? rows.filter((row) => !isTempId(row?.id)) : rows
  }

  projcache.put = function putWithoutTemp(sessionId, ...rest) {
    if (isTempId(sessionId)) return undefined
    return originalPut.call(this, sessionId, ...rest)
  }

  const handle = {
    mode: 'b',
    restore() {
      if (restored) return
      restored = true
      persistence.list = originalList
      projcache.put = originalPut
      delete persistence[WRAP]
    },
  }

  persistence[WRAP] = handle
  return handle
}
