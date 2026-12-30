/**
 * Package resource and tenant data-root resolution.
 *
 * Rules (docs/11-packaging.md §3):
 * - Package resources (skills/templates/schemas) resolve from import.meta.url.
 * - Tenant data resolves from config.tenantRoot -> DSH_FINANCE_AGENT_HOME ->
 *   $DSH_HOME/finance-agent -> ~/.dsh/finance-agent.
 * - Every tenant path must stay inside its tenant directory.
 */
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/** Absolute directory of the @finance-agent/core package. */
export const packageDir = fileURLToPath(new URL('../', import.meta.url))

/** Resolve a resource shipped inside this package. */
export function resourcePath(...parts) {
  return path.join(packageDir, ...parts)
}

/** Tenant ids are lowercase slug segments; never a path. */
export const TENANT_ID = /^[a-z0-9][a-z0-9-]{0,62}$/

export class PathEscapeError extends Error {
  constructor(target) {
    super(`path escapes tenant root: ${String(target)}`)
    this.name = 'PathEscapeError'
  }
}

export function assertTenantId(tenantId) {
  if (typeof tenantId !== 'string' || !TENANT_ID.test(tenantId)) {
    throw new Error(`invalid tenant id: ${String(tenantId)}`)
  }
  return tenantId
}

/** Resolve the root directory that holds all tenant data. */
export function resolveTenantRoot(configRoot, env = process.env) {
  if (typeof configRoot === 'string' && configRoot.trim() !== '') return path.resolve(configRoot)
  if (env.DSH_FINANCE_AGENT_HOME) return path.resolve(env.DSH_FINANCE_AGENT_HOME)
  const dshHome = env.DSH_HOME || path.join(os.homedir(), '.dsh')
  return path.join(path.resolve(dshHome), 'finance-agent')
}

/** Resolve `target` under `root` and reject any escape (absolute or `..`). */
export function assertInside(root, target) {
  const base = path.resolve(root)
  const resolved = path.resolve(base, target)
  const rel = path.relative(base, resolved)
  if (rel === '') return resolved
  if (rel.startsWith('..') || path.isAbsolute(rel)) throw new PathEscapeError(target)
  return resolved
}

/** Absolute directory for one tenant. */
export function tenantDir(root, tenantId) {
  return assertInside(root, path.join('tenants', assertTenantId(tenantId)))
}

/** Resolve a path inside one tenant directory. */
export function tenantPath(root, tenantId, ...segments) {
  return assertInside(tenantDir(root, tenantId), path.join(...segments))
}

/** Canonical per-tenant directory layout. */
export function tenantLayout(root, tenantId) {
  const base = tenantDir(root, tenantId)
  return {
    root: base,
    manifest: path.join(base, 'manifest.yml'),
    knowledge: path.join(base, 'knowledge'),
    store: path.join(base, 'store.sqlite'),
    runs: path.join(base, 'runs'),
    artifacts: path.join(base, 'artifacts'),
    pending: path.join(base, 'pending'),
    feedback: path.join(base, 'feedback.jsonl'),
    requests: path.join(base, 'requests'),
  }
}
