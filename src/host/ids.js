import { randomUUID } from 'node:crypto'

export const TEMP_PREFIX = 'tchat_'

export function isTempId(id) {
  return typeof id === 'string' && id.startsWith(TEMP_PREFIX)
}

export function newTempId() {
  return `${TEMP_PREFIX}${randomUUID()}`
}
