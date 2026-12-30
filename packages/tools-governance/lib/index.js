/**
 * @finance-agent/tools-governance — tools mounted only by the finance-governance preset.
 * Runs the governance audit and operates the feedback/ticket state machine.
 */
import { defineTool } from '@deepseek-ai/dsh-tools'

export const name = 'finance-agent-tools-governance'
export const inject = ['tools']

const text = (_args, value) => [{ type: 'text', text: JSON.stringify(value) }]
const unavailable = { ok: false, reason: 'service-unavailable', service: 'financeAgent' }

export function apply(ctx) {
  const service = () => ctx.get('financeAgent')

  ctx.tools.register(defineTool({
    name: 'get_governance_board',
    description: 'Read the governance board for a tenant: quality gates, latest movement summary, feedback and tickets counts, pending knowledge drafts, cost visibility, recent audit events and the latest review verdict.',
    parameters: { tenant: { type: 'string', required: true, description: 'Tenant id' } },
    output: { schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean', required: true } } }, render: text },
    async execute(args) {
      const fa = service()
      if (!fa) return { ok: false, ...unavailable }
      const board = await fa.getGovernanceBoard({ tenantId: args.tenant })
      return { ok: true, tenant: args.tenant, snapshot: board.snapshot, review: board.review }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'refresh_governance_board',
    description: 'Run the governance module now: rebuild and persist the governance snapshot for tenants.',
    parameters: {
      tenant: { type: 'string', description: 'Optional tenant id; omitted refreshes all tenants' },
    },
    output: { schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean', required: true } } }, render: text },
    async execute(args) {
      const fa = service()
      if (!fa) return { ok: false, ...unavailable }
      const outcome = await fa.runModule({ moduleId: 'governance', tenant: args.tenant, trigger: 'tool', actor: 'finance-governance' })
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
    name: 'triage_feedback',
    description: 'Triage one feedback item into a category (口径问题 / 数据问题 / 解读问题). Classification is applied automatically when category is omitted.',
    parameters: {
      tenant: { type: 'string', required: true, description: 'Tenant id' },
      feedback_id: { type: 'string', required: true, description: 'Feedback id' },
      category: { type: 'string', enum: ['口径问题', '数据问题', '解读问题'], description: 'Optional explicit category' },
    },
    output: { schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean', required: true } } }, render: text },
    async execute(args) {
      const fa = service()
      if (!fa) return { ok: false, ...unavailable }
      try {
        const result = await fa.triageFeedback({ tenantId: args.tenant, id: args.feedback_id, category: args.category, actor: 'finance-governance' })
        return { ok: true, id: result.id, state: result.state, category: result.category }
      } catch (error) {
        return { ok: false, error: String(error?.message ?? error) }
      }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'create_ticket',
    description: 'Create a governance ticket from a feedback item.',
    parameters: {
      tenant: { type: 'string', required: true, description: 'Tenant id' },
      feedback_id: { type: 'string', required: true, description: 'Source feedback id' },
      kind: { type: 'string', description: 'Ticket kind: requirement | data-quality | template-change' },
      title: { type: 'string', description: 'Optional ticket title' },
      body: { type: 'string', description: 'Optional ticket body' },
    },
    output: { schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean', required: true } } }, render: text },
    async execute(args) {
      const fa = service()
      if (!fa) return { ok: false, ...unavailable }
      try {
        const ticket = await fa.createTicket({ tenantId: args.tenant, feedbackId: args.feedback_id, kind: args.kind, title: args.title, body: args.body, actor: 'finance-governance' })
        return { ok: true, ticket_id: ticket.id, state: ticket.state, kind: ticket.kind }
      } catch (error) {
        return { ok: false, error: String(error?.message ?? error) }
      }
    },
  }))
}
