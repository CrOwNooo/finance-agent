#!/usr/bin/env node
/**
 * Re-render markdown + HTML from an existing movement result JSON.
 *
 *   node packages/core/tools/render-report.mjs --tenant acme --anchor 2026-10 [--root DIR]
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { parseYaml } from '../lib/yaml.js'
import { renderMovementHtml, renderMovementMarkdown } from '../lib/render.js'
import { resolveTenantRoot, tenantPath } from '../lib/paths.js'

function arg(name) {
  const index = process.argv.indexOf(`--${name}`)
  return index >= 0 ? process.argv[index + 1] : undefined
}

const tenantId = arg('tenant')
const anchor = arg('anchor')
if (!tenantId || !anchor) {
  console.error('usage: render-report.mjs --tenant <id> --anchor YYYY-MM [--root DIR]')
  process.exit(2)
}
const root = resolveTenantRoot(arg('root'))
const dir = tenantPath(root, tenantId, 'artifacts', 'movement', tenantId, anchor)
const result = JSON.parse(await readFile(path.join(dir, 'result.json'), 'utf8'))
const profile = parseYaml(await readFile(tenantPath(root, tenantId, 'knowledge', 'themes', 'movement-analysis', `${tenantId}.yml`), 'utf8'))
await mkdir(dir, { recursive: true })
for (const [name, content] of [['report.md', renderMovementMarkdown(result, profile)], ['index.html', renderMovementHtml(result, profile)]]) {
  const tmp = path.join(dir, `${name}.tmp-${process.pid}`)
  await writeFile(tmp, content, 'utf8')
  await rename(tmp, path.join(dir, name))
}
console.log(JSON.stringify({ ok: true, files: { markdown: path.join(dir, 'report.md'), html: path.join(dir, 'index.html') } }, null, 2))
