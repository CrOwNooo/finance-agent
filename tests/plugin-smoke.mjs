/**
 * Core plugin smoke test: load lib/index.js with a fake Cordis context and
 * exercise the provided financeAgent service and bundled skill provider.
 * Run: node tests/plugin-smoke.mjs
 */
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { apply, name, inject } from '../packages/core/lib/index.js'

const root = await mkdtemp(path.join(os.tmpdir(), 'fa-plugin-'))
try {
  let service = null
  let provider = null
  const disposers = []
  const warnings = []
  const ctx = {
    provide(key, value) { if (key === 'financeAgent') service = value },
    effect(factory) { const dispose = factory(); if (typeof dispose === 'function') disposers.push(dispose); return dispose },
    get() { return undefined },
    logger: { info() {}, warn(event, message) { warnings.push(`${event}: ${message}`) } },
    skills: {
      registerProvider(factory) {
        provider = factory({ invalidate() {} })
        return () => { provider = null }
      },
    },
  }
  apply(ctx, { tenantRoot: root })
  assert.equal(name, 'finance-agent-core')
  assert.deepEqual(inject, ['skills'])
  assert.ok(service, 'financeAgent service provided')
  assert.ok(provider, 'skill provider registered')

  // skill provider lists and loads the bundled skill via import.meta.url
  const listed = await provider.list({})
  assert.equal(listed.complete, true)
  assert.ok(listed.candidates.some(candidate => candidate.name === 'finance-knowledge'))
  const candidate = listed.candidates.find(item => item.name === 'finance-knowledge')
  const skill = await provider.get(candidate, {})
  assert.ok(skill.content.includes('Finance knowledge'))
  assert.ok(skill.resourceBase.path.endsWith('/skills/finance-knowledge'))

  // service: tenant init + knowledge read + readonly helpers + health
  const initialized = await service.initTenant('acme')
  assert.equal(initialized.created, true)
  assert.ok((await readFile(initialized.layout.manifest, 'utf8')).includes('schema_version: 1'))
  const health = await service.health()
  assert.equal(health.ok, true)
  assert.equal(health.tenantRoot, root)
  assert.equal(service.assertReadOnlySql('SELECT 1'), true)
  assert.throws(() => service.assertReadOnlySql('DELETE FROM x'), service.ReadOnlyViolation)

  // clean up route disposers if any
  for (const dispose of disposers) await dispose?.()
  console.log('OK: core plugin smoke passed (service + skill provider)')
} finally {
  await rm(root, { recursive: true, force: true })
}
