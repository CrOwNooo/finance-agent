/**
 * First-run tenant initialization. Idempotent: existing files are never overwritten.
 */
import { cp, mkdir, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { assertTenantId, resourcePath, tenantLayout } from './paths.js'

const DEFAULT_MANIFEST = (tenantId) => `schema_version: 1
tenant: ${tenantId}
created_at: ${new Date().toISOString()}
writeback: []          # 受管回写通道白名单；空 = 完全只读
pii_policy: mask
`

async function exists(file) {
  try {
    await stat(file)
    return true
  } catch {
    return false
  }
}

/**
 * Create the tenant directory layout and a default manifest.
 * @returns {Promise<{ root: string, created: boolean, layout: object }>}
 */
export async function initTenant(tenantRoot, tenantId, { templateDir = resourcePath('templates', 'tenant') } = {}) {
  assertTenantId(tenantId)
  const layout = tenantLayout(tenantRoot, tenantId)
  const created = !(await exists(layout.root))
  for (const dir of [layout.root, layout.knowledge, layout.runs, layout.artifacts, layout.pending, layout.requests]) {
    await mkdir(dir, { recursive: true })
  }
  if (!(await exists(layout.manifest))) {
    await writeFile(layout.manifest, DEFAULT_MANIFEST(tenantId), 'utf8')
  }
  const templateKnowledge = path.join(templateDir, 'knowledge')
  if (await exists(templateKnowledge)) {
    await cp(templateKnowledge, layout.knowledge, { recursive: true, force: false, errorOnExist: false })
  }
  return { root: layout.root, created, layout }
}
