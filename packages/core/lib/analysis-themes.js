/**
 * Analysis theme & method catalog (knowledge plane, `knowledge/themes/`).
 *
 * Themes are business analysis scenarios; methods are reusable analysis logics
 * (for example 异常归因分析). Themes reference methods by id and methods list
 * the themes that use them. Both live as YAML in the tenant knowledge plane so
 * every agent reads the same catalog. The standalone `themes` module owns the
 * catalog audit and daily report; reads stay available even when it is disabled.
 */
import { mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { parseYaml } from './yaml.js'
import { resourcePath, tenantPath } from './paths.js'
import { instanceDir, listTenantIds } from './instance.js'

export const ANALYSIS_THEMES_FILE = 'knowledge/themes/analysis-themes.yml'
export const ANALYSIS_METHODS_FILE = 'knowledge/themes/analysis-methods.yml'

const DEFAULT_STRENGTH_LABELS = ['已验证', '初步判断', '需业务确认', '数据不足']

async function readCatalogDoc(tenantRoot, tenantId, rel, templateRel) {
  const candidates = [
    { file: tenantPath(tenantRoot, tenantId, rel), source: 'tenant' },
    { file: resourcePath('templates', 'tenant', templateRel), source: 'template' },
  ]
  for (const candidate of candidates) {
    try {
      const doc = parseYaml(await readFile(candidate.file, 'utf8'))
      if (doc && typeof doc === 'object') return { doc, source: candidate.source, file: candidate.file }
    } catch {
      // Try the next candidate (tenant file may not exist yet).
    }
  }
  return { doc: null, source: 'missing', file: null }
}

/**
 * Load the merged theme/method catalog for one tenant, with coverage gaps.
 * Missing tenant files fall back to the bundled template so read-only agents
 * still see the catalog, but `sources` records where each part came from.
 */
export async function loadAnalysisCatalog(tenantRoot, tenantId) {
  const themesResult = await readCatalogDoc(
    tenantRoot, tenantId, ANALYSIS_THEMES_FILE, 'knowledge/themes/analysis-themes.yml',
  )
  const methodsResult = await readCatalogDoc(
    tenantRoot, tenantId, ANALYSIS_METHODS_FILE, 'knowledge/themes/analysis-methods.yml',
  )
  const rawThemes = Array.isArray(themesResult.doc?.themes) ? themesResult.doc.themes : []
  const rawMethods = Array.isArray(methodsResult.doc?.methods) ? methodsResult.doc.methods : []
  const methodById = new Map(rawMethods.filter(item => item && item.id).map(item => [item.id, item]))
  const usedBy = new Map()
  const brokenRefs = []
  const themes = rawThemes.filter(item => item && item.id).map((theme) => {
    const methodIds = Array.isArray(theme.methods) ? theme.methods.filter(Boolean) : []
    const missing = methodIds.filter(id => !methodById.has(id))
    for (const id of methodIds) {
      if (!methodById.has(id)) {
        brokenRefs.push({ theme: theme.id, method: id })
        continue
      }
      if (!usedBy.has(id)) usedBy.set(id, [])
      usedBy.get(id).push(theme.id)
    }
    return {
      ...theme,
      methods: methodIds,
      method_names: methodIds.map(id => methodById.get(id)?.name ?? id),
      missing_methods: missing,
    }
  })
  const methods = rawMethods.filter(item => item && item.id).map(method => ({
    ...method,
    baseline: Boolean(method.baseline),
    used_by: usedBy.get(method.id) ?? [],
  }))
  const implemented = themes.filter(theme => theme.status === 'implemented')
  const planned = themes.filter(theme => theme.status !== 'implemented')
  const baselineMethods = methods.filter(method => method.baseline)
  const uncovered = methods.filter(method => !method.baseline && (usedBy.get(method.id) ?? []).length === 0)
  const catalog = {
    tenant: tenantId,
    themes,
    methods,
    strength_labels: Array.isArray(methodsResult.doc?.strength_labels)
      ? methodsResult.doc.strength_labels
      : DEFAULT_STRENGTH_LABELS,
    coverage: {
      total_themes: themes.length,
      implemented_themes: implemented.length,
      planned_themes: planned.length,
      total_methods: methods.length,
      uncovered_methods: uncovered.map(method => method.id),
      baseline_methods: baselineMethods.map(method => method.id),
      method_chain: baselineMethods
        .map(method => ({ id: method.id, code: method.code ?? null, name: method.name ?? method.id, stage: method.stage ?? null }))
        .sort((a, b) => (a.stage ?? 0) - (b.stage ?? 0)),
      broken_refs: brokenRefs,
      implemented_ids: implemented.map(theme => theme.id),
      planned_ids: planned.map(theme => theme.id),
    },
    sources: {
      themes: themesResult.source,
      methods: methodsResult.source,
      updated_at: themesResult.doc?.updated_at ?? null,
      schema_version: themesResult.doc?.schema_version ?? null,
    },
  }
  return catalog
}

/** List the tenant analysis themes (business analysis scenarios). */
export async function listAnalysisThemes(tenantRoot, tenantId, { status } = {}) {
  const catalog = await loadAnalysisCatalog(tenantRoot, tenantId)
  const themes = status ? catalog.themes.filter(theme => theme.status === status) : catalog.themes
  return {
    ok: true,
    tenant: catalog.tenant,
    source: catalog.sources.themes,
    updated_at: catalog.sources.updated_at,
    themes,
    coverage: catalog.coverage,
  }
}

/** List the tenant analysis methods (reusable analysis logics). */
export async function listAnalysisMethods(tenantRoot, tenantId, { id } = {}) {
  const catalog = await loadAnalysisCatalog(tenantRoot, tenantId)
  const methods = id ? catalog.methods.filter(method => method.id === id) : catalog.methods
  return {
    ok: true,
    tenant: catalog.tenant,
    source: catalog.sources.methods,
    strength_labels: catalog.strength_labels,
    methods,
    coverage: catalog.coverage,
  }
}

function themesSnapshotFile(tenantRoot, tenantId) {
  return path.join(instanceDir(tenantRoot), 'themes', `${tenantId}.json`)
}

function themesReportDir(tenantRoot) {
  return path.join(instanceDir(tenantRoot), 'reports', 'themes')
}

function localDate(now) {
  return now.toISOString().slice(0, 10)
}

function relPath(tenantRoot, file) {
  return path.relative(tenantRoot, file).split(path.sep).join('/')
}

function renderAuditReport({ tenantId, date, catalog }) {
  const coverage = catalog.coverage
  const lines = []
  lines.push(`# 主题与方法目录审计 · ${tenantId} · ${date}`)
  lines.push('')
  lines.push('## 概览')
  lines.push('')
  lines.push(`- 分析主题：${coverage.total_themes}（已落地 ${coverage.implemented_themes} / 规划 ${coverage.planned_themes}）`)
  lines.push(`- 分析方法：${coverage.total_methods}（基线方法 ${coverage.baseline_methods.length} / 未被主题引用 ${coverage.uncovered_methods.length}）`)
  if (coverage.method_chain.length > 0) {
    lines.push(`- 通用方法链：${coverage.method_chain.map(item => `${item.stage ?? '-'}. ${item.name}`).join(' → ')}`)
  }
  lines.push(`- 断链引用：${coverage.broken_refs.length}`)
  lines.push(`- 主题来源：${catalog.sources.themes}；方法来源：${catalog.sources.methods}`)
  lines.push('')
  lines.push('## 分析主题')
  lines.push('')
  if (catalog.themes.length === 0) lines.push('- （无；主题由租户按需登记）')
  for (const theme of catalog.themes) {
    const state = theme.status === 'implemented' ? '已落地' : '规划中'
    const methods = theme.method_names.length > 0 ? theme.method_names.join('、') : '-'
    lines.push(`- ${theme.code ?? '-'} ${theme.name ?? theme.id} · ${state} · 方法：${methods}`)
    if (theme.missing_methods.length > 0) lines.push(`  ⚠ 缺失方法引用：${theme.missing_methods.join(', ')}`)
  }
  lines.push('')
  lines.push('## 分析方法')
  lines.push('')
  if (catalog.methods.length === 0) lines.push('- （无）')
  for (const method of catalog.methods) {
    const used = method.used_by.length > 0 ? method.used_by.join(', ') : (method.baseline ? '基线方法（无主题引用亦不计缺口）' : '未被主题引用')
    const tag = method.baseline ? ` · 阶段 ${method.stage ?? '-'} · 基线` : ''
    lines.push(`- ${method.code ?? '-'} ${method.name ?? method.id}${tag} · 主题：${used}`)
  }
  lines.push('')
  lines.push('## 覆盖缺口')
  lines.push('')
  const gaps = []
  for (const theme of catalog.themes.filter(item => item.status !== 'implemented')) {
    gaps.push(`- 规划中主题 ${theme.code ?? '-'} ${theme.name ?? theme.id} 尚未落地`)
  }
  if (coverage.uncovered_methods.length > 0) gaps.push(`- 未被任何主题引用的非基线方法：${coverage.uncovered_methods.join(', ')}`)
  for (const ref of coverage.broken_refs) gaps.push(`- 主题 ${ref.theme} 引用了不存在的分析方法 ${ref.method}`)
  if (gaps.length === 0) lines.push('- （无）')
  else lines.push(...gaps)
  lines.push('')
  lines.push('> 本报告由 themes 模块每日目录审计生成；目录位于 knowledge/themes/，对所有 Agent 只读共享，维护权归 themes 模块。')
  lines.push('')
  return lines.join('\n')
}

async function writeAtomic(file, content) {
  await mkdir(path.dirname(file), { recursive: true })
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}`
  await writeFile(tmp, content, 'utf8')
  await rename(tmp, file)
}

/** Run the deterministic catalog audit for one tenant: snapshot + daily report. */
export async function auditThemesForTenant({ tenantRoot, tenantId, now = new Date() }) {
  const catalog = await loadAnalysisCatalog(tenantRoot, tenantId)
  const date = localDate(now)
  const snapshotFile = themesSnapshotFile(tenantRoot, tenantId)
  const snapshot = {
    schema_version: 1,
    tenant: tenantId,
    generated_at: now.toISOString(),
    themes: catalog.themes,
    implemented_themes: catalog.coverage.implemented_themes,
    planned_themes: catalog.coverage.planned_themes,
    methods: catalog.methods,
    uncovered_methods: catalog.coverage.uncovered_methods,
    baseline_methods: catalog.coverage.baseline_methods,
    method_chain: catalog.coverage.method_chain,
    broken_refs: catalog.coverage.broken_refs,
    sources: catalog.sources,
  }
  await writeAtomic(snapshotFile, JSON.stringify(snapshot, null, 2) + '\n')
  const reportFile = path.join(themesReportDir(tenantRoot), `${tenantId}-${date}.md`)
  await writeAtomic(reportFile, renderAuditReport({ tenantId, date, catalog }))
  const snapshotRel = relPath(tenantRoot, snapshotFile)
  const reportRel = relPath(tenantRoot, reportFile)
  const ok = catalog.coverage.broken_refs.length === 0
  return {
    ok,
    tenant: tenantId,
    summary: {
      tenant: tenantId,
      themes: catalog.coverage.total_themes,
      implemented_themes: catalog.coverage.implemented_themes,
      planned_themes: catalog.coverage.planned_themes,
      methods: catalog.coverage.total_methods,
      baseline_methods: catalog.coverage.baseline_methods.length,
      uncovered_methods: catalog.coverage.uncovered_methods.length,
      broken_refs: catalog.coverage.broken_refs.length,
      snapshot: snapshotRel,
      report: reportRel,
    },
    outputs: [snapshotRel, reportRel],
    error: ok ? null : { code: 'catalog-broken-ref', count: catalog.coverage.broken_refs.length },
  }
}

/** Run the themes catalog audit for one tenant or every initialized tenant. */
export async function runThemesAudit({ tenantRoot, now = new Date(), tenant } = {}) {
  const tenants = tenant ? [tenant] : await listTenantIds(tenantRoot)
  const perTenant = []
  for (const tenantId of tenants) {
    perTenant.push(await auditThemesForTenant({ tenantRoot, tenantId, now }))
  }
  const ok = perTenant.length > 0 && perTenant.every(item => item.ok)
  return {
    ok,
    summary: { tenants: perTenant.map(item => item.summary) },
    outputs: perTenant.flatMap(item => item.outputs),
    error: ok ? null : { code: 'themes-audit-failed', details: perTenant.filter(item => !item.ok).map(item => ({ tenant: item.tenant, error: item.error })) },
  }
}

/** Read the latest themes catalog audit snapshot, or null when none exists. */
export async function getThemeSnapshot(tenantRoot, tenantId) {
  try {
    return JSON.parse(await readFile(themesSnapshotFile(tenantRoot, tenantId), 'utf8'))
  } catch {
    return null
  }
}

/** Read daily themes catalog audit reports, newest first. */
export async function listThemeReports(tenantRoot, { tenantId, limit = 14 } = {}) {
  const dir = themesReportDir(tenantRoot)
  let names = []
  try {
    names = (await readdir(dir)).filter(name => name.endsWith('.md')).sort().reverse()
  } catch {
    return []
  }
  if (tenantId) names = names.filter(name => name.startsWith(`${tenantId}-`))
  const out = []
  for (const name of names.slice(0, limit)) {
    try {
      const content = await readFile(path.join(dir, name), 'utf8')
      const date = tenantId && name.startsWith(`${tenantId}-`) ? name.slice(tenantId.length + 1, -3) : name.replace(/\.md$/u, '')
      out.push({ name, date, content })
    } catch {
      // Skip unreadable report.
    }
  }
  return out
}
