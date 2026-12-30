/**
 * Node smoke tests for @finance-agent/core pure helpers.
 * Run: node tools/test_core.mjs
 */
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {
  assertInside, assertTenantId, resolveTenantRoot, tenantLayout, tenantPath, PathEscapeError,
} from '../packages/core/lib/paths.js'
import { initTenant } from '../packages/core/lib/tenant.js'
import { assertReadOnlySql, assertReadOnlyOperation, managedWriteBack, ReadOnlyViolation } from '../packages/core/lib/readonly.js'
import { parseCredentialRef, resolveCredential, redact, CredentialError } from '../packages/core/lib/credentials.js'
import { listKnowledge, readKnowledge, KnowledgePathError } from '../packages/core/lib/knowledge.js'

let passed = 0
async function test(name, fn) {
  try {
    await fn()
    passed += 1
    console.log(`ok: ${name}`)
  } catch (error) {
    console.error(`FAIL: ${name}: ${error?.stack ?? error}`)
    process.exitCode = 1
  }
}

await test('tenant id rejects traversal', () => {
  assert.throws(() => assertTenantId('../evil'))
  assert.throws(() => assertTenantId('A_B'))
  assert.equal(assertTenantId('acme'), 'acme')
})

await test('assertInside rejects escapes', () => {
  assert.throws(() => assertInside('/tmp/tenant', '../other'), PathEscapeError)
  assert.throws(() => assertInside('/tmp/tenant', '/etc/passwd'), PathEscapeError)
  assert.equal(assertInside('/tmp/tenant', 'knowledge/a.yml'), '/tmp/tenant/knowledge/a.yml')
})

await test('resolveTenantRoot precedence', () => {
  assert.equal(resolveTenantRoot('/x', {}), path.resolve('/x'))
  assert.equal(resolveTenantRoot(undefined, { DSH_FINANCE_AGENT_HOME: '/y' }), path.resolve('/y'))
  assert.equal(resolveTenantRoot(undefined, { DSH_HOME: '/z' }), path.join(path.resolve('/z'), 'finance-agent'))
})

await test('read-only gate accepts reads and rejects writes', () => {
  assert.equal(assertReadOnlySql('SELECT 1'), true)
  assert.equal(assertReadOnlySql('with t as (select 1) select * from t'), true)
  assert.equal(assertReadOnlySql("SELECT 'delete from x' AS s"), true)
  assert.throws(() => assertReadOnlySql('DELETE FROM x'), ReadOnlyViolation)
  assert.throws(() => assertReadOnlySql('select 1; drop table x'), ReadOnlyViolation)
  assert.throws(() => assertReadOnlySql('/* c */ update x set a=1'), ReadOnlyViolation)
  assert.throws(() => assertReadOnlySql('PRAGMA journal_mode=WAL'), ReadOnlyViolation)
  assert.equal(assertReadOnlyOperation('query'), true)
  assert.throws(() => assertReadOnlyOperation('insert'), ReadOnlyViolation)
})

await test('managed write-back requires whitelist and audit', async () => {
  const events = []
  const result = await managedWriteBack({
    channel: 'lark', whitelist: ['lark'], audit: e => events.push(e), perform: async () => 'done',
  })
  assert.equal(result, 'done')
  assert.equal(events.length, 1)
  await assert.rejects(() => managedWriteBack({ channel: 'x', whitelist: ['lark'], audit: () => {}, perform: async () => 1 }), ReadOnlyViolation)
  await assert.rejects(() => managedWriteBack({ channel: 'lark', whitelist: ['lark'], perform: async () => 1 }), ReadOnlyViolation)
})

await test('credential references parse and resolve without leaking values', async () => {
  assert.deepEqual(parseCredentialRef('env:MY_TOKEN'), { scheme: 'env', name: 'MY_TOKEN' })
  assert.deepEqual(parseCredentialRef('cred:warehouse'), { scheme: 'cred', name: 'warehouse' })
  assert.throws(() => parseCredentialRef('raw-secret'), CredentialError)
  const value = await resolveCredential('env:MY_TOKEN', { env: { MY_TOKEN: 'super-secret' } })
  assert.equal(value, 'super-secret')
  await assert.rejects(() => resolveCredential('env:MISSING', { env: {} }), CredentialError)
  const redacted = redact({ token: 'abc', nested: { note: 'value super-secret here' } }, ['super-secret'])
  assert.equal(redacted.token, '***')
  assert.ok(!JSON.stringify(redacted).includes('super-secret'))
})

await test('tenant init is idempotent and knowledge read is path-guarded', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'fa-core-'))
  try {
    const first = await initTenant(root, 'acme')
    assert.equal(first.created, true)
    const manifest = await readFile(first.layout.manifest, 'utf8')
    assert.match(manifest, /schema_version: 1/)
    const second = await initTenant(root, 'acme')
    assert.equal(second.created, false)
    const layout = tenantLayout(root, 'acme')
    await writeFile(path.join(layout.knowledge, 'README.md'), '# tenant knowledge\n', 'utf8')
    const files = await listKnowledge(root, 'acme')
    assert.ok(files.includes('knowledge/README.md'))
    const content = await readKnowledge(root, 'acme', 'knowledge/README.md')
    assert.match(content, /tenant knowledge/)
    await assert.rejects(() => readKnowledge(root, 'acme', '../other/manifest.yml'), KnowledgePathError)
    await assert.rejects(() => readKnowledge(root, 'acme', '/etc/passwd'), KnowledgePathError)
    await writeFile(path.join(layout.root, 'pending', 'draft.json'), '{}', 'utf8')
    await assert.rejects(() => readKnowledge(root, 'acme', 'pending/draft.json'), KnowledgePathError)
    assert.equal(await readKnowledge(root, 'acme', 'pending/draft.json', { allowPending: true }), '{}')
    assert.throws(() => tenantPath(root, 'acme', '..', 'retail'), PathEscapeError)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

if (!process.exitCode) console.log(`OK: ${passed} core tests passed`)
