/**
 * @finance-agent/tools-data — tools mounted only by the finance-data preset.
 * Analysis-lane tools live in @finance-agent/tools-analyst; the two sets stay disjoint (R-ANALY-07).
 */
import { defineTool } from '@deepseek-ai/dsh-tools'

export const name = 'finance-agent-tools-data'
export const inject = ['tools']

const text = (_args, value) => [{ type: 'text', text: JSON.stringify(value) }]
const unavailable = { ok: false, reason: 'service-unavailable', service: 'financeAgent' }

export function apply(ctx) {
  const service = () => ctx.get('financeAgent')

  ctx.tools.register(defineTool({
    name: 'list_golden_truth',
    description: 'Read the Golden Truth registry of a tenant (knowledge/golden-truth.yml).',
    parameters: { tenant: { type: 'string', required: true, description: 'Tenant id' } },
    output: { schema: { type: 'object', additionalProperties: true, properties: { content: { type: 'string', required: true } } }, render: text },
    async execute(args) {
      const fa = service()
      if (!fa) return { content: '', ...unavailable }
      try {
        return { content: await fa.listGoldenTruth(args.tenant) }
      } catch (error) {
        return { content: '', ok: false, reason: 'golden-truth-not-found', message: String(error.message) }
      }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'get_run_status',
    description: 'List recorded pipeline runs for a tenant and report the latest succeeded run per pipeline.',
    parameters: { tenant: { type: 'string', required: true, description: 'Tenant id' } },
    output: { schema: { type: 'object', additionalProperties: true, properties: { runs: { type: 'array', required: true } } }, render: text },
    async execute(args) {
      const fa = service()
      if (!fa) return { runs: [], ...unavailable }
      return fa.getRunStatus(args.tenant)
    },
  }))

  ctx.tools.register(defineTool({
    name: 'get_quality_report',
    description: 'Read the latest succeeded run record for a pipeline, including quality gate checks.',
    parameters: {
      tenant: { type: 'string', required: true, description: 'Tenant id' },
      pipeline: { type: 'string', required: true, description: 'Pipeline id, e.g. movement_cube' },
    },
    output: { schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean', required: true } } }, render: text },
    async execute(args) {
      const fa = service()
      if (!fa) return { ok: false, ...unavailable }
      const record = await fa.getLatestRun(args.tenant, args.pipeline)
      if (!record) return { ok: false, reason: 'no-run-found', pipeline: args.pipeline }
      return { ok: true, run_id: record.run_id, status: record.status, gates: record.gates ?? [], outputs: record.outputs ?? [] }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'run_pipeline',
    description: 'Run a deterministic pipeline for a tenant (extract -> quality gate -> movement cube).',
    parameters: {
      tenant: { type: 'string', required: true, description: 'Tenant id' },
      pipeline: { type: 'string', required: true, description: 'Pipeline id, e.g. movement_cube' },
      force: { type: 'boolean', description: 'Force re-run even if idempotent key matches a succeeded run' },
    },
    output: { schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean', required: true } } }, render: text },
    async execute(args) {
      const fa = service()
      if (!fa) return { ok: false, ...unavailable }
      const outcome = await fa.runPipeline({ tenantId: args.tenant, pipeline: args.pipeline, force: args.force === true, actor: 'finance-data' })
      return {
        ok: outcome.ok,
        skipped: outcome.skipped ?? false,
        run_id: outcome.run?.run_id ?? null,
        status: outcome.run?.status ?? null,
        steps: outcome.run?.steps?.map(step => ({ id: step.id, status: step.status })) ?? [],
        gates: outcome.run?.gates ?? [],
        outputs: outcome.run?.outputs ?? [],
        error: outcome.error ?? null,
      }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'register_contract',
    description: 'Write a metric contract draft into the tenant pending/ area for human confirmation (never directly into knowledge/).',
    parameters: {
      tenant: { type: 'string', required: true, description: 'Tenant id' },
      key: { type: 'string', required: true, description: 'Metric contract key' },
      content: { type: 'string', required: true, description: 'Contract YAML text' },
      source: { type: 'string', description: 'Where this contract came from' },
    },
    output: { schema: { type: 'object', additionalProperties: true, properties: { draft_id: { type: 'string', required: true } } }, render: text },
    async execute(args) {
      const fa = service()
      if (!fa) return { draft_id: '', ...unavailable }
      const draft = await fa.registerContractDraft({ tenantId: args.tenant, key: args.key, content: args.content, source: { kind: 'tool', ref: args.source ?? 'register_contract' }, actor: 'finance-data' })
      return { ok: true, draft_id: draft.draft_id, state: draft.state }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'list_knowledge_drafts',
    description: 'List pending knowledge drafts for a tenant (untrusted, awaiting human confirmation).',
    parameters: { tenant: { type: 'string', required: true, description: 'Tenant id' } },
    output: { schema: { type: 'object', additionalProperties: true, properties: { drafts: { type: 'array', required: true } } }, render: text },
    async execute(args) {
      const fa = service()
      if (!fa) return { drafts: [], ...unavailable }
      return { drafts: await fa.listDrafts(args.tenant) }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'confirm_knowledge_draft',
    description: 'Apply or reject one pending knowledge draft. Conflicts are reported instead of overwriting knowledge.',
    parameters: {
      tenant: { type: 'string', required: true, description: 'Tenant id' },
      draft_id: { type: 'string', required: true, description: 'Draft id' },
      decision: { type: 'string', description: 'confirm | reject' },
      reason: { type: 'string', description: 'Confirmation/rejection reason' },
    },
    output: { schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean', required: true } } }, render: text },
    async execute(args) {
      const fa = service()
      if (!fa) return { ok: false, ...unavailable }
      return fa.confirmDraft({ tenantId: args.tenant, draftId: args.draft_id, decision: args.decision ?? 'confirm', reason: args.reason, actor: 'finance-data' })
    },
  }))
}
