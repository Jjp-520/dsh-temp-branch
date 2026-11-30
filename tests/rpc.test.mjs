import test from 'node:test'
import assert from 'node:assert/strict'
import { createHandlers } from '../src/host/rpc.js'

test('open rejects an unknown mode', async () => {
  const h = createHandlers({ open: async () => ({}), close: async () => ({}) })
  await assert.rejects(() => h.open({ mode: 'strange' }), /mode/)
})

test('open passes a valid request through and clamps turns', async () => {
  let seen
  const h = createHandlers({
    open: async (req) => {
      seen = req
      return { sessionId: 'tchat_1', turns: 0 }
    },
    close: async () => ({}),
  })
  const r = await h.open({ mode: 'with-context', turns: 999 })
  assert.equal(seen.mode, 'with-context')
  assert.equal(seen.turns, 50)
  assert.equal(r.sessionId, 'tchat_1')
})

test('open defaults turns to 6', async () => {
  let seen
  const h = createHandlers({
    open: async (req) => {
      seen = req
      return {}
    },
    close: async () => ({}),
  })
  await h.open({ mode: 'fresh' })
  assert.equal(seen.turns, 6)
})

test('close requires a sessionId', async () => {
  const h = createHandlers({ open: async () => ({}), close: async () => ({ closed: true }) })
  await assert.rejects(() => h.close({}), /sessionId/)
})

test('close passes the sessionId through', async () => {
  let seen
  const h = createHandlers({
    open: async () => ({}),
    close: async (id) => {
      seen = id
      return { closed: true }
    },
  })
  assert.deepEqual(await h.close({ sessionId: 'tchat_1' }), { closed: true })
  assert.equal(seen, 'tchat_1')
})

test('open forwards the parent session id', async () => {
  let seen
  const h = createHandlers({ open: async (req) => { seen = req; return {} }, close: async () => ({}) })
  await h.open({ mode: 'fresh', parentSessionId: 'session-1' })
  assert.equal(seen.parentSessionId, 'session-1')
})
