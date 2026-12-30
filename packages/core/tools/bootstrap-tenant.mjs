#!/usr/bin/env node
/**
 * One-command tenant assembly (Step 6):
 *   init tenant -> import source/profile/contracts -> run pipeline -> run movement.
 *
 * Demo mode (uses the repository mock-data):
 *   node packages/core/tools/bootstrap-tenant.mjs --demo acme|retail|all [--root DIR]
 *
 * Explicit mode (a real or custom source):
 *   node packages/core/tools/bootstrap-tenant.mjs --tenant acme \
 *     --source data/settle_detail.csv --profile profiles/acme.yml \
 *     --contracts contracts/acme.yml --pipeline movement_cube \
 *     [--movement] [--root DIR]
 */
import { access } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { resolveTenantRoot } from '../lib/paths.js'
import { importMockSource } from '../lib/import-mock.js'
import { runPipeline } from '../lib/pipeline.js'
import { runMovementForTenant } from '../lib/movement-run.js'

function arg(name) {
  const index = process.argv.indexOf(`--${name}`)
  return index >= 0 ? process.argv[index + 1] : undefined
}

const DEMO = {
  acme: {
    source: 'mock-data/acme/settle_detail.csv',
    profile: 'mock-data/profiles/acme.yml',
    contracts: 'mock-data/acme/metric-contracts.yml',
    pipeline: 'movement_cube',
  },
  retail: {
    source: 'mock-data/retail/store_sales.csv',
    profile: 'mock-data/profiles/retail.yml',
    contracts: 'mock-data/retail/metric-contracts.yml',
    pipeline: 'movement_cube_retail',
  },
}

async function exists(file) {
  try { await access(file); return true } catch { return false }
}

async function resolvePlan() {
  const demo = arg('demo')
  if (demo) {
    const repoRoot = path.resolve(fileURLToPath(new URL('../../../', import.meta.url)))
    const tenants = demo === 'all' ? ['acme', 'retail'] : [demo]
    const plans = []
    for (const tenant of tenants) {
      const def = DEMO[tenant]
      if (!def) throw new Error(`unknown demo tenant: ${tenant} (expected acme, retail, all)`)
      const plan = { tenant, pipeline: def.pipeline, movement: true }
      for (const key of ['source', 'profile', 'contracts']) {
        const file = path.resolve(repoRoot, def[key])
        if (!(await exists(file))) throw new Error(`demo file not found: ${file} (run from a repository checkout or pass explicit flags)`)
        plan[key] = file
      }
      plans.push(plan)
    }
    return plans
  }
  const tenant = arg('tenant')
  const source = arg('source')
  const profile = arg('profile')
  const contracts = arg('contracts')
  const pipeline = arg('pipeline')
  if (!tenant || !source || !profile || !contracts || !pipeline) {
    throw Object.assign(new Error('usage: bootstrap-tenant.mjs --demo acme|retail|all OR --tenant <id> --source <csv> --profile <yml> --contracts <yml> --pipeline <id> [--movement] [--root DIR]'), { usage: true })
  }
  return [{ tenant, source: path.resolve(source), profile: path.resolve(profile), contracts: path.resolve(contracts), pipeline, movement: process.argv.includes('--movement') }]
}

let plans
try {
  plans = await resolvePlan()
} catch (error) {
  console.error(error?.message ?? String(error))
  process.exit(2)
}
const root = resolveTenantRoot(arg('root'))
const results = []
let failed = false
for (const plan of plans) {
  const summary = { tenant: plan.tenant, ok: false, steps: {} }
  try {
    const imported = await importMockSource({
      tenantRoot: root, tenantId: plan.tenant, source: plan.source, profile: plan.profile, contracts: plan.contracts,
    })
    summary.steps.import = { ok: true, golden_truth: imported.golden_truth }
    const pipelineOutcome = await runPipeline({ tenantRoot: root, tenantId: plan.tenant, pipelineId: plan.pipeline, actor: 'bootstrap' })
    summary.steps.pipeline = {
      ok: pipelineOutcome.ok,
      skipped: pipelineOutcome.skipped ?? false,
      run_id: pipelineOutcome.run?.run_id ?? null,
      status: pipelineOutcome.run?.status ?? null,
      outputs: (pipelineOutcome.run?.outputs ?? []).map(output => output.table),
      error: pipelineOutcome.error ?? null,
    }
    if (!pipelineOutcome.ok) throw new Error(`pipeline failed: ${JSON.stringify(pipelineOutcome.error)}`)
    if (plan.movement) {
      const movement = await runMovementForTenant({ tenantRoot: root, tenantId: plan.tenant, actor: 'bootstrap' })
      summary.steps.movement = {
        ok: movement.ok,
        status: movement.status,
        anchor: movement.result?.anchor ?? null,
        base: movement.result?.base ?? null,
        label: movement.result?.overall?.label ?? null,
        verdict: movement.result?.overall?.verdict ?? null,
        dq: movement.result?.quality?.dq?.length ?? 0,
        closure_failures: movement.result?.quality?.closure?.filter(item => !item.ok).length ?? 0,
        files: movement.files,
      }
      if (!movement.ok) throw new Error(`movement failed: ${JSON.stringify(movement.error ?? movement.result?.errors)}`)
    }
    summary.ok = true
  } catch (error) {
    summary.error = { code: error?.code ?? 'bootstrap-error', message: String(error?.message ?? error) }
    failed = true
  }
  results.push(summary)
}
console.log(JSON.stringify({ ok: !failed, tenant_root: root, results }, null, 2))
process.exitCode = failed ? 1 : 0
