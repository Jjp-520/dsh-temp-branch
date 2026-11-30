import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))

test('declares bundle patch and web client', () => {
  assert.equal(pkg.name, 'dsh-temp-branch')
  assert.ok(pkg.dsh?.bundle?.patch)
  assert.equal(pkg.dsh?.client?.platform, 'web')
  assert.ok(pkg.engines?.dsh, 'engines.dsh must be declared')
})
