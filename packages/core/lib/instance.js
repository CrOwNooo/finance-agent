/**
 * Instance-level agent module registry.
 *
 * A Finance Agent instance is one tenant data root (`$DSH_HOME/finance-agent`)
 * containing several independently toggleable agent modules and their shared
 * deterministic runtime state under `instance/`.
 *
 * Layout:
 *   <tenantRoot>/instance/agents.yml           module registry (enabled + schedule)
 *   <tenantRoot>/instance/runs/<run_id>.json   agent run ledger
 *   <tenantRoot>/instance/reviews/<date>.json  review agent verdicts
 *   <tenantRoot>/instance/governance/<tenant>.json
 *   <tenantRoot>/instance/reports/knowledge/<tenant>-<date>.md
 *   <tenantRoot>/instance/themes/<tenant>.json               themes catalog audit snapshot
 *   <tenantRoot>/instance/reports/themes/<tenant>-<date>.md   themes catalog daily report
 *   <tenantRoot>/instance/rsi/sessions/<session>.jsonl   captured session events
 *   <tenantRoot>/instance/rsi/requirements/<date>.jsonl  user requirements
 *   <tenantRoot>/instance/rsi/summary/<date>.json        daily RSI usage summary
 *   <tenantRoot>/instance/rsi/proposals/<date>.json      self-reinforcement proposals
 *   <tenantRoot>/instance/scheduler-state.json scheduler dedupe state
 */
