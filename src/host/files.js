import { readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { isTempId } from './ids.js'

/**
 * 在 sessions 根目录下找属于某个临时会话的目录。
 * 目录命名形如 `<workspace>/session-<id>`；这里按"包含 id"匹配，容忍命名细节。
 */
export function findSessionDirs(root, sessionId) {
  const found = []
  if (!isTempId(sessionId)) return found
  let workspaces
  try {
    workspaces = readdirSync(root, { withFileTypes: true })
  } catch {
    return found
  }
  for (const workspace of workspaces) {
    if (!workspace.isDirectory()) continue
    const workspacePath = join(root, workspace.name)
    let entries
    try {
      entries = readdirSync(workspacePath, { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      if (entry.isDirectory() && entry.name.includes(sessionId)) {
        found.push(join(workspacePath, entry.name))
      }
    }
  }
  return found
}

/** 列出 sessions 根目录下所有残留的临时会话 id（目录名里带的那个）。 */
export function listTempSessionIds(root) {
  const ids = new Set()
  let workspaces
  try {
    workspaces = readdirSync(root, { withFileTypes: true })
  } catch {
    return []
  }
  for (const workspace of workspaces) {
    if (!workspace.isDirectory()) continue
    const workspacePath = join(root, workspace.name)
    let entries
    try {
      entries = readdirSync(workspacePath, { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      const match = /(tchat_[0-9a-f-]{8,})/i.exec(entry.name)
      if (match && isTempId(match[1])) ids.add(match[1])
    }
  }
  return [...ids]
}

/** 删除临时会话在磁盘上的残留，返回删掉的路径。非临时 id 一律拒绝。 */
export function removeSessionFiles(root, sessionId) {
  const removed = []
  for (const dir of findSessionDirs(root, sessionId)) {
    try {
      rmSync(dir, { recursive: true, force: true })
      removed.push(dir)
    } catch {
      // 删不掉就把失败留给调用方通过 removed 数量判断
    }
  }
  return removed
}
