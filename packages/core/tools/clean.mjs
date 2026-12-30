#!/usr/bin/env node
/**
 * Remove one tenant's data directory. Destructive and explicit: requires
 * --tenant <id> --confirm.
 *
 *   node packages/core/tools/clean.mjs --tenant acme --confirm [--root DIR]
 */
import { rm } from 'node:fs/promises'
import { resolveTenantRoot, tenantDir, assertTenantId } from '../lib/paths.js'

function arg(name) {
  const index = process.argv.indexOf(`--${name}`)
  return index >= 0 ? process.argv[index + 1] : undefined
}

const tenantId = arg('tenant')
if (!tenantId || !process.argv.includes('--confirm')) {
  console.error('usage: clean.mjs --tenant <id> --confirm [--root DIR]')
  process.exit(2)
}
const root = resolveTenantRoot(arg('root'))
const target = tenantDir(root, assertTenantId(tenantId))
await rm(target, { recursive: true, force: false })
console.log(JSON.stringify({ ok: true, removed: target }))
