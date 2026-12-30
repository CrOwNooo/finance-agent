/**
 * Console HTTP API behind the sidebar panel (`/finance-agent/api/...`).
 * All handlers are pure-ish functions over the tenant root so they can be
 * tested without a running DSH webserver.
 */
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { openStore } from './store.js'
import { listDrafts, confirmDraft } from './knowledge-write.js'
import { loadEntities, loadRelationships, findUnresolvedRelationships } from './entities.js'
import {
  ensureInstance, loadInstance, listTenantIds, updateModule, resolveDefaultTenant, reportsDir,
} from './instance.js'
import { listAgentRuns } from './agent-runs.js'
import { runModuleNow, isModuleRunning } from './modules.js'
import { refreshGovernance, loadGovernanceSnapshot, loadLatestReview, listReviews } from './governance.js'
import { assertTenantId } from './paths.js'
import { loadAnalysisCatalog, getThemeSnapshot, listThemeReports } from './analysis-themes.js'
import { getRsiSummary, listRsiProposals, listRsiRequirements, listRsiReports } from './rsi.js'

function json(status, body) {
  return { status, body }
}

async function resolveTenant(tenantRoot, requested) {
  if (requested) return assertTenantId(requested)
  const config = await ensureInstance(tenantRoot)
  const fallback = await resolveDefaultTenant(tenantRoot, config)
  if (!fallback) throw Object.assign(new Error('no tenant initialized in this instance'), { code: 'no-tenant' })
  return fallback
}

async function overview({ tenantRoot, requestedTenant }) {
  const config = await ensureInstance(tenantRoot)
  const tenants = await listTenantIds(tenantRoot)
  const selected = requestedTenant && tenants.includes(requestedTenant)
    ? requestedTenant
    : (config.default_tenant && tenants.includes(config.default_tenant) ? config.default_tenant : tenants[0] ?? null)
  const modules = []
  for (const module of config.agents) {
    const lastRun = (await listAgentRuns(tenantRoot, { module: module.id, limit: 1 }))[0] ?? null
    modules.push({
      ...module,
      last_run: lastRun,
      running: isModuleRunning(tenantRoot, module.id),
    })
  }
  return {
    ok: true,
    tenant_root: tenantRoot,
    timezone: config.timezone,
    default_tenant: selected,
    tenants,
    modules,
  }
}

async function knowledgeGraphLogs(tenantRoot, tenantId) {
  const dir = reportsDir(tenantRoot, 'knowledge')
  let names = []
  try {
    names = (await readdir(dir)).filter(name => name.startsWith(`${tenantId}-`) && name.endsWith('.md')).sort().reverse()
  } catch {
    return []
  }
  const out = []
  for (const name of names.slice(0, 14)) {
    try {
      const content = await readFile(path.join(dir, name), 'utf8')
      out.push({ name, date: name.slice(tenantId.length + 1, -3), content })
    } catch {
      // Skip unreadable graph log.
    }
  }
  return out
}

async function knowledgeView({ tenantRoot, tenantId }) {
  const config = await ensureInstance(tenantRoot)
  const knowledgeModule = config.agents.find(module => module.id === 'knowledge')
  const entities = await loadEntities(tenantRoot, tenantId)
  const relationships = await loadRelationships(tenantRoot, tenantId)
  const drafts = (await listDrafts(tenantRoot, tenantId))
    .filter(draft => draft.kind === 'entity' || draft.kind === 'entity-relationship')
  return {
    ok: true,
    tenant: tenantId,
    module_enabled: Boolean(knowledgeModule?.enabled),
    entities,
    relationships,
    unresolved_refs: findUnresolvedRelationships(relationships, entities),
    drafts,
    graph_logs: await knowledgeGraphLogs(tenantRoot, tenantId),
  }
}

async function themesView({ tenantRoot, tenantId }) {
  const config = await ensureInstance(tenantRoot)
  const themesModule = config.agents.find(module => module.id === 'themes')
  let catalog = null
  try {
    catalog = await loadAnalysisCatalog(tenantRoot, tenantId)
  } catch {
    catalog = null
  }
  const drafts = (await listDrafts(tenantRoot, tenantId))
    .filter(draft => draft.kind === 'analysis-theme' || draft.kind === 'analysis-method')
  return {
    ok: true,
    tenant: tenantId,
    module_enabled: Boolean(themesModule?.enabled),
    themes: catalog?.themes ?? [],
    methods: catalog?.methods ?? [],
    strength_labels: catalog?.strength_labels ?? [],
    coverage: catalog?.coverage ?? null,
    sources: catalog?.sources ?? null,
    drafts,
    summary: await getThemeSnapshot(tenantRoot, tenantId),
    reports: await listThemeReports(tenantRoot, { tenantId, limit: 7 }),
  }
}

