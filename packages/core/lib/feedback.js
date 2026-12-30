/**
 * Feedback intake and state machine (docs/18-governance-state.md).
 */
import { randomUUID } from 'node:crypto'
import { appendFile, mkdir } from 'node:fs/promises'
import { tenantPath } from './paths.js'

export const CATEGORIES = ['口径问题', '数据问题', '解读问题']
const RULES = [
  ['口径问题', /口径|定义|契约|公式|筛选|含税|未税|filter|contract|definition/iu],
  ['数据问题', /数据|缺失|未落完|不对|刷新|延迟|重复|stale|row|count/iu],
  ['解读问题', /结论|表述|报告|文案|模板|归因|建议|强度/iu],
]

export function classifyFeedback(text) {
  const hits = []
  for (const [category, pattern] of RULES) if (pattern.test(text)) hits.push(category)
  if (hits.length === 0) return { category: '解读问题', candidates: [], needs_human_triage: true }
  return { category: hits[0], candidates: hits, needs_human_triage: false }
}

function normalizeText(text) {
  return String(text ?? '').replace(/\s+/gu, ' ').trim().toLowerCase()
}

function editDistance(a, b) {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)])
  for (let j = 1; j <= b.length; j += 1) dp[0][j] = j
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) {
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    }
  }
  return dp[a.length][b.length]
}

export async function recordFeedback({ tenantRoot, tenantId, item, db }) {
  const feedback = {
    id: item.id ?? `fb-${randomUUID()}`,
    target: item.target,
    text: item.text,
    author: item.author ?? 'unknown',
    created_at: item.created_at ?? new Date().toISOString(),
    state: 'new',
    category: null,
    ticket: null,
    notified_at: null,
  }
  const file = tenantPath(tenantRoot, tenantId, 'feedback.jsonl')
  await mkdir(tenantPath(tenantRoot, tenantId), { recursive: true })
  await appendFile(file, JSON.stringify(feedback) + '\n', 'utf8')
  db?.prepare(`INSERT INTO feedback (id, target, text, author, created_at, state, category, ticket, notified_at, extra_json)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(feedback.id, feedback.target, feedback.text, feedback.author, feedback.created_at, feedback.state, null, null, null, null)
  return feedback
}

export function getFeedback(db, id) {
  const row = db.prepare('SELECT * FROM feedback WHERE id = ?').get(id)
  return row ?? null
}

export function listFeedback(db) {
  return db.prepare('SELECT * FROM feedback ORDER BY created_at').all()
}

export function triageFeedback(db, id, { category, actor = 'system' } = {}) {
  const item = getFeedback(db, id)
  if (!item) throw new Error(`feedback ${id} not found`)
  const decided = category ?? classifyFeedback(item.text).category
  if (!CATEGORIES.includes(decided)) throw new Error(`unknown category ${decided}`)
  db.prepare("UPDATE feedback SET state = 'triaged', category = ? WHERE id = ?").run(decided, id)
  return { ...item, state: 'triaged', category: decided, actor }
}

export function dedupeFeedback(db, id) {
  const item = getFeedback(db, id)
  if (!item) throw new Error(`feedback ${id} not found`)
  const rows = db.prepare('SELECT * FROM feedback WHERE id != ? AND target = ? AND category = ?').all(id, item.target, item.category)
  const base = normalizeText(item.text)
  const match = rows.find(row => normalizeText(row.text) === base || editDistance(normalizeText(row.text), base) <= 2)
  if (!match) return { deduped: false }
  db.prepare("UPDATE feedback SET state = 'deduped', ticket = ? WHERE id = ?").run(match.ticket, id)
  return { deduped: true, dedupe_of: match.ticket ?? match.id }
}

export function createTicket(db, feedbackId, { kind, title, body, actor = 'system' } = {}) {
  const item = getFeedback(db, feedbackId)
  if (!item) throw new Error(`feedback ${feedbackId} not found`)
  const date = new Date().toISOString().slice(0, 10).replace(/-/g, '')
  const id = `T-${date}-${randomUUID().slice(0, 6).toUpperCase()}`
  const now = new Date().toISOString()
  const defaultKind = item.category === '数据问题' ? 'data-quality' : item.category === '解读问题' ? 'template-change' : 'requirement'
  db.prepare(`INSERT INTO tickets (id, kind, title, body, state, source_feedback, created_at, updated_at)
    VALUES (?, ?, ?, ?, 'open', ?, ?, ?)`).run(id, kind ?? defaultKind, title ?? item.text.slice(0, 80), body ?? item.text, feedbackId, now, now)
  db.prepare("UPDATE feedback SET state = 'ticketed', ticket = ? WHERE id = ?").run(id, feedbackId)
  return { id, kind: kind ?? defaultKind, state: 'open', source_feedback: feedbackId, created_at: now }
}

const TRANSITIONS = {
  open: ['confirmed', 'rejected'],
  confirmed: ['scheduled', 'rejected'],
  scheduled: ['in-progress'],
  'in-progress': ['done'],
  done: [],
  rejected: [],
}

export function updateTicketState(db, ticketId, state, { actor = 'human', resolution } = {}) {
  const ticket = db.prepare('SELECT * FROM tickets WHERE id = ?').get(ticketId)
  if (!ticket) throw new Error(`ticket ${ticketId} not found`)
  if (!(TRANSITIONS[ticket.state] ?? []).includes(state)) {
    throw Object.assign(new Error(`invalid transition ${ticket.state} -> ${state}`), { code: 'invalid-transition' })
  }
  const now = new Date().toISOString()
  db.prepare('UPDATE tickets SET state = ?, updated_at = ?, body = COALESCE(?, body) WHERE id = ?').run(state, now, resolution ? `${ticket.body}\nresolution: ${resolution}` : null, ticketId)
  if (state === 'done') {
    const feedbackRows = db.prepare('SELECT * FROM feedback WHERE ticket = ?').all(ticketId)
    for (const item of feedbackRows) {
      db.prepare("UPDATE feedback SET state = 'done', notified_at = ? WHERE id = ?").run(now, item.id)
    }
    return { ...ticket, state, updated_at: now, actor, notified: feedbackRows.map(row => ({ id: row.id, author: row.author })) }
  }
  return { ...ticket, state, updated_at: now, actor }
}
