import test from 'node:test'
import assert from 'node:assert/strict'
import { isTempId, newTempId, TEMP_PREFIX } from '../src/host/ids.js'
import { readConfig } from '../src/host/config.js'

test('newTempId carries the prefix and is recognised', () => {
  const id = newTempId()
  assert.ok(id.startsWith(TEMP_PREFIX))
  assert.equal(isTempId(id), true)
  assert.equal(isTempId('session-123'), false)
  assert.equal(isTempId(undefined), false)
})

test('two ids differ', () => {
  assert.notEqual(newTempId(), newTempId())
})

test('config falls back on garbage', () => {
  assert.deepEqual(readConfig(undefined), { defaultTurns: 6, isolationMode: 'auto' })
  assert.deepEqual(readConfig({ defaultTurns: -3, isolationMode: 'x' }), { defaultTurns: 6, isolationMode: 'auto' })
  assert.deepEqual(readConfig({ defaultTurns: 10, isolationMode: 'b' }), { defaultTurns: 10, isolationMode: 'b' })
})
