import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const source = await readFile(new URL('../src/host/plugin.js', import.meta.url), 'utf8')

// 2026-11-30 的崩溃现场：安装/重载插件时 cordis 走 disposal，plugin.js 的 dispose 钩子用裸 id
// 调了 handlers.close（RPC 入参校验层，要 { sessionId }），抛 "sessionId is required"，
// DSH 记成 fatal load failure，host 以退出码 1 退出
// （crash-2026-11-30T14-47-10-720Z-host.log、tests/rpc.test.mjs 里的 close 契约）。
test('dispose 与 /close-all 走 closeLive，不复用 RPC 校验层', () => {
  assert.match(source, /close: closeLive,/, 'createHandlers 的 close 必须指向 closeLive')
  assert.ok(
    source.includes('closeLive(id).catch('),
    'dispose 必须 fire-and-forget 地调 closeLive 并接住 rejection',
  )
  assert.ok(
    !/handlers\.close\(id\)/.test(source),
    '不能把裸 id 传给 handlers.close —— 那会抛 sessionId is required',
  )
})
