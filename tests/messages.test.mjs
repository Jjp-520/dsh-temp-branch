import test from 'node:test'
import assert from 'node:assert/strict'
import { toTextMessages } from '../src/host/messages.js'

test('joins text blocks and keeps roles', () => {
  const out = toTextMessages([
    { role: 'user', content: [{ type: 'text', text: 'hello' }] },
    { role: 'assistant', content: [{ type: 'text', text: 'hi ' }, { type: 'text', text: 'there' }] },
  ])
  assert.deepEqual(out, [
    { role: 'user', text: 'hello' },
    { role: 'assistant', text: 'hi there' },
  ])
})

test('drops non-text blocks and empty messages', () => {
  const out = toTextMessages([
    { role: 'assistant', content: [{ type: 'tool_use', name: 'bash' }] },
    { role: 'user', content: 'plain string' },
  ])
  assert.deepEqual(out, [
    { role: 'assistant', text: '' },
    { role: 'user', text: 'plain string' },
  ])
})

test('tolerates garbage', () => {
  assert.deepEqual(toTextMessages(undefined), [])
  assert.deepEqual(toTextMessages([null, 42]), [])
})
