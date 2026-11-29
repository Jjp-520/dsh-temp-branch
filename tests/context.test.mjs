import test from 'node:test'
import assert from 'node:assert/strict'
import { buildSnapshot } from '../src/host/context.js'

const m = (role, text) => ({ role, text })

test('keeps the last N turns and drops tool noise', () => {
  const messages = [
    m('user', 'u1'), m('assistant', 'a1'), m('tool', 't1'),
    m('user', 'u2'), m('assistant', 'a2'),
    m('user', 'u3'), m('assistant', 'a3'),
  ]
  const { seed, turns } = buildSnapshot(messages, 2)
  assert.deepEqual(seed.map((x) => x.text), ['u2', 'a2', 'u3', 'a3'])
  assert.equal(turns, 2)
})

test('empty history yields an empty snapshot', () => {
  assert.deepEqual(buildSnapshot([], 6), { seed: [], turns: 0 })
})

test('fewer turns than asked reports what it actually took', () => {
  const { seed, turns } = buildSnapshot([m('user', 'u1'), m('assistant', 'a1')], 6)
  assert.equal(turns, 1)
  assert.equal(seed.length, 2)
})

test('a history of only tool messages yields an empty snapshot', () => {
  assert.deepEqual(buildSnapshot([m('tool', 't1'), m('assistant', '')], 6), { seed: [], turns: 0 })
})

test('skips tool-only turns when counting turns', () => {
  const messages = [
    m('user', 'u1'), m('assistant', 'a1'),
    m('user', 'u2'), m('tool', 't1'), m('tool', 't2'),
    m('user', 'u3'), m('assistant', 'a3'),
  ]
  const { seed, turns } = buildSnapshot(messages, 2)
  assert.equal(turns, 2)
  assert.deepEqual(seed.map((x) => x.text), ['u2', 'u3', 'a3'])
})
