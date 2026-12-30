/**
 * Deterministic pipeline executor (ADR-0001, docs/15-pipeline-connectors.md).
 * Steps: extract / transform / quality_gate / movement_cube / materialize_table / publish.
 */
import { createHash, randomUUID } from 'node:crypto'
import { readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { parseYaml } from './yaml.js'
import {
  openStore, canonicalJson, sha256, replaceTruthTable, readTruthRows,
  tableNameForTruth, quoteIdent,
} from './store.js'
import { createConnector } from './connectors.js'
import { evaluateGates } from './gate.js'
import { validateProfile, buildFacts, monthOf } from './movement.js'
import { resolveCredential } from './credentials.js'
import { resourcePath, tenantPath } from './paths.js'
import { managedWriteBack } from './readonly.js'

export class PipelineError extends Error {
  constructor(code, message, detail) {
    super(message)
    this.name = 'PipelineError'
    this.code = code
    this.detail = detail
  }
}

export class GateBlockedError extends PipelineError {
  constructor(detail) {
    super('gate-blocked', `quality gate blocked run: ${detail.map(item => `${item.name}: ${item.actual}`).join('; ')}`, detail)
    this.name = 'GateBlockedError'
  }
}

export async function resolvePipelineFile(tenantRoot, tenantId, pipelineId) {
  const tenantFile = tenantPath(tenantRoot, tenantId, 'pipelines', `${pipelineId}.yml`)
  try {
    await readFile(tenantFile, 'utf8')
    return tenantFile
  } catch {
    const bundled = resourcePath('templates', 'pipelines', `${pipelineId}.yml`)
    await readFile(bundled, 'utf8')
    return bundled
  }
}

export function validatePipeline(pipeline) {
  const errors = []
  if (!pipeline || typeof pipeline !== 'object') return { ok: false, errors: [{ code: 'pipeline-invalid', message: 'pipeline is not an object' }] }
  if (!pipeline.pipeline) errors.push({ code: 'pipeline-invalid', message: 'pipeline id required' })
  const steps = Array.isArray(pipeline.steps) ? pipeline.steps : []
  if (steps.length === 0) errors.push({ code: 'pipeline-invalid', message: 'steps required' })
  const ids = new Set()
  for (const step of steps) {
    if (!step.id) errors.push({ code: 'pipeline-invalid', message: 'step id required' })
    else if (ids.has(step.id)) errors.push({ code: 'pipeline-invalid', message: `duplicate step id ${step.id}` })
    else ids.add(step.id)
    if (!step.type) errors.push({ code: 'pipeline-invalid', message: `step ${step.id} type required` })
  }
  for (const step of steps) {
    for (const dep of step.depends_on ?? []) {
      if (!ids.has(dep)) errors.push({ code: 'pipeline-invalid', message: `step ${step.id} depends on unknown step ${dep}` })
    }
  }
  // cycle detection
  const visiting = new Set(); const visited = new Set()
  const visit = (id) => {
    if (visiting.has(id)) { errors.push({ code: 'pipeline-cycle', message: `cycle detected at step ${id}` }); return }
    if (visited.has(id)) return
    visiting.add(id)
    const step = steps.find(item => item.id === id)
    for (const dep of step?.depends_on ?? []) visit(dep)
    visiting.delete(id)
    visited.add(id)
  }
  for (const id of ids) visit(id)
  return { ok: errors.length === 0, errors }
}

export function topoOrder(pipeline) {
  const steps = pipeline.steps
  const byId = new Map(steps.map(step => [step.id, step]))
  const order = []
  const done = new Set()
  while (order.length < steps.length) {
    let progressed = false
    for (const step of steps) {
      if (done.has(step.id)) continue
      const deps = step.depends_on ?? []
      if (deps.every(dep => done.has(dep))) {
        order.push(step)
        done.add(step.id)
        progressed = true
      }
    }
    if (!progressed) break
  }
  return order.map(step => byId.get(step.id))
}

function stamp(date = new Date()) {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/u, 'Z')
}

async function writeAtomic(file, content) {
  const tmp = `${file}.tmp-${process.pid}`
  await writeFile(tmp, content, 'utf8')
  await rename(tmp, file)
}

async function loadTenantYaml(tenantRoot, tenantId, relPath) {
  const text = await readFile(tenantPath(tenantRoot, tenantId, relPath), 'utf8')
  return parseYaml(text)
}

