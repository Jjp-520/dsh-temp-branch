import test from 'node:test'
import assert from 'node:assert/strict'
import { pickLastAssistant, formatBringBack } from '../src/host/bringback.js'

test('picks the last non-empty assistant reply', () => {
  const messages = [
    { role: 'user', text: 'q1' },
    { role: 'assistant', text: 'a1' },
    { role: 'tool', text: 'noise' },
    { role: 'assistant', text: 'a2' },
    { role: 'assistant', text: '   ' },
  ]
  assert.equal(pickLastAssistant(messages), 'a2')
})

test('returns empty string when there is no assistant reply yet', () => {
  assert.equal(pickLastAssistant([{ role: 'user', text: 'q1' }]), '')
  assert.equal(pickLastAssistant([]), '')
  assert.equal(pickLastAssistant(undefined), '')
})

test('formats the brought-back block with a clear label', () => {
  const block = formatBringBack('结论：应该分场景。')
  assert.match(block, /来自临时对话/)
  assert.match(block, /结论：应该分场景/)
})

test('refuses to format an empty text', () => {
  assert.equal(formatBringBack(''), '')
  assert.equal(formatBringBack('   '), '')
})
