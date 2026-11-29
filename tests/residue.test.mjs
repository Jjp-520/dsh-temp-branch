import test from 'node:test'
import assert from 'node:assert/strict'
import { pickStaleTabs } from '../src/client/stale-tabs.js'

test('drops temp tabs on restore', () => {
  const tabs = [{ kind: 'temp-chat', id: 1 }, { kind: 'files', id: 2 }]
  assert.deepEqual(pickStaleTabs(tabs), [1])
})

test('nothing to drop when there are none', () => {
  assert.deepEqual(pickStaleTabs([{ kind: 'files', id: 2 }]), [])
})

test('tolerates garbage', () => {
  assert.deepEqual(pickStaleTabs(undefined), [])
  assert.deepEqual(pickStaleTabs([null, { kind: 'temp-chat' }]), [])
})