async function runExtractStep({ step, tenantRoot, tenantId, db, store, runId }) {
  const config = step.config ?? {}
  const connector = createConnector(step.connector ?? config.connector ?? 'file.csv', {
    ...config,
    allowedRoots: [tenantPath(tenantRoot, tenantId)],
  })
  const connection = await connector.connect({ resolveCredential })
  const truthId = config.truth ?? step.produce?.[0]
  if (!truthId) throw new PipelineError('pipeline-invalid', `extract step ${step.id} requires config.truth`)
  const batches = []
  let header = []
  try {
    for await (const batch of connection.read({ resource: config.file ?? config.resource, bounds: config.bounds })) {
      if (!header.length && batch.header) header = batch.header
      batches.push(...batch.rows)
      if (!header.length && batch.rows.length > 0) header = Object.keys(batch.rows[0])
    }
  } finally {
    await connection.close()
  }
  if (header.length === 0) throw new PipelineError('extract-empty', `extract step ${step.id} produced no columns`)
  const table = replaceTruthTable(db, truthId, header, batches)
  db.prepare(`INSERT INTO lineage (run_id, output_ref, input_ref, truth_id, rule_version, contract_key, contract_version, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(runId, `table.${table}`, `file.${config.file}`, truthId, null, null, null, new Date().toISOString())
  return { rows: batches.length, table, truth_id: truthId, columns: header.length }
}

async function runGateStep({ step, tenantRoot, tenantId, db, store, runId }) {
  const config = step.config ?? {}
  const truthId = config.truth ?? step.config?.truth ?? 'gt.settle_detail'
  let contracts = null
  let profile = null
  if (config.profile) {
    try { profile = await loadTenantYaml(tenantRoot, tenantId, config.profile) } catch { profile = null }
  }
  if (config.contracts) {
    try {
      contracts = await loadTenantYaml(tenantRoot, tenantId, config.contracts)
      contracts = { ...contracts, periodField: profile?.source?.period_field ?? config.period_field }
    } catch { contracts = null }
  }
  const result = await evaluateGates({
    db, tenantRoot, tenantId, truthId, contracts, profile, checkNames: step.checks ?? [], config: config.rules ?? config, store,
  })
  const insert = db.prepare(`INSERT INTO gates (run_id, step_id, check_name, passed, blocking, expected, actual, action, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
  const now = new Date().toISOString()
  for (const check of result.checks) {
    insert.run(runId, step.id, check.name, check.passed ? 1 : 0, check.blocking ? 1 : 0, check.expected ?? null, check.actual ?? null, check.action ?? null, now)
  }
  if (!result.passed) {
    const blocking = result.checks.filter(check => check.blocking)
    store.audit({ action: 'gate-blocked', target: `run:${runId}`, result: 'blocked', detail: { step: step.id, checks: blocking.map(c => c.name) } })
    throw new GateBlockedError(blocking)
  }
  return { passed: true, checks: result.checks }
}

async function runCubeStep({ step, tenantRoot, tenantId, db, runId }) {
  const config = step.config ?? {}
  const profileRel = config.profile ?? `knowledge/themes/movement-analysis/${tenantId}.yml`
  const contractsRel = config.contracts ?? `knowledge/metrics/${tenantId}-contracts.yml`
  const profile = await loadTenantYaml(tenantRoot, tenantId, profileRel)
  const contracts = await loadTenantYaml(tenantRoot, tenantId, contractsRel)
  const validation = validateProfile(profile, { contracts })
  if (!validation.ok) throw new PipelineError('profile-invalid', 'movement profile validation failed', validation.errors)
  const truthId = config.truth ?? profile.source.truth
  const rows = readTruthRows(db, truthId)
  if (!rows) throw new PipelineError('truth-missing', `Golden Truth table ${truthId} not found; run extract first`)
  const facts = buildFacts(profile, contracts, rows)
  const leafDims = profile.subject.leaf
  const tables = []
  const insertLineage = db.prepare(`INSERT INTO lineage (run_id, output_ref, input_ref, truth_id, rule_version, contract_key, contract_version, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
  const now = new Date().toISOString()
  const contractKeys = [profile.metrics.revenue.contract, profile.metrics.cost.contract, profile.metrics.qty?.contract].filter(Boolean)
  const contractVersions = Object.fromEntries((contracts.contracts ?? []).map(c => [c.key, c.version]))

  // Per-segment-path cube: grain = subject.leaf + path steps + period.
  let segIndex = 0
  for (const [group, pathDef] of Object.entries(profile.segments.paths)) {
    const dims = [...new Set([...leafDims, ...(pathDef.steps ?? [])])]
    const slug = /^[A-Za-z0-9_]+$/.test(group) ? group : `seg${segIndex}`
    segIndex += 1
    const table = `cube_movement_${slug}`
    const columns = ['period', ...dims, 'rev', 'cost', 'qty']
    db.exec(`DROP TABLE IF EXISTS ${quoteIdent(table)}`)
    db.exec(`CREATE TABLE ${quoteIdent(table)} (${columns.map(col => quoteIdent(col)).join(', ')})`)
    const agg = new Map()
    for (const fact of facts) {
      const segment = Object.entries(profile.segments.mapping).find(([, values]) => values.includes(fact.dims[profile.segments.key]))?.[0]
      if (segment !== group) continue
      const key = [fact.period, ...dims.map(dim => fact.dims[dim])].join('\u0001')
      if (!agg.has(key)) agg.set(key, { period: fact.period, dims: Object.fromEntries(dims.map(dim => [dim, fact.dims[dim]])), rev: 0, cost: 0, qty: 0 })
      const entry = agg.get(key)
      entry.rev += fact.rev; entry.cost += fact.cost; entry.qty += fact.qty
    }
    const insert = db.prepare(`INSERT INTO ${quoteIdent(table)} (${columns.map(quoteIdent).join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`)
    db.exec('BEGIN')
    try {
      for (const entry of agg.values()) {
        insert.run(entry.period, ...dims.map(dim => entry.dims[dim]), entry.rev, entry.cost, entry.qty)
      }
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
    tables.push({ table, segment: group, template: pathDef.template, dims, rows: agg.size })
    insertLineage.run(runId, `table.${table}`, `table.${tableNameForTruth(truthId)}`, truthId, `profile-v${profile.version}`, contractKeys.join(','), null, now)
  }
  // Period-level summary cube.
  const summary = 'cube_movement_period'
  db.exec(`DROP TABLE IF EXISTS ${quoteIdent(summary)}`)
  db.exec(`CREATE TABLE ${quoteIdent(summary)} (period, rev, cost, qty)`)
  const periods = new Map()
  for (const fact of facts) {
    if (!periods.has(fact.period)) periods.set(fact.period, { rev: 0, cost: 0, qty: 0 })
    const p = periods.get(fact.period); p.rev += fact.rev; p.cost += fact.cost; p.qty += fact.qty
  }
  const insertSummary = db.prepare(`INSERT INTO ${quoteIdent(summary)} (period, rev, cost, qty) VALUES (?, ?, ?, ?)`)
  for (const [period, value] of [...periods.entries()].sort()) insertSummary.run(period, value.rev, value.cost, value.qty)
  insertLineage.run(runId, `table.${summary}`, `table.${tableNameForTruth(truthId)}`, truthId, `profile-v${profile.version}`, contractKeys.join(','), null, now)
  tables.push({ table: summary, segment: '*', rows: periods.size })
  return { profile: { tenant: profile.tenant, version: profile.version }, contracts: contractVersions, truth: truthId, tables, facts: facts.length }
}

async function runPublishStep({ step, tenantRoot, tenantId, store, runId }) {
  const manifest = await loadTenantYaml(tenantRoot, tenantId, 'manifest.yml')
  const channel = step.target ?? step.config?.target
  await managedWriteBack({
    channel,
    whitelist: manifest.writeback ?? [],
    audit: (event) => store.audit({ ...event, target: `run:${runId}`, detail: { channel } }),
    perform: async () => ({ published: channel }),
  })
  return { channel, published: true }
}

/**
 * Run a pipeline for a tenant.
 * @returns {Promise<{ ok: boolean, skipped?: boolean, run: object, error?: object }>}
 */
export async function runPipeline({ tenantRoot, tenantId, pipelineId, now = new Date(), force = false, actor = 'cli' }) {
  const store = await openStore(tenantRoot, tenantId)
  const { db } = store
  try {
    const file = await resolvePipelineFile(tenantRoot, tenantId, pipelineId)
    const text = await readFile(file, 'utf8')
    const pipeline = parseYaml(text)
    const validation = validatePipeline(pipeline)
    if (!validation.ok) return { ok: false, run: null, error: { code: 'pipeline-invalid', errors: validation.errors } }
    const pipelineHash = sha256(text)
    const firstExtract = pipeline.steps.find(step => step.type === 'extract')
    let sourceHash = ''
    if (firstExtract?.config?.file) {
      try {
        sourceHash = sha256(await readFile(tenantPath(tenantRoot, tenantId, firstExtract.config.file), 'utf8'))
      } catch { sourceHash = 'missing' }
    }
    const idempotentKey = sha256(canonicalJson({ tenant: tenantId, pipeline: pipeline.pipeline, pipelineHash, sourceHash }))
    if (!force) {
      const existing = db.prepare("SELECT record_json FROM runs WHERE pipeline = ? AND idempotent_key = ? AND status = 'succeeded' ORDER BY started_at DESC LIMIT 1").get(pipeline.pipeline, idempotentKey)
      if (existing?.record_json) {
        const record = JSON.parse(existing.record_json)
        return { ok: true, skipped: true, run: record }
      }
    }
    const runId = `run-${stamp(now)}-${randomUUID().slice(0, 6)}`
    const startedAt = now.toISOString()
    const record = {
      run_id: runId, pipeline: pipeline.pipeline, tenant: tenantId, status: 'running',
      idempotent_key: idempotentKey, started_at: startedAt, finished_at: null,
      inputs: [], outputs: [], gates: [], error: null, steps: [],
    }
    db.prepare('INSERT INTO runs (run_id, pipeline, tenant, status, idempotent_key, started_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(runId, pipeline.pipeline, tenantId, 'running', idempotentKey, startedAt)
    store.audit({ actor, action: 'run-start', target: `run:${runId}`, detail: { pipeline: pipeline.pipeline } })
    const order = topoOrder(pipeline)
    const stepInsert = db.prepare('INSERT INTO run_steps (run_id, step_id, status, attempt, started_at) VALUES (?, ?, ?, ?, ?)')
    const stepUpdate = db.prepare('UPDATE run_steps SET status = ?, finished_at = ?, metrics_json = ?, error = ? WHERE run_id = ? AND step_id = ?')
    const maxAttempts = pipeline.retry?.max_attempts ?? 1
    let failed = false
    for (const step of order) {
      if (failed) {
        stepInsert.run(runId, step.id, 'cancelled', 1, new Date().toISOString())
        record.steps.push({ id: step.id, status: 'cancelled' })
        continue
      }
      let attempt = 0
      let success = false
      let lastError = null
      while (attempt < maxAttempts && !success) {
        attempt += 1
        const stepStarted = new Date().toISOString()
        if (attempt === 1) stepInsert.run(runId, step.id, 'running', attempt, stepStarted)
        try {
          let metrics = {}
          if (step.type === 'extract') {
            metrics = await runExtractStep({ step, tenantRoot, tenantId, db, store, runId })
            record.inputs.push({ step: step.id, truth: metrics.truth_id, table: metrics.table, rows: metrics.rows })
          } else if (step.type === 'transform') {
            metrics = { skipped: Boolean(step.skip_if), rules: step.rules ?? [] }
          } else if (step.type === 'quality_gate') {
            metrics = await runGateStep({ step, tenantRoot, tenantId, db, store, runId })
            record.gates.push(...metrics.checks)
          } else if (step.type === 'movement_cube') {
            metrics = await runCubeStep({ step, tenantRoot, tenantId, db, runId })
            record.outputs.push(...metrics.tables.map(table => ({ step: step.id, ...table })))
          } else if (step.type === 'publish') {
            metrics = await runPublishStep({ step, tenantRoot, tenantId, store, runId })
          } else {
            throw new PipelineError('pipeline-invalid', `unsupported step type ${step.type}`)
          }
          stepUpdate.run('succeeded', new Date().toISOString(), JSON.stringify(metrics), null, runId, step.id)
          record.steps.push({ id: step.id, type: step.type, status: 'succeeded', attempts: attempt, metrics })
          success = true
        } catch (error) {
          lastError = error
          const retryable = !(error instanceof GateBlockedError) && !(error instanceof PipelineError) && error?.code !== 'read-only-violation'
          if (!retryable || attempt >= maxAttempts) {
            stepUpdate.run('failed', new Date().toISOString(), null, String(error?.message ?? error), runId, step.id)
            record.steps.push({ id: step.id, type: step.type, status: 'failed', attempts: attempt, error: { code: error?.code ?? 'error', message: String(error?.message ?? error), detail: error?.detail ?? null } })
            failed = true
            break
          }
        }
      }
      if (!success && lastError) {
        record.error = { code: lastError?.code ?? 'error', message: String(lastError?.message ?? lastError), detail: lastError?.detail ?? null }
      }
    }
    record.finished_at = new Date().toISOString()
    record.status = failed ? (record.error?.code === 'gate-blocked' ? 'blocked' : 'failed') : 'succeeded'
    db.prepare('UPDATE runs SET status = ?, finished_at = ?, error = ?, record_json = ? WHERE run_id = ?')
      .run(record.status, record.finished_at, record.error ? JSON.stringify(record.error) : null, JSON.stringify(record), runId)
    const recordFile = tenantPath(tenantRoot, tenantId, 'runs', `${runId}.json`)
    await writeAtomic(recordFile, JSON.stringify(record, null, 2) + '\n')
    store.audit({ actor, action: 'run-end', target: `run:${runId}`, result: record.status, detail: { pipeline: pipeline.pipeline, status: record.status } })
    return { ok: record.status === 'succeeded', run: record, ...(record.error ? { error: record.error } : {}) }
  } finally {
    store.close()
  }
}

export function fileHash(text) {
  return createHash('sha256').update(text).digest('hex')
}
