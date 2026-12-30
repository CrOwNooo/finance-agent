/**
 * @finance-agent/core — L1 host plugin for Finance Agent.
 *
 * Provides the `financeAgent` service (tenant paths, knowledge read/write,
 * credential references, read-only gate, managed write-back, pipeline and
 * movement execution, module runtime, governance, feedback and cost helpers),
 * registers the bundled knowledge skills, host-level entry tools usable from
 * the standard preset, the read-only movement page and the console API, and
 * starts the daily scheduler for enabled agent modules.
 */
import { access, readFile, readdir } from 'node:fs/promises'
import { join, sep } from 'node:path'
import { resourcePath, resolveTenantRoot, tenantPath, tenantLayout, assertTenantId } from './paths.js'
import { initTenant } from './tenant.js'
import { resolveCredential, redact } from './credentials.js'
import { assertReadOnlySql, assertReadOnlyOperation, managedWriteBack, ReadOnlyViolation } from './readonly.js'
import { listKnowledge, readKnowledge } from './knowledge.js'
import { openStore } from './store.js'
import { runPipeline } from './pipeline.js'
import { runMovementForTenant } from './movement-run.js'
import { createDraft, listDrafts, confirmDraft } from './knowledge-write.js'
import { recordFeedback, listFeedback, triageFeedback, createTicket, updateTicketState, classifyFeedback } from './feedback.js'
import { loadEntities, loadRelationships, matchEntity } from './entities.js'
import { recordCostEvent, costSummary, createLogger } from './observability.js'
import {
  ensureInstance, loadInstance, listTenantIds, updateModule, getModule,
} from './instance.js'
import { listAgentRuns, getAgentRun } from './agent-runs.js'
import { runModuleNow, startScheduler, isModuleRunning } from './modules.js'
import { refreshGovernance, loadGovernanceSnapshot, loadLatestReview, listReviews } from './governance.js'
import { handleConsoleApi } from './console-api.js'
import { loadAnalysisCatalog, listAnalysisThemes, listAnalysisMethods, runThemesAudit, listThemeReports, getThemeSnapshot } from './analysis-themes.js'
import { createRsiCapture, summarizeRsiDay, getRsiSummary, listRsiRequirements, listRsiProposals, listRsiReports } from './rsi.js'

export const name = 'finance-agent-core'
export const inject = ['skills']

const SKILL_NAMES = ['finance-knowledge']
/** Same rank as other packaged skill providers (DSH bundled rank). */
const SKILL_RANK = 600

function parseSkill(raw, file) {
  const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u.exec(raw)
  if (!frontmatter) throw new Error(`finance-agent-core: ${file} has no YAML frontmatter`)
  const description = /^description:\s*(.+)$/mu.exec(frontmatter[1])?.[1]?.trim()
  if (!description) throw new Error(`finance-agent-core: ${file} has no description`)
  return { description, content: raw.slice(frontmatter[0].length).trim() }
}

