/**
 * @finance-agent/tools-themes — tools mounted only by the finance-themes preset.
 * Maintains the analysis theme/method catalog (business scenarios + reusable
 * analysis logics) with read tools, draft proposals and the daily catalog audit.
 */
import { defineTool } from '@deepseek-ai/dsh-tools'

export const name = 'finance-agent-tools-themes'
export const inject = ['tools']

const text = (_args, value) => [{ type: 'text', text: JSON.stringify(value) }]
const unavailable = { ok: false, reason: 'service-unavailable', service: 'financeAgent' }

export function apply(ctx) {
  const service = () => ctx.get('financeAgent')

  ctx.tools.register(defineTool({
    name: 'list_analysis_themes',
    description: 'List registered analysis themes (business analysis scenarios only; agent capabilities are not themes) with status, referenced methods, keywords and coverage gaps.',
    parameters: {
      tenant: { type: 'string', required: true, description: 'Tenant id' },
      status: { type: 'string', enum: ['implemented', 'planned', 'all'], description: 'Filter by theme status; defaults to all' },
    },
    output: { schema: { type: 'object', additionalProperties: true, properties: { themes: { type: 'array', items: { type: 'object', additionalProperties: true }, required: true } } }, render: text },
    async execute(args) {
      const fa = service()
      if (!fa) return { themes: [], ...unavailable }
      const catalog = await fa.loadAnalysisCatalog(args.tenant)
      const themes = args.status && args.status !== 'all' ? catalog.themes.filter(theme => theme.status === args.status) : catalog.themes
      return { ok: true, tenant: args.tenant, themes, coverage: catalog.coverage, sources: catalog.sources }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'list_analysis_methods',
    description: 'List registered analysis methods (reusable analysis logics, e.g. abnormal-movement attribution) with intent, inputs, steps, outputs, evidence rules, pitfalls and referencing themes.',
    parameters: {
      tenant: { type: 'string', required: true, description: 'Tenant id' },
      id: { type: 'string', description: 'Optional method id to read a single method' },
    },
    output: { schema: { type: 'object', additionalProperties: true, properties: { methods: { type: 'array', items: { type: 'object', additionalProperties: true }, required: true } } }, render: text },
    async execute(args) {
      const fa = service()
      if (!fa) return { methods: [], ...unavailable }
      const catalog = await fa.loadAnalysisCatalog(args.tenant)
      const methods = args.id ? catalog.methods.filter(method => method.id === args.id) : catalog.methods
      return { ok: true, tenant: args.tenant, methods, strength_labels: catalog.strength_labels, coverage: catalog.coverage, sources: catalog.sources }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'get_analysis_coverage',
    description: 'Return catalog coverage: total/implemented/planned themes, total methods, uncovered methods, broken theme-to-method references and catalog sources.',
    parameters: {
      tenant: { type: 'string', required: true, description: 'Tenant id' },
    },
    output: { schema: { type: 'object', additionalProperties: true, properties: { coverage: { type: 'object', additionalProperties: true, required: true } } }, render: text },
    async execute(args) {
      const fa = service()
      if (!fa) return { coverage: {}, ...unavailable }
      const catalog = await fa.loadAnalysisCatalog(args.tenant)
      return { ok: true, tenant: args.tenant, coverage: catalog.coverage, sources: catalog.sources }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'propose_theme_draft',
    description: 'Propose an analysis theme draft (kind analysis-theme) by writing untrusted content into the tenant pending/ area. Theme entries describe business analysis scenarios only; the draft awaits human confirmation.',
    parameters: {
      tenant: { type: 'string', required: true, description: 'Tenant id' },
      key: { type: 'string', description: 'Optional theme id/key' },
      content: { type: 'string', required: true, description: 'YAML text of the proposed theme entry' },
      source_ref: { type: 'string', description: 'Where this proposal came from (session id, requirement id, report path)' },
    },
    output: { schema: { type: 'object', additionalProperties: true, properties: { draft_id: { type: 'string', required: true } } }, render: text },
    async execute(args) {
      const fa = service()
      if (!fa) return { draft_id: '', ...unavailable }
      const draft = await fa.createThemeDraft({
        tenantId: args.tenant,
        kind: 'analysis-theme',
        key: args.key,
        content: args.content,
        source: { kind: 'themes-agent', ref: args.source_ref ?? 'themes-agent' },
        actor: 'finance-themes',
      })
      return { ok: true, draft_id: draft.draft_id, state: draft.state, trust: draft.trust }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'propose_method_draft',
    description: 'Propose an analysis method draft (kind analysis-method) by writing untrusted content into the tenant pending/ area. Method entries describe reusable analysis logics; the draft awaits human confirmation.',
    parameters: {
      tenant: { type: 'string', required: true, description: 'Tenant id' },
      key: { type: 'string', description: 'Optional method id/key' },
      content: { type: 'string', required: true, description: 'YAML text of the proposed method entry' },
      source_ref: { type: 'string', description: 'Where this proposal came from (session id, requirement id, report path)' },
    },
    output: { schema: { type: 'object', additionalProperties: true, properties: { draft_id: { type: 'string', required: true } } }, render: text },
    async execute(args) {
      const fa = service()
      if (!fa) return { draft_id: '', ...unavailable }
      const draft = await fa.createThemeDraft({
        tenantId: args.tenant,
        kind: 'analysis-method',
        key: args.key,
        content: args.content,
        source: { kind: 'themes-agent', ref: args.source_ref ?? 'themes-agent' },
        actor: 'finance-themes',
      })
      return { ok: true, draft_id: draft.draft_id, state: draft.state, trust: draft.trust }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'list_theme_drafts',
    description: 'List pending analysis-theme and analysis-method drafts for a tenant. These drafts belong to the themes module and are confirmed via the themes console/API.',
    parameters: { tenant: { type: 'string', required: true, description: 'Tenant id' } },
    output: { schema: { type: 'object', additionalProperties: true, properties: { drafts: { type: 'array', required: true } } }, render: text },
    async execute(args) {
      const fa = service()
      if (!fa) return { drafts: [], ...unavailable }
      return { drafts: await fa.listThemeDrafts(args.tenant) }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'run_themes_audit',
    description: 'Run the themes catalog audit now: validate theme-to-method references, compute coverage gaps and write the catalog snapshot plus daily report.',
    parameters: {
      tenant: { type: 'string', description: 'Optional tenant id; omitted runs for all tenants' },
    },
    output: { schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean', required: true } } }, render: text },
    async execute(args) {
      const fa = service()
      if (!fa) return { ok: false, ...unavailable }
      const outcome = await fa.runModule({ moduleId: 'themes', tenant: args.tenant, trigger: 'tool', actor: 'finance-themes' })
      return {
        ok: outcome.ok,
        status: outcome.status ?? null,
        reason: outcome.reason ?? null,
        run_id: outcome.run_id ?? null,
        summary: outcome.summary ?? null,
        outputs: outcome.outputs ?? [],
        error: outcome.error ?? null,
      }
    },
  }))
}
