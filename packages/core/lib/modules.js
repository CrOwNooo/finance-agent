/**
 * Agent module runtime: deterministic daily job runners for the Finance Agent
 * modules, the review agent's daily execution review (with automatic rerun of
 * failed/missing runs), the RSI daily usage summary, and the local daily
 * scheduler.
 */
import { mkdir, readdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { parseYaml } from './yaml.js'
import { resourcePath, tenantPath, assertTenantId } from './paths.js'
import { runPipeline } from './pipeline.js'
import { runMovementForTenant } from './movement-run.js'
import { refreshGovernance } from './governance.js'
import { organizeKnowledge } from './knowledge-organizer.js'
import { auditThemesForTenant } from './analysis-themes.js'
import { summarizeRsiDay } from './rsi.js'
import {
  ensureInstance, loadInstance, listTenantIds, schedulerStatePath, reviewsDir,
} from './instance.js'
import { createAgentRun, finishAgentRun, listAgentRuns } from './agent-runs.js'

const activeRuns = new Set()

async function exists(file) {
  try {
    await stat(file)
    return true
  } catch {
    return false
  }
}

async function listPipelineTemplates() {
  const dir = resourcePath('templates', 'pipelines')
  let names = []
  try {
    names = (await readdir(dir)).filter(name => name.endsWith('.yml'))
  } catch {
    return []
  }
  const out = []
  for (const name of names) {
    try {
      const pipeline = parseYaml(await readFile(path.join(dir, name), 'utf8'))
      const extract = (pipeline?.steps ?? []).find(step => step?.type === 'extract')
      out.push({ id: pipeline?.pipeline ?? name.replace(/\.yml$/u, ''), rawFile: extract?.config?.file ? path.basename(extract.config.file) : null })
    } catch {
      // Skip unreadable templates.
    }
  }
  return out
}

/** Infer which shipped pipeline template matches a tenant's imported raw file. */
export async function inferPipelineForTenant(tenantRoot, tenantId) {
  let raw = []
  try {
    raw = await readdir(tenantPath(tenantRoot, tenantId, 'artifacts', 'raw'))
  } catch {
    raw = []
  }
  for (const template of await listPipelineTemplates()) {
    if (template.rawFile && raw.includes(template.rawFile)) return template.id
  }
  return null
}

function localParts(now, timeZone = 'Asia/Shanghai') {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })
  const parts = Object.fromEntries(
    formatter.formatToParts(now)
      .filter(part => part.type !== 'literal')
      .map(part => [part.type, part.value]),
  )
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` }
}

function localDateOf(iso, timeZone) {
  return localParts(new Date(iso), timeZone).date
}

const RUNNERS = {
  async data({ tenantRoot, tenantId, now, force }) {
    const pipeline = await inferPipelineForTenant(tenantRoot, tenantId)
    if (!pipeline) {
      return { ok: false, summary: { tenant: tenantId, error: 'pipeline not found for tenant raw data' }, error: { code: 'pipeline-not-found' } }
    }
    const outcome = await runPipeline({ tenantRoot, tenantId, pipelineId: pipeline, now, force, actor: 'finance-data' })
    const outputs = (outcome.run?.outputs ?? []).map(output => `cube:${output.table ?? output}`)
    return {
      ok: Boolean(outcome.ok),
      summary: {
        tenant: tenantId,
        pipeline,
        skipped: Boolean(outcome.skipped),
        run_id: outcome.run?.run_id ?? null,
        status: outcome.run?.status ?? null,
        outputs: (outcome.run?.outputs ?? []).map(output => `${output.table}(${output.rows ?? '?'})`),
      },
      outputs,
      error: outcome.error ?? null,
    }
  },
  async analyst({ tenantRoot, tenantId, now }) {
    const outcome = await runMovementForTenant({ tenantRoot, tenantId, now, actor: 'finance-analyst' })
    const result = outcome.result
    return {
      ok: Boolean(outcome.ok),
      summary: {
        tenant: tenantId,
        run_id: outcome.run?.run_id ?? null,
        anchor: result?.anchor ?? null,
        base: result?.base ?? null,
        label: result?.overall?.label ?? null,
        verdict: result?.overall?.verdict ?? null,
        dq: result?.quality?.dq?.length ?? 0,
        closure_failures: (result?.quality?.closure ?? []).filter(item => !item.ok).length,
        report: outcome.files?.markdown ?? null,
      },
      outputs: outcome.files ? [outcome.files.result, outcome.files.markdown, outcome.files.html] : [],
      error: outcome.error ?? (outcome.ok ? null : { code: 'movement-failed' }),
    }
  },
  async governance({ tenantRoot, tenantId, now }) {
    const result = await refreshGovernance({ tenantRoot, tenantId, now })
    return { ok: result.ok, summary: result.summary, outputs: result.outputs }
  },
  async knowledge({ tenantRoot, tenantId, now }) {
    return organizeKnowledge({ tenantRoot, tenantId, now })
  },
  async themes({ tenantRoot, tenantId, now }) {
    return auditThemesForTenant({ tenantRoot, tenantId, now })
  },
}

function relPath(tenantRoot, file) {
  return path.relative(tenantRoot, file).split(path.sep).join('/')
}

async function runReviewJob({ tenantRoot, now }) {
  const config = await ensureInstance(tenantRoot)
  const timeZone = config.timezone || 'Asia/Shanghai'
  const date = localParts(now, timeZone).date
  const required = ['data', 'analyst', 'governance', 'knowledge']
  const checks = []
  const findings = []
  for (const moduleId of required) {
    const module = config.agents.find(item => item.id === moduleId)
    if (!module || !module.enabled) {
      checks.push({ module: moduleId, status: 'disabled' })
      continue
    }
    const runs = (await listAgentRuns(tenantRoot, { module: moduleId, limit: 100 }))
      .filter(run => localDateOf(run.started_at, timeZone) === date)
    const latest = runs[0]
    if (!latest) {
      checks.push({ module: moduleId, status: 'missing' })
      findings.push({ module: moduleId, code: 'missing-run', message: `${moduleId} 今日没有运行记录` })
    } else if (latest.status !== 'succeeded') {
      checks.push({ module: moduleId, status: 'failed', run_id: latest.run_id })
      findings.push({ module: moduleId, code: 'failed-run', run_id: latest.run_id, message: `${moduleId} 最近一次运行状态为 ${latest.status}` })
    } else {
      checks.push({ module: moduleId, status: 'ok', run_id: latest.run_id })
    }
  }
  const retries = []
  for (const finding of findings) {
    const attempt = await runModuleNow({
      tenantRoot,
      moduleId: finding.module,
      trigger: 'review-rerun',
      now,
      force: true,
      actor: 'finance-review',
    })
    const resolved = Boolean(attempt.ok)
    retries.push({
      module: finding.module,
      reason: finding.code,
      resolved,
      run_id: attempt.run_id ?? null,
      status: attempt.status ?? null,
      reason_detail: resolved ? null : (attempt.reason ?? attempt.error?.code ?? null),
    })
    finding.auto_retried = true
    finding.resolved = resolved
  }
  const unresolved = findings.filter(item => !item.resolved)
  const verdict = unresolved.length === 0 ? 'pass' : 'issues'
  const review = {
    date,
    generated_at: now.toISOString(),
    timezone: timeZone,
    verdict,
    checks,
    findings,
    retries,
    unresolved: unresolved.length,
  }
  const dir = reviewsDir(tenantRoot)
  await mkdir(dir, { recursive: true })
  const file = path.join(dir, `${date}.json`)
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}`
  await writeFile(tmp, JSON.stringify(review, null, 2) + '\n', 'utf8')
  await rename(tmp, file)
  return {
    ok: verdict === 'pass',
    summary: {
      date,
      verdict,
      checks,
      findings: findings.length,
      retries,
      unresolved: unresolved.length,
      review: relPath(tenantRoot, file),
    },
    outputs: [relPath(tenantRoot, file)],
    error: verdict === 'pass' ? null : { code: 'review-issues', unresolved: unresolved.length },
  }
}

