/**
 * Tenant-level movement analysis runner: load profile/contracts + Golden Truth
 * rows, run the kernel, write result JSON + markdown report + read-only HTML,
 * record a run and audit events.
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { parseYaml } from './yaml.js'
import { openStore, readTruthRows, tableNameForTruth } from './store.js'
import { runMovement } from './movement.js'
import { renderMovementHtml, renderMovementMarkdown } from './render.js'
import { tenantPath } from './paths.js'

async function writeAtomic(file, content) {
  const tmp = `${file}.tmp-${process.pid}`
  await writeFile(tmp, content, 'utf8')
  await rename(tmp, file)
}

export async function runMovementForTenant({
  tenantRoot, tenantId, now = new Date(), anchor, base, scope, windows, actor = 'cli', writeArtifacts = true,
}) {
  const store = await openStore(tenantRoot, tenantId)
  const { db } = store
  const startedAt = new Date().toISOString()
  const runId = `mov-${startedAt.replace(/[-:.]/g, '').slice(0, 15)}-${randomUUID().slice(0, 6)}`
  try {
    const profileText = await readFile(tenantPath(tenantRoot, tenantId, 'knowledge', 'themes', 'movement-analysis', `${tenantId}.yml`), 'utf8')
    const contractsText = await readFile(tenantPath(tenantRoot, tenantId, 'knowledge', 'metrics', `${tenantId}-contracts.yml`), 'utf8')
    const profile = parseYaml(profileText)
    const contracts = parseYaml(contractsText)
    const rows = readTruthRows(db, profile.source.truth)
    if (!rows) {
      return { ok: false, status: 'blocked', error: { code: 'truth-missing', message: `Golden Truth ${profile.source.truth} not found; run the pipeline first` } }
    }
    const result = runMovement({
      profile, contracts, rows,
      options: { now, anchor, base, scope, windows: windows ? profile.comparison.windows.filter(w => windows.includes(w.id)) : undefined },
    })
    const status = result.ok ? (result.status === 'blocked' ? 'blocked' : 'succeeded') : 'blocked'
    const record = {
      run_id: runId,
      pipeline: 'movement_analysis',
      tenant: tenantId,
      status,
      started_at: startedAt,
      finished_at: new Date().toISOString(),
      inputs: [{ truth: profile.source.truth, profile_version: profile.version, contracts: contracts.contracts.map(c => `${c.key}@v${c.version}`) }],
      outputs: [],
      gates: [],
      error: result.ok ? null : { code: 'movement-blocked', detail: result.errors ?? result.quality },
      summary: result.ok ? {
        anchor: result.anchor, base: result.base,
        overall: { rev1: result.overall.rev1, gm1: result.overall.gm1, label: result.overall.label, verdict: result.overall.verdict },
        quality: { dq: result.quality.dq.length, closure_failures: result.quality.closure.filter(item => !item.ok).length },
      } : null,
    }
    if (result.ok && writeArtifacts) {
      const dir = tenantPath(tenantRoot, tenantId, 'artifacts', 'movement', tenantId, result.anchor)
      await mkdir(dir, { recursive: true })
      const markdown = renderMovementMarkdown(result, profile)
      const html = renderMovementHtml(result, profile)
      await writeAtomic(path.join(dir, 'result.json'), JSON.stringify(result, null, 2) + '\n')
      await writeAtomic(path.join(dir, 'report.md'), markdown)
      await writeAtomic(path.join(dir, 'index.html'), html)
      record.outputs = [
        { path: `artifacts/movement/${tenantId}/${result.anchor}/result.json` },
        { path: `artifacts/movement/${tenantId}/${result.anchor}/report.md` },
        { path: `artifacts/movement/${tenantId}/${result.anchor}/index.html` },
      ]
      db.prepare(`INSERT INTO lineage (run_id, output_ref, input_ref, truth_id, rule_version, contract_key, contract_version, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(runId, `artifact.movement.${tenantId}.${result.anchor}`, `table.${tableNameForTruth(profile.source.truth)}`, profile.source.truth, `profile-v${profile.version}`, contracts.contracts.map(c => c.key).join(','), null, new Date().toISOString())
    }
    db.prepare('INSERT INTO runs (run_id, pipeline, tenant, status, idempotent_key, started_at, finished_at, error, record_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(runId, 'movement_analysis', tenantId, status, null, record.started_at, record.finished_at, record.error ? JSON.stringify(record.error) : null, JSON.stringify(record))
    const recordFile = tenantPath(tenantRoot, tenantId, 'runs', `${runId}.json`)
    await writeAtomic(recordFile, JSON.stringify(record, null, 2) + '\n')
    store.audit({ actor, action: 'movement-run', target: `run:${runId}`, result: status, detail: { tenant: tenantId, anchor: result.anchor ?? null, status } })
    return {
      ok: Boolean(result.ok) && result.status !== 'blocked',
      status: result.status ?? 'blocked',
      run: record,
      result,
      files: result.ok ? {
        result: `artifacts/movement/${tenantId}/${result.anchor}/result.json`,
        markdown: `artifacts/movement/${tenantId}/${result.anchor}/report.md`,
        html: `artifacts/movement/${tenantId}/${result.anchor}/index.html`,
      } : null,
    }
  } finally {
    store.close()
  }
}