async function rsiView({ tenantRoot, tenantId, now, limit = 50 }) {
  const config = await ensureInstance(tenantRoot)
  const rsiModule = config.agents.find(module => module.id === 'rsi')
  const summary = await getRsiSummary(tenantRoot, { now })
  const requirements = await listRsiRequirements(tenantRoot, { limit })
  const proposals = await listRsiProposals(tenantRoot, { limit: 50 })
  return {
    ok: true,
    tenant: tenantId,
    module_enabled: Boolean(rsiModule?.enabled),
    date: summary.date,
    summary,
    requirements: requirements.requirements,
    requirements_date: requirements.date,
    proposals: proposals.proposals,
    proposals_date: proposals.date,
    reports: await listRsiReports(tenantRoot, 7),
  }
}

async function governanceView({ tenantRoot, tenantId, now }) {
  const config = await ensureInstance(tenantRoot)
  const governanceModule = config.agents.find(module => module.id === 'governance')
  const enabled = Boolean(governanceModule?.enabled)
  let snapshot = await loadGovernanceSnapshot(tenantRoot, tenantId)
  if (!snapshot && enabled) {
    const refreshed = await refreshGovernance({ tenantRoot, tenantId, now })
    snapshot = refreshed.snapshot
  }
  const review = await loadLatestReview(tenantRoot)
  return {
    ok: true,
    tenant: tenantId,
    module_enabled: enabled,
    snapshot,
    review,
  }
}

/**
 * Handle one console API request.
 * @returns {Promise<{status:number, body:object}>}
 */
