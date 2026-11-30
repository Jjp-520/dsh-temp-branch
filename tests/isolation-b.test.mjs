import test from 'node:test'
import assert from 'node:assert/strict'
import { installIsolationB } from '../src/host/isolation-b.js'

// 真实契约：list() 返回 Promise<snapshot[]>，snapshot 形状是 { header: { id } }
function fake() {
  const put = []
  return {
    put,
    persistence: {
      list: async () => [
        { header: { id: 'session-1' } },
        { header: { id: 'tchat_x' } },
      ],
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

test('still works for a synchronous list returning plain rows', () => {
  const f = {
    persistence: { list: () => [{ id: 'a' }, { id: 'tchat_x' }] },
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
