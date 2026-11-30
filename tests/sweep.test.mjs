import test from 'node:test'
import assert from 'node:assert/strict'
import { sweepStaleSessions } from '../src/host/sweep.js'

const rows = [
  { header: { id: 'session-1' } },
  { header: { id: 'tchat_a' } },
  { header: { id: 'tchat_b' } },
]

function deps(overrides = {}) {
  const released = []
  const removed = []
  const warnings = []
  return {
    released,
    removed,
    warnings,
    listSessions: async () => rows,
    release: async (id) => { released.push(id) },
    removeFiles: (id) => { removed.push(id); return [`/x/${id}`] },
    warn: (message) => warnings.push(message),
    ...overrides,
  }
}

test('releases and deletes every stale temp session, leaves normal ones alone', async () => {
  const d = deps()
  const result = await sweepStaleSessions(d)
  assert.deepEqual(d.released, ['tchat_a', 'tchat_b'])
  assert.deepEqual(d.removed, ['tchat_a', 'tchat_b'])
  assert.deepEqual(result, { found: 2, removed: 2 })
})

test('skips sessions that are still live in this process', async () => {
  const d = deps({ isLive: (id) => id === 'tchat_a' })
  const result = await sweepStaleSessions(d)
  assert.deepEqual(d.released, ['tchat_b'])
  assert.equal(result.found, 1)
})

test('a failing release does not stop the sweep', async () => {
  const d = deps({ release: async (id) => { if (id === 'tchat_a') throw new Error('nope') } })
  const result = await sweepStaleSessions(d)
  assert.equal(d.warnings.length, 1)
  assert.equal(result.removed, 2)
})

test('a failing list is reported, not thrown', async () => {
  const d = deps({ listSessions: async () => { throw new Error('db down') } })
  const result = await sweepStaleSessions(d)
  assert.deepEqual(result, { found: 0, removed: 0 })
  assert.equal(d.warnings.length, 1)
})

test('a synchronous list result works too', async () => {
  const d = deps({ listSessions: () => rows })
  assert.deepEqual(await sweepStaleSessions(d), { found: 2, removed: 2 })
})

test('garbage rows are ignored', async () => {
  const d = deps({ listSessions: async () => [null, 42, { header: null }, { id: 'tchat_c' }] })
  const result = await sweepStaleSessions(d)
  assert.deepEqual(d.released, ['tchat_c'])
  assert.equal(result.found, 1)
})
