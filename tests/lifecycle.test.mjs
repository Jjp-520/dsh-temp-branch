import test from 'node:test'
import assert from 'node:assert/strict'
import { openTempSession, closeTempSession } from '../src/host/lifecycle.js'

function deps(overrides = {}) {
  const created = []
  const calls = []
  const d = {
    created,
    agents: { get: () => undefined },
    sessions: { get: () => undefined },
    persistence: { create: (id, seed) => { created.push({ id, seed }) } },
    busStop: async (id) => { calls.push(['stop', id]) },
    cancelApprovals: async (id) => { calls.push(['cancel', id]) },
    release: async (id) => { calls.push(['release', id]); return 'released' },
    detach: async (id) => { calls.push(['detach', id]); return ['tchat_x'] },
    ...overrides,
  }
  d.calls = calls
  return d
}

test('open creates a tchat session and returns the turn count', async () => {
  const d = deps()
  const r = await openTempSession(d, { parentSessionId: 's1', mode: 'with-context', turns: 2 })
  assert.ok(r.sessionId.startsWith('tchat_'))
  assert.equal(r.turns, 0)
  assert.equal(d.created.length, 1)
  assert.equal(d.created[0].id, r.sessionId)
})

test('open with context seeds the snapshot', async () => {
  const d = deps({
    readMessages: () => [
      { role: 'user', text: 'u1' },
      { role: 'assistant', text: 'a1' },
    ],
  })
  const r = await openTempSession(d, { parentSessionId: 's1', mode: 'with-context', turns: 6 })
  assert.equal(r.turns, 1)
  assert.deepEqual(d.created[0].seed.map((m) => m.text), ['u1', 'a1'])
})

test('open fresh seeds nothing', async () => {
  const d = deps({ readMessages: () => [{ role: 'user', text: 'u1' }] })
  const r = await openTempSession(d, { parentSessionId: 's1', mode: 'fresh', turns: 6 })
  assert.equal(r.turns, 0)
  assert.deepEqual(d.created[0].seed, [])
})

test('close stops the turn first, then releases (approvals die with the turn signal)', async () => {
  const d = deps()
  const r = await closeTempSession(d, 'tchat_x')
  assert.equal(r.closed, true)
  assert.deepEqual(r.steps, { stopped: true, released: true, detached: true })
  assert.deepEqual(d.calls.map((c) => c[0]), ['stop', 'release', 'detach'])
})

test('a failing release still runs detach and reports a partial close', async () => {
  const d = deps({ release: async () => { throw new Error('release blew up') } })
  const r = await closeTempSession(d, 'tchat_x')
  assert.equal(r.closed, false)
  assert.deepEqual(r.steps, { stopped: true, released: false, detached: true })
  assert.match(r.reason, /release/)
  assert.deepEqual(d.calls.map((c) => c[0]), ['stop', 'detach'])
})

test('a failing stop still attempts release', async () => {
  const d = deps({ busStop: async () => { throw new Error('stop blew up') } })
  const r = await closeTempSession(d, 'tchat_x')
  assert.equal(r.steps.stopped, false)
  assert.equal(r.steps.released, true)
  assert.equal(r.closed, false)
})

test('close reports failure when the session is still held', async () => {
  const d = deps({ agents: { get: (id) => ({ id }) } })
  const r = await closeTempSession(d, 'tchat_x')
  assert.equal(r.closed, false)
  assert.ok(r.reason)
})

test('close refuses non-temp ids', async () => {
  const d = deps()
  const r = await closeTempSession(d, 'session-1')
  assert.equal(r.closed, false)
  assert.equal(d.calls.length, 0)
})

test('open attaches the new session to the parent workspace', async () => {
  const attached = []
  const d = deps({ attach: async (id, parent) => { attached.push([id, parent]) } })
  const r = await openTempSession(d, { parentSessionId: 's1', mode: 'fresh', turns: 6 })
  assert.deepEqual(attached, [[r.sessionId, 's1']])
})

test('open with context seeds the new session', async () => {
  const seeded = []
  const d = deps({
    readMessages: () => [{ role: 'user', text: 'u1' }, { role: 'assistant', text: 'a1' }],
    seed: async (id, seed) => { seeded.push([id, seed.map((m) => m.text)]) },
  })
  const r = await openTempSession(d, { parentSessionId: 's1', mode: 'with-context', turns: 6 })
  assert.equal(r.turns, 1)
  assert.deepEqual(seeded, [[r.sessionId, ['u1', 'a1']]])
})

test('a failed seed closes the session and rethrows', async () => {
  const stopped = []
  const d = deps({
    readMessages: () => [{ role: 'user', text: 'u1' }],
    seed: async () => { throw new Error('append rejected') },
    busStop: async (id) => stopped.push(id),
  })
  await assert.rejects(() => openTempSession(d, { parentSessionId: 's1', mode: 'with-context', turns: 6 }), /append rejected/)
  assert.equal(stopped.length, 1)
})

