import test from 'node:test'
import assert from 'node:assert/strict'
import { installIsolationB } from '../src/host/isolation-b.js'

function fake() {
  const put = []
  return {
    put,
    persistence: { list: () => [{ id: 'session-1' }, { id: 'tchat_x' }] },
    projcache: { put: (id) => put.push(id) },
  }
}

test('list hides temp sessions, put skips them', () => {
  const f = fake()
  const iso = installIsolationB(f, () => {})
  assert.deepEqual(f.persistence.list().map((x) => x.id), ['session-1'])
  f.projcache.put('tchat_x')
  f.projcache.put('session-1')
  assert.deepEqual(f.put, ['session-1'])
  iso.restore()
  assert.equal(f.persistence.list().length, 2)
})

test('restore is idempotent', () => {
  const f = fake()
  const iso = installIsolationB(f, () => {})
  iso.restore()
  iso.restore()
  assert.equal(f.persistence.list().length, 2)
})

test('installing twice does not double-wrap', () => {
  const f = fake()
  const a = installIsolationB(f, () => {})
  const b = installIsolationB(f, () => {})
  assert.equal(a, b)
  a.restore()
  assert.equal(f.persistence.list().length, 2)
  b.restore()
})