function createService(tenantRoot, logger, ctx) {
  const withStore = async (tenantId, fn) => {
    assertTenantId(tenantId)
    const store = await openStore(tenantRoot, tenantId)
    try {
      return await fn(store, store.db)
    } finally {
      store.close()
    }
  }
  return {
    tenantRoot,
    logger,
    tenantPath: (tenantId, ...segments) => tenantPath(tenantRoot, tenantId, ...segments),
    tenantLayout: (tenantId) => tenantLayout(tenantRoot, tenantId),
    initTenant: (tenantId) => initTenant(tenantRoot, tenantId),
    listKnowledge: (tenantId, options) => listKnowledge(tenantRoot, tenantId, options),
    readKnowledge: (tenantId, relPath, options) => readKnowledge(tenantRoot, tenantId, relPath, options),
    resolveCredential,
    redact,
    assertReadOnlySql,
    assertReadOnlyOperation,
    managedWriteBack,
    ReadOnlyViolation,

    // ── instance & agent modules ────────────────────────────────────────────
    listTenants: () => listTenantIds(tenantRoot),
    getInstance: () => loadInstance(tenantRoot),
    ensureInstance: () => ensureInstance(tenantRoot),
    async listModules() {
      const config = await ensureInstance(tenantRoot)
      const modules = []
      for (const module of config.agents) {
        const lastRun = (await listAgentRuns(tenantRoot, { module: module.id, limit: 1 }))[0] ?? null
        modules.push({ ...module, last_run: lastRun, running: isModuleRunning(tenantRoot, module.id) })
      }
      return { timezone: config.timezone, default_tenant: config.default_tenant, tenants: await listTenantIds(tenantRoot), modules }
    },
    async toggleModule(moduleId, enabled) {
      return updateModule(tenantRoot, moduleId, { enabled: Boolean(enabled) })
    },
    async updateModule(moduleId, patch) {
      return updateModule(tenantRoot, moduleId, patch)
    },
    async getModule(moduleId) {
      return getModule(tenantRoot, moduleId)
    },
    async runModule({ moduleId, tenant, trigger = 'manual', force = false, actor = 'agent', now = new Date() }) {
      return runModuleNow({ tenantRoot, moduleId, tenant, trigger, force, actor, now })
    },
    listAgentRuns: (options) => listAgentRuns(tenantRoot, options),
    getAgentRun: (runId) => getAgentRun(tenantRoot, runId),
    async refreshGovernance(tenantId, now = new Date()) {
      return refreshGovernance({ tenantRoot, tenantId, now })
    },
    async getGovernanceBoard({ tenantId, now = new Date() }) {
      const snapshot = await loadGovernanceSnapshot(tenantRoot, tenantId)
        ?? (await refreshGovernance({ tenantRoot, tenantId, now })).snapshot
      const review = await loadLatestReview(tenantRoot)
      return { tenant: tenantId, snapshot, review }
    },
    listReviews: (limit) => listReviews(tenantRoot, limit),
    listAnalysisThemes: (tenantId, options) => listAnalysisThemes(tenantRoot, tenantId, options),
    listAnalysisMethods: (tenantId, options) => listAnalysisMethods(tenantRoot, tenantId, options),
    loadAnalysisCatalog: (tenantId) => loadAnalysisCatalog(tenantRoot, tenantId),
    async runThemesAudit({ tenant, now = new Date() } = {}) {
      return runThemesAudit({ tenantRoot, tenant, now })
    },
    listThemeReports: (tenantId, limit = 14) => listThemeReports(tenantRoot, { tenantId, limit }),
    getThemeSnapshot: (tenantId) => getThemeSnapshot(tenantRoot, tenantId),
    listRsiRequirements: (options) => listRsiRequirements(tenantRoot, options),
    listRsiProposals: (options) => listRsiProposals(tenantRoot, options),
    listRsiReports: (limit) => listRsiReports(tenantRoot, limit),
    getRsiSummary: (options) => getRsiSummary(tenantRoot, options),
    async summarizeRsi(options = {}) {
      return summarizeRsiDay({ tenantRoot, now: options.now ?? new Date(), date: options.date })
    },

    // ── data / analysis execution ───────────────────────────────────────────
    async runPipeline({ tenantId, pipeline, force = false, actor = 'agent' }) {
      return runPipeline({ tenantRoot, tenantId, pipelineId: pipeline, force, actor })
    },
    async runMovement({ tenantId, anchor, base, scope, windows, actor = 'agent' }) {
      return runMovementForTenant({ tenantRoot, tenantId, anchor, base, scope, windows, actor })
    },
    async getRunStatus(tenantId) {
      return withStore(tenantId, async (_store, db) => {
        const runs = db.prepare('SELECT run_id, pipeline, status, started_at, finished_at, error FROM runs ORDER BY started_at DESC LIMIT 50').all()
        const latestSucceeded = new Map()
        for (const run of runs) {
          if (run.status === 'succeeded' && !latestSucceeded.has(run.pipeline)) latestSucceeded.set(run.pipeline, run)
        }
        return { runs, latest_succeeded: Object.fromEntries(latestSucceeded) }
      })
    },
    async listGoldenTruth(tenantId) {
      return readKnowledge(tenantRoot, tenantId, 'knowledge/golden-truth.yml')
    },
    async getRunRecord(tenantId, runId) {
      const text = await readFile(tenantPath(tenantRoot, tenantId, 'runs', `${runId}.json`), 'utf8')
      return JSON.parse(text)
    },
    async getLatestRun(tenantId, pipeline) {
      const status = await this.getRunStatus(tenantId)
      const latest = status.runs.find(run => run.pipeline === pipeline && run.status === 'succeeded')
      if (!latest) return null
      return this.getRunRecord(tenantId, latest.run_id)
    },

    // ── knowledge writes / drafts ───────────────────────────────────────────
    async assertKnowledgeWritable() {
      const module = await getModule(tenantRoot, 'knowledge')
      if (!module || !module.enabled) {
        throw Object.assign(new Error('knowledge module is disabled in this instance'), { code: 'module-disabled', module: 'knowledge' })
      }
    },
    async assertThemesWritable() {
      const module = await getModule(tenantRoot, 'themes')
      if (!module || !module.enabled) {
        throw Object.assign(new Error('themes module is disabled in this instance'), { code: 'module-disabled', module: 'themes' })
      }
    },
    async createKnowledgeDraft({ tenantId, kind, key, content, source = { kind: 'tool', ref: 'finance-agent' }, actor = 'agent' }) {
      await this.assertKnowledgeWritable()
      if (kind === 'analysis-theme' || kind === 'analysis-method') {
        throw Object.assign(new Error(`draft kind ${kind} belongs to the themes module`), { code: 'wrong-draft-kind', kind })
      }
      return withStore(tenantId, (store) => createDraft({ tenantRoot, tenantId, kind, key, content, source, store }))
    },
    async createThemeDraft({ tenantId, kind, key, content, source = { kind: 'tool', ref: 'themes-agent' }, actor = 'finance-themes' }) {
      await this.assertThemesWritable()
      if (kind !== 'analysis-theme' && kind !== 'analysis-method') {
        throw Object.assign(new Error(`draft kind ${kind} does not belong to the themes module`), { code: 'wrong-draft-kind', kind })
      }
      return withStore(tenantId, (store) => createDraft({ tenantRoot, tenantId, kind, key, content, source, store }))
    },
    async listThemeDrafts(tenantId) {
      const drafts = await listDrafts(tenantRoot, tenantId)
      return drafts.filter(draft => draft.kind === 'analysis-theme' || draft.kind === 'analysis-method')
    },
    async confirmThemeDraft({ tenantId, draftId, decision = 'confirm', actor = 'human', reason, force = false }) {
      await this.assertThemesWritable()
      const drafts = await listDrafts(tenantRoot, tenantId)
      const draft = drafts.find(item => item.draft_id === draftId)
      if (!draft) throw Object.assign(new Error(`draft ${draftId} not found`), { code: 'draft-not-found' })
      if (draft.kind !== 'analysis-theme' && draft.kind !== 'analysis-method') {
        throw Object.assign(new Error(`draft kind ${draft.kind} does not belong to the themes module`), { code: 'wrong-draft-kind', kind: draft.kind })
      }
      return withStore(tenantId, store => confirmDraft({ tenantRoot, tenantId, draftId, decision, actor, reason, force, store }))
    },
    async registerContractDraft({ tenantId, key, content, source = { kind: 'tool', ref: 'register_contract' }, actor = 'agent' }) {
      await this.assertKnowledgeWritable()
      return withStore(tenantId, (store) => createDraft({ tenantRoot, tenantId, kind: 'metric-contract', key, content, source, store }))
    },
    async listDrafts(tenantId) {
      return listDrafts(tenantRoot, tenantId)
    },
    async confirmDraft({ tenantId, draftId, decision = 'confirm', actor = 'human', reason, force = false }) {
      await this.assertKnowledgeWritable()
      const drafts = await listDrafts(tenantRoot, tenantId)
      const draft = drafts.find(item => item.draft_id === draftId)
      if (draft && (draft.kind === 'analysis-theme' || draft.kind === 'analysis-method')) {
        throw Object.assign(new Error(`draft kind ${draft.kind} belongs to the themes module`), { code: 'wrong-draft-kind', kind: draft.kind })
      }
      return withStore(tenantId, store => confirmDraft({ tenantRoot, tenantId, draftId, decision, actor, reason, force, store }))
    },

    // ── feedback / governance state ─────────────────────────────────────────
    async recordFeedback({ tenantId, item, actor = 'agent' }) {
      return withStore(tenantId, (store, db) => recordFeedback({ tenantRoot, tenantId, item, db }).then((feedback) => {
        store.audit({ actor, action: 'feedback-record', target: `feedback:${feedback.id}` })
        return feedback
      }))
    },
    async listFeedback(tenantId) {
      return withStore(tenantId, (_store, db) => listFeedback(db))
    },
    async triageFeedback({ tenantId, id, category, actor = 'system' }) {
      return withStore(tenantId, (store, db) => {
        const result = triageFeedback(db, id, { category, actor })
        store.audit({ actor, action: 'feedback-triage', target: `feedback:${id}`, detail: { category: result.category } })
        return result
      })
    },
    classifyFeedback,
    async createTicket({ tenantId, feedbackId, kind, title, body, actor = 'human' }) {
      return withStore(tenantId, (store, db) => {
        const ticket = createTicket(db, feedbackId, { kind, title, body, actor })
        store.audit({ actor, action: 'ticket-create', target: `ticket:${ticket.id}`, detail: { feedback: feedbackId } })
        return ticket
      })
    },
    async updateTicketState({ tenantId, ticketId, state, actor = 'human', resolution }) {
      return withStore(tenantId, (store, db) => {
        const result = updateTicketState(db, ticketId, state, { actor, resolution })
        store.audit({ actor, action: 'ticket-state', target: `ticket:${ticketId}`, detail: { state } })
        return result
      })
    },
    async loadEntities(tenantId) {
      return loadEntities(tenantRoot, tenantId)
    },
    async loadRelationships(tenantId) {
      return loadRelationships(tenantRoot, tenantId)
    },
    async matchEntity(tenantId, name) {
      return matchEntity(name, await loadEntities(tenantRoot, tenantId))
    },
    async recordCostEvent({ tenantId, event }) {
      return withStore(tenantId, (_store, db) => recordCostEvent(db, event))
    },
    async getCostSummary(tenantId) {
      return withStore(tenantId, (_store, db) => costSummary(db))
    },
    async health() {
      const rootOk = await access(tenantRoot).then(() => true).catch(() => false)
      const skillsOk = await access(resourcePath('skills')).then(() => true).catch(() => false)
      return {
        ok: rootOk && skillsOk,
        tenantRoot,
        store: { ok: rootOk, schema_version: 1 },
        knowledge: { ok: rootOk && skillsOk },
        modules: { ok: true, scheduler: true },
        optional: {
          automations: Boolean(ctx?.get?.('automations')),
          schedule: Boolean(ctx?.get?.('schedule')),
          im: Boolean(ctx?.get?.('im')),
          webServer: Boolean(ctx?.get?.('webServer')),
        },
      }
    },
  }
}

