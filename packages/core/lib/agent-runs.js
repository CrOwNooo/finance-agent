/**
 * Instance-level agent run ledger (work logs shown in the console panel).
 * One JSON file per run under `instance/runs/<run_id>.json`.
 */
import { randomUUID } from 'node:crypto'
import { mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { instanceDir } from './instance.js'

export function runsDir(tenantRoot) {
  return path.join(instanceDir(tenantRoot), 'runs')
}

export function runFilePath(tenantRoot, runId) {
  return path.join(runsDir(tenantRoot), `${runId}.json`)
}

async function writeAtomic(file, content) {
  await mkdir(path.dirname(file), { recursive: true })
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}`
  await writeFile(tmp, content, 'utf8')
  await rename(tmp, file)
}

/** Create a running run record. */
export async function createAgentRun(tenantRoot, { module, trigger = 'manual', actor = 'system', now = new Date(), input } = {}) {
  const stamp = now.toISOString().replace(/[-:.]/gu, '').slice(0, 15)
  const runId = `arun-${stamp}-${randomUUID().slice(0, 6)}`
  const record = {
    run_id: runId,
    module,
    trigger,
    actor,
    status: 'running',
    started_at: now.toISOString(),
    finished_at: null,
    updated_at: now.toISOString(),
    input: input ?? null,
    summary: null,
    outputs: [],
    error: null,
  }
  await writeAtomic(runFilePath(tenantRoot, runId), JSON.stringify(record, null, 2) + '\n')
  return record
}

/** Persist a completed run record. */
export async function finishAgentRun(tenantRoot, record, { status = 'succeeded', summary = null, outputs = [], error = null, now = new Date() } = {}) {
  const updated = {
    ...record,
    status,
    finished_at: now.toISOString(),
    updated_at: now.toISOString(),
    summary: summary ?? null,
    outputs: outputs ?? [],
    error: error ?? null,
  }
  await writeAtomic(runFilePath(tenantRoot, record.run_id), JSON.stringify(updated, null, 2) + '\n')
  return updated
}

/** Read one run record, or null when missing. */
export async function getAgentRun(tenantRoot, runId) {
  try {
    return JSON.parse(await readFile(runFilePath(tenantRoot, runId), 'utf8'))
  } catch {
    return null
  }
}

/** List run records newest first, optionally filtered by module. */
export async function listAgentRuns(tenantRoot, { module, limit = 50 } = {}) {
  let names = []
  try {
    names = (await readdir(runsDir(tenantRoot))).filter(name => name.endsWith('.json'))
  } catch {
    return []
  }
  const records = []
  for (const name of names) {
    try {
      const record = JSON.parse(await readFile(path.join(runsDir(tenantRoot), name), 'utf8'))
      if (!record || typeof record.run_id !== 'string') continue
      if (module && record.module !== module) continue
      records.push(record)
    } catch {
      // Ignore torn or corrupt run files rather than failing the panel.
    }
  }
  records.sort((left, right) => String(right.started_at).localeCompare(String(left.started_at)))
  return typeof limit === 'number' && limit > 0 ? records.slice(0, limit) : records
}