/** Run one agent module now. Respects the module enabled switch. */
export async function runModuleNow({
  tenantRoot,
  moduleId,
  trigger = 'manual',
  tenant,
  now = new Date(),
  force = false,
  actor = 'system',
}) {
  const config = await ensureInstance(tenantRoot)
  const module = config.agents.find(item => item.id === moduleId || item.preset === moduleId)
  if (!module) return { ok: false, reason: 'module-not-found', module: moduleId, status: 'skipped' }
  if (!module.enabled) return { ok: false, reason: 'module-disabled', module: module.id, status: 'skipped' }
  const lockKey = `${tenantRoot}:${module.id}`
  if (activeRuns.has(lockKey)) return { ok: false, reason: 'module-running', module: module.id, status: 'skipped' }
  activeRuns.add(lockKey)
  const run = await createAgentRun(tenantRoot, { module: module.id, trigger, actor, now, input: { tenant: tenant ?? null, force } })
  try {
    let result
    if (module.id === 'review') {
      result = await runReviewJob({ tenantRoot, now })
    } else if (module.id === 'rsi') {
      result = await summarizeRsiDay({ tenantRoot, now })
    } else {
      const runner = RUNNERS[module.id]
      if (!runner) throw Object.assign(new Error(`no runner for module ${module.id}`), { code: 'module-runner-missing' })
      const tenants = tenant ? [assertTenantId(tenant)] : await listTenantIds(tenantRoot)
      const perTenant = []
      for (const tenantId of tenants) {
        const outcome = await runner({ tenantRoot, tenantId, now, force })
        perTenant.push({ tenant: tenantId, ...outcome })
      }
      const ok = perTenant.length > 0 && perTenant.every(item => item.ok !== false)
      result = {
        ok,
        summary: {
          tenants: perTenant.map(item => ({ tenant: item.tenant, ok: item.ok !== false, ...(item.summary ?? {}) })),
        },
        outputs: perTenant.flatMap(item => item.outputs ?? []),
        error: ok ? null : { code: 'module-failed', details: perTenant.filter(item => item.ok === false).map(item => ({ tenant: item.tenant, error: item.error ?? item.summary ?? null })) },
      }
    }
    const finished = await finishAgentRun(tenantRoot, run, {
      status: result.ok ? 'succeeded' : 'failed',
      summary: result.summary ?? null,
      outputs: result.outputs ?? [],
      error: result.ok ? null : (result.error ?? { code: 'module-failed' }),
      now,
    })
    return {
      ok: Boolean(result.ok),
      status: finished.status,
      module: module.id,
      run_id: run.run_id,
      run: finished,
      summary: finished.summary,
      outputs: finished.outputs,
      error: finished.error,
    }
  } catch (error) {
    const failure = { code: error?.code ?? 'module-error', message: String(error?.message ?? error) }
    const finished = await finishAgentRun(tenantRoot, run, { status: 'failed', error: failure, now })
    return { ok: false, status: 'failed', module: module.id, run_id: run.run_id, run: finished, error: failure }
  } finally {
    activeRuns.delete(lockKey)
  }
}

