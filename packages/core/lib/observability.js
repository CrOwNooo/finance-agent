/**
 * Cost events and health/observability helpers (docs/19-presets-tenant-ops.md §5).
 */

export function recordCostEvent(db, event) {
  const priced = event.amount !== null && event.amount !== undefined && Number.isFinite(Number(event.amount))
  db.prepare(`INSERT INTO cost_events (ts, run_id, kind, model, tokens_in, tokens_out, amount, currency, price_status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    event.ts ?? new Date().toISOString(),
    event.run_id ?? null,
    event.kind ?? 'llm',
    event.model ?? null,
    event.tokens_in ?? null,
    event.tokens_out ?? null,
    priced ? Number(event.amount) : null,
    event.currency ?? null,
    priced ? 'priced' : 'unpriced',
  )
  return { ok: true, price_status: priced ? 'priced' : 'unpriced' }
}

export function costSummary(db) {
  const rows = db.prepare('SELECT kind, model, COUNT(*) AS events, SUM(tokens_in) AS tokens_in, SUM(tokens_out) AS tokens_out, SUM(amount) AS amount, price_status FROM cost_events GROUP BY kind, model, price_status').all()
  return {
    items: rows.map(row => ({ ...row, amount: row.amount === null ? null : Number(row.amount), unpriced: row.price_status === 'unpriced' })),
    unpriced_events: rows.filter(row => row.price_status === 'unpriced').reduce((sum, row) => sum + Number(row.events), 0),
    total_priced_amount: rows.filter(row => row.price_status === 'priced').reduce((sum, row) => sum + Number(row.amount ?? 0), 0),
  }
}

export function createLogger({ level = 'info', write = line => process.stderr.write(line + '\n') } = {}) {
  const levels = { debug: 10, info: 20, warn: 30, error: 40 }
  const threshold = levels[level] ?? 20
  const log = (lvl, event, message, detail) => {
    if (levels[lvl] < threshold) return
    write(JSON.stringify({ ts: new Date().toISOString(), level: lvl, event, message, ...(detail ? { detail } : {}) }))
  }
  return {
    debug: (event, message, detail) => log('debug', event, message, detail),
    info: (event, message, detail) => log('info', event, message, detail),
    warn: (event, message, detail) => log('warn', event, message, detail),
    error: (event, message, detail) => log('error', event, message, detail),
  }
}
