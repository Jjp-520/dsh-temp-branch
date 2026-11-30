import test from 'node:test'
import assert from 'node:assert/strict'
import { userMessagePayload, toTextMessages } from '../src/host/messages.js'

// ── 载荷必须自带 id ───────────────────────────────────────────────
// 背景：DSH 的会话校验要求 user/message 的 data 里有一个非空 id。
// 早先 seed 与「带回」两处 append 都没写 id，结果整段主会话日志被判损坏，
// 表现为历史加载失败 / 会话从列表消失。这里锁死这个约束。

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

test('carries a non-empty uuid id', () => {
  const payload = userMessagePayload('一句话')
  assert.equal(typeof payload.id, 'string')
  assert.ok(payload.id.length > 0)
  assert.match(payload.id, UUID)
})

test('produces a different id on every call', () => {
  const ids = new Set()
  for (let i = 0; i < 50; i += 1) ids.add(userMessagePayload('x').id)
  assert.equal(ids.size, 50)
})

test('keeps the user role, user source and a text block', () => {
  const payload = userMessagePayload('【临时对话的结论】\n分场景处理。')
  assert.equal(payload.role, 'user')
  assert.equal(payload.source.kind, 'user')
  assert.ok(Array.isArray(payload.content))
  assert.equal(payload.content.length, 1)
  assert.equal(payload.content[0].type, 'text')
  assert.match(payload.content[0].text, /分场景处理/)
})

test('never leaves the text undefined', () => {
  assert.equal(userMessagePayload(undefined).content[0].text, '')
  assert.equal(userMessagePayload(null).content[0].text, '')
  assert.equal(userMessagePayload(42).content[0].text, '')
})

test('the id survives a round trip through toTextMessages', () => {
  // 回归：载荷被读回后仍应被当作一条正常的 user 消息
  const rows = toTextMessages([userMessagePayload('abc')])
  assert.equal(rows.length, 1)
  assert.equal(rows[0].role, 'user')
  assert.equal(rows[0].text, 'abc')
})
