/**
 * Governance snapshot builder and board cache.
 * Aggregates quality gates, movement results, feedback/tickets, knowledge
 * drafts, cost visibility and recent audit events for one tenant.
 */
import { mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { openStore } from './store.js'
import { listDrafts } from './knowledge-write.js'
import { listKnowledge } from './knowledge.js'
import { costSummary } from './observability.js'
import { governanceDir, reviewsDir } from './instance.js'
import { tenantPath } from './paths.js'

async function writeAtomic(file, content) {
  await mkdir(path.dirname(file), { recursive: true })
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}`
  await writeFile(tmp, content, 'utf8')
  await rename(tmp, file)
}

async function latestMovement(tenantRoot, tenantId) {
  const base = tenantPath(tenantRoot, tenantId, 'artifacts', 'movement', tenantId)
  let anchors = []
  try {
    anchors = (await readdir(base, { withFileTypes: true })).filter(entry => entry.isDirectory()).map(entry => entry.name).sort().reverse()
  } catch {
    return null
  }
  for (const anchor of anchors) {
    try {
      const result = JSON.parse(await readFile(path.join(base, anchor, 'result.json'), 'utf8'))
      if (result?.ok) {
        return {
          anchor: result.anchor ?? anchor,
          base: result.base ?? null,
          overall: result.overall ? {
            rev1: result.overall.rev1,
            gm1: result.overall.gm1,
            label: result.overall.label,
            verdict: result.overall.verdict,
          } : null,
          dq: (result.quality?.dq ?? []).length,
          closure_failures: (result.quality?.closure ?? []).filter(item => !item.ok).length,
          report: `artifacts/movement/${tenantId}/${anchor}/index.html`,
        }
      }
    } catch {
      // Try the previous anchor.
    }
  }
  return null
}

async function latestReview(tenantRoot) {
  let names = []
  try {
    names = (await readdir(reviewsDir(tenantRoot))).filter(name => name.endsWith('.json')).sort().reverse()
  } catch {
    return null
  }
  for (const name of names) {
    try {
      return JSON.parse(await readFile(path.join(reviewsDir(tenantRoot), name), 'utf8'))
    } catch {
      // Skip unreadable review files.
    }
  }
  return null
}

/** Build a governance snapshot for one tenant. */
export async function buildGovernanceSnapshot({ tenantRoot, tenantId, now = new Date() }) {
  const store = await openStore(tenantRoot, tenantId)
  const { db } = store
  try {
    const runs = db.prepare('SELECT run_id, pipeline, status, started_at, finished_at, error FROM runs ORDER BY started_at DESC LIMIT 10').all()
    const pipelineRuns = db.prepare('SELECT pipeline, status, COUNT(*) AS count FROM runs GROUP BY pipeline, status').all()
    const gateRows = db.prepare('SELECT check_name, passed, blocking, run_id, created_at FROM gates').all()
    const gates = { total: gateRows.length, passed: 0, failed: 0, blocking_failed: [], checks: {} }
    for (const row of gateRows) {
      const check = gates.checks[row.check_name] ?? { passed: 0, failed: 0 }
      if (row.passed) {
        gates.passed += 1
        check.passed += 1
      } else {
        gates.failed += 1
        check.failed += 1
        if (row.blocking) gates.blocking_failed.push({ check: row.check_name, run_id: row.run_id, at: row.created_at })
      }
      gates.checks[row.check_name] = check
    }
    const feedback = db.prepare('SELECT id, target, text, author, created_at, state, category, ticket FROM feedback ORDER BY created_at DESC LIMIT 50').all()
    const feedbackByState = {}
    const feedbackByCategory = {}
    for (const row of feedback) {
      feedbackByState[row.state] = (feedbackByState[row.state] ?? 0) + 1
      if (row.category) feedbackByCategory[row.category] = (feedbackByCategory[row.category] ?? 0) + 1
    }
    const tickets = db.prepare('SELECT id, kind, title, state, source_feedback, created_at, updated_at FROM tickets ORDER BY created_at DESC LIMIT 50').all()
    const ticketsByState = {}
    for (const row of tickets) ticketsByState[row.state] = (ticketsByState[row.state] ?? 0) + 1
    const audit = db.prepare('SELECT ts, actor, action, target, result FROM audit_log ORDER BY id DESC LIMIT 10').all()
    const drafts = (await listDrafts(tenantRoot, tenantId)).filter(draft => draft.state === 'pending')
    const knowledgeFiles = await listKnowledge(tenantRoot, tenantId)
    const movement = await latestMovement(tenantRoot, tenantId)
    const cost = costSummary(db)
    return {
      tenant: tenantId,
      generated_at: now.toISOString(),
      runs: {
        total_by_pipeline: pipelineRuns,
        latest: runs.map(run => ({ ...run, error: run.error ? safeJson(run.error) : null })),
      },
      gates,
      movement,
      knowledge: {
        files: knowledgeFiles.length,
        pending_drafts: drafts.length,
        drafts: drafts.map(draft => ({ draft_id: draft.draft_id, kind: draft.kind, key: draft.key ?? null, source: draft.source })),
      },
      feedback: { total: feedback.length, by_state: feedbackByState, by_category: feedbackByCategory, latest: feedback.slice(0, 10) },
      tickets: { total: tickets.length, by_state: ticketsByState, latest: tickets.slice(0, 10) },
      cost,
      audit,
    }
  } finally {
    store.close()
  }
}

function safeJson(text) {
  try { return JSON.parse(text) } catch { return text }
}

export function governanceSnapshotPath(tenantRoot, tenantId) {
  return path.join(governanceDir(tenantRoot), `${tenantId}.json`)
}

/** Build and persist a tenant governance snapshot. */
export async function refreshGovernance({ tenantRoot, tenantId, now = new Date() }) {
  const snapshot = await buildGovernanceSnapshot({ tenantRoot, tenantId, now })
  const file = governanceSnapshotPath(tenantRoot, tenantId)
  await writeAtomic(file, JSON.stringify(snapshot, null, 2) + '\n')
  const rel = path.relative(tenantRoot, file).split(path.sep).join('/')
  return { ok: true, snapshot, summary: { tenant: tenantId, gates_passed: snapshot.gates.passed, gates_failed: snapshot.gates.failed, feedback: snapshot.feedback.total, pending_drafts: snapshot.knowledge.pending_drafts, movement_label: snapshot.movement?.overall?.label ?? null, snapshot: rel }, outputs: [rel] }
}

export async function loadGovernanceSnapshot(tenantRoot, tenantId) {
  try {
    return JSON.parse(await readFile(governanceSnapshotPath(tenantRoot, tenantId), 'utf8'))
  } catch {
    return null
  }
}

export async function loadLatestReview(tenantRoot) {
  return latestReview(tenantRoot)
}

export async function listReviews(tenantRoot, limit = 20) {
  let names = []
  try {
    names = (await readdir(reviewsDir(tenantRoot))).filter(name => name.endsWith('.json')).sort().reverse()
  } catch {
    return []
  }
  const out = []
  for (const name of names.slice(0, limit)) {
    try {
      out.push(JSON.parse(await readFile(path.join(reviewsDir(tenantRoot), name), 'utf8')))
    } catch {
      // Skip unreadable review file.
    }
  }
  return out
}
