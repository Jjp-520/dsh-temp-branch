import { isTempId } from './ids.js'

const WRAP = Symbol.for('dsh-temp-chat.wrapped')

/** snapshot 的真实形状是 { header: { id } }；兼容直接带 id 的行，便于测试。 */
function rowId(row) {
  return row?.header?.id ?? row?.id
}

/**
 * B 模式隔离：会话照常落盘，但列表与投影缓存里看不到临时会话。
 * 安装与还原都幂等：重复安装返回同一个句柄。
 *
 * 注意：`list()` 是 async（返回 Promise<snapshot[]>），必须用 then 链过滤，
 * 同步判断 Array.isArray 会直接漏掉整个过滤——这是第一版最大的坑。
 */
export function installIsolationB({ persistence, projcache }, _warn = () => {}) {
  const existing = persistence?.[WRAP]
  if (existing) return existing

  const originalList = persistence.list
  const originalPut = projcache.put
  let restored = false

  const keepVisible = (rows) =>
    Array.isArray(rows) ? rows.filter((row) => !isTempId(rowId(row))) : rows

  persistence.list = function listWithoutTemp(...args) {
    const result = originalList.apply(this, args)
    return result && typeof result.then === 'function' ? result.then(keepVisible) : keepVisible(result)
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
