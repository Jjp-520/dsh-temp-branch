import test from 'node:test'
import assert from 'node:assert/strict'
import { pickLastAssistant, formatBringBack, chooseBringBack } from '../src/host/bringback.js'

// ── 取最后一条回答 ────────────────────────────────────────────────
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

// ── 来源标记 ──────────────────────────────────────────────────────
test('formats the brought-back block with a clear label', () => {
  const block = formatBringBack('结论：应该分场景。')
  assert.match(block, /来自临时对话/)
  assert.match(block, /结论：应该分场景/)
})

test('supports a custom label', () => {
  assert.match(formatBringBack('x', '临时对话的结论'), /【临时对话的结论】/)
})

test('refuses to format an empty text', () => {
  assert.equal(formatBringBack(''), '')
  assert.equal(formatBringBack('   '), '')
})

// ── 带回模式 ──────────────────────────────────────────────────────
const msgs = [
  { role: 'user', text: '问题' },
  { role: 'assistant', text: '最后一条回答' },
]

test('raw mode brings the last answer verbatim', () => {
  const picked = chooseBringBack('raw', msgs, '这段总结不该被用')
  assert.equal(picked.mode, 'raw')
  assert.match(picked.text, /【来自临时对话】/)
  assert.match(picked.text, /最后一条回答/)
  assert.equal(picked.text.includes('这段总结不该被用'), false)
})

test('summary mode uses the model summary when present', () => {
  const picked = chooseBringBack('summary', msgs, '这是结论。')
  assert.equal(picked.mode, 'summary')
  assert.match(picked.text, /【临时对话的结论】/)
  assert.match(picked.text, /这是结论/)
})

test('summary mode falls back to the last answer when the summary is empty', () => {
  const picked = chooseBringBack('summary', msgs, '   \n ')
  assert.equal(picked.mode, 'last')
  assert.match(picked.text, /【来自临时对话】/)
  assert.match(picked.text, /最后一条回答/)
})

test('an unknown mode behaves like summary (safe default)', () => {
  const picked = chooseBringBack('nonsense', msgs, '结论')
  assert.equal(picked.mode, 'summary')
})

test('nothing to bring back returns null, not a throw', () => {
  assert.equal(chooseBringBack('raw', [{ role: 'user', text: '只有提问' }], ''), null)
  assert.equal(chooseBringBack('summary', [], '   '), null)
})

test('the label never leaks into the body twice', () => {
  const picked = chooseBringBack('summary', msgs, '结论')
  assert.equal((picked.text.match(/临时对话的结论/g) || []).length, 1)
})
