import test from 'node:test'
import assert from 'node:assert/strict'
import { rectKey, clampRect, DEFAULT_RECT } from '../src/client/rect.js'

test('rect is keyed by the parent session', () => {
  assert.equal(rectKey('session-1'), 'tempChat.rect.session-1')
})

test('a visible rect is left untouched', () => {
  const rect = { x: 100, y: 100, w: 420, h: 520 }
  assert.deepEqual(clampRect(rect, { w: 1280, h: 800 }), rect)
})

test('an off-screen rect is pulled back inside', () => {
  const rect = clampRect({ x: 9999, y: 9999, w: 420, h: 520 }, { w: 1280, h: 800 })
  assert.ok(rect.x >= 0 && rect.x + rect.w <= 1280, `x=${rect.x}`)
  assert.ok(rect.y >= 0 && rect.y + rect.h <= 800, `y=${rect.y}`)
})

test('a negative rect is clamped to the origin', () => {
  const rect = clampRect({ x: -500, y: -400, w: 420, h: 520 }, { w: 1280, h: 800 })
  assert.equal(rect.x, 0)
  assert.equal(rect.y, 0)
})

test('a rect larger than the viewport is shrunk to fit', () => {
  const rect = clampRect({ x: 0, y: 0, w: 3000, h: 2000 }, { w: 1280, h: 800 })
  assert.ok(rect.w <= 1280 && rect.h <= 800)
})

test('a tiny viewport still yields the minimum size', () => {
  const rect = clampRect({ x: 10, y: 10, w: 420, h: 520 }, { w: 300, h: 200 })
  assert.ok(rect.w >= 200 && rect.h >= 150)
  assert.ok(rect.x >= 0 && rect.y >= 0)
})

test('missing or garbage rect falls back to the default', () => {
  assert.deepEqual(clampRect(undefined, { w: 1280, h: 800 }), clampRect(DEFAULT_RECT, { w: 1280, h: 800 }))
  assert.deepEqual(clampRect({ x: 'a', y: null, w: NaN, h: 0 }, { w: 1280, h: 800 }), clampRect(DEFAULT_RECT, { w: 1280, h: 800 }))
})