/** Whether a module currently has a run in progress in this process. */
export function isModuleRunning(tenantRoot, moduleId) {
  return activeRuns.has(`${tenantRoot}:${moduleId}`)
}

async function readSchedulerState(tenantRoot) {
  try {
    return JSON.parse(await readFile(schedulerStatePath(tenantRoot), 'utf8'))
  } catch {
    return { date: null, attempted: {} }
  }
}

async function writeSchedulerState(tenantRoot, state) {
  const file = schedulerStatePath(tenantRoot)
  await mkdir(path.dirname(file), { recursive: true })
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}`
  await writeFile(tmp, JSON.stringify(state, null, 2) + '\n', 'utf8')
  await rename(tmp, file)
}

/**
 * Evaluate due modules for the current minute and run each at most once per
 * day/time slot. Exposed for deterministic tests.
 */
export async function tickScheduler({ tenantRoot, now = new Date(), run = runModuleNow }) {
  const config = await ensureInstance(tenantRoot)
  const timeZone = config.timezone || 'Asia/Shanghai'
  const { date, time } = localParts(now, timeZone)
  let state = await readSchedulerState(tenantRoot)
  if (state.date !== date) state = { date, attempted: {} }
  const due = config.agents.filter(module => (
    module.enabled
    && module.schedule?.enabled
    && module.schedule.time === time
    && !state.attempted[`${module.id}:${time}`]
  ))
  const triggered = []
  for (const module of due) {
    state.attempted[`${module.id}:${time}`] = now.toISOString()
    await writeSchedulerState(tenantRoot, state)
    const outcome = await run({ tenantRoot, moduleId: module.id, trigger: 'schedule', now, actor: 'scheduler' })
    triggered.push({ module: module.id, ok: Boolean(outcome.ok), status: outcome.status ?? null, run_id: outcome.run_id ?? null, reason: outcome.reason ?? null })
  }
  if (triggered.length > 0) await writeSchedulerState(tenantRoot, state)
  return { date, time, timezone: timeZone, triggered }
}

/** Start the in-process daily scheduler timer; returns a stop function. */
export function startScheduler({ tenantRoot, logger, tickMs = 30000, now = () => new Date(), run } = {}) {
  let busy = false
  const tick = async () => {
    if (busy) return
    busy = true
    try {
      const result = await tickScheduler({ tenantRoot, now: now(), run: run ?? runModuleNow })
      for (const item of result.triggered) {
        logger?.info?.('scheduler', `triggered ${item.module} (${item.status ?? 'unknown'})`)
      }
    } catch (error) {
      logger?.error?.('scheduler', String(error?.message ?? error))
    } finally {
      busy = false
    }
  }
  const timer = setInterval(tick, tickMs)
  timer.unref?.()
  // Catch the current minute shortly after startup without blocking boot.
  const kick = setTimeout(() => { void tick() }, 5000)
  kick.unref?.()
  return () => {
    clearInterval(timer)
    clearTimeout(kick)
  }
}
