/**
 * SQLite tenant store (node:sqlite, zero external dependencies).
 * Layout and migrations follow docs/13-storage.md and ADR-0004.
 */
import { createHash } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
import { DatabaseSync } from 'node:sqlite'
import { tenantLayout } from './paths.js'

const MIGRATIONS = [
  {
    version: 1,
    sql: `
CREATE TABLE IF NOT EXISTS migrations (
  version INTEGER PRIMARY KEY,
  applied_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS runs (
  run_id TEXT PRIMARY KEY,
  pipeline TEXT NOT NULL,
  tenant TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued','running','succeeded','failed','blocked','cancelled')),
  idempotent_key TEXT,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  error TEXT,
  record_json TEXT
);
CREATE INDEX IF NOT EXISTS idx_runs_pipeline_started ON runs(pipeline, started_at);
CREATE TABLE IF NOT EXISTS run_steps (
  run_id TEXT NOT NULL REFERENCES runs(run_id),
  step_id TEXT NOT NULL,
  status TEXT NOT NULL,
  attempt INTEGER NOT NULL DEFAULT 1,
  started_at TEXT,
  finished_at TEXT,
  metrics_json TEXT,
  error TEXT,
  PRIMARY KEY (run_id, step_id)
);
CREATE TABLE IF NOT EXISTS lineage (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT NOT NULL,
  output_ref TEXT NOT NULL,
  input_ref TEXT NOT NULL,
  truth_id TEXT,
  rule_version TEXT,
  contract_key TEXT,
  contract_version INTEGER,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts TEXT NOT NULL,
  actor TEXT,
  session_id TEXT,
  action TEXT NOT NULL,
  target TEXT,
  result TEXT,
  detail_hash TEXT,
  detail_json TEXT
);
CREATE TABLE IF NOT EXISTS cost_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts TEXT NOT NULL,
  run_id TEXT,
  kind TEXT NOT NULL,
  model TEXT,
  tokens_in INTEGER,
  tokens_out INTEGER,
  amount REAL,
  currency TEXT,
  price_status TEXT NOT NULL DEFAULT 'unpriced'
);
CREATE TABLE IF NOT EXISTS gates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT NOT NULL,
  step_id TEXT NOT NULL,
  check_name TEXT NOT NULL,
  passed INTEGER NOT NULL,
  blocking INTEGER NOT NULL,
  expected TEXT,
  actual TEXT,
  action TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS feedback (
  id TEXT PRIMARY KEY,
  target TEXT NOT NULL,
  text TEXT NOT NULL,
  author TEXT,
  created_at TEXT NOT NULL,
  state TEXT NOT NULL,
  category TEXT,
  ticket TEXT,
  notified_at TEXT,
  extra_json TEXT
);
CREATE TABLE IF NOT EXISTS tickets (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT,
  state TEXT NOT NULL,
  source_feedback TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT
);
`,
  },
]

export function quoteIdent(name) {
  return `"${String(name).replace(/"/g, '""')}"`
}

export function tableNameForTruth(truthId) {
  const base = String(truthId).replace(/^gt\./u, '').replace(/[^a-zA-Z0-9_]/g, '_')
  return `gt_${base}`
}

export function sha256(value) {
  return createHash('sha256').update(value).digest('hex')
}

export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  const keys = Object.keys(value).sort()
  return `{${keys.map(key => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`
}

export async function openStore(tenantRoot, tenantId) {
  const layout = tenantLayout(tenantRoot, tenantId)
  for (const dir of [layout.root, layout.knowledge, layout.runs, layout.artifacts, layout.pending, layout.requests]) {
    await mkdir(dir, { recursive: true })
  }
  const db = new DatabaseSync(layout.store)
  db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;')
  db.exec('CREATE TABLE IF NOT EXISTS migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)')
  const applied = new Set(db.prepare('SELECT version FROM migrations').all().map(row => row.version))
  for (const migration of MIGRATIONS) {
    if (applied.has(migration.version)) continue
    db.exec('BEGIN')
    try {
      db.exec(migration.sql)
      db.prepare('INSERT INTO migrations (version, applied_at) VALUES (?, ?)').run(migration.version, new Date().toISOString())
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      db.close()
      throw error
    }
  }
  const store = {
    db,
    layout,
    tenantId,
    tenantRoot,
    close: () => db.close(),
    audit(event) {
      const detail = event.detail === undefined ? null : JSON.stringify(event.detail)
      db.prepare(`INSERT INTO audit_log (ts, actor, session_id, action, target, result, detail_hash, detail_json)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(
        event.ts ?? new Date().toISOString(),
        event.actor ?? 'system',
        event.session_id ?? null,
        event.action,
        event.target ?? null,
        event.result ?? 'ok',
        detail === null ? null : sha256(detail),
        detail,
      )
    },
    getMeta(key) {
      return db.prepare('SELECT value FROM meta WHERE key = ?').get(key)?.value ?? null
    },
    setMeta(key, value) {
      db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value)
    },
    closeIfNeeded() { /* noop */ },
  }
  return store
}

/** Create/replace a Golden Truth table from a header and typed rows. */
export function replaceTruthTable(db, truthId, header, rows) {
  const table = tableNameForTruth(truthId)
  const columns = header.map(quoteIdent).join(', ')
  const placeholders = header.map(() => '?').join(', ')
  db.exec('BEGIN')
  try {
    db.exec(`DROP TABLE IF EXISTS ${quoteIdent(table)}`)
    db.exec(`CREATE TABLE ${quoteIdent(table)} (${header.map(col => `${quoteIdent(col)}`).join(', ')})`)
    const insert = db.prepare(`INSERT INTO ${quoteIdent(table)} (${columns}) VALUES (${placeholders})`)
    for (const row of rows) insert.run(...header.map(key => row[key] ?? null))
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
  return table
}

export function readTruthRows(db, truthId) {
  const table = tableNameForTruth(truthId)
  const exists = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(table)
  if (!exists) return null
  return db.prepare(`SELECT * FROM ${quoteIdent(table)}`).all()
}

export function truthTableColumns(db, truthId) {
  const table = tableNameForTruth(truthId)
  const info = db.prepare(`PRAGMA table_info(${quoteIdent(table)})`).all()
  return info.map(row => row.name)
}
