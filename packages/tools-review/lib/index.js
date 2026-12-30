/**
 * @finance-agent/tools-review — tools mounted only by the finance-review preset.
 * The review agent audits the daily scheduled executions of the data, analyst,
 * governance and knowledge modules and reruns failed/missing runs.
 */
import { defineTool } from '@deepseek-ai/dsh-tools'

export const name = 'finance-agent-tools-review'
export const inject = ['tools']

const text = (_args, value) => [{ type: 'text', text: JSON.stringify(value) }]
const unavailable = { ok: false, reason: 'service-unavailable', service: 'financeAgent' }

export function apply(ctx) {
  const service = () => ctx.get('financeAgent')

  ctx.tools.register(defineTool({
    name: 'list_scheduled_runs',
    description: 'List recent Finance Agent module run records (newest first) for daily execution review. Optionally filter by module or date prefix (YYYY-MM-DD, UTC date of started_at).',
    parameters: {
      module: { type: 'string', description: 'Optional module id: data | analyst | governance | knowledge | review' },
      date: { type: 'string', description: 'Optional date prefix YYYY-MM-DD on started_at' },
      limit: { type: 'number', description: 'Maximum records (default 50)' },
    },
    output: { schema: { type: 'object', additionalProperties: true, properties: { runs: { type: 'array', required: true } } }, render: text },
    async execute(args) {
      const fa = service()
      if (!fa) return { runs: [], ...unavailable }
      const rawLimit = Number.isFinite(args.limit) && args.limit > 0 ? Math.trunc(args.limit) : 50
      let runs = await fa.listAgentRuns({ module: args.module, limit: Math.min(rawLimit, 200) })
      if (args.date) runs = runs.filter(run => String(run.started_at).startsWith(args.date))
      return { runs }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'run_review_check',
    description: 'Run the daily execution review now: check whether enabled data/analyst/governance/knowledge modules ran successfully today, automatically rerun failed or missing runs once, and record the review verdict.',
    parameters: {},
    output: { schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean', required: true } } }, render: text },
    async execute() {
      const fa = service()
      if (!fa) return { ok: false, ...unavailable }
      const outcome = await fa.runModule({ moduleId: 'review', trigger: 'tool', actor: 'finance-review' })
      return {
        ok: outcome.ok,
        status: outcome.status ?? null,
        reason: outcome.reason ?? null,
        run_id: outcome.run_id ?? null,
        summary: outcome.summary ?? null,
        error: outcome.error ?? null,
      }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'list_reviews',
    description: 'Read recorded daily execution review verdicts (newest date first).',
    parameters: {
      limit: { type: 'number', description: 'Maximum review records (default 10)' },
    },
    output: { schema: { type: 'object', additionalProperties: true, properties: { reviews: { type: 'array', required: true } } }, render: text },
    async execute(args) {
      const fa = service()
      if (!fa) return { reviews: [], ...unavailable }
      const rawLimit = Number.isFinite(args.limit) && args.limit > 0 ? Math.trunc(args.limit) : 10
      return { reviews: await fa.listReviews(Math.min(rawLimit, 50)) }
    },
  }))
}
