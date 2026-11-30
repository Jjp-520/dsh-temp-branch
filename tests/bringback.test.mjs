import test from 'node:test'
import assert from 'node:assert/strict'
import { pickLastAssistant, formatBringBack, chooseBringBack } from '../src/host/bringback.js'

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

// raw 模式就是用户要的那条最短路径：1+1 的答案原样带回，不调模型
test('raw mode brings back the last answer verbatim, ignoring any summary', () => {
  const messages = [{ role: 'user', text: '1+1=?' }, { role: 'assistant', text: '2' }]
  const result = chooseBringBack('raw', messages, '模型说了一大段结论')
  assert.equal(result.mode, 'last')
  assert.equal(result.text, '【来自临时对话】\n2')
})

test('summary mode prefers the model conclusion when there is one', () => {
  const messages = [{ role: 'user', text: '1+1=?' }, { role: 'assistant', text: '2' }]
  const result = chooseBringBack('summary', messages, '1+1 等于 2。')
  assert.equal(result.mode, 'summary')
  assert.equal(result.text, '【临时对话的结论】\n1+1 等于 2。')
})

test('summary mode falls back to the last answer when the model gave nothing', () => {
  const messages = [{ role: 'assistant', text: '2' }]
  const result = chooseBringBack('summary', messages, '   ')
  assert.equal(result.mode, 'last')
  assert.equal(result.text, '【来自临时对话】\n2')
})

test('returns undefined when there is nothing to bring back', () => {
  assert.equal(chooseBringBack('raw', [{ role: 'user', text: '1+1=?' }], ''), undefined)
  assert.equal(chooseBringBack('summary', [], ''), undefined)
})
