#!/usr/bin/env node
/**
 * Run a pipeline for a tenant.
 *
 *   node packages/core/tools/run-pipeline.mjs --tenant acme --pipeline movement_cube [--root DIR] [--force]
 */
import { resolveTenantRoot } from '../lib/paths.js'
import { runPipeline } from '../lib/pipeline.js'

function arg(name) {
  const index = process.argv.indexOf(`--${name}`)
  return index >= 0 ? process.argv[index + 1] : undefined
}

const tenantId = arg('tenant')
const pipelineId = arg('pipeline')
if (!tenantId || !pipelineId) {
  console.error('usage: run-pipeline.mjs --tenant <id> --pipeline <id> [--root DIR] [--force]')
  process.exit(2)
}
const root = resolveTenantRoot(arg('root'))
const outcome = await runPipeline({
  tenantRoot: root,
  tenantId,
  pipelineId,
  force: process.argv.includes('--force'),
  actor: 'cli',
})
console.log(JSON.stringify({
  ok: outcome.ok,
  skipped: outcome.skipped ?? false,
  run_id: outcome.run?.run_id ?? null,
  status: outcome.run?.status ?? null,
  steps: outcome.run?.steps?.map(step => ({ id: step.id, status: step.status, metrics: step.metrics })) ?? [],
  gates: outcome.run?.gates ?? [],
  outputs: outcome.run?.outputs ?? [],
  error: outcome.error ?? null,
}, null, 2))
process.exitCode = outcome.ok ? 0 : 1
