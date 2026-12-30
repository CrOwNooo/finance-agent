/**
 * Performance smoke test against docs/19 §5.4 targets:
 * - hot path query (materialized cube table) p95 <= 2s
 * - single pipeline on mock data <= 10s
 * - movement kernel <= 2s
 * - knowledge read tool call <= 100ms
 *
 * Run: node tests/perf.mjs
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { performance } from 'node:perf_hooks'
import { openStore, quoteIdent } from '../packages/core/lib/store.js'
import { readKnowledge } from '../packages/core/lib/knowledge.js'

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const CORE = path.join(ROOT, 'packages', 'core', 'tools')

function run(script, args) {
  return JSON.parse(execFileSync(process.execPath, [path.join(CORE, script), ...args], { cwd: ROOT, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 }))
}

function percentile(values, p) {
  const sorted = [...values].sort((a, b) => a - b)
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)
  return sorted[Math.max(0, index)]
}

const root = await mkdtemp(path.join(os.tmpdir(), 'fa-perf-'))
try {
  run('init-tenant.mjs', ['--tenant', 'acme', '--root', root])
  run('import-mock.mjs', [
    '--tenant', 'acme', '--root', root,
    '--source', path.join(ROOT, 'mock-data/acme/settle_detail.csv'),
    '--profile', path.join(ROOT, 'mock-data/profiles/acme.yml'),
    '--contracts', path.join(ROOT, 'mock-data/acme/metric-contracts.yml'),
  ])

  // 1. pipeline end-to-end
  const pipelineStart = performance.now()
  const pipeline = run('run-pipeline.mjs', ['--tenant', 'acme', '--pipeline', 'movement_cube', '--root', root])
  const pipelineMs = performance.now() - pipelineStart
  assert.equal(pipeline.ok, true)
  assert.ok(pipelineMs <= 10000, `pipeline took ${pipelineMs.toFixed(0)}ms (> 10000ms)`)
  console.log(`ok: pipeline ${pipelineMs.toFixed(0)}ms (target <= 10000ms)`)

  // 2. movement kernel end-to-end (load + compute + write report)
  const movementStart = performance.now()
  const movement = run('run-movement.mjs', ['--tenant', 'acme', '--root', root])
  const movementMs = performance.now() - movementStart
  assert.equal(movement.ok, true)
  assert.ok(movementMs <= 2000, `movement took ${movementMs.toFixed(0)}ms (> 2000ms)`)
  console.log(`ok: movement ${movementMs.toFixed(0)}ms (target <= 2000ms)`)

  // 3. hot path: read materialized metric table
  const store = await openStore(root, 'acme')
  const hotTimes = []
  for (let i = 0; i < 20; i += 1) {
    const start = performance.now()
    store.db.prepare(`SELECT period, rev, cost, qty FROM ${quoteIdent('cube_movement_period')} WHERE period = ?`).all('2026-10')
    hotTimes.push(performance.now() - start)
  }
  store.close()
  const hotP95 = percentile(hotTimes, 95)
  assert.ok(hotP95 <= 2000, `hot path p95 ${hotP95.toFixed(1)}ms (> 2000ms)`)
  console.log(`ok: hot path p95 ${hotP95.toFixed(2)}ms (target <= 2000ms)`)

  // 4. knowledge read
  const knowledgeTimes = []
  for (let i = 0; i < 20; i += 1) {
    const start = performance.now()
    await readKnowledge(root, 'acme', 'knowledge/metrics/acme-contracts.yml')
    knowledgeTimes.push(performance.now() - start)
  }
  const knowledgeMax = Math.max(...knowledgeTimes)
  assert.ok(knowledgeMax <= 100, `knowledge read max ${knowledgeMax.toFixed(1)}ms (> 100ms)`)
  console.log(`ok: knowledge read max ${knowledgeMax.toFixed(2)}ms (target <= 100ms)`)

  console.log('OK: perf targets met')
} finally {
  await rm(root, { recursive: true, force: true })
}
