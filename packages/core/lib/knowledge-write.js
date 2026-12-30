/**
 * Knowledge plane write protocol (docs/17-knowledge-write.md).
 * All writes go to pending/ first (untrusted drafts); confirmation applies
 * them to knowledge/ under a single-writer lock, with conflict detection,
 * history snapshots and audit events.
 */
import { randomUUID } from 'node:crypto'
import { copyFile, mkdir, open, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { parseYaml, stringifyYaml } from './yaml.js'
import { loadEntities } from './entities.js'
import { canonicalJson } from './store.js'
import { tenantPath } from './paths.js'
import { tenantLayout } from './paths.js'

const DRAFT_KINDS = new Set(['metric-contract', 'entity', 'entity-relationship', 'business-rule', 'movement-profile', 'glossary', 'analysis-theme', 'analysis-method'])

function normalizeForCompare(value) {
  if (value === null || typeof value !== 'object') return value
  if (Array.isArray(value)) return value.map(normalizeForCompare)
  const out = {}
  for (const key of Object.keys(value).sort()) {
    if (key === 'used_by' || key === 'note') continue
    out[key] = normalizeForCompare(value[key])
  }
  return out
}

function conflictTypes(kind, existing, incoming) {
  const conflicts = []
  if (!existing) return conflicts
  if (canonicalJson(normalizeForCompare(existing)) === canonicalJson(normalizeForCompare(incoming))) {
    return [{ type: 'duplicate', message: 'draft equals existing entry' }]
  }
  if (kind === 'metric-contract') {
    if (existing.definition !== incoming.definition || canonicalJson(existing.filters ?? []) !== canonicalJson(incoming.filters ?? [])) {
      conflicts.push({ type: 'contradiction', message: 'definition/filters differ from existing contract' })
    } else if ((incoming.version ?? 0) > (existing.version ?? 0)) {
      conflicts.push({ type: 'version-bump', message: `version ${existing.version} -> ${incoming.version}` })
    }
  } else if (kind === 'business-rule') {
    if (existing.rule !== incoming.rule) conflicts.push({ type: 'contradiction', message: 'rule text differs from existing rule' })
  } else if (kind === 'movement-profile') {
    if (canonicalJson(normalizeForCompare(existing)) !== canonicalJson(normalizeForCompare(incoming))) {
      conflicts.push({ type: 'contradiction', message: 'movement profile differs from current version' })
    }
  } else if (kind === 'entity') {
    const overlap = (incoming.aliases ?? []).some(alias => (existing.aliases ?? []).includes(alias) && existing.canonical !== incoming.canonical)
    if (overlap) conflicts.push({ type: 'overlap', message: 'alias overlaps another entity' })
    else if (existing.canonical !== incoming.canonical) conflicts.push({ type: 'contradiction', message: 'canonical differs' })
  } else if (kind === 'entity-relationship') {
    if (existing.source !== incoming.source || existing.target !== incoming.target || existing.type !== incoming.type) {
      conflicts.push({ type: 'contradiction', message: 'relationship source/type/target differs' })
    }
  }
  return conflicts
}

async function withKnowledgeLock(tenantRoot, tenantId, fn) {
  const lockFile = tenantPath(tenantRoot, tenantId, 'knowledge.lock')
  let handle
  for (let i = 0; i < 20; i += 1) {
    try {
      handle = await open(lockFile, 'wx')
      break
    } catch (error) {
      if (error?.code !== 'EEXIST') throw error
      await new Promise(resolve => setTimeout(resolve, 50))
    }
  }
  if (!handle) throw Object.assign(new Error('knowledge store is busy'), { code: 'knowledge-busy' })
  try {
    return await fn()
  } finally {
    await handle.close()
    await unlink(lockFile).catch(() => {})
  }
}

const ENTITY_TYPE_FILES = {
  客户: 'customers.yml',
  产品: 'products.yml',
  供应商: 'suppliers.yml',
  网点: 'sites.yml',
  站点: 'sites.yml',
  协议: 'agreements.yml',
}

function entityFileFor(incoming) {
  return ENTITY_TYPE_FILES[incoming?.type] ?? 'customers.yml'
}

function targetFile(kind, tenantId, key, incoming) {
  if (kind === 'metric-contract') return `knowledge/metrics/${tenantId}-contracts.yml`
  if (kind === 'business-rule') return 'knowledge/business-rules/filters-and-conventions.yml'
  if (kind === 'movement-profile') return `knowledge/themes/movement-analysis/${tenantId}.yml`
  if (kind === 'entity') return `knowledge/entities/${entityFileFor(incoming)}`
  if (kind === 'entity-relationship') return 'knowledge/entities/relationships.yml'
  if (kind === 'glossary') return 'knowledge/glossary.yml'
  if (kind === 'analysis-theme') return 'knowledge/themes/analysis-themes.yml'
  if (kind === 'analysis-method') return 'knowledge/themes/analysis-methods.yml'
  return null
}

export async function createDraft({ tenantRoot, tenantId, kind, key, content, source, store }) {
  if (!DRAFT_KINDS.has(kind)) throw Object.assign(new Error(`unknown draft kind ${kind}`), { code: 'invalid-draft-kind' })
  if (!source || !source.kind || !source.ref) throw Object.assign(new Error('draft source {kind, ref} is required'), { code: 'source-required' })
  const draftId = `draft-${randomUUID()}`
  const dir = tenantPath(tenantRoot, tenantId, 'pending')
  await mkdir(dir, { recursive: true })
  const draft = {
    draft_id: draftId,
    kind,
    ...(key ? { key } : {}),
    trust: 'untrusted',
    source: { ...source, captured_at: source.captured_at ?? new Date().toISOString() },
    content: typeof content === 'string' ? content : stringifyYaml(content),
    state: 'pending',
  }
  const file = path.join(dir, `${draftId}.json`)
  const handle = await open(file, 'wx')
  await handle.writeFile(JSON.stringify(draft, null, 2) + '\n', 'utf8')
  await handle.close()
  store?.audit?.({ action: 'knowledge-draft', target: `draft:${draftId}`, detail: { kind, key: key ?? null, source: draft.source.kind } })
  return draft
}

export async function listDrafts(tenantRoot, tenantId) {
  const dir = tenantPath(tenantRoot, tenantId, 'pending')
  const { readdir } = await import('node:fs/promises')
  let names = []
  try { names = (await readdir(dir)).filter(name => name.endsWith('.json')).sort() } catch { return [] }
  const drafts = []
  for (const name of names) {
    try { drafts.push(JSON.parse(await readFile(path.join(dir, name), 'utf8'))) } catch { /* skip */ }
  }
  return drafts
}

export async function detectDraftConflicts(tenantRoot, tenantId, draft) {
  const incoming = parseYaml(draft.content)
  const rel = targetFile(draft.kind, tenantId, draft.key, incoming)
  const file = tenantPath(tenantRoot, tenantId, rel)
  let existingDoc = null
  try { existingDoc = parseYaml(await readFile(file, 'utf8')) } catch { existingDoc = null }
  let existing = null
  if (draft.kind === 'metric-contract') {
    existing = (existingDoc?.contracts ?? []).find(item => item.key === (incoming?.key ?? draft.key)) ?? null
  } else if (draft.kind === 'business-rule') {
    existing = (existingDoc?.rules ?? []).find(item => item.id === (incoming?.id ?? draft.key)) ?? null
  } else if (draft.kind === 'movement-profile') {
    existing = existingDoc
  } else if (draft.kind === 'entity') {
    existing = (existingDoc?.entities ?? []).find(item => item.id === (incoming?.id ?? draft.key)) ?? null
  } else if (draft.kind === 'entity-relationship') {
    existing = (existingDoc?.relationships ?? []).find(item => item.id === (incoming?.id ?? draft.key)) ?? null
  } else if (draft.kind === 'analysis-theme') {
    existing = (existingDoc?.themes ?? []).find(item => item.id === (incoming?.id ?? draft.key)) ?? null
  } else if (draft.kind === 'analysis-method') {
    existing = (existingDoc?.methods ?? []).find(item => item.id === (incoming?.id ?? draft.key)) ?? null
  }
  const conflicts = conflictTypes(draft.kind, existing, incoming)
  if (draft.kind === 'entity-relationship') {
    const entities = await loadEntities(tenantRoot, tenantId)
    const ids = new Set(entities.map(entity => entity.id))
    if (incoming?.source && !ids.has(incoming.source)) {
      conflicts.push({ type: 'orphan-ref', message: `source entity ${incoming.source} does not exist` })
    }
    if (incoming?.target && !ids.has(incoming.target)) {
      conflicts.push({ type: 'orphan-ref', message: `target entity ${incoming.target} does not exist` })
    }
  }
  return { rel, file, existing, existingDoc, incoming, conflicts }
}

export async function confirmDraft({ tenantRoot, tenantId, draftId, decision = 'confirm', actor = 'human', reason, force = false, store }) {
  return withKnowledgeLock(tenantRoot, tenantId, async () => {
    const dir = tenantPath(tenantRoot, tenantId, 'pending')
    const file = path.join(dir, `${draftId}.json`)
    const draft = JSON.parse(await readFile(file, 'utf8'))
    if (decision === 'reject') {
      draft.state = 'rejected'
      draft.review = { actor, reason: reason ?? null, at: new Date().toISOString() }
      await writeFile(file, JSON.stringify(draft, null, 2) + '\n', 'utf8')
      store?.audit?.({ actor, action: 'knowledge-reject', target: `draft:${draftId}`, result: 'rejected' })
      return { ok: true, decision: 'reject', state: 'rejected' }
    }
    const analysis = await detectDraftConflicts(tenantRoot, tenantId, draft)
    const blockingConflicts = analysis.conflicts.filter(item => item.type === 'contradiction' || item.type === 'overlap' || item.type === 'orphan-ref')
    if (blockingConflicts.length > 0 && !force) {
      draft.state = 'conflict'
      draft.conflicts_with = blockingConflicts.map(item => item.type)
      await writeFile(file, JSON.stringify(draft, null, 2) + '\n', 'utf8')
      store?.audit?.({ actor, action: 'knowledge-conflict', target: `draft:${draftId}`, result: 'conflict', detail: { conflicts: blockingConflicts.map(item => item.type) } })
      return { ok: false, reason: 'conflict', conflicts: blockingConflicts, state: 'conflict' }
    }
    if (analysis.conflicts.some(item => item.type === 'duplicate')) {
      draft.state = 'confirmed'
      await writeFile(file, JSON.stringify(draft, null, 2) + '\n', 'utf8')
      store?.audit?.({ actor, action: 'knowledge-confirm', target: `draft:${draftId}`, result: 'noop-duplicate' })
      return { ok: true, decision: 'confirm', state: 'confirmed', noop: true }
    }
    const target = analysis.file
    await mkdir(path.dirname(target), { recursive: true })
    // history snapshot
    const historyDir = tenantPath(tenantRoot, tenantId, 'knowledge', '.history')
    await mkdir(historyDir, { recursive: true })
    try {
      await copyFile(target, path.join(historyDir, `${path.basename(target)}.${Date.now()}.yml`))
    } catch { /* first write */ }
    let output
    if (draft.kind === 'metric-contract') {
      const doc = analysis.existingDoc ?? { tenant: tenantId, contracts: [] }
      const contracts = doc.contracts ?? []
      const index = contracts.findIndex(item => item.key === (analysis.incoming.key ?? draft.key))
      if (index >= 0) contracts[index] = analysis.incoming
      else contracts.push(analysis.incoming)
      output = stringifyYaml({ ...doc, contracts })
    } else if (draft.kind === 'business-rule') {
      const doc = analysis.existingDoc ?? { rules: [] }
      const rules = doc.rules ?? []
      const index = rules.findIndex(item => item.id === (analysis.incoming.id ?? draft.key))
      if (index >= 0) rules[index] = analysis.incoming
      else rules.push(analysis.incoming)
      output = stringifyYaml({ ...doc, rules })
    } else if (draft.kind === 'movement-profile') {
      output = draft.content.endsWith('\n') ? draft.content : `${draft.content}\n`
    } else if (draft.kind === 'analysis-theme') {
      const doc = analysis.existingDoc ?? { schema_version: 1, themes: [] }
      const themes = doc.themes ?? []
      const index = themes.findIndex(item => item.id === (analysis.incoming.id ?? draft.key))
      if (index >= 0) themes[index] = analysis.incoming
      else themes.push(analysis.incoming)
      output = stringifyYaml({ ...doc, themes })
    } else if (draft.kind === 'analysis-method') {
      const doc = analysis.existingDoc ?? { schema_version: 1, methods: [] }
      const methods = doc.methods ?? []
      const index = methods.findIndex(item => item.id === (analysis.incoming.id ?? draft.key))
      if (index >= 0) methods[index] = analysis.incoming
      else methods.push(analysis.incoming)
      output = stringifyYaml({ ...doc, methods })
    } else if (draft.kind === 'entity') {
      const doc = analysis.existingDoc ?? { entities: [] }
      const entities = doc.entities ?? []
      const index = entities.findIndex(item => item.id === (analysis.incoming.id ?? draft.key))
      if (index >= 0) entities[index] = analysis.incoming
      else entities.push(analysis.incoming)
      output = stringifyYaml({ ...doc, entities })
    } else if (draft.kind === 'entity-relationship') {
      const doc = analysis.existingDoc ?? { relationships: [] }
      const relationships = doc.relationships ?? []
      const index = relationships.findIndex(item => item.id === (analysis.incoming.id ?? draft.key))
      if (index >= 0) relationships[index] = analysis.incoming
      else relationships.push(analysis.incoming)
      output = stringifyYaml({ ...doc, relationships })
    } else {
      output = draft.content.endsWith('\n') ? draft.content : `${draft.content}\n`
    }
    const tmp = `${target}.tmp-${process.pid}`
    await writeFile(tmp, output, 'utf8')
    await rename(tmp, target)
    draft.state = 'confirmed'
    draft.review = { actor, reason: reason ?? null, at: new Date().toISOString(), forced: Boolean(force) }
    await writeFile(file, JSON.stringify(draft, null, 2) + '\n', 'utf8')
    store?.audit?.({ actor, action: 'knowledge-confirm', target: `draft:${draftId}`, result: 'confirmed', detail: { kind: draft.kind, file: analysis.rel } })
    return { ok: true, decision: 'confirm', state: 'confirmed', file: analysis.rel }
  })
}

export { tenantLayout }
