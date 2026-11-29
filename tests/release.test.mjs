import test from 'node:test'
import assert from 'node:assert/strict'
import { releaseSession, findEffect } from '../src/host/release.js'

const EFFECT = Symbol.for('cordis.effect')

function disposer(label) {
  const fn = () => { fn.called = true }
  fn[EFFECT] = { label }
  return fn
}

function registryWith(disposers) {
  return { values: () => disposers.map((d) => ({ fibers: [{ _disposables: [d] }] })) }
}

test('finds an effect by label', () => {
  const d = disposer('agentLoop.lifecycle(tchat_1)')
  const registry = registryWith([disposer('other'), d])
  assert.equal(findEffect(registry, 'agentLoop.lifecycle(tchat_1)'), d)
})

test('prefers lifecycle over scope', async () => {
  const life = disposer('agentLoop.lifecycle(tchat_1)')
  const scope = disposer('agentLoop.scope(tchat_1)')
  const registry = registryWith([scope, life])
  assert.equal(await releaseSession(registry, 'tchat_1'), 'lifecycle')
  assert.equal(life.called, true)
  assert.equal(scope.called, undefined)
})

test('falls back to scope', async () => {
  const scope = disposer('agentLoop.scope(tchat_1)')
  assert.equal(await releaseSession(registryWith([scope]), 'tchat_1'), 'scope')
  assert.equal(scope.called, true)
})

test('reports not-found instead of pretending', async () => {
  assert.equal(await releaseSession(registryWith([]), 'tchat_1'), 'not-found')
})

test('tolerates a registry without values()', async () => {
  assert.equal(await releaseSession(undefined, 'tchat_1'), 'not-found')
})
