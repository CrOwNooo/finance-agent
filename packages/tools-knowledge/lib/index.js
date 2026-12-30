/**
 * @finance-agent/tools-knowledge — tools mounted only by the finance-knowledge preset.
 * Curates the business entity graph: read knowledge files, read entities and
 * relationships, inspect pending graph drafts, propose drafts (always into
 * pending/, never directly into knowledge/) and run the daily graph log.
 */
import { defineTool } from '@deepseek-ai/dsh-tools'

export const name = 'finance-agent-tools-knowledge'
export const inject = ['tools']

const text = (_args, value) => [{ type: 'text', text: JSON.stringify(value) }]
const unavailable = { ok: false, reason: 'service-unavailable', service: 'financeAgent' }
const DRAFT_KINDS = ['metric-contract', 'entity', 'entity-relationship', 'business-rule', 'movement-profile', 'glossary']
const THEME_KINDS = new Set(['analysis-theme', 'analysis-method'])

export function apply(ctx) {
  const service = () => ctx.get('financeAgent')

  ctx.tools.register(defineTool({
    name: 'list_knowledge_files',
    description: 'List tenant knowledge files (knowledge/ plane). Pending drafts are untrusted and excluded unless explicitly requested.',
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
    name: 'read_knowledge_file',
    description: 'Read one file from the tenant knowledge plane (knowledge/ only unless pending is explicitly allowed).',
    parameters: {
      tenant: { type: 'string', required: true, description: 'Tenant id' },
      path: { type: 'string', required: true, description: 'Relative path under knowledge/, e.g. knowledge/entities/customers.yml' },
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
    name: 'list_entities',
    description: 'List business entity definitions from knowledge/entities/*.yml (customers, products, suppliers, sites, agreements) with canonical names, aliases and attributes.',
    parameters: {
      tenant: { type: 'string', required: true, description: 'Tenant id' },
    },
    output: { schema: { type: 'object', additionalProperties: true, properties: { entities: { type: 'array', items: { type: 'object', additionalProperties: true }, required: true } } }, render: text },
    async execute(args) {
      const fa = service()
      if (!fa) return { entities: [], ...unavailable }
      return { ok: true, tenant: args.tenant, entities: await fa.loadEntities(args.tenant) }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'list_entity_relationships',
    description: 'List business entity relationships from knowledge/entities/relationships.yml with source, type, target and attributes.',
    parameters: {
      tenant: { type: 'string', required: true, description: 'Tenant id' },
    },
    output: { schema: { type: 'object', additionalProperties: true, properties: { relationships: { type: 'array', items: { type: 'object', additionalProperties: true }, required: true } } }, render: text },
    async execute(args) {
      const fa = service()
      if (!fa) return { relationships: [], ...unavailable }
      return { ok: true, tenant: args.tenant, relationships: await fa.loadRelationships(args.tenant) }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'list_pending_drafts',
    description: 'List pending knowledge drafts for a tenant (untrusted, awaiting human confirmation). Analysis theme/method drafts belong to the themes module and are excluded.',
    parameters: { tenant: { type: 'string', required: true, description: 'Tenant id' } },
    output: { schema: { type: 'object', additionalProperties: true, properties: { drafts: { type: 'array', required: true } } }, render: text },
    async execute(args) {
      const fa = service()
      if (!fa) return { drafts: [], ...unavailable }
      const drafts = (await fa.listDrafts(args.tenant)).filter(draft => !THEME_KINDS.has(draft.kind))
      return { drafts }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'propose_knowledge_draft',
    description: 'Propose a knowledge graph or knowledge file update by writing an untrusted draft into the tenant pending/ area. Use entity or entity-relationship for the graph; theme/method drafts belong to the themes preset. The draft never edits knowledge/ directly; it awaits human confirmation with conflict detection.',
    parameters: {
      tenant: { type: 'string', required: true, description: 'Tenant id' },
      kind: { type: 'string', required: true, enum: DRAFT_KINDS, description: 'Draft kind' },
      key: { type: 'string', description: 'Optional key/id of the target knowledge entry' },
      content: { type: 'string', required: true, description: 'YAML text of the proposed entry' },
      source_ref: { type: 'string', description: 'Where this proposal came from (feedback id, session id, digest path)' },
    },
    output: { schema: { type: 'object', additionalProperties: true, properties: { draft_id: { type: 'string', required: true } } }, render: text },
    async execute(args) {
      const fa = service()
      if (!fa) return { draft_id: '', ...unavailable }
      const draft = await fa.createKnowledgeDraft({
        tenantId: args.tenant,
        kind: args.kind,
        key: args.key,
        content: args.content,
        source: { kind: 'knowledge-agent', ref: args.source_ref ?? 'knowledge-organizer' },
        actor: 'finance-knowledge',
      })
      return { ok: true, draft_id: draft.draft_id, state: draft.state, trust: draft.trust }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'run_knowledge_digest',
    description: 'Run the daily knowledge graph organizing pass now: read entity definitions and relationships, validate references, inspect pending entity/relationship drafts and write a per-tenant graph log.',
    parameters: {
      tenant: { type: 'string', description: 'Optional tenant id; omitted runs for all tenants' },
    },
    output: { schema: { type: 'object', additionalProperties: true, properties: { ok: { type: 'boolean', required: true } } }, render: text },
    async execute(args) {
      const fa = service()
      if (!fa) return { ok: false, ...unavailable }
      const outcome = await fa.runModule({ moduleId: 'knowledge', tenant: args.tenant, trigger: 'tool', actor: 'finance-knowledge' })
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
