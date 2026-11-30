import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { findSessionDirs, removeSessionFiles, listTempSessionIds } from '../src/host/files.js'

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'temp-chat-'))
  const ws = join(root, '--D-work--')
  mkdirSync(join(ws, 'session-tchat_abc'), { recursive: true })
  writeFileSync(join(ws, 'session-tchat_abc', 'log.jsonl'), '{}\n')
  mkdirSync(join(ws, 'session-real'), { recursive: true })
  writeFileSync(join(ws, 'session-real', 'log.jsonl'), '{}\n')
  return root
}

test('finds only the temp session directory', () => {
  const root = fixture()
  try {
    const found = findSessionDirs(root, 'tchat_abc')
    assert.equal(found.length, 1)
    assert.ok(found[0].endsWith('session-tchat_abc'))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('removes the temp session directory and leaves the rest', () => {
  const root = fixture()
  try {
    const removed = removeSessionFiles(root, 'tchat_abc')
    assert.equal(removed.length, 1)
    assert.equal(existsSync(join(root, '--D-work--', 'session-tchat_abc')), false)
    assert.equal(existsSync(join(root, '--D-work--', 'session-real')), true)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('refuses ids that are not temp sessions', () => {
  const root = fixture()
  try {
    assert.deepEqual(removeSessionFiles(root, 'real'), [])
    assert.equal(existsSync(join(root, '--D-work--', 'session-real')), true)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('tolerates a missing root', () => {
  assert.deepEqual(findSessionDirs(join(tmpdir(), 'does-not-exist-temp-chat'), 'tchat_abc'), [])
})

// ── 清扫必须直接扫磁盘 ────────────────────────────────────────────
// 回归：`sessionPersistence.list()` 已被 isolation-b 过滤掉 tchat_ 前缀，
// 拿它做清扫永远返回空，磁盘上的残留就这么一直堆着。

function sweepFixture() {
  const root = mkdtempSync(join(tmpdir(), 'temp-chat-sweep-'))
  for (const [ws, ids] of [
    ['--D-a--', ['tchat_11111111-1111-1111-1111-111111111111']],
    ['--D-b--', ['tchat_22222222-2222-2222-2222-222222222222']],
  ]) {
    for (const id of ids) {
      mkdirSync(join(root, ws, `session-${id}`), { recursive: true })
      writeFileSync(join(root, ws, `session-${id}`, 'log.jsonl'), '{}\n')
    }
    mkdirSync(join(root, ws, 'session-real'), { recursive: true })
  }
  return root
}

test('lists leftover temp session ids across every workspace', () => {
  const root = sweepFixture()
  try {
    const ids = listTempSessionIds(root).sort()
    assert.deepEqual(ids, [
      'tchat_11111111-1111-1111-1111-111111111111',
      'tchat_22222222-2222-2222-2222-222222222222',
    ])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('ignores real sessions when listing temp ids', () => {
  const root = sweepFixture()
  try {
    for (const id of listTempSessionIds(root)) assert.ok(id.startsWith('tchat_'))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('returns nothing when the sessions root is missing', () => {
  assert.deepEqual(listTempSessionIds(join(tmpdir(), 'no-such-sessions-root')), [])
})
