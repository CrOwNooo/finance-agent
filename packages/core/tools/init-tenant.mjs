#!/usr/bin/env node
/**
 * Initialize a Finance Agent tenant directory.
 *
 *   node packages/core/tools/init-tenant.mjs --tenant acme [--root DIR]
 */
import { initTenant } from '../lib/tenant.js'
import { resolveTenantRoot, tenantLayout } from '../lib/paths.js'

function arg(name) {
  const index = process.argv.indexOf(`--${name}`)
  return index >= 0 ? process.argv[index + 1] : undefined
}

const tenantId = arg('tenant')
if (!tenantId) {
  console.error('usage: init-tenant.mjs --tenant <id> [--root DIR]')
  process.exit(2)
}
const root = resolveTenantRoot(arg('root'))
const result = await initTenant(root, tenantId)
console.log(JSON.stringify({ ok: true, tenant: tenantId, created: result.created, layout: tenantLayout(root, tenantId) }, null, 2))
