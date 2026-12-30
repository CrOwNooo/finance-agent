/**
 * Knowledge plane read side (docs/05-knowledge-plane.md, docs/12-security.md §5).
 * Read is synchronous file access; pending/ drafts stay untrusted and are never
 * surfaced to ordinary agents before human confirmation.
 */
import { readdir, readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { assertInside, tenantDir } from './paths.js'

export class KnowledgePathError extends Error {
  constructor(target) {
    super(`knowledge path is not readable: ${String(target)}`)
    this.name = 'KnowledgePathError'
  }
}

const READABLE_ROOTS = new Set(['knowledge', 'pending'])

function normalizeRel(relPath, { allowPending = false } = {}) {
  if (typeof relPath !== 'string' || relPath === '' || path.isAbsolute(relPath)) throw new KnowledgePathError(relPath)
  const normalized = path.normalize(relPath).split(path.sep).join('/')
  const top = normalized.split('/')[0]
  if (normalized.startsWith('..') || !READABLE_ROOTS.has(top)) throw new KnowledgePathError(relPath)
  if (top === 'pending' && !allowPending) throw new KnowledgePathError(relPath)
  return normalized
}

/** List readable knowledge files (relative paths, sorted). */
export async function listKnowledge(tenantRoot, tenantId, { includePending = false } = {}) {
  const base = tenantDir(tenantRoot, tenantId)
  const out = []
  const walk = async (dir, prefix) => {
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name
      if (entry.isDirectory()) await walk(path.join(dir, entry.name), rel)
      else if (entry.isFile()) out.push(rel)
    }
  }
  await walk(path.join(base, 'knowledge'), 'knowledge')
  if (includePending) await walk(path.join(base, 'pending'), 'pending')
  return out.sort()
}

/** Read one knowledge file; rejects path escapes, pending drafts (unless explicitly allowed) and symlinks leaving the tenant. */
export async function readKnowledge(tenantRoot, tenantId, relPath, options = {}) {
  const normalized = normalizeRel(relPath, options)
  const base = tenantDir(tenantRoot, tenantId)
  const target = assertInside(base, normalized)
  let info
  try {
    info = await stat(target)
  } catch {
    throw new KnowledgePathError(relPath)
  }
  if (!info.isFile()) throw new KnowledgePathError(relPath)
  return readFile(target, 'utf8')
}
