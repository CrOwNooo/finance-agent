/**
 * Daily knowledge graph organizer (deterministic inner-data pass).
 *
 * Reads the business entity graph (entity definitions + relationship records),
 * pending entity/relationship drafts and feedback, validates relationship
 * references and draft conflicts, and writes a per-tenant graph log to
 * `instance/reports/knowledge/<tenant>-<date>.md`.
 * It never writes directly into `knowledge/`: new knowledge still enters
 * through `pending/` drafts.
 */
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { openStore } from './store.js'
import { listDrafts, detectDraftConflicts } from './knowledge-write.js'
import { loadEntities, loadRelationships, findUnresolvedRelationships } from './entities.js'
import { listFeedback, classifyFeedback } from './feedback.js'
import { reportsDir } from './instance.js'

const GRAPH_DRAFT_KINDS = new Set(['entity', 'entity-relationship'])

function renderGraphLog({ tenantId, date, entities, relationships, unresolved, drafts, conflicts, candidates, feedback }) {
  const lines = []
  lines.push(`# 知识图谱整理日志 · ${tenantId} · ${date}`)
  lines.push('')
  lines.push('## 概览')
  lines.push('')
  lines.push(`- 业务实体定义：${entities.length}`)
  lines.push(`- 业务实体关系：${relationships.length}`)
  lines.push(`- 未解析的关系引用：${unresolved.length}`)
  lines.push(`- 待确认草稿：${drafts.length}`)
  lines.push(`- 存在冲突的草稿：${conflicts.length}`)
  lines.push(`- 待归类反馈候选：${candidates.length}`)
  lines.push(`- 反馈总数：${feedback.length}`)
  lines.push('')
  lines.push('## 业务实体定义')
  lines.push('')
  if (entities.length === 0) lines.push('- （无）')
  for (const entity of entities) {
    const aliases = Array.isArray(entity.aliases) && entity.aliases.length > 0 ? ` · 别名：${entity.aliases.join('、')}` : ''
    lines.push(`- [${entity.type ?? '-'}] ${entity.id} · ${entity.canonical ?? entity.id}${aliases}`)
  }
  lines.push('')
  lines.push('## 业务实体关系')
  lines.push('')
  if (relationships.length === 0) lines.push('- （无）')
  for (const relation of relationships) {
    lines.push(`- ${relation.id}: ${relation.source} → ${relation.type ?? '-'} → ${relation.target}`)
  }
  lines.push('')
  lines.push('## 未解析引用')
  lines.push('')
  if (unresolved.length === 0) lines.push('- （无）')
  for (const item of unresolved) {
    lines.push(`- 关系 ${item.id} 的 ${item.field} 引用了未登记实体 ${item.entity ?? '-'}`)
  }
  lines.push('')
  lines.push('## 待确认草稿')
  lines.push('')
  if (drafts.length === 0) lines.push('- （无）')
  for (const item of drafts) {
    const conflictText = item.conflicts.length > 0
      ? ` ⚠ 冲突：${item.conflicts.map(conflict => `${conflict.type}(${conflict.message})`).join('；')}`
      : ''
    lines.push(`- ${item.draft_id} · ${item.kind} · ${item.key ?? '-'}${conflictText}`)
  }
  lines.push('')
  lines.push('## 反馈候选')
  lines.push('')
  if (candidates.length === 0) lines.push('- （无）')
  for (const item of candidates) {
    lines.push(`- ${item.id} · ${item.category} · ${item.target} · ${item.text}`)
  }
  lines.push('')
  lines.push('> 本日志由知识整理 Agent 每日生成；实体与关系草稿需人工确认后才会进入 knowledge/entities/。')
  lines.push('')
  return lines.join('\n')
}

/** Run the deterministic knowledge graph organizing pass for one tenant. */
export async function organizeKnowledge({ tenantRoot, tenantId, now = new Date() }) {
  const store = await openStore(tenantRoot, tenantId)
  try {
    const db = store.db
    const entities = await loadEntities(tenantRoot, tenantId)
    const relationships = await loadRelationships(tenantRoot, tenantId)
    const unresolved = findUnresolvedRelationships(relationships, entities)
    const drafts = (await listDrafts(tenantRoot, tenantId))
      .filter(draft => draft.state === 'pending' && GRAPH_DRAFT_KINDS.has(draft.kind))
    const draftChecks = []
    for (const draft of drafts) {
      let conflicts = []
      try {
        conflicts = await detectDraftConflicts(tenantRoot, tenantId, draft)
      } catch (error) {
        conflicts = [{ type: 'invalid', message: String(error?.message ?? error) }]
      }
      draftChecks.push({
        draft_id: draft.draft_id,
        kind: draft.kind,
        key: draft.key ?? null,
        source: draft.source,
        conflicts,
      })
    }
    const feedback = listFeedback(db)
    const candidates = feedback
      .filter(item => item.state === 'new')
      .map(item => ({
        id: item.id,
        target: item.target,
        text: item.text,
        category: classifyFeedback(item.text).category,
      }))
    const date = now.toISOString().slice(0, 10)
    const dir = reportsDir(tenantRoot, 'knowledge')
    await mkdir(dir, { recursive: true })
    const file = path.join(dir, `${tenantId}-${date}.md`)
    const conflicts = draftChecks.filter(item => item.conflicts.length > 0)
    const markdown = renderGraphLog({
      tenantId,
      date,
      entities,
      relationships,
      unresolved,
      drafts: draftChecks,
      conflicts,
      candidates,
      feedback,
    })
    await writeFile(file, markdown, 'utf8')
    const rel = path.relative(tenantRoot, file).split(path.sep).join('/')
    store.audit({
      actor: 'finance-knowledge',
      action: 'knowledge-graph-log',
      target: `report:${tenantId}-${date}`,
      detail: {
        entities: entities.length,
        relationships: relationships.length,
        unresolved_refs: unresolved.length,
        pending_drafts: drafts.length,
        conflicts: conflicts.length,
        feedback_candidates: candidates.length,
      },
    })
    return {
      ok: unresolved.length === 0,
      summary: {
        tenant: tenantId,
        entities: entities.length,
        relationships: relationships.length,
        unresolved_refs: unresolved.length,
        pending_drafts: drafts.length,
        conflict_drafts: conflicts.length,
        feedback_candidates: candidates.length,
        graph_log: rel,
      },
      outputs: [rel],
      error: unresolved.length === 0 ? null : { code: 'relationship-unresolved', count: unresolved.length },
    }
  } finally {
    store.close()
  }
}
