/**
 * Entity graph matching (ADR-0003, docs/17-knowledge-write.md §6).
 */
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { parseYaml } from './yaml.js'
import { tenantPath } from './paths.js'

export function normalizeEntityName(value) {
  return String(value ?? '')
    .normalize('NFKC')
    .replace(/\s+/gu, ' ')
    .trim()
    .toLowerCase()
}

export async function loadEntities(tenantRoot, tenantId) {
  const dir = tenantPath(tenantRoot, tenantId, 'knowledge', 'entities')
  const entities = []
  let names = []
  try {
    names = (await readdir(dir)).filter(name => name.endsWith('.yml'))
  } catch {
    return entities
  }
  for (const name of names.sort()) {
    try {
      const doc = parseYaml(await readFile(path.join(dir, name), 'utf8'))
      for (const entity of doc?.entities ?? []) entities.push(entity)
    } catch { /* skip unreadable file */ }
  }
  return entities
}

/** Load business entity relationships (`knowledge/entities/relationships.yml`). */
export async function loadRelationships(tenantRoot, tenantId) {
  const file = tenantPath(tenantRoot, tenantId, 'knowledge', 'entities', 'relationships.yml')
  try {
    const doc = parseYaml(await readFile(file, 'utf8'))
    return Array.isArray(doc?.relationships) ? doc.relationships.filter(item => item && item.id) : []
  } catch {
    return []
  }
}

/** Report relationship references that point at unknown entity ids. */
export function findUnresolvedRelationships(relationships, entities) {
  const ids = new Set((entities ?? []).map(entity => entity.id))
  const unresolved = []
  for (const relation of relationships ?? []) {
    if (!ids.has(relation.source)) unresolved.push({ id: relation.id, field: 'source', entity: relation.source ?? null })
    if (!ids.has(relation.target)) unresolved.push({ id: relation.id, field: 'target', entity: relation.target ?? null })
  }
  return unresolved
}

/**
 * Match a name against the entity graph.
 * Order: exact canonical/alias -> normalized -> alias normalized -> unresolved.
 */
export function matchEntity(name, entities) {
  const raw = String(name ?? '')
  const exactHits = entities.filter(entity => entity.canonical === raw || (entity.aliases ?? []).includes(raw))
  if (exactHits.length === 1) {
    return { matched: true, entity_id: exactHits[0].id, canonical: exactHits[0].canonical, matched_by: 'exact' }
  }
  if (exactHits.length > 1) {
    return { matched: false, reason: 'ambiguous-entity', name: raw, candidates: exactHits.map(entity => entity.id) }
  }
  const normalized = normalizeEntityName(raw)
  const hits = []
  for (const entity of entities) {
    if (normalizeEntityName(entity.canonical) === normalized) {
      hits.push({ entity, by: 'normalized' })
    } else if ((entity.aliases ?? []).some(alias => normalizeEntityName(alias) === normalized)) {
      hits.push({ entity, by: 'alias' })
    }
  }
  if (hits.length === 1) {
    const hit = hits[0]
    return { matched: true, entity_id: hit.entity.id, canonical: hit.entity.canonical, matched_by: hit.by }
  }
  if (hits.length > 1) {
    return { matched: false, reason: 'ambiguous-entity', name: raw, candidates: hits.map(hit => hit.entity.id) }
  }
  return { matched: false, reason: 'unresolved-entity', name: raw }
}