function sendJson(res, status, body) {
  const payload = JSON.stringify(body)
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(payload)
}

function sendText(res, status, text, contentType = 'text/plain; charset=utf-8') {
  res.writeHead(status, { 'content-type': contentType, 'cache-control': 'no-store' })
  res.end(text)
}

async function readBody(req, limit = 1024 * 1024) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > limit) throw Object.assign(new Error('request body too large'), { code: 'body-too-large' })
    chunks.push(chunk)
  }
  if (size === 0) return {}
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

function registerReadOnlyRoute(ctx, tenantRoot, logger) {
  if (typeof ctx.inject !== 'function') return
  try {
    ctx.inject(['webServer'], (webCtx) => {
      const webserver = webCtx.webServer ?? webCtx.get?.('webServer')
      if (!webserver || typeof webserver.register !== 'function') return
      const dispose = webserver.register({
        kind: 'prefix',
        path: '/finance-agent',
        handler: async (req, res) => {
          try {
            const url = new URL(req.url ?? '/', 'http://x')
            if (url.pathname === '/finance-agent/api' || url.pathname.startsWith('/finance-agent/api/')) {
              let body = {}
              if (req.method !== 'GET' && req.method !== 'HEAD') {
                try {
                  body = await readBody(req)
                } catch (error) {
                  if (error?.code === 'body-too-large') {
                    sendJson(res, 413, { ok: false, error: { code: 'body-too-large', message: 'request body too large' } })
                    return
                  }
                  body = {}
                }
              }
              const result = await handleConsoleApi({
                tenantRoot,
                method: req.method ?? 'GET',
                pathname: url.pathname + url.search,
                body,
              })
              sendJson(res, result.status, result.body)
              return
            }
            if (req.method !== 'GET' && req.method !== 'HEAD') {
              sendText(res, 405, 'method not allowed')
              return
            }
            const rest = url.pathname.replace(/^\/finance-agent\/?/u, '')
            const [tenant, theme = 'movement'] = rest.split('/').filter(Boolean)
            if (!tenant || !/^[a-z0-9][a-z0-9-]{0,62}$/u.test(tenant) || !/^[a-z0-9-]+$/u.test(theme)) {
              sendText(res, 404, 'not found')
              return
            }
            const base = tenantPath(tenantRoot, tenant, 'artifacts', 'movement', tenant)
            const anchors = (await readdir(base, { withFileTypes: true })).filter(entry => entry.isDirectory()).map(entry => entry.name).sort().reverse()
            if (anchors.length === 0) {
              sendText(res, 404, 'no report yet')
              return
            }
            const html = await readFile(join(base, anchors[0], 'index.html'), 'utf8')
            if (req.method === 'HEAD') {
              res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
              res.end()
              return
            }
            sendText(res, 200, html, 'text/html; charset=utf-8')
          } catch (error) {
            logger?.warn?.('readonly-page', String(error?.message ?? error))
            sendText(res, 404, 'not found')
          }
        },
      })
      if (typeof webCtx.effect === 'function') webCtx.effect(() => dispose)
    })
  } catch (error) {
    logger.warn('readonly-route', `read-only route registration skipped: ${String(error?.message ?? error)}`)
  }
}

