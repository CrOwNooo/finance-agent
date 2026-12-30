#!/usr/bin/env node
/**
 * Run movement analysis for a tenant and write report + read-only page.
 *
 *   node packages/core/tools/run-movement.mjs --tenant acme [--anchor 2026-10] [--base 2026-09] \
 *     [--scope '{"region":["China"]}'] [--root DIR] [--json]
 */
import { resolveTenantRoot } from '../lib/paths.js'
import { runMovementForTenant } from '../lib/movement-run.js'

function arg(name) {
  const index = process.argv.indexOf(`--${name}`)
  return index >= 0 ? process.argv[index + 1] : undefined
}

const tenantId = arg('tenant')
if (!tenantId) {
  console.error('usage: run-movement.mjs --tenant <id> [--anchor YYYY-MM] [--base YYYY-MM] [--scope JSON] [--root DIR] [--json]')
  process.exit(2)
}
const root = resolveTenantRoot(arg('root'))
let scope
if (arg('scope')) {
  try { scope = JSON.parse(arg('scope')) } catch {
    console.error('--scope must be a JSON object, e.g. \'{"region":["China"]}\'')
    process.exit(2)
  }
}
const outcome = await runMovementForTenant({
  tenantRoot: root,
  tenantId,
  anchor: arg('anchor'),
  base: arg('base'),
  scope,
  actor: 'cli',
})
if (process.argv.includes('--json')) {
  console.log(JSON.stringify(outcome, null, 2))
} else {
  const r = outcome.result
  const summary = {
    ok: outcome.ok,
    status: outcome.status,
    run_id: outcome.run?.run_id ?? null,
    anchor: r?.anchor ?? null,
    base: r?.base ?? null,
    overall: r?.overall ? {
      rev1: r.overall.rev1, rev0: r.overall.rev0, d_rev: r.overall.d_rev,
      gm1: r.overall.gm1, gm0: r.overall.gm0, d_gm_pp: r.overall.d_gm_pp,
      label: r.overall.label, verdict: r.overall.verdict,
    } : null,
    labels: r?.leafs ? r.leafs.reduce((acc, leaf) => { acc[leaf.label] = (acc[leaf.label] ?? 0) + 1; return acc }, {}) : null,
    dq: r?.quality?.dq?.map(item => ({ key: item.key, reasons: item.reasons })) ?? [],
    closure_failures: r?.quality?.closure?.filter(item => !item.ok) ?? [],
    warnings: r?.quality?.warnings ?? [],
    files: outcome.files,
    error: outcome.error ?? null,
  }
  console.log(JSON.stringify(summary, null, 2))
}
process.exitCode = outcome.ok ? 0 : 1
