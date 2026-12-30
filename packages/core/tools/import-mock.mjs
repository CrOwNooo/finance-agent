#!/usr/bin/env node
/**
 * Import a mock CSV source plus its movement profile and metric contracts into
 * a tenant directory.
 *
 *   node packages/core/tools/import-mock.mjs --tenant acme \
 *     --source mock-data/acme/settle_detail.csv \
 *     --profile mock-data/profiles/acme.yml \
 *     --contracts mock-data/acme/metric-contracts.yml [--root DIR]
 */
import { resolveTenantRoot } from '../lib/paths.js'
import { importMockSource } from '../lib/import-mock.js'

function arg(name) {
  const index = process.argv.indexOf(`--${name}`)
  return index >= 0 ? process.argv[index + 1] : undefined
}

const tenantId = arg('tenant')
const source = arg('source')
const profile = arg('profile')
const contracts = arg('contracts')
if (!tenantId || !source || !profile || !contracts) {
  console.error('usage: import-mock.mjs --tenant <id> --source <csv> --profile <yml> --contracts <yml> [--root DIR]')
  process.exit(2)
}
const root = resolveTenantRoot(arg('root'))
try {
  const result = await importMockSource({ tenantRoot: root, tenantId, source, profile, contracts })
  console.log(JSON.stringify(result, null, 2))
} catch (error) {
  console.error(error?.message ?? String(error))
  process.exitCode = error?.code === 'missing-file' ? 2 : 1
}