function registerEntryTools(toolCtx, rootCtx, tenantRoot, service, logger) {
  const tools = toolCtx.tools ?? toolCtx.get?.('tools')
  if (!tools || typeof tools.register !== 'function') return
  const renderText = (_args, value) => [{ type: 'text', text: JSON.stringify(value) }]
  // Raw ToolDefinition schemas: host plugin stays dependency-free so standalone
  // tests can load core without the DSH tool-schema DSL package.
  const objectOutput = {
    schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean' } } },
    render: renderText,
  }
  const definitions = [
    {
      name: 'finance_modules',
      description: 'List the Finance Agent instance modules (data, analyst, review, knowledge, themes, governance, rsi): enabled state, daily schedule time, last run status and initialized tenants. Use this before dispatching a finance request to know which specialized agent modules are enabled.',
      parameters: { type: 'object', properties: {} },
      output: objectOutput,
      async execute() {
        const info = await service.listModules()
        return { ok: true, ...info }
      },
    },
    {
      name: 'finance_run_module',
      description: 'Run one Finance Agent module now (deterministic job): data = pipeline refresh, analyst = movement analysis reports, governance = governance board snapshot, knowledge = entity/relationship graph log, themes = analysis theme/method catalog audit, review = daily execution review with automatic rerun of failed runs, rsi = daily RSI summary of user requirements and agent skill/tool usage plus self-reinforcement proposals. Respects the module enabled switch.',
      parameters: {
        type: 'object',
        properties: {
          module: { type: 'string', description: 'Module id: data | analyst | review | knowledge | themes | governance | rsi (or its preset id).' },
          tenant: { type: 'string', description: 'Optional tenant id; omitted runs for all initialized tenants.' },
          force: { type: 'boolean', description: 'Force pipeline re-run even when the idempotent key matches.' },
        },
        required: ['module'],
      },
      output: objectOutput,
      async execute(args) {
        const outcome = await service.runModule({ moduleId: args.module, tenant: args.tenant, trigger: 'entry-tool', force: args.force === true, actor: 'standard-entry' })
        return {
          ok: Boolean(outcome.ok),
          module: outcome.module ?? args.module,
          status: outcome.status ?? null,
          reason: outcome.reason ?? null,
          run_id: outcome.run_id ?? null,
          summary: outcome.summary ?? null,
          outputs: outcome.outputs ?? [],
          error: outcome.error ?? null,
        }
      },
    },
    {
      name: 'finance_dispatch',
      description: 'Unified Finance Agent entry: dispatch a finance task to a specialized subagent module (analyst = financial analysis reports, data = pipelines / Golden Truth / quality gates / metric contracts, review = daily execution review and rerun, knowledge = business entity/relationship graph and drafts, themes = analysis themes and methods catalog audit and drafts, governance = governance board / feedback / governance audit, rsi = user requirement records and daily RSI usage summary / self-reinforcement proposals). Call this for any finance-related request instead of answering directly; the subagent works in its own context and returns its result as a completion notice. Read-only non-finance requests should be handled normally without this tool.',
      parameters: {
        type: 'object',
        properties: {
          module: {
            type: 'string',
            enum: ['analyst', 'data', 'review', 'knowledge', 'themes', 'governance', 'rsi'],
            description: 'Target finance module id.',
          },
          prompt: { type: 'string', description: 'Complete, self-contained task for the finance subagent, including tenant id when relevant (for example acme or retail).' },
          description: { type: 'string', description: 'Short 3-5 word task label shown in the UI.' },
          cwd: { type: 'string', description: 'Optional working directory for the subagent.' },
        },
        required: ['module', 'prompt'],
      },
      output: objectOutput,
      async execute(args, exec) {
        const config = await ensureInstance(tenantRoot)
        const module = config.agents.find(item => item.id === args.module || item.preset === args.module)
        if (!module) throw new Error(`unknown finance module: ${args.module}`)
        if (!module.enabled) throw new Error(`finance module ${module.id} is disabled in this instance`)
        const subagents = rootCtx.get?.('subagents')
        if (!subagents || typeof subagents.startActivation !== 'function') throw new Error('subagent service is unavailable')
        if (!exec?.agent) throw new Error('finance_dispatch requires a calling agent')
        const started = await subagents.startActivation({
          provider: 'spawn',
          label: args.description ?? `finance ${module.id}`,
          prompt: [{ type: 'text', text: args.prompt }],
          parent: exec.agent,
          agentPreset: module.preset,
          ...(args.cwd ? { cwd: args.cwd } : {}),
          signal: exec.signal,
          delivery: 'parent',
        })
        return {
          ok: true,
          module: module.id,
          preset: module.preset,
          subagent: started.name,
          note: 'Subagent started; its result will be delivered as a completion notice.',
        }
      },
    },
  ]
  for (const definition of definitions) {
    try {
      toolCtx.effect(() => tools.register(definition))
    } catch (error) {
      logger?.warn?.('entry-tools', `failed to register ${definition.name}: ${String(error?.message ?? error)}`)
    }
  }
}

