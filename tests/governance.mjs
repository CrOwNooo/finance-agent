/**
 * Governance / knowledge-write / entities / feedback / cost tests.
 * Run: node tests/governance.mjs
 */
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { openStore } from '../packages/core/lib/store.js'
import { initTenant } from '../packages/core/lib/tenant.js'
import { createDraft, listDrafts, confirmDraft } from '../packages/core/lib/knowledge-write.js'
import { loadEntities, matchEntity } from '../packages/core/lib/entities.js'
import { recordFeedback, triageFeedback, createTicket, updateTicketState, getFeedback } from '../packages/core/lib/feedback.js'
import { recordCostEvent, costSummary } from '../packages/core/lib/observability.js'
import { tenantPath } from '../packages/core/lib/paths.js'

let passed = 0
async function test(name, fn) {
  try {
    await fn()
    passed += 1
    console.log(`ok: ${name}`)
  } catch (error) {
    console.error(`FAIL: ${name}: ${error?.stack ?? error}`)
    process.exitCode = 1
  }
}

const root = await mkdtemp(path.join(os.tmpdir(), 'fa-gov-'))
const tenant = 'acme'
try {
  await initTenant(root, tenant)

  await test('knowledge draft create/list/confirm applies to knowledge', async () => {
    const store = await openStore(root, tenant)
    const draft = await createDraft({
      tenantRoot: root, tenantId: tenant, kind: 'metric-contract', key: 'metric.new_revenue',
      content: { key: 'metric.new_revenue', name: '新收入', version: 1, source: 'gt.settle_detail', definition: 'SUM(revenue_usd)', filters: [] },
      source: { kind: 'session', ref: 'sess-1' }, store,
    })
    assert.equal(draft.trust, 'untrusted')
    assert.equal((await listDrafts(root, tenant)).length, 1)
    const result = await confirmDraft({ tenantRoot: root, tenantId: tenant, draftId: draft.draft_id, decision: 'confirm', actor: 'alice', store })
    assert.equal(result.ok, true)
    const text = await readFile(tenantPath(root, tenant, 'knowledge', 'metrics', 'acme-contracts.yml'), 'utf8')
    assert.match(text, /metric\.new_revenue/)
    store.close()
  })

  await test('contradicting draft is flagged as conflict, not overwritten', async () => {
    const store = await openStore(root, tenant)
    const before = await readFile(tenantPath(root, tenant, 'knowledge', 'metrics', 'acme-contracts.yml'), 'utf8')
    const draft = await createDraft({
      tenantRoot: root, tenantId: tenant, kind: 'metric-contract', key: 'metric.new_revenue',
      content: { key: 'metric.new_revenue', name: '新收入', version: 1, source: 'gt.settle_detail', definition: 'SUM(cost_usd)', filters: [] },
      source: { kind: 'feedback', ref: 'fb-1' }, store,
    })
    const result = await confirmDraft({ tenantRoot: root, tenantId: tenant, draftId: draft.draft_id, decision: 'confirm', actor: 'alice', store })
    assert.equal(result.ok, false)
    assert.equal(result.reason, 'conflict')
    assert.equal(await readFile(tenantPath(root, tenant, 'knowledge', 'metrics', 'acme-contracts.yml'), 'utf8'), before)
    store.close()
  })

  await test('reject flow marks draft rejected', async () => {
    const store = await openStore(root, tenant)
    const draft = await createDraft({
      tenantRoot: root, tenantId: tenant, kind: 'business-rule', key: 'rule-x',
      content: { id: 'rule-x', kind: '已知坑', rule: '测试规则' }, source: { kind: 'manual', ref: 'me' }, store,
    })
    const result = await confirmDraft({ tenantRoot: root, tenantId: tenant, draftId: draft.draft_id, decision: 'reject', reason: 'not stable', store })
    assert.equal(result.state, 'rejected')
    store.close()
  })

  await test('entity normalization: exact / normalized / alias / ambiguous / unresolved', async () => {
    const file = tenantPath(root, tenant, 'knowledge', 'entities', 'customers.yml')
    await writeFile(file, 'entities:\n  - id: customer.acme\n    type: 客户\n    canonical: Acme 集团\n    aliases: [ACME 中国, Acme-主体A]\n  - id: customer.other\n    type: 客户\n    canonical: Other 公司\n    aliases: [Acme 中国]\n', 'utf8')
    const entities = await loadEntities(root, tenant)
    assert.equal(matchEntity('Acme 集团', entities).matched_by, 'exact')
    assert.equal(matchEntity('acme  集团', entities).matched_by, 'normalized')
    assert.equal(matchEntity('Acme-主体A', entities).matched_by, 'exact')
    assert.equal(matchEntity('ACME 中国', entities).matched, true)
    assert.equal(matchEntity('ACME 中国', entities).matched_by, 'exact')
    assert.equal(matchEntity('ACME  中国', entities).matched, false)
    assert.equal(matchEntity('ACME  中国', entities).reason, 'ambiguous-entity')
    assert.equal(matchEntity('Unknown Ltd', entities).reason, 'unresolved-entity')
  })

  await test('feedback: record -> triage -> ticket -> state machine -> done notifies author', async () => {
    const store = await openStore(root, tenant)
    const fb = await recordFeedback({ tenantRoot: root, tenantId: tenant, db: store.db, item: { target: 'report.movement/2026-10', text: '这个口径的定义和契约不一致', author: 'bob' } })
    assert.equal(fb.state, 'new')
    const triaged = triageFeedback(store.db, fb.id)
    assert.equal(triaged.category, '口径问题')
    assert.equal(getFeedback(store.db, fb.id).state, 'triaged')
    const ticket = createTicket(store.db, fb.id, { title: '口径核对' })
    assert.equal(ticket.state, 'open')
    assert.throws(() => updateTicketState(store.db, ticket.id, 'done'), /invalid transition/)
    updateTicketState(store.db, ticket.id, 'confirmed')
    updateTicketState(store.db, ticket.id, 'scheduled')
    updateTicketState(store.db, ticket.id, 'in-progress')
    const done = updateTicketState(store.db, ticket.id, 'done', { resolution: '契约已更新' })
    assert.equal(done.state, 'done')
    assert.equal(done.notified[0].author, 'bob')
    assert.ok(getFeedback(store.db, fb.id).notified_at)
    store.close()
  })

  await test('cost summary marks unpriced events explicitly', async () => {
    const store = await openStore(root, tenant)
    recordCostEvent(store.db, { kind: 'llm', model: 'model-a', tokens_in: 100, tokens_out: 50, amount: 0.012, currency: 'USD' })
    recordCostEvent(store.db, { kind: 'llm', model: 'model-b', tokens_in: 10, tokens_out: 5, amount: null, currency: 'USD' })
    const summary = costSummary(store.db)
    assert.equal(summary.unpriced_events, 1)
    assert.ok(summary.items.some(item => item.model === 'model-b' && item.amount === null && item.unpriced === true))
    store.close()
  })
} finally {
  await rm(root, { recursive: true, force: true })
}
if (!process.exitCode) console.log(`OK: ${passed} governance tests passed`)
