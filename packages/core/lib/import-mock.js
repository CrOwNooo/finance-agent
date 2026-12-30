/**
 * Import a CSV source plus its movement profile and metric contracts into a
 * tenant directory. Shared by the import-mock CLI and the bootstrap CLI.
 */
import { copyFile, mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { initTenant } from './tenant.js'
import { tenantLayout } from './paths.js'

export class ImportError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'ImportError'
    this.code = code
  }
}

async function requireFile(file, label) {
  try {
    await stat(file)
  } catch {
    throw new ImportError('missing-file', `missing ${label}: ${file}`)
  }
}

export async function importMockSource({ tenantRoot, tenantId, source, profile, contracts }) {
  await requireFile(source, 'source')
  await requireFile(profile, 'profile')
  await requireFile(contracts, 'contracts')

  const { layout } = await initTenant(tenantRoot, tenantId)

  const profileText = await readFile(profile, 'utf8')
  if (!/^schema_version:\s*1\s*$/mu.test(profileText)) {
    throw new ImportError('profile-invalid', `profile ${profile} does not declare schema_version: 1`)
  }
  const declaredTenant = /^tenant:\s*(\S+)\s*$/mu.exec(profileText)?.[1]
  if (declaredTenant && declaredTenant !== tenantId) {
    throw new ImportError('tenant-mismatch', `profile tenant "${declaredTenant}" does not match --tenant "${tenantId}"`)
  }

  const rawDir = path.join(layout.artifacts, 'raw')
  await mkdir(rawDir, { recursive: true })
  const rawTarget = path.join(rawDir, path.basename(source))
  await copyFile(source, rawTarget)

  const profileTarget = path.join(layout.knowledge, 'themes', 'movement-analysis', `${tenantId}.yml`)
  await mkdir(path.dirname(profileTarget), { recursive: true })
  await copyFile(profile, profileTarget)

  const contractTarget = path.join(layout.knowledge, 'metrics', `${tenantId}-contracts.yml`)
  await mkdir(path.dirname(contractTarget), { recursive: true })
  await copyFile(contracts, contractTarget)

  const truthId = `gt.${path.basename(source, path.extname(source))}`
  const registryPath = path.join(layout.knowledge, 'golden-truth.yml')
  let registry
  try {
    registry = await readFile(registryPath, 'utf8')
  } catch {
    registry = 'truths: []\n'
  }
  const entry = `  - truth_id: ${truthId}\n    source: ${path.basename(source)}\n    trust_level: raw\n    owner: data-agent\n`
  if (!registry.includes(`truth_id: ${truthId}`)) {
    registry = registry.replace(/^truths:\s*\[\]\s*$/mu, 'truths:')
    registry = registry.trimEnd() + '\n' + entry
    await writeFile(registryPath, registry, 'utf8')
  }

  return {
    ok: true,
    tenant: tenantId,
    golden_truth: truthId,
    files: { raw: rawTarget, profile: profileTarget, contracts: contractTarget, registry: registryPath },
  }
}
