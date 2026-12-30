/**
 * Quality gate DSL (docs/16-quality-gates.md).
 * Five checks: completeness / timeliness / variance / consistency / drift.
 * Cold start: no baseline -> structural check + seed, never silently pass
 * a baseline-dependent check as if it were compared.
 */
import { readFile } from 'node:fs/promises'
import { tableNameForTruth, quoteIdent, sha256 } from './store.js'
import { parseYaml } from './yaml.js'
import { monthOf, addMonths } from './movement.js'

function finite(value) {
  return typeof value === 'number' && Number.isFinite(value)
}

function tableRows(db, table) {
  return db.prepare(`SELECT * FROM ${quoteIdent(table)}`).all()
}

function contractSums(rows, contracts) {
  const byKey = new Map((contracts.contracts ?? []).map(c => [c.key, c]))
  const find = (role) => {
    const contract = byKey.get(role)
    if (!contract) return null
    const match = /SUM\(\s*([A-Za-z0-9_]+)\s*\)/iu.exec(contract.definition)
    if (!match) return null
    return { column: match[1], filters: (contract.filters ?? []).map(f => /^\s*([A-Za-z0-9_]+)\s*=\s*'([^']*)'\s*$/u.exec(f)).filter(Boolean) }
  }
  const revenue = find('metric.net_revenue')
  const cost = find('metric.net_cost')
  const monthRevenue = new Map()
  const monthCost = new Map()
  for (const row of rows) {
    const month = monthOf(row[contracts.periodField ?? ''])
    if (!month) continue
    const okRev = revenue && revenue.filters.every(m => String(row[m[1]] ?? '') === m[2])
    const okCost = cost && cost.filters.every(m => String(row[m[1]] ?? '') === m[2])
    if (okRev) monthRevenue.set(month, (monthRevenue.get(month) ?? 0) + Number(row[revenue.column] ?? 0))
    if (okCost) monthCost.set(month, (monthCost.get(month) ?? 0) + Number(row[cost.column] ?? 0))
  }
  return { monthRevenue, monthCost }
}

/**
 * Evaluate configured checks against a truth table.
 * @returns {{ passed: boolean, checks: Array<object> }}
 */
