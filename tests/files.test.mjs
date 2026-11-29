import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { findSessionDirs, removeSessionFiles } from '../src/host/files.js'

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
