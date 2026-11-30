import test from 'node:test'
import assert from 'node:assert/strict'
import { installIsolationB } from '../src/host/isolation-b.js'

// 真实契约：list() 返回 Promise<snapshot[]>，snapshot 形状是 { header: { id } }
function fake() {
  const put = []
  const created = []
  return {
    put,
    created,
    persistence: {
      list: async () => [
        { header: { id: 'session-1' } },
        { header: { id: 'tchat_x' } },
      ],
      create: (header) => {
        created.push(header)
        return { id: header.id }
      },
    },
    projcache: { put: (id) => put.push(id) },
  }
}

test('async list hides temp sessions, put skips them', async () => {
  const f = fake()
  const iso = installIsolationB(f, () => {})
  const rows = await f.persistence.list()
  assert.deepEqual(rows.map((r) => r.header.id), ['session-1'])
  f.projcache.put('tchat_x')
  f.projcache.put('session-1')
  assert.deepEqual(f.put, ['session-1'])
  iso.restore()
  assert.equal((await f.persistence.list()).length, 2)
})

test('creating a child session under a temp parent is refused', () => {
  const f = fake()
  const iso = installIsolationB(f, () => {})
  assert.throws(() => f.persistence.create({ id: 'child-1', parentSession: 'tchat_x' }), /子会话/)
  assert.equal(f.created.length, 0)
  // 普通父会话照常
  f.persistence.create({ id: 'child-2', parentSession: 'session-1' })
  assert.equal(f.created.length, 1)
  iso.restore()
})

test('creating the temp session itself is still allowed', () => {
  const f = fake()
  installIsolationB(f, () => {})
  f.persistence.create({ id: 'tchat_new' })
  assert.equal(f.created.length, 1)
})

test('still works for a synchronous list returning plain rows', () => {
  const f = {
    persistence: { list: () => [{ id: 'a' }, { id: 'tchat_x' }], create: () => ({}) },
    projcache: { put: () => {} },
  }
  const iso = installIsolationB(f, () => {})
  assert.deepEqual(f.persistence.list().map((r) => r.id), ['a'])
  iso.restore()
})

test('restore is idempotent', async () => {
  const f = fake()
  const iso = installIsolationB(f, () => {})
  iso.restore()
  iso.restore()
  assert.equal((await f.persistence.list()).length, 2)
})

test('installing twice does not double-wrap', async () => {
  const f = fake()
  const a = installIsolationB(f, () => {})
  const b = installIsolationB(f, () => {})
  assert.equal(a, b)
  a.restore()
  assert.equal((await f.persistence.list()).length, 2)
  b.restore()
})