export function apply(ctx, config = {}) {
  const tenantRoot = resolveTenantRoot(config.tenantRoot)
  const logger = createLogger({ level: config.logLevel ?? 'info' })
  const service = createService(tenantRoot, logger, ctx)
  ctx.provide('financeAgent', service)

  const skillsDir = resourcePath('skills')
  const readSkill = async (skillName, signal) => {
    const file = join(skillsDir, skillName, 'SKILL.md')
    const raw = await readFile(file, { encoding: 'utf8', signal })
    const parsed = parseSkill(raw, file)
    return { ...parsed, file }
  }

  ctx.effect(() => ctx.skills.registerProvider(control => ({
    name: 'finance-agent',
    async list(options) {
      const candidates = []
      let complete = true
      for (const skillName of SKILL_NAMES) {
        try {
          const skill = await readSkill(skillName, options.signal)
          const directory = join(skillsDir, skillName)
          candidates.push({
            name: skillName,
            description: skill.description,
            invocation: { modelInvocable: true, userInvocable: true },
            provider: 'finance-agent',
            source: 'bundled',
            rank: SKILL_RANK,
            resourceBase: { kind: 'directory', path: directory.split(sep).join('/') },
            locator: skill.file,
          })
        } catch (error) {
          complete = false
          ctx.logger?.warn?.(`finance-agent-core: skill "${skillName}" is unavailable: ${String(error)}`)
        }
      }
      return { candidates, complete }
    },
    async get(candidate, options) {
      const { rank: _rank, locator: _locator, ...summary } = candidate
      try {
        const skill = await readSkill(candidate.name, options.signal)
        return { ...summary, content: skill.content }
      } catch {
        control.invalidate()
        return undefined
      }
    },
  })))

  registerReadOnlyRoute(ctx, tenantRoot, logger)

  // RSI capture: record user requirements, sessions and tool usage (never blocks a session).
  if (typeof ctx.on === 'function') {
    try {
      const capture = createRsiCapture({ tenantRoot, logger })
      const disposers = [
        ctx.on('session/created', (session) => { void capture.sessionCreated(session) }, { global: true }),
        ctx.on('session/disposed', (session) => { void capture.sessionDisposed(session) }, { global: true }),
        ctx.on('session/event', (session, event) => { void capture.sessionEvent(session, event) }, { global: true }),
      ]
      if (typeof ctx.effect === 'function') {
        ctx.effect(() => () => {
          for (const dispose of disposers) {
            try { dispose?.() } catch { /* already disposed */ }
          }
        })
      }
    } catch (error) {
      logger.warn('rsi-capture', `session capture registration skipped: ${String(error?.message ?? error)}`)
    }
  }

  // Host-level entry tools (visible from the standard preset and every session).
  if (typeof ctx.inject === 'function') {
    try {
      ctx.inject(['tools'], (toolCtx) => {
        registerEntryTools(toolCtx, ctx, tenantRoot, service, logger)
      })
    } catch (error) {
      logger.warn('entry-tools', `entry tools registration skipped: ${String(error?.message ?? error)}`)
    }
  } else if (ctx.get?.('tools')) {
    registerEntryTools(ctx, ctx, tenantRoot, service, logger)
  }

  // Daily scheduler for enabled modules (reads config every tick; toggles apply immediately).
  if (config.scheduler !== false) {
    try {
      const stop = startScheduler({ tenantRoot, logger, tickMs: Number(config.schedulerTickMs ?? 30000) })
      if (typeof ctx.effect === 'function') ctx.effect(() => stop)
      else if (typeof stop === 'function') stop()
    } catch (error) {
      logger.warn('scheduler', `daily scheduler not started: ${String(error?.message ?? error)}`)
    }
  }

  ctx.logger?.info?.(`finance-agent-core: tenant root = ${tenantRoot}`)
  return service
}