export async function handleConsoleApi({ tenantRoot, method = 'GET', pathname, body = {}, now = new Date() }) {
  try {
    const url = new URL(`http://localhost${pathname}`)
    const path = url.pathname.replace(/\/+$/u, '')
    const query = url.searchParams
    const verb = String(method).toUpperCase()

    if (verb === 'GET' && (path === '/finance-agent/api/overview' || path === '/finance-agent/api/modules')) {
      return json(200, await overview({ tenantRoot, requestedTenant: query.get('tenant') }))
    }

    const toggle = /^\/finance-agent\/api\/modules\/([a-z0-9-]+)\/toggle$/u.exec(path)
    if (verb === 'POST' && toggle) {
      if (typeof body?.enabled !== 'boolean') return json(400, { ok: false, error: { code: 'invalid-body', message: 'enabled boolean is required' } })
      const module = await updateModule(tenantRoot, toggle[1], { enabled: body.enabled })
      return json(200, { ok: true, module })
    }

    const run = /^\/finance-agent\/api\/modules\/([a-z0-9-]+)\/run$/u.exec(path)
    if (verb === 'POST' && run) {
      const outcome = await runModuleNow({
        tenantRoot,
        moduleId: run[1],
        trigger: 'manual',
        tenant: typeof body?.tenant === 'string' && body.tenant !== '' ? body.tenant : undefined,
        actor: 'console',
        now,
        force: body?.force === true,
      })
      return json(200, outcome)
    }

    if (verb === 'GET' && path === '/finance-agent/api/runs') {
      const module = query.get('module') || undefined
      const rawLimit = Number(query.get('limit') ?? 50)
      const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(Math.trunc(rawLimit), 500) : 50
      return json(200, { ok: true, runs: await listAgentRuns(tenantRoot, { module, limit }) })
    }

    if (verb === 'GET' && path === '/finance-agent/api/knowledge') {
      const tenant = await resolveTenant(tenantRoot, query.get('tenant'))
      return json(200, await knowledgeView({ tenantRoot, tenantId: tenant }))
    }

    const confirm = /^\/finance-agent\/api\/knowledge\/drafts\/([^/]+)\/confirm$/u.exec(path)
    if (verb === 'POST' && confirm) {
      const tenant = await resolveTenant(tenantRoot, body?.tenant)
      const config = await ensureInstance(tenantRoot)
      const knowledgeModule = config.agents.find(module => module.id === 'knowledge')
      if (!knowledgeModule?.enabled) {
        return json(409, { ok: false, reason: 'module-disabled', error: { code: 'module-disabled', message: 'knowledge module is disabled in this instance' } })
      }
      const draftId = decodeURIComponent(confirm[1])
      const draft = (await listDrafts(tenantRoot, tenant)).find(item => item.draft_id === draftId)
      if (!draft) {
        return json(404, { ok: false, reason: 'draft-not-found', error: { code: 'draft-not-found', message: `draft ${draftId} not found` } })
      }
      if (draft.kind === 'analysis-theme' || draft.kind === 'analysis-method') {
        return json(400, { ok: false, reason: 'wrong-draft-kind', error: { code: 'wrong-draft-kind', message: 'analysis theme/method drafts are confirmed via /finance-agent/api/themes/drafts/<id>/confirm' } })
      }
      const store = await openStore(tenantRoot, tenant)
      try {
        const result = await confirmDraft({
          tenantRoot,
          tenantId: tenant,
          draftId,
          decision: body?.decision === 'reject' ? 'reject' : 'confirm',
          actor: 'console',
          reason: body?.reason,
          store,
        })
        return json(200, result)
      } finally {
        store.close()
      }
    }

    if (verb === 'GET' && path === '/finance-agent/api/themes') {
      const tenant = await resolveTenant(tenantRoot, query.get('tenant'))
      return json(200, await themesView({ tenantRoot, tenantId: tenant }))
    }

    const confirmTheme = /^\/finance-agent\/api\/themes\/drafts\/([^/]+)\/confirm$/u.exec(path)
    if (verb === 'POST' && confirmTheme) {
      const tenant = await resolveTenant(tenantRoot, body?.tenant)
      const config = await ensureInstance(tenantRoot)
      const themesModule = config.agents.find(module => module.id === 'themes')
      if (!themesModule?.enabled) {
        return json(409, { ok: false, reason: 'module-disabled', error: { code: 'module-disabled', message: 'themes module is disabled in this instance' } })
      }
      const draftId = decodeURIComponent(confirmTheme[1])
      const draft = (await listDrafts(tenantRoot, tenant)).find(item => item.draft_id === draftId)
      if (!draft) {
        return json(404, { ok: false, reason: 'draft-not-found', error: { code: 'draft-not-found', message: `draft ${draftId} not found` } })
      }
      if (draft.kind !== 'analysis-theme' && draft.kind !== 'analysis-method') {
        return json(400, { ok: false, reason: 'wrong-draft-kind', error: { code: 'wrong-draft-kind', message: 'only analysis-theme / analysis-method drafts belong to the themes module' } })
      }
      const store = await openStore(tenantRoot, tenant)
      try {
        const result = await confirmDraft({
          tenantRoot,
          tenantId: tenant,
          draftId,
          decision: body?.decision === 'reject' ? 'reject' : 'confirm',
          actor: 'console',
          reason: body?.reason,
          store,
        })
        return json(200, result)
      } finally {
        store.close()
      }
    }

    if (verb === 'GET' && path === '/finance-agent/api/rsi') {
      const tenant = await resolveTenant(tenantRoot, query.get('tenant'))
      const rawLimit = Number(query.get('limit') ?? 50)
      const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(Math.trunc(rawLimit), 500) : 50
      return json(200, await rsiView({ tenantRoot, tenantId: tenant, now, limit }))
    }

    if (verb === 'GET' && path === '/finance-agent/api/governance') {
      const tenant = await resolveTenant(tenantRoot, query.get('tenant'))
      return json(200, await governanceView({ tenantRoot, tenantId: tenant, now }))
    }

    if (verb === 'GET' && path === '/finance-agent/api/reviews') {
      const rawLimit = Number(query.get('limit') ?? 20)
      const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(Math.trunc(rawLimit), 100) : 20
      return json(200, { ok: true, reviews: await listReviews(tenantRoot, limit) })
    }

    return json(404, { ok: false, error: { code: 'not-found', message: `unknown console API path ${path}` } })
  } catch (error) {
    const code = error?.code ?? 'console-api-error'
    const status = code === 'module-not-found' || code === 'draft-not-found' ? 404 : code === 'module-disabled' ? 409 : code === 'wrong-draft-kind' || code === 'invalid-tenants' || String(code).startsWith('invalid') ? 400 : 500
    return json(status, { ok: false, error: { code, message: String(error?.message ?? error) } })
  }
}

export { loadInstance }
