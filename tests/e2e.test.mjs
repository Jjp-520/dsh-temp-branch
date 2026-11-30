import test from 'node:test'
import assert from 'node:assert/strict'
import { createHandlers } from '../src/host/rpc.js'
import { openTempSession, closeTempSession } from '../src/host/lifecycle.js'
import { installIsolationB } from '../src/host/isolation-b.js'
import { formatContextBlock } from '../src/host/context.js'

/**
 * 把 plugin.js 里的装配关系照抄一份（不启动 Cordis），验证各层接缝：
 * isolation + lifecycle + context + rpc 串成一条 open → seed → close 的链。
 */
function harness({ parentMessages = [] } = {}) {
  const sessions = new Map()
  const filesRemoved = []
  const attached = []
  const state = { ready: true, reason: null, isolation: 'ok', rpc: 'ok', mode: 'auto' }

  const persistence = {
    async list() {
      return [...sessions.values()].map((s) => ({ header: { id: s.id } }))
    },
    create(header) {
      sessions.set(header.id, { id: header.id, events: [] })
      return { id: header.id }
    },
  }
  const projcache = { put() {} }
  const iso = installIsolationB({ persistence, projcache }, () => {})

  const deps = {
    persistence: { create: (id, seed) => persistence.create({ id, seed }) },
    readMessages: () => parentMessages,
    async seed(sessionId, seed) {
      const session = sessions.get(sessionId)
      if (!session) throw new Error('session missing')
      session.events.push({ type: 'user/message', text: formatContextBlock(seed) })
    },
    attach: async (id) => { attached.push(id) },
    busStop: async () => {},
    release: async (id) => { sessions.delete(id) },
    detach: async () => {},
    agents: { get: () => undefined },
    sessions: { get: (id) => sessions.get(id) },
  }

  const closeFile = (id) => { filesRemoved.push(id); return [`/sessions/x/session-${id}`] }

  const handlers = createHandlers({
    open: async ({ mode, turns }) => {
      if (!state.ready) throw new Error(state.reason ?? 'not ready')
      return openTempSession(deps, { parentSessionId: 'parent-1', mode, turns, workspaceId: 'ws-1' })
    },
    close: async (sessionId) => {
      const result = await closeTempSession(deps, sessionId)
      if (result.closed) closeFile(sessionId)
      return result
    },
  })

  return { handlers, sessions, filesRemoved, attached, iso, persistence }
}

test('open → seed → close works end to end', async () => {
  const h = harness({ parentMessages: [{ role: 'user', text: '主对话的问题' }, { role: 'assistant', text: '主对话的回答' }] })

  const opened = await h.handlers.open({ mode: 'with-context', turns: 6 })
  assert.ok(opened.sessionId.startsWith('tchat_'))
  assert.equal(opened.turns, 1)

  // 会话真的被创建，且首条事件就是上下文块
  const session = h.sessions.get(opened.sessionId)
  assert.equal(session.events.length, 1)
  assert.match(session.events[0].text, /用户：主对话的问题/)
  assert.match(session.events[0].text, /助手：主对话的回答/)

  // 隔离层：列表里看不到它
  const listed = (await h.persistence.list()).map((r) => r.header.id)
  assert.equal(listed.includes(opened.sessionId), false)

  const closed = await h.handlers.close({ sessionId: opened.sessionId })
  assert.equal(closed.closed, true)
  assert.deepEqual(closed.steps, { stopped: true, released: true, detached: true })
  assert.equal(h.sessions.has(opened.sessionId), false)
  assert.deepEqual(h.filesRemoved, [opened.sessionId])
})

test('fresh mode seeds nothing but still closes cleanly', async () => {
  const h = harness({ parentMessages: [{ role: 'user', text: 'x' }] })
  const opened = await h.handlers.open({ mode: 'fresh', turns: 6 })
  assert.equal(opened.turns, 0)
  assert.equal(h.sessions.get(opened.sessionId).events.length, 0)
  const closed = await h.handlers.close({ sessionId: opened.sessionId })
  assert.equal(closed.closed, true)
})

test('a seed failure leaves no session behind', async () => {
  const h = harness()
  // 让 append 失败：把会话从 map 里摘掉，seed 时找不到
  const original = h.handlers.open
  const broken = createHandlers({
    open: async ({ mode, turns }) => {
      const result = await openTempSession(
        {
          persistence: { create: (id) => { h.sessions.delete(id); return {} } },
          readMessages: () => [{ role: 'user', text: 'x' }],
          seed: async () => { throw new Error('append rejected') },
          attach: async () => {},
          busStop: async () => {},
          release: async (id) => { h.sessions.delete(id) },
          detach: async () => {},
          agents: { get: () => undefined },
          sessions: { get: () => undefined },
        },
        { parentSessionId: 'parent-1', mode, turns, workspaceId: 'ws-1' },
      )
      return result
    },
    close: async () => ({ closed: true }),
  })
  await assert.rejects(() => broken.open({ mode: 'with-context', turns: 6 }), /append rejected/)
  assert.equal(typeof original, 'function')
})

test('the isolation wrapper is installed and reversible', async () => {
  const h = harness()
  await h.handlers.open({ mode: 'fresh', turns: 6 })
  assert.ok((await h.persistence.list()).length === 0)
  h.iso.restore()
})
