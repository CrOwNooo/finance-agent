/**
 * @finance-agent/tools-rsi — tools mounted only by the finance-rsi preset.
 * Reads captured user requirements and sessions, summarizes agent skill/tool
 * usage and self-reinforcement proposals; never rewrites knowledge or data.
 */
import { defineTool } from '@deepseek-ai/dsh-tools'

export const name = 'finance-agent-tools-rsi'
export const inject = ['tools']

const text = (_args, value) => [{ type: 'text', text: JSON.stringify(value) }]
const unavailable = { ok: false, reason: 'service-unavailable', service: 'financeAgent' }

export function apply(ctx) {
  const service = () => ctx.get('financeAgent')

  ctx.tools.register(defineTool({
    name: 'list_user_requirements',
    description: 'List captured user requirements (instance RSI capture) for a day, newest first: session, agent preset, turn and redacted text.',
    parameters: {
      date: { type: 'string', description: 'Optional date YYYY-MM-DD; omitted uses the latest captured day' },
      limit: { type: 'number', description: 'Maximum entries (default 50)' },
    },
    output: { schema: { type: 'object', additionalProperties: true, properties: { requirements: { type: 'array', items: { type: 'object', additionalProperties: true }, required: true } } }, render: text },
    async execute(args) {
      const fa = service()
      if (!fa) return { requirements: [], ...unavailable }
      return fa.listRsiRequirements({ date: args.date, limit: args.limit })
    },
  }))

  ctx.tools.register(defineTool({
    name: 'list_rsi_sessions',
    description: 'List sessions captured by RSI for a day with per-agent skill and tool usage counts (sessions are summarized, not full transcripts).',
    parameters: {
      date: { type: 'string', description: 'Optional date YYYY-MM-DD' },
    },
    output: { schema: { type: 'object', additionalProperties: true, properties: { sessions: { type: 'array', items: { type: 'object', additionalProperties: true }, required: true } } }, render: text },
    async execute(args) {
      const fa = service()
      if (!fa) return { sessions: [], ...unavailable }
      const summary = await fa.getRsiSummary({ date: args.date })
      return { ok: true, date: summary.date, sessions: summary.sessions ?? [] }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'get_agent_usage_summary',
    description: 'Read the daily RSI usage summary: per agent module, which skills were invoked, which tools were called, dispatch targets, errors, theme hits and coverage gaps.',
    parameters: {
      date: { type: 'string', description: 'Optional date YYYY-MM-DD' },
    },
    output: { schema: { type: 'object', additionalProperties: true, properties: { agents: { type: 'array', items: { type: 'object', additionalProperties: true }, required: true } } }, render: text },
    async execute(args) {
      const fa = service()
      if (!fa) return { agents: [], ...unavailable }
      return { ok: true, ...(await fa.getRsiSummary({ date: args.date })) }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'list_rsi_proposals',
    description: 'List self-reinforcement proposals for a day: theme gaps, repeated requests, uncovered methods, idle agents and tool failures, each with evidence and a suggested action.',
    parameters: {
      date: { type: 'string', description: 'Optional date YYYY-MM-DD' },
      limit: { type: 'number', description: 'Maximum proposals (default 30)' },
    },
    output: { schema: { type: 'object', additionalProperties: true, properties: { proposals: { type: 'array', items: { type: 'object', additionalProperties: true }, required: true } } }, render: text },
    async execute(args) {
      const fa = service()
      if (!fa) return { proposals: [], ...unavailable }
      return fa.listRsiProposals({ date: args.date, limit: args.limit })
    },
  }))

  ctx.tools.register(defineTool({
    name: 'run_rsi_summary',
    description: 'Run the daily RSI summary now: aggregate captured requirements, sessions and skill/tool usage per agent, compute theme coverage and write summary/proposals/report files.',
    parameters: {
      date: { type: 'string', description: 'Optional date YYYY-MM-DD; omitted uses today in the instance timezone' },
    },
    output: { schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean', required: true } } }, render: text },
    async execute(args) {
      const fa = service()
      if (!fa) return { ok: false, ...unavailable }
      const outcome = await fa.runModule({ moduleId: 'rsi', trigger: 'tool', actor: 'finance-rsi' })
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