import { mkdir, readdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { parseYaml, stringifyYaml } from './yaml.js'
import { assertInside, assertTenantId, TENANT_ID } from './paths.js'

export const INSTANCE_SCHEMA_VERSION = 1

/** Default module roster. Schedule times are local to the instance timezone. */
export const DEFAULT_MODULES = [
  {
    id: 'data',
    preset: 'finance-data',
    name: '数据 Agent',
    description: '抽取、清洗、Golden Truth、质量门与指标表管道',
    enabled: true,
    schedule: { enabled: true, time: '06:00' },
  },
  {
    id: 'analyst',
    preset: 'finance-analyst',
    name: '财务分析 Agent',
    description: '读契约、取数、移动分析与报告',
    enabled: true,
    schedule: { enabled: true, time: '06:30' },
  },
  {
    id: 'governance',
    preset: 'finance-governance',
    name: '治理 Agent',
    description: '每日治理审计，刷新质量门/反馈/工单/成本看板',
    enabled: true,
    schedule: { enabled: true, time: '07:00' },
  },
  {
    id: 'knowledge',
    preset: 'finance-knowledge',
    name: '知识整理 Agent',
    description: '每日整理业务实体与关系图谱，校验引用与冲突并输出知识图谱整理日志',
    enabled: true,
    schedule: { enabled: true, time: '07:30' },
  },
  {
    id: 'review',
    preset: 'finance-review',
    name: '复核 Agent',
    description: '每日复核调度任务执行情况，异常时自动补跑',
    enabled: true,
    schedule: { enabled: true, time: '08:00' },
  },
  {
    id: 'themes',
    preset: 'finance-themes',
    name: '分析主题与方法 Agent',
    description: '维护分析主题与分析方法目录：引用校验、覆盖缺口与每日目录审计',
    enabled: true,
    schedule: { enabled: true, time: '08:15' },
  },
  {
    id: 'rsi',
    preset: 'finance-rsi',
    name: '自我强化 Agent',
    description: '每日总结用户需求、会话与各 Agent 的 Skill/工具使用，输出自我强化建议',
    enabled: true,
    schedule: { enabled: true, time: '08:30' },
  },
]

export const MODULE_IDS = DEFAULT_MODULES.map(module => module.id)

export function instanceDir(tenantRoot) {
  return assertInside(tenantRoot, 'instance')
}

export function instanceConfigPath(tenantRoot) {
  return path.join(instanceDir(tenantRoot), 'agents.yml')
}

export function schedulerStatePath(tenantRoot) {
  return path.join(instanceDir(tenantRoot), 'scheduler-state.json')
}

export function reviewsDir(tenantRoot) {
  return path.join(instanceDir(tenantRoot), 'reviews')
}

export function governanceDir(tenantRoot) {
  return path.join(instanceDir(tenantRoot), 'governance')
}

export function reportsDir(tenantRoot, kind) {
  return path.join(instanceDir(tenantRoot), 'reports', kind)
}

function normalizeTime(value, fallback) {
  return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/u.test(value) ? value : fallback
}

function normalizeModule(raw, base) {
  const schedule = raw?.schedule && typeof raw.schedule === 'object' ? raw.schedule : {}
  return {
    id: base.id,
    preset: raw?.preset ?? base.preset,
    name: raw?.name ?? base.name,
    description: raw?.description ?? base.description,
    enabled: raw?.enabled === undefined ? base.enabled : Boolean(raw.enabled),
    schedule: {
      enabled: schedule.enabled === undefined ? base.schedule.enabled : Boolean(schedule.enabled),
      time: normalizeTime(schedule.time, base.schedule.time),
    },
  }
}

function normalizeConfig(raw) {
  const list = Array.isArray(raw?.agents) ? raw.agents : []
  const byId = new Map()
  for (const item of list) {
    if (item && typeof item.id === 'string') byId.set(item.id, item)
  }
  const agents = DEFAULT_MODULES.map(base => normalizeModule(byId.get(base.id), base))
  for (const item of list) {
    if (item && typeof item.id === 'string' && !DEFAULT_MODULES.some(base => base.id === item.id)) {
      agents.push(normalizeModule(item, {
        id: item.id,
        preset: item.preset ?? `finance-${item.id}`,
        name: item.name ?? item.id,
        description: item.description ?? '',
        enabled: item.enabled === undefined ? true : Boolean(item.enabled),
        schedule: { enabled: false, time: '09:00' },
      }))
    }
  }
  return {
    schema_version: INSTANCE_SCHEMA_VERSION,
    timezone: typeof raw?.timezone === 'string' && raw.timezone.trim() !== '' ? raw.timezone.trim() : 'Asia/Shanghai',
    default_tenant: typeof raw?.default_tenant === 'string' && raw.default_tenant !== '' ? raw.default_tenant : null,
    agents,
  }
}

async function exists(file) {
  try {
    await stat(file)
    return true
  } catch {
    return false
  }
}

/** List initialized tenant ids under the instance root. */
export async function listTenantIds(tenantRoot) {
  const base = path.join(tenantRoot, 'tenants')
  let entries = []
  try {
    entries = await readdir(base, { withFileTypes: true })
  } catch {
    return []
  }
  const ids = []
  for (const entry of entries) {
    if (!entry.isDirectory() || !TENANT_ID.test(entry.name)) continue
    if (await exists(path.join(base, entry.name, 'manifest.yml'))) ids.push(entry.name)
  }
  return ids.sort()
}

/** Load the instance config, filling defaults for missing modules/fields. */
export async function loadInstance(tenantRoot) {
  let raw = null
  try {
    raw = parseYaml(await readFile(instanceConfigPath(tenantRoot), 'utf8'))
  } catch {
    raw = null
  }
  return normalizeConfig(raw)
}

async function writeAtomic(file, content) {
  await mkdir(path.dirname(file), { recursive: true })
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}`
  await writeFile(tmp, content, 'utf8')
  await rename(tmp, file)
}

/** Ensure the instance directory and registry exist; set the default tenant when known. */
export async function ensureInstance(tenantRoot, { defaultTenant } = {}) {
  await mkdir(instanceDir(tenantRoot), { recursive: true })
  const file = instanceConfigPath(tenantRoot)
  let created = false
  let config
  if (!(await exists(file))) {
    config = normalizeConfig(null)
    created = true
  } else {
    config = await loadInstance(tenantRoot)
  }
  if (defaultTenant) assertTenantId(defaultTenant)
  if (!config.default_tenant && defaultTenant) {
    config.default_tenant = defaultTenant
    created = true
  }
  if (!config.default_tenant) {
    const tenants = await listTenantIds(tenantRoot)
    if (tenants.length > 0) {
      config.default_tenant = tenants[0]
      created = true
    }
  }
  if (created) await writeAtomic(file, stringifyYaml(config) + '\n')
  return config
}

export async function saveInstance(tenantRoot, config) {
  const normalized = normalizeConfig(config)
  await writeAtomic(instanceConfigPath(tenantRoot), stringifyYaml(normalized) + '\n')
  return normalized
}

/** Resolve the default tenant for instance-scoped requests. */
export async function resolveDefaultTenant(tenantRoot, config) {
  const tenants = await listTenantIds(tenantRoot)
  const preferred = config?.default_tenant
  if (preferred && tenants.includes(preferred)) return preferred
  return tenants[0] ?? null
}

/** Update one module's name/description/enabled/schedule. */
export async function updateModule(tenantRoot, moduleId, patch = {}) {
  const config = await ensureInstance(tenantRoot)
  const module = config.agents.find(item => item.id === moduleId || item.preset === moduleId)
  if (!module) throw Object.assign(new Error(`unknown finance agent module: ${moduleId}`), { code: 'module-not-found' })
  if (patch.enabled !== undefined) module.enabled = Boolean(patch.enabled)
  if (typeof patch.name === 'string' && patch.name.trim() !== '') module.name = patch.name.trim()
  if (typeof patch.description === 'string') module.description = patch.description
  if (patch.schedule && typeof patch.schedule === 'object') {
    if (patch.schedule.enabled !== undefined) module.schedule.enabled = Boolean(patch.schedule.enabled)
    if (patch.schedule.time !== undefined) {
      if (!/^([01]\d|2[0-3]):[0-5]\d$/u.test(String(patch.schedule.time))) {
        throw Object.assign(new Error('schedule.time must be HH:MM'), { code: 'invalid-schedule-time' })
      }
      module.schedule.time = String(patch.schedule.time)
    }
  }
  const saved = await saveInstance(tenantRoot, config)
  return saved.agents.find(item => item.id === module.id)
}

/** Find one module by module id or preset id. */
export async function getModule(tenantRoot, idOrPreset) {
  const config = await ensureInstance(tenantRoot)
  return config.agents.find(item => item.id === idOrPreset || item.preset === idOrPreset) ?? null
}

export { normalizeConfig }
