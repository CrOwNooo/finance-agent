/**
 * Multi-agent instance tests: module registry, daily runners, review auto-rerun,
 * scheduler tick, disable semantics and console API.
 * Run: node tests/instance.mjs
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  ensureInstance, loadInstance, updateModule, getModule, listTenantIds,
  instanceConfigPath, schedulerStatePath, reviewsDir, reportsDir, governanceDir,
} from '../packages/core/lib/instance.js'
import { runModuleNow, tickScheduler, inferPipelineForTenant, isModuleRunning } from '../packages/core/lib/modules.js'
import { createAgentRun, finishAgentRun, listAgentRuns, getAgentRun } from '../packages/core/lib/agent-runs.js'
import { handleConsoleApi } from '../packages/core/lib/console-api.js'
import { loadGovernanceSnapshot, listReviews } from '../packages/core/lib/governance.js'
import { listKnowledge } from '../packages/core/lib/knowledge.js'
import { openStore } from '../packages/core/lib/store.js'
import { createDraft, listDrafts } from '../packages/core/lib/knowledge-write.js'
import { tenantPath } from '../packages/core/lib/paths.js'
import { loadAnalysisCatalog } from '../packages/core/lib/analysis-themes.js'
import { confirmDraft } from '../packages/core/lib/knowledge-write.js'
import { createRsiCapture, buildRsiSummary, listRsiRequirements, listRsiReports } from '../packages/core/lib/rsi.js'

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const tempRoot = await mkdtemp(path.join(os.tmpdir(), 'fa-instance-'))
const now = new Date('2026-12-29T07:05:00.000Z')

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

async function exists(file) {
  try {
    await stat(file)
    return true
  } catch {
    return false
  }
}

try {
  execFileSync(process.execPath, [path.join(ROOT, 'packages', 'core', 'tools', 'bootstrap-tenant.mjs'), '--demo', 'acme', '--root', tempRoot], {
    cwd: ROOT, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024,
  })

  await test('instance registry defaults and persistence', async () => {
    const config = await ensureInstance(tempRoot)
    assert.equal(config.timezone, 'Asia/Shanghai')
    assert.deepEqual(config.agents.map(item => item.id), ['data', 'analyst', 'governance', 'knowledge', 'review', 'themes', 'rsi'])
    assert.deepEqual(config.agents.map(item => item.preset), ['finance-data', 'finance-analyst', 'finance-governance', 'finance-knowledge', 'finance-review', 'finance-themes', 'finance-rsi'])
    assert.deepEqual(config.agents.map(item => item.schedule.time), ['06:00', '06:30', '07:00', '07:30', '08:00', '08:15', '08:30'])
    assert.ok(config.agents.every(item => item.enabled === true && item.schedule.enabled === true))
    assert.equal(config.default_tenant, 'acme')
    assert.ok(await exists(instanceConfigPath(tempRoot)))
    assert.deepEqual(await listTenantIds(tempRoot), ['acme'])
    const reloaded = await loadInstance(tempRoot)
    assert.deepEqual(reloaded.agents.map(item => item.id), config.agents.map(item => item.id))
    assert.equal(await inferPipelineForTenant(tempRoot, 'acme'), 'movement_cube')
  })

  await test('daily runners execute data, analyst, governance, knowledge', async () => {
    const data = await runModuleNow({ tenantRoot: tempRoot, moduleId: 'data', tenant: 'acme', force: true, now, actor: 'test' })
    assert.equal(data.ok, true, JSON.stringify(data.error))
    assert.equal(data.status, 'succeeded')
    assert.equal(data.summary.tenants[0].pipeline, 'movement_cube')

    const analyst = await runModuleNow({ tenantRoot: tempRoot, moduleId: 'analyst', tenant: 'acme', now, actor: 'test' })
    assert.equal(analyst.ok, true, JSON.stringify(analyst.error))
    assert.equal(analyst.summary.tenants[0].anchor, '2026-10')

    const governance = await runModuleNow({ tenantRoot: tempRoot, moduleId: 'governance', tenant: 'acme', now, actor: 'test' })
    assert.equal(governance.ok, true, JSON.stringify(governance.error))
    const snapshot = await loadGovernanceSnapshot(tempRoot, 'acme')
    assert.ok(snapshot)
    assert.equal(snapshot.gates.failed, 0)
    assert.ok(snapshot.gates.passed >= 5)
    assert.equal(snapshot.movement.anchor, '2026-10')
    assert.ok(snapshot.movement.overall.label)
    assert.ok(Array.isArray(snapshot.audit))
    assert.equal(typeof snapshot.cost.unpriced_events, 'number')

    const knowledge = await runModuleNow({ tenantRoot: tempRoot, moduleId: 'knowledge', tenant: 'acme', now, actor: 'test' })
    assert.equal(knowledge.ok, true, JSON.stringify(knowledge.error))
    const date = knowledge.summary.tenants[0].graph_log.split('-').slice(-3).join('-').replace(/\.md$/u, '')
    const digestFile = path.join(reportsDir(tempRoot, 'knowledge'), `acme-${date}.md`)
    const digest = await readFile(digestFile, 'utf8')
    assert.ok(digest.includes('知识图谱整理日志'))
    assert.ok(digest.includes('业务实体定义'))
    assert.ok(digest.includes('业务实体关系'))
    assert.ok(!digest.includes('分析主题'))

    const themes = await runModuleNow({ tenantRoot: tempRoot, moduleId: 'themes', tenant: 'acme', now, actor: 'test' })
    assert.equal(themes.ok, true, JSON.stringify(themes.error))
    assert.ok(themes.outputs.some(file => file === 'instance/themes/acme.json'))
    assert.ok(themes.outputs.some(file => file.startsWith('instance/reports/themes/acme-')))
    const themeSnapshot = JSON.parse(await readFile(path.join(tempRoot, 'instance', 'themes', 'acme.json'), 'utf8'))
    assert.equal(themeSnapshot.tenant, 'acme')
    assert.ok(themeSnapshot.themes.some(theme => theme.id === 'theme.operating-movement-attribution'))
    assert.equal(themeSnapshot.methods.length, 4)
    assert.deepEqual(themeSnapshot.baseline_methods, ['method.problem-decomposition', 'method.metric-design', 'method.threshold-detection', 'method.attribution'])
    assert.deepEqual(themeSnapshot.uncovered_methods, [])

    const rsi = await runModuleNow({ tenantRoot: tempRoot, moduleId: 'rsi', now, actor: 'test' })
    assert.equal(rsi.ok, true, JSON.stringify(rsi.error))
    assert.equal(rsi.summary.date, '2026-12-29')

    const runs = await listAgentRuns(tempRoot, { limit: 20 })
    const modules = new Set(runs.map(run => run.module))
    for (const id of ['data', 'analyst', 'governance', 'knowledge', 'themes', 'rsi']) assert.ok(modules.has(id), `run ledger contains ${id}`)
    assert.ok(runs.every(run => run.status === 'succeeded' && typeof run.run_id === 'string'))
    assert.equal(isModuleRunning(tempRoot, 'knowledge'), false)
    assert.ok(await getAgentRun(tempRoot, knowledge.run_id))
  })

  await test('review passes after auto-rerunning a failed daily run', async () => {
    const failedNow = new Date(now.getTime() + 1000)
    const reviewNow = new Date(now.getTime() + 2000)
    const failed = await createAgentRun(tempRoot, { module: 'knowledge', trigger: 'schedule', actor: 'test', now: failedNow })
    await finishAgentRun(tempRoot, failed, { status: 'failed', error: { code: 'simulated-failure' }, now: failedNow })
    const review = await runModuleNow({ tenantRoot: tempRoot, moduleId: 'review', now: reviewNow })
    assert.equal(review.ok, true, JSON.stringify(review.summary))
    assert.equal(review.summary.verdict, 'pass')
    assert.equal(review.summary.findings, 1)
    assert.equal(review.summary.retries.length, 1)
    assert.equal(review.summary.retries[0].module, 'knowledge')
    assert.equal(review.summary.retries[0].resolved, true)
    assert.equal(review.summary.retries[0].reason, 'failed-run')
    const reviewFiles = (await import('node:fs/promises')).readdir(reviewsDir(tempRoot))
    assert.ok((await reviewFiles).some(name => name.endsWith('.json')))
    const reviews = await listReviews(tempRoot, 5)
    assert.equal(reviews[0].verdict, 'pass')
    assert.equal(reviews[0].retries[0].module, 'knowledge')
  })

  await test('daily scheduler ticks once per slot and respects the module switch', async () => {
    await updateModule(tempRoot, 'data', { schedule: { time: '05:00' } })
    await updateModule(tempRoot, 'knowledge', { schedule: { time: '05:00' } })
    const at = new Date('2026-12-29T21:00:10.000Z') // 2026-12-30 05:00 Asia/Shanghai
    const first = await tickScheduler({ tenantRoot: tempRoot, now: at })
    assert.deepEqual(first.triggered.map(item => item.module), ['data', 'knowledge'])
    assert.ok(first.triggered.every(item => item.ok === true))
    const second = await tickScheduler({ tenantRoot: tempRoot, now: at })
    assert.equal(second.triggered.length, 0)
    assert.ok(await exists(schedulerStatePath(tempRoot)))

    await updateModule(tempRoot, 'knowledge', { enabled: false })
    const offTick = await tickScheduler({ tenantRoot: tempRoot, now: new Date('2026-12-30T21:00:10.000Z') })
    assert.deepEqual(offTick.triggered.map(item => item.module), ['data'])
    await updateModule(tempRoot, 'knowledge', { enabled: true })
    await updateModule(tempRoot, 'knowledge', { schedule: { time: '07:30' } })
    await updateModule(tempRoot, 'data', { schedule: { time: '06:00' } })
  })

  await test('disabling knowledge stops writes/digest but keeps knowledge readable', async () => {
    const filesBefore = await listKnowledge(tempRoot, 'acme')
    assert.ok(filesBefore.length > 0)
    await updateModule(tempRoot, 'knowledge', { enabled: false })
    const skipped = await runModuleNow({ tenantRoot: tempRoot, moduleId: 'knowledge', tenant: 'acme', now })
    assert.equal(skipped.ok, false)
    assert.equal(skipped.reason, 'module-disabled')
    assert.equal(skipped.status, 'skipped')
    assert.deepEqual(await listKnowledge(tempRoot, 'acme'), filesBefore)

    const blocked = await handleConsoleApi({
      tenantRoot: tempRoot, method: 'POST',
      pathname: '/finance-agent/api/knowledge/drafts/draft-x/confirm',
      body: { tenant: 'acme', decision: 'confirm' }, now,
    })
    assert.equal(blocked.status, 409)
    assert.equal(blocked.body.reason, 'module-disabled')

    const view = await handleConsoleApi({ tenantRoot: tempRoot, method: 'GET', pathname: '/finance-agent/api/knowledge?tenant=acme', now })
    assert.equal(view.status, 200)
    assert.equal(view.body.module_enabled, false)
    assert.ok(Array.isArray(view.body.entities))
    assert.ok(Array.isArray(view.body.graph_logs))
    await updateModule(tempRoot, 'knowledge', { enabled: true })
  })

  await test('disabling governance stops board refresh and reports module off', async () => {
    const snapshotFile = path.join(governanceDir(tempRoot), 'acme.json')
    await rm(snapshotFile, { force: true })
    await updateModule(tempRoot, 'governance', { enabled: false })
    const skipped = await runModuleNow({ tenantRoot: tempRoot, moduleId: 'governance', tenant: 'acme', now })
    assert.equal(skipped.reason, 'module-disabled')
    const view = await handleConsoleApi({ tenantRoot: tempRoot, method: 'GET', pathname: '/finance-agent/api/governance?tenant=acme', now })
    assert.equal(view.status, 200)
    assert.equal(view.body.module_enabled, false)
    assert.equal(view.body.snapshot, null)
    assert.equal(await exists(snapshotFile), false)
    await updateModule(tempRoot, 'governance', { enabled: true })
  })

  await test('console API serves overview, runs, knowledge, governance, reviews and toggles', async () => {
    const overview = await handleConsoleApi({ tenantRoot: tempRoot, method: 'GET', pathname: '/finance-agent/api/overview?tenant=acme', now })
    assert.equal(overview.status, 200)
    assert.equal(overview.body.ok, true)
    assert.equal(overview.body.default_tenant, 'acme')
    assert.deepEqual(overview.body.tenants, ['acme'])
    assert.equal(overview.body.modules.length, 7)
    for (const module of overview.body.modules) {
      assert.equal(typeof module.enabled, 'boolean')
      assert.equal(module.running, false)
      assert.ok(module.last_run, `${module.id} has last run`)
    }

    const runs = await handleConsoleApi({ tenantRoot: tempRoot, method: 'GET', pathname: '/finance-agent/api/runs?module=review&limit=5', now })
    assert.equal(runs.status, 200)
    assert.ok(runs.body.runs.length >= 1)
    assert.ok(runs.body.runs.every(run => run.module === 'review'))

    const knowledge = await handleConsoleApi({ tenantRoot: tempRoot, method: 'GET', pathname: '/finance-agent/api/knowledge?tenant=acme', now })
    assert.equal(knowledge.body.module_enabled, true)
    assert.ok(Array.isArray(knowledge.body.entities))
    assert.ok(Array.isArray(knowledge.body.relationships))
    assert.ok(knowledge.body.graph_logs.length >= 1)
    assert.ok(knowledge.body.graph_logs[0].content.includes('知识图谱整理日志'))
    assert.equal('themes' in knowledge.body, false)
    assert.equal('methods' in knowledge.body, false)
    assert.equal('files' in knowledge.body, false)

    const themesView = await handleConsoleApi({ tenantRoot: tempRoot, method: 'GET', pathname: '/finance-agent/api/themes?tenant=acme', now })
    assert.equal(themesView.status, 200)
    assert.equal(themesView.body.module_enabled, true)
    assert.ok(themesView.body.themes.some(theme => theme.id === 'theme.operating-movement-attribution'))
    assert.equal(themesView.body.methods.length, 4)
    assert.deepEqual(themesView.body.coverage.uncovered_methods, [])
    assert.equal(themesView.body.coverage.method_chain.length, 4)
    assert.ok(themesView.body.coverage)
    assert.ok(themesView.body.summary)
    assert.ok(themesView.body.reports.length >= 1)

    const governance = await handleConsoleApi({ tenantRoot: tempRoot, method: 'GET', pathname: '/finance-agent/api/governance?tenant=acme', now })
    assert.equal(governance.status, 200)
    assert.equal(governance.body.module_enabled, true)
    assert.ok(governance.body.snapshot)
    assert.ok(governance.body.review)
    assert.ok(governance.body.snapshot.gates)

    const reviews = await handleConsoleApi({ tenantRoot: tempRoot, method: 'GET', pathname: '/finance-agent/api/reviews?limit=5', now })
    assert.equal(reviews.status, 200)
    assert.ok(reviews.body.reviews.length >= 1)

    const toggle = await handleConsoleApi({ tenantRoot: tempRoot, method: 'POST', pathname: '/finance-agent/api/modules/review/toggle', body: { enabled: false }, now })
    assert.equal(toggle.status, 200)
    assert.equal(toggle.body.module.enabled, false)
    const restored = await handleConsoleApi({ tenantRoot: tempRoot, method: 'POST', pathname: '/finance-agent/api/modules/review/toggle', body: { enabled: true }, now })
    assert.equal(restored.body.module.enabled, true)

    const badToggle = await handleConsoleApi({ tenantRoot: tempRoot, method: 'POST', pathname: '/finance-agent/api/modules/review/toggle', body: {}, now })
    assert.equal(badToggle.status, 400)
    const unknownToggle = await handleConsoleApi({ tenantRoot: tempRoot, method: 'POST', pathname: '/finance-agent/api/modules/nope/toggle', body: { enabled: true }, now })
    assert.equal(unknownToggle.status, 404)

    const run = await handleConsoleApi({ tenantRoot: tempRoot, method: 'POST', pathname: '/finance-agent/api/modules/knowledge/run', body: { tenant: 'acme' }, now })
    assert.equal(run.status, 200)
    assert.equal(run.body.ok, true)
    assert.equal(run.body.status, 'succeeded')

    const missing = await handleConsoleApi({ tenantRoot: tempRoot, method: 'GET', pathname: '/finance-agent/api/unknown', now })
    assert.equal(missing.status, 404)
  })

  await test('console API confirms a pending draft and records conflict protection', async () => {
    const store = await openStore(tempRoot, 'acme')
    try {
      const draft = await createDraft({
        tenantRoot: tempRoot, tenantId: 'acme', kind: 'business-rule', key: 'rule.console-test',
        content: { id: 'rule.console-test', kind: '已知坑', rule: '控制台测试规则' },
        source: { kind: 'knowledge-agent', ref: 'test' }, store,
      })
      const before = (await listDrafts(tempRoot, 'acme')).find(item => item.state === 'pending')
      assert.ok(before)
      const confirmed = await handleConsoleApi({
        tenantRoot: tempRoot, method: 'POST',
        pathname: `/finance-agent/api/knowledge/drafts/${encodeURIComponent(draft.draft_id)}/confirm`,
        body: { tenant: 'acme', decision: 'confirm' }, now,
      })
      assert.equal(confirmed.status, 200)
      assert.equal(confirmed.body.ok, true)
      assert.equal(confirmed.body.state, 'confirmed')
      assert.ok((await readFile(tenantPath(tempRoot, 'acme', 'knowledge', 'business-rules', 'filters-and-conventions.yml'), 'utf8')).includes('rule.console-test'))
    } finally {
      store.close()
    }
  })

  await test('module lookup by id or preset and unknown module errors', async () => {
    const byPreset = await getModule(tempRoot, 'finance-review')
    assert.equal(byPreset.id, 'review')
    const outcome = await runModuleNow({ tenantRoot: tempRoot, moduleId: 'nope', now })
    assert.equal(outcome.reason, 'module-not-found')
    await assert.rejects(() => updateModule(tempRoot, 'nope', { enabled: true }), /unknown finance agent module/u)
  })

  await test('bundled analysis catalog ships a 4-step baseline method chain and a mock-data example theme', async () => {
    const catalog = await loadAnalysisCatalog(tempRoot, 'acme')
    assert.equal(catalog.themes.length, 1)
    const example = catalog.themes[0]
    assert.equal(example.id, 'theme.operating-movement-attribution')
    assert.equal(example.status, 'implemented')
    assert.deepEqual(example.methods, [
      'method.problem-decomposition',
      'method.metric-design',
      'method.threshold-detection',
      'method.attribution',
    ])
    assert.deepEqual(example.missing_methods, [])
    assert.ok(example.metrics.includes('metric.net_revenue'))
    assert.equal(catalog.methods.length, 4)
    assert.deepEqual(catalog.methods.map(method => method.stage), [1, 2, 3, 4])
    assert.ok(catalog.methods.every(method => method.baseline === true))
    assert.ok(catalog.methods.every(method => method.used_by.includes(example.id)))
    assert.deepEqual(catalog.coverage.uncovered_methods, [])
    assert.deepEqual(catalog.coverage.baseline_methods, [
      'method.problem-decomposition',
      'method.metric-design',
      'method.threshold-detection',
      'method.attribution',
    ])
    assert.equal(catalog.coverage.method_chain.length, 4)
    assert.equal(catalog.coverage.total_themes, 1)
    assert.equal(catalog.coverage.broken_refs.length, 0)
    assert.ok(Array.isArray(catalog.strength_labels))
  })

  await test('analysis-theme draft confirms via the themes API and routes wrong kinds', async () => {
    const draft = await createDraft({
      tenantRoot: tempRoot, tenantId: 'acme', kind: 'analysis-theme', key: 'theme.test-coverage',
      content: {
        id: 'theme.test-coverage', code: 'T9', name: '测试主题', scenario: '测试场景',
        status: 'planned', priority: 'low', methods: ['method.attribution'], metrics: [], dimensions: [],
        outputs: ['summary'], keywords: ['测试主题'],
      },
      source: { kind: 'themes-agent', ref: 'test' },
    })
    const wrong = await handleConsoleApi({
      tenantRoot: tempRoot, method: 'POST',
      pathname: `/finance-agent/api/knowledge/drafts/${encodeURIComponent(draft.draft_id)}/confirm`,
      body: { tenant: 'acme', decision: 'confirm' }, now,
    })
    assert.equal(wrong.status, 400)
    assert.equal(wrong.body.reason, 'wrong-draft-kind')
    const confirmed = await handleConsoleApi({
      tenantRoot: tempRoot, method: 'POST',
      pathname: `/finance-agent/api/themes/drafts/${encodeURIComponent(draft.draft_id)}/confirm`,
      body: { tenant: 'acme', decision: 'confirm' }, now,
    })
    assert.equal(confirmed.status, 200)
    assert.equal(confirmed.body.ok, true)
    assert.equal(confirmed.body.state, 'confirmed')
    const catalog = await loadAnalysisCatalog(tempRoot, 'acme')
    assert.ok(catalog.themes.some(theme => theme.id === 'theme.test-coverage'))
    assert.ok(catalog.methods.find(method => method.id === 'method.attribution').used_by.includes('theme.test-coverage'))

    const ruleDraft = await createDraft({
      tenantRoot: tempRoot, tenantId: 'acme', kind: 'business-rule', key: 'rule.themes-route-test',
      content: { id: 'rule.themes-route-test', kind: '已知坑', rule: '不属于主题模块的草稿' },
      source: { kind: 'knowledge-agent', ref: 'test' },
    })
    const wrongThemes = await handleConsoleApi({
      tenantRoot: tempRoot, method: 'POST',
      pathname: `/finance-agent/api/themes/drafts/${encodeURIComponent(ruleDraft.draft_id)}/confirm`,
      body: { tenant: 'acme', decision: 'confirm' }, now,
    })
    assert.equal(wrongThemes.status, 400)
    assert.equal(wrongThemes.body.reason, 'wrong-draft-kind')
  })

  await test('disabling themes stops audit and theme draft confirmation but keeps the catalog readable', async () => {
    await updateModule(tempRoot, 'themes', { enabled: false })
    const skipped = await runModuleNow({ tenantRoot: tempRoot, moduleId: 'themes', tenant: 'acme', now })
    assert.equal(skipped.ok, false)
    assert.equal(skipped.reason, 'module-disabled')
    const catalog = await loadAnalysisCatalog(tempRoot, 'acme')
    assert.ok(catalog.themes.some(theme => theme.id === 'theme.test-coverage'))
    const blocked = await handleConsoleApi({
      tenantRoot: tempRoot, method: 'POST',
      pathname: '/finance-agent/api/themes/drafts/draft-x/confirm',
      body: { tenant: 'acme', decision: 'confirm' }, now,
    })
    assert.equal(blocked.status, 409)
    assert.equal(blocked.body.reason, 'module-disabled')
    const view = await handleConsoleApi({ tenantRoot: tempRoot, method: 'GET', pathname: '/finance-agent/api/themes?tenant=acme', now })
    assert.equal(view.status, 200)
    assert.equal(view.body.module_enabled, false)
    assert.ok(view.body.methods.length >= 1)
    await updateModule(tempRoot, 'themes', { enabled: true })
  })

  await test('entity and entity-relationship drafts build the business graph', async () => {
    const entityBase = { tenantRoot: tempRoot, tenantId: 'acme', source: { kind: 'knowledge-agent', ref: 'test' } }
    const customer = await createDraft({ ...entityBase, kind: 'entity', key: 'customer.acme-test', content: { id: 'customer.acme-test', type: '客户', canonical: 'Acme Test' } })
    const customerRes = await handleConsoleApi({
      tenantRoot: tempRoot, method: 'POST',
      pathname: `/finance-agent/api/knowledge/drafts/${encodeURIComponent(customer.draft_id)}/confirm`,
      body: { tenant: 'acme', decision: 'confirm' }, now,
    })
    assert.equal(customerRes.body.ok, true)
    const site = await createDraft({ ...entityBase, kind: 'entity', key: 'site.acme-test', content: { id: 'site.acme-test', type: '网点', canonical: 'Acme Test Site' } })
    const siteRes = await handleConsoleApi({
      tenantRoot: tempRoot, method: 'POST',
      pathname: `/finance-agent/api/knowledge/drafts/${encodeURIComponent(site.draft_id)}/confirm`,
      body: { tenant: 'acme', decision: 'confirm' }, now,
    })
    assert.equal(siteRes.body.ok, true)

    const orphan = await createDraft({ ...entityBase, kind: 'entity-relationship', key: 'rel.acme-orphan', content: { id: 'rel.acme-orphan', source: 'customer.acme-test', type: '使用', target: 'site.missing' } })
    const orphanRes = await handleConsoleApi({
      tenantRoot: tempRoot, method: 'POST',
      pathname: `/finance-agent/api/knowledge/drafts/${encodeURIComponent(orphan.draft_id)}/confirm`,
      body: { tenant: 'acme', decision: 'confirm' }, now,
    })
    assert.equal(orphanRes.body.ok, false)
    assert.equal(orphanRes.body.reason, 'conflict')

    const relation = await createDraft({ ...entityBase, kind: 'entity-relationship', key: 'rel.acme-test', content: { id: 'rel.acme-test', source: 'customer.acme-test', type: '使用', target: 'site.acme-test', attrs: { since: '2026-01' } } })
    const relationRes = await handleConsoleApi({
      tenantRoot: tempRoot, method: 'POST',
      pathname: `/finance-agent/api/knowledge/drafts/${encodeURIComponent(relation.draft_id)}/confirm`,
      body: { tenant: 'acme', decision: 'confirm' }, now,
    })
    assert.equal(relationRes.body.ok, true)

    const view = await handleConsoleApi({ tenantRoot: tempRoot, method: 'GET', pathname: '/finance-agent/api/knowledge?tenant=acme', now })
    assert.ok(view.body.entities.some(entity => entity.id === 'customer.acme-test'))
    assert.ok(view.body.relationships.some(item => item.id === 'rel.acme-test' && item.source === 'customer.acme-test' && item.target === 'site.acme-test'))
    assert.deepEqual(view.body.unresolved_refs, [])
    assert.ok(view.body.drafts.some(draft => draft.draft_id === orphan.draft_id))

    const graphRun = await runModuleNow({ tenantRoot: tempRoot, moduleId: 'knowledge', tenant: 'acme', now: new Date(now.getTime() + 15000), actor: 'test' })
    assert.equal(graphRun.ok, true, JSON.stringify(graphRun.error))
    const logContent = await readFile(path.join(reportsDir(tempRoot, 'knowledge'), `acme-${new Date(now.getTime() + 15000).toISOString().slice(0, 10)}.md`), 'utf8')
    assert.ok(logContent.includes('customer.acme-test'))
    assert.ok(logContent.includes('rel.acme-test'))
  })

  await test('RSI captures user requirements, sessions, skills/tools and proposes self-reinforcement', async () => {
    const capture = createRsiCapture({ tenantRoot: tempRoot, logger: { warn() {} } })
    const realNow = new Date()
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(realNow)
    const day = realNow
    const session = {
      id: 'sess-rsi-1',
      header: { agentPreset: 'finance-analyst', createdAt: day.getTime(), origin: null, delegationDepth: 0 },
    }
    await capture.sessionCreated(session)
    await capture.sessionEvent(session, { type: 'turn/start', data: { turn: 1 } })
    await capture.sessionEvent(session, {
      type: 'user/message',
      data: { role: 'user', content: [{ type: 'text', text: '帮我看看测试主题的分析口径' }], source: { kind: 'user' } },
    })
    await capture.sessionEvent(session, {
      type: 'user/message',
      data: { role: 'user', content: [{ type: 'text', text: 'system injected' }], source: { kind: 'system' } },
    })
    await capture.sessionEvent(session, {
      type: 'tool/call',
      data: { turn: 1, step: 1, callId: 'call-1', name: 'skill', arguments: JSON.stringify({ name: 'finance-knowledge' }) },
    })
    await capture.sessionEvent(session, {
      type: 'tool/result',
      data: { turn: 1, step: 1, message: { toolCallId: 'call-1', isError: false } },
    })
    await capture.sessionEvent(session, {
      type: 'tool/call',
      data: { turn: 1, step: 2, callId: 'call-2', name: 'finance_dispatch', arguments: JSON.stringify({ module: 'knowledge', prompt: '整理草稿', description: '整理草稿' }) },
    })
    await capture.sessionEvent(session, { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } })
    await capture.sessionDisposed(session)
    await capture.flush()

    const requirements = await listRsiRequirements(tempRoot, { date: today })
    assert.equal(requirements.requirements.length, 1)
    assert.ok(requirements.requirements[0].text.includes('测试主题'))

    const summary = await buildRsiSummary({ tenantRoot: tempRoot, date: today, now: day })
    assert.equal(summary.totals.requirements, 1)
    assert.equal(summary.totals.sessions, 1)
    const analyst = summary.agents.find(agent => agent.module === 'analyst')
    assert.equal(analyst.sessions, 1)
    assert.equal(analyst.skills['finance-knowledge'], 1)
    assert.equal(analyst.dispatches.knowledge, 1)
    assert.ok(summary.theme_hits.some(hit => hit.theme_id === 'theme.test-coverage' && hit.status === 'planned'))
    assert.ok(summary.proposals.some(proposal => proposal.kind === 'theme-gap'))

    const outcome = await runModuleNow({ tenantRoot: tempRoot, moduleId: 'rsi', now: realNow })
    assert.equal(outcome.ok, true, JSON.stringify(outcome.error))
    assert.ok(outcome.summary.summary_file.includes('instance/rsi/summary/'))
    assert.ok(outcome.outputs.some(file => file.includes('instance/reports/rsi/')))
    const view = await handleConsoleApi({ tenantRoot: tempRoot, method: 'GET', pathname: '/finance-agent/api/rsi?tenant=acme', now: realNow })
    assert.equal(view.status, 200)
    assert.equal(view.body.module_enabled, true)
    assert.equal(view.body.requirements.length, 1)
    assert.ok(view.body.proposals.length >= 1)
    assert.ok(view.body.summary.totals.sessions >= 1)
    const reports = await listRsiReports(tempRoot, 3)
    assert.ok(reports.length >= 1)
  })

  if (!process.exitCode) console.log(`OK: instance tests passed (${passed} tests)`)
} finally {
  await rm(tempRoot, { recursive: true, force: true })
}
