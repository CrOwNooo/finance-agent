/**
 * @finance-agent/tools-analyst — tools mounted only by the finance-analyst preset.
 * Data-lane tools live in @finance-agent/tools-data; the two sets stay disjoint (R-ANALY-07).
 */
import { defineTool } from '@deepseek-ai/dsh-tools'

export const name = 'finance-agent-tools-analyst'
export const inject = ['tools']

const text = (_args, value) => [{ type: 'text', text: JSON.stringify(value) }]
const unavailable = { ok: false, reason: 'service-unavailable', service: 'financeAgent' }

export function apply(ctx) {
  const service = () => ctx.get('financeAgent')

  ctx.tools.register(defineTool({
    name: 'list_knowledge',
    description: 'List Finance Agent knowledge files for a tenant. pending/ drafts are untrusted and excluded unless explicitly requested.',
    parameters: {
      tenant: { type: 'string', required: true, description: 'Tenant id' },
      include_pending: { type: 'boolean', description: 'Include untrusted pending drafts' },
    },
    output: { schema: { type: 'object', additionalProperties: true, properties: { files: { type: 'array', items: { type: 'string' }, required: true } } }, render: text },
    async execute(args) {
      const fa = service()
      if (!fa) return { files: [], ...unavailable }
      return { files: await fa.listKnowledge(args.tenant, { includePending: args.include_pending === true }) }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'read_knowledge',
    description: 'Read one file from a tenant knowledge plane (knowledge/ only, unless pending is explicitly allowed).',
    parameters: {
      tenant: { type: 'string', required: true, description: 'Tenant id' },
      path: { type: 'string', required: true, description: 'Relative path under knowledge/, e.g. knowledge/metrics/acme-contracts.yml' },
    },
    output: { schema: { type: 'object', additionalProperties: true, properties: { content: { type: 'string', required: true } } }, render: text },
    async execute(args) {
      const fa = service()
      if (!fa) return { content: '', ...unavailable }
      try {
        return { content: await fa.readKnowledge(args.tenant, args.path) }
      } catch (error) {
        return { content: '', ok: false, reason: error.name, message: String(error.message) }
      }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'get_metric_contract',
    description: 'Read the metric contracts file for a tenant (knowledge/metrics/<tenant>-contracts.yml).',
    parameters: { tenant: { type: 'string', required: true, description: 'Tenant id' } },
    output: { schema: { type: 'object', additionalProperties: true, properties: { content: { type: 'string', required: true } } }, render: text },
    async execute(args) {
      const fa = service()
      if (!fa) return { content: '', ...unavailable }
      try {
        return { content: await fa.readKnowledge(args.tenant, `knowledge/metrics/${args.tenant}-contracts.yml`) }
      } catch (error) {
        return { content: '', ok: false, reason: 'contract-not-found', message: String(error.message) }
      }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'dispatch_metric_request',
    description: 'Write a contract-shaped metric materialization request into the tenant requests/ directory (A -> D hand-off).',
    parameters: {
      tenant: { type: 'string', required: true, description: 'Tenant id' },
      metric: { type: 'string', required: true, description: 'Metric key or contract key' },
      period: { type: 'string', required: true, description: 'Period, e.g. 2026-10' },
      dimensions: { type: 'array', items: { type: 'string' }, description: 'Dimensions requested' },
      priority: { type: 'string', description: 'normal | high' },
    },
    output: { schema: { type: 'object', additionalProperties: true, properties: { request_id: { type: 'string', required: true } } }, render: text },
    async execute(args) {
      const fa = service()
      if (!fa) return { request_id: '', ...unavailable }
      const { randomUUID } = await import('node:crypto')
      const { mkdir, writeFile } = await import('node:fs/promises')
      const path = await import('node:path')
      const requestId = `req-${randomUUID()}`
      const dir = fa.tenantPath(args.tenant, 'requests')
      await mkdir(dir, { recursive: true })
      const body = {
        request_id: requestId,
        from: 'finance-analyst',
        metric: args.metric,
        period: args.period,
        dimensions: args.dimensions ?? [],
        priority: args.priority ?? 'normal',
        created_at: new Date().toISOString(),
      }
      await writeFile(path.join(dir, `${requestId}.json`), JSON.stringify(body, null, 2), 'utf8')
      return { ok: true, request_id: requestId, status: 'queued' }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'run_movement_analysis',
    description: 'Run the deterministic movement analysis kernel for a tenant and produce result JSON, markdown report and a read-only HTML page.',
    parameters: {
      tenant: { type: 'string', required: true, description: 'Tenant id' },
      anchor: { type: 'string', description: 'Optional anchor month YYYY-MM (requires reason at human level)' },
      base: { type: 'string', description: 'Optional base month YYYY-MM' },
      scope: { type: 'string', description: 'Optional scope JSON object, e.g. {"region":["China"]}' },
    },
    output: { schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean', required: true } } }, render: text },
    async execute(args) {
      const fa = service()
      if (!fa) return { ok: false, ...unavailable }
      let scope
      if (args.scope) {
        try { scope = typeof args.scope === 'string' ? JSON.parse(args.scope) : args.scope } catch {
          return { ok: false, reason: 'invalid-scope' }
        }
      }
      const outcome = await fa.runMovement({ tenantId: args.tenant, anchor: args.anchor, base: args.base, scope, actor: 'finance-analyst' })
      const r = outcome.result
      return {
        ok: outcome.ok,
        status: outcome.status,
        run_id: outcome.run?.run_id ?? null,
        anchor: r?.anchor ?? null,
        base: r?.base ?? null,
        overall: r?.overall ? { rev1: r.overall.rev1, gm1: r.overall.gm1, label: r.overall.label, verdict: r.overall.verdict } : null,
        conclusions: r?.conclusions ?? null,
        quality: r?.quality ? { dq: r.quality.dq, closure_failures: r.quality.closure.filter(c => !c.ok) } : null,
        files: outcome.files,
        error: outcome.error ?? null,
      }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'record_feedback',
    description: 'Record a feedback item about a report or artifact into the tenant feedback ledger.',
    parameters: {
      tenant: { type: 'string', required: true, description: 'Tenant id' },
      target: { type: 'string', required: true, description: 'Artifact or report id the feedback is about' },
      text: { type: 'string', required: true, description: 'Feedback text' },
      author: { type: 'string', description: 'Feedback author' },
    },
    output: { schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean', required: true } } }, render: text },
    async execute(args) {
      const fa = service()
      if (!fa) return { ok: false, ...unavailable }
      const feedback = await fa.recordFeedback({ tenantId: args.tenant, item: { target: args.target, text: args.text, author: args.author }, actor: 'finance-analyst' })
      return { ok: true, id: feedback.id, state: feedback.state }
    },
  }))
}