export async function evaluateGates({
  db, tenantRoot, tenantId, truthId, contracts, profile, checkNames, config = {}, store,
}) {
  const table = tableNameForTruth(truthId)
  const rows = tableRows(db, table)
  const checks = []
  const blocking = new Set(config.blocking ?? ['completeness', 'timeliness', 'variance', 'consistency'])

  const push = (name, passed, expected, actual, action, extra = {}) => {
    checks.push({ name, passed, blocking: blocking.has(name) && !passed, expected, actual, action, ...extra })
  }

  for (const name of checkNames) {
    if (name === 'completeness') {
      const threshold = config.completeness?.threshold ?? 0.9
      const baselineKey = `gate:completeness:${tenantId}:${truthId}`
      const baseline = store.getMeta(baselineKey)
      if (rows.length === 0) {
        push(name, false, `rows >= 1`, 'rows = 0', '检查抽取是否成功、文件是否为空')
      } else if (baseline === null) {
        store.setMeta(baselineKey, String(rows.length))
        push(name, true, 'cold start: seed baseline', `rows = ${rows.length}, baseline_seeded = ${rows.length}`, '基线已记录')
      } else {
        const expectedRows = Number(baseline) * threshold
        const passed = rows.length >= expectedRows
        push(name, passed, `rows >= ${Math.ceil(expectedRows)} (${threshold} × baseline ${baseline})`, `rows = ${rows.length}`, passed ? '无动作' : '对比上期行数，检查是否未落完或抽取失败')
        if (passed && rows.length > Number(baseline)) store.setMeta(baselineKey, String(rows.length))
      }
    } else if (name === 'timeliness') {
      const slaHours = config.timeliness?.sla_hours ?? 26
      const landedColumn = rows[0] && Object.keys(rows[0]).find(col => /landed|ingested|updated_at/iu.test(col))
      if (!landedColumn) {
        push(name, true, `now - landed_at <= ${slaHours}h`, 'no landed_at column (cold start)', '无落库时间字段，记 warn 不阻断', { warning: true })
      } else {
        const latest = rows.reduce((max, row) => (String(row[landedColumn]) > max ? String(row[landedColumn]) : max), '')
        const ageHours = (Date.now() - Date.parse(latest)) / 3600000
        const passed = Number.isFinite(ageHours) && ageHours <= slaHours
        push(name, passed, `age <= ${slaHours}h`, `age = ${Number.isFinite(ageHours) ? ageHours.toFixed(1) : 'invalid'}h (latest ${latest})`, passed ? '无动作' : '源数据超过 SLA，检查上游是否延迟')
      }
    } else if (name === 'variance') {
      const threshold = config.variance?.threshold ?? 0.2
      const periodField = profile?.source?.period_field ?? contracts?.periodField
      const sums = contracts ? contractSums(rows, { ...contracts, periodField }) : null
      if (!sums || sums.monthRevenue.size === 0) {
        push(name, true, `|ΔR/R0| <= ${threshold}`, 'no revenue contract / no period data (cold start)', '跳过 variance（冷启动）', { warning: true })
      } else {
        const months = [...sums.monthRevenue.keys()].sort()
        const latest = months[months.length - 1]
        const prev = addMonths(latest, -1)
        const r1 = sums.monthRevenue.get(latest) ?? 0
        const r0 = sums.monthRevenue.get(prev) ?? 0
        const c1 = sums.monthCost.get(latest) ?? 0
        const c0 = sums.monthCost.get(prev) ?? 0
        const revRatio = r0 > 0 ? r1 / r0 : 1
        const costRatio = c0 > 0 ? c1 / c0 : 1
        const revDrop = Math.abs(1 - revRatio)
        const costDrop = Math.abs(1 - costRatio)
        // Flag "revenue collapsed while cost unchanged" = incomplete load.
        const collapsed = revDrop > threshold && costDrop < threshold / 2
        const passed = !collapsed
        const partialMonth = revRatio < (profile?.comparison?.anchor?.rev_ratio_min ?? 0.8)
        push(name, passed,
          `|ΔR/R0| <= ${threshold} or cost also drops`,
          `${latest}: rev ${r1.toFixed(2)} vs ${prev} ${r0.toFixed(2)} (ratio ${revRatio.toFixed(3)}); cost ratio ${costRatio.toFixed(3)}${partialMonth ? '; latest month looks incomplete' : ''}`,
          passed ? (partialMonth ? '最新月疑似未落完（锚点规则会自动回落），无需阻断' : '无动作') : '收入骤降而成本未降：检查源数据是否未落完',
          { warning: passed && partialMonth })
      }
    } else if (name === 'consistency') {
      const problems = []
      if (rows.length === 0) problems.push('no rows')
      const contractColumns = (contracts?.contracts ?? [])
        .map(contract => /SUM\(\s*([A-Za-z0-9_]+)\s*\)/iu.exec(contract.definition ?? '')?.[1])
        .filter(Boolean)
      const numericColumns = contractColumns.length > 0
        ? [...new Set(contractColumns)]
        : Object.keys(rows[0] ?? {}).filter(col => /(_usd|_cny|_amount)$|^(revenue|cost|cogs|units|qty)$/iu.test(col))
      for (const row of rows) {
        for (const col of numericColumns) {
          const value = row[col]
          if (value !== null && value !== '' && !finite(Number(value))) problems.push(`${col} non-numeric`)
        }
      }
      const passed = problems.length === 0
      push(name, passed, 'numeric metric columns finite, rows > 0', problems.length ? problems.slice(0, 3).join('; ') : `rows = ${rows.length}, numeric columns = ${numericColumns.length}`, passed ? '无动作' : '修复脏数据后重跑')
    } else if (name === 'drift') {
      let hash = null
      if (contracts) hash = sha256(JSON.stringify(contracts.contracts ?? []))
      const key = `gate:drift:${tenantId}:${truthId}`
      const stored = store.getMeta(key)
      if (hash === null) {
        push(name, true, 'contract hash unchanged', 'no contracts configured', '无契约可对比')
      } else if (stored === null) {
        store.setMeta(key, hash)
        push(name, true, 'cold start: seed contract hash', `seeded ${hash.slice(0, 12)}`, '已记录契约快照')
      } else {
        const passed = stored === hash
        push(name, passed, `contract hash ${stored.slice(0, 12)}`, `current ${hash.slice(0, 12)}`, passed ? '无动作' : '契约 SQL 已漂移：核对后重跑受影响主题（标注，不阻断）')
      }
    } else {
      push(name, false, 'known check', `unknown check ${name}`, '检查管道声明')
    }
  }
  const passed = checks.every(check => check.passed || !check.blocking)
  return { passed, checks }
}
