import test from 'node:test'
import assert from 'node:assert/strict'
import { buildSummaryPrompt, clampTranscript } from '../src/host/summarize.js'

const m = (role, text) => ({ role, text })

test('the prompt carries the conversation transcript', () => {
  const { system, user } = buildSummaryPrompt([
    m('user', '利己还是利他？'),
    m('assistant', '取决于制度。'),
  ])
  assert.match(user, /利己还是利他/)
  assert.match(user, /取决于制度/)
  assert.match(system, /总结/)
})

test('the prompt asks for a conclusion, not a transcript', () => {
  const { user } = buildSummaryPrompt([m('user', 'x')])
  assert.match(user, /结论/)
})

test('empty transcript still yields a usable prompt', () => {
  const { user } = buildSummaryPrompt([])
  assert.ok(user.length > 0)
})

test('a very long transcript is clamped', () => {
  const long = Array.from({ length: 200 }, (_, i) => m('user', `第 ${i} 条：${'内容'.repeat(40)}`))
  const { user } = buildSummaryPrompt(long, 2000)
  assert.ok(user.length < 4000, `length=${user.length}`)
  assert.match(user, /省略/)
})

test('clampTranscript keeps the tail (recent turns matter most)', () => {
  const out = clampTranscript(['aaa', 'bbb', 'ccc'], 6)
  assert.ok(out.endsWith('ccc'))
})

test('tool messages are ignored', () => {
  const { user } = buildSummaryPrompt([m('tool', 'SHOULD_NOT_APPEAR'), m('user', 'hello')])
  assert.equal(user.includes('SHOULD_NOT_APPEAR'), false)
})
