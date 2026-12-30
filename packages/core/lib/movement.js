/**
 * Movement analysis kernel (docs/09-movement-analysis.md).
 *
 * Method fixed, dimensions configurable: revenue/gross-margin movement labels,
 * two effects, volume-price identity, three-layer GM decomposition, path
 * attribution templates and guards. Pure computation over fact rows; callers
 * load rows from the tenant Golden Truth table and write the result.
 */
import { canonicalJson } from './store.js'

const EPS = 1e-9

/* ────────────────────────────── month helpers ───────────────────────────── */

export function monthOf(value) {
  if (value === null || value === undefined) return null
  const match = /^(\d{4})-(\d{2})(?:-\d{2})?/u.exec(String(value).trim())
  if (!match) return null
  const month = Number(match[2])
  if (month < 1 || month > 12) return null
  return `${match[1]}-${match[2]}`
}

export function addMonths(ym, delta) {
  const [year, month] = ym.split('-').map(Number)
  const total = year * 12 + (month - 1) + delta
  const y = Math.floor(total / 12)
  const m = (total % 12) + 1
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}`
}

export function monthRange(from, to) {
  const out = []
  let cur = from
  while (cur <= to) {
    out.push(cur)
    cur = addMonths(cur, 1)
  }
  return out
}

function latestEndedMonth(now) {
  const d = now instanceof Date ? now : new Date(now)
  return addMonths(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`, -1)
}

function num(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0
  if (value === null || value === undefined || value === '') return 0
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : 0
}

function round(value, digits = 6) {
  if (value === null || value === undefined || !Number.isFinite(value)) return null
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

/* ───────────────────────────── validation ──────────────────────────────── */

export function validateProfile(profile, { contracts } = {}) {
  const errors = []
  const err = (code, path, message) => errors.push({ code, path, message })
  if (!profile || typeof profile !== 'object') return { ok: false, errors: [{ code: 'schema-invalid', path: '$', message: 'profile is not an object' }] }
  for (const block of ['theme', 'schema_version', 'version', 'tenant', 'source', 'metrics', 'comparison', 'dimensions', 'subject', 'segments', 'thresholds', 'guards', 'locale']) {
    if (profile[block] === undefined) err('schema-invalid', `$.${block}`, `missing required block ${block}`)
  }
  if (errors.length > 0) return { ok: false, errors }
  const dims = new Map()
  for (const [index, dim] of (profile.dimensions ?? []).entries()) {
    if (!dim.id) err('schema-invalid', `$.dimensions[${index}].id`, 'dimension id required')
    else if (dims.has(dim.id)) err('profile-semantic-invalid', `$.dimensions[${index}].id`, `duplicate dimension id ${dim.id}`)
    else dims.set(dim.id, dim)
    if (!dim.field && !dim.concat) err('schema-invalid', `$.dimensions[${index}]`, `dimension ${dim.id} needs field or concat`)
  }
  const checkDim = (id, path) => { if (!dims.has(id)) err('profile-reference-invalid', path, `unknown dimension ${id}`) }
  for (const [i, level] of (profile.subject?.levels ?? []).entries()) {
    if (!Array.isArray(level) || level.length === 0) err('schema-invalid', `$.subject.levels[${i}]`, 'level must be a non-empty list')
    else for (const id of level) checkDim(id, `$.subject.levels[${i}]`)
  }
  for (const id of profile.subject?.leaf ?? []) checkDim(id, '$.subject.leaf')
  checkDim(profile.segments?.key, '$.segments.key')
  const seen = new Map()
  for (const [group, values] of Object.entries(profile.segments?.mapping ?? {})) {
    for (const value of values) {
      if (seen.has(value)) err('profile-semantic-invalid', `$.segments.mapping.${group}`, `value ${value} mapped to both ${seen.get(value)} and ${group}`)
      seen.set(value, group)
    }
  }
  for (const group of Object.keys(profile.segments?.mapping ?? {})) {
    const path = profile.segments?.paths?.[group]
    if (!path) { err('profile-semantic-invalid', `$.segments.paths.${group}`, `segment ${group} has no path`); continue }
    if (!['volume_price', 'subscription', 'project'].includes(path.template)) err('profile-semantic-invalid', `$.segments.paths.${group}.template`, `unknown template ${path.template}`)
    for (const step of path.steps ?? []) checkDim(step, `$.segments.paths.${group}.steps`)
  }
  const bands = profile.thresholds?.bands ?? []
  for (let i = 1; i < bands.length; i += 1) {
    if (bands[i].min > bands[i - 1].min) err('profile-semantic-invalid', `$.thresholds.bands[${i}].min`, 'bands must be sorted by min descending')
  }
  if (!(profile.guards?.closure_tolerance_pp > 0)) err('profile-semantic-invalid', '$.guards.closure_tolerance_pp', 'closure_tolerance_pp must be positive')
  if (!(profile.guards?.closure_tolerance_amount > 0)) err('profile-semantic-invalid', '$.guards.closure_tolerance_amount', 'closure_tolerance_amount must be positive')
  if (contracts) {
    const keys = new Set((contracts.contracts ?? []).map(contract => contract.key))
    for (const role of ['revenue', 'cost', 'qty']) {
      const ref = profile.metrics?.[role]
      if (ref && !keys.has(ref.contract)) err('contract-missing', `$.metrics.${role}.contract`, `contract ${ref.contract} not found`)
    }
  }
  return { ok: errors.length === 0, errors }
}

/* ───────────────────────────── contracts ───────────────────────────────── */

function parseContract(contract) {
  if (!contract) return null
  const match = /^\s*SUM\(\s*([A-Za-z0-9_]+)\s*\)\s*$/iu.exec(contract.definition ?? '')
  if (!match) throw new Error(`contract ${contract.key}: unsupported definition ${contract.definition}`)
  const filters = (contract.filters ?? []).map((filter) => {
    const parsed = /^\s*([A-Za-z0-9_]+)\s*(=|!=)\s*'([^']*)'\s*$/u.exec(String(filter))
    if (!parsed) throw new Error(`contract ${contract.key}: unsupported filter ${filter}`)
    return { column: parsed[1], op: parsed[2], value: parsed[3] }
  })
  return { key: contract.key, version: contract.version, column: match[1], filters }
}

function matches(contract, row) {
  for (const filter of contract.filters) {
    const value = row[filter.column] === null || row[filter.column] === undefined ? '' : String(row[filter.column])
    if (filter.op === '=' && value !== filter.value) return false
    if (filter.op === '!=' && value === filter.value) return false
  }
  return true
}

/* ───────────────────────────── fact model ──────────────────────────────── */

function dimensionValue(dim, row) {
  let raw
  if (dim.field) raw = row[dim.field]
  else if (dim.concat) {
    raw = dim.concat.map((part) => {
      if (Object.prototype.hasOwnProperty.call(row, part)) return row[part] ?? ''
      return part
    }).join('')
  } else raw = ''
  const text = raw === null || raw === undefined ? '' : String(raw).trim()
  return text === '' ? dim.null_label : text
}

export function buildFacts(profile, contracts, rows) {
  const byKey = new Map((contracts.contracts ?? []).map(contract => [contract.key, contract]))
  const revenue = parseContract(byKey.get(profile.metrics.revenue.contract))
  const cost = parseContract(byKey.get(profile.metrics.cost.contract))
  const qty = profile.metrics.qty ? parseContract(byKey.get(profile.metrics.qty.contract)) : null
  const periodField = profile.source.period_field
  const facts = []
  for (const row of rows) {
    const period = monthOf(row[periodField])
    if (!period) continue
    const dims = {}
    for (const dim of profile.dimensions) dims[dim.id] = dimensionValue(dim, row)
    facts.push({
      period,
      dims,
      rev: matches(revenue, row) ? num(row[revenue.column]) : 0,
      cost: matches(cost, row) ? num(row[cost.column]) : 0,
      qty: qty && matches(qty, row) ? num(row[qty.column]) : 0,
      row,
    })
  }
  return facts
}

/* ───────────────────────────── anchor ──────────────────────────────────── */

function revenueByMonth(facts) {
  const map = new Map()
  for (const fact of facts) map.set(fact.period, (map.get(fact.period) ?? 0) + fact.rev)
  return map
}

function isComplete(monthRevenue, month) {
  const current = monthRevenue.get(month) ?? 0
  const prev = monthRevenue.get(addMonths(month, -1)) ?? 0
  if (current <= 0) return false
  if (prev <= 0) return true
  return current / prev >= 0.8
}

export function selectAnchor(profile, facts, { now = new Date(), anchor, base } = {}) {
  const monthRevenue = revenueByMonth(facts)
  const ratioMin = profile.comparison.anchor.rev_ratio_min ?? 0.8
  const scan = profile.comparison.anchor.scan_months ?? 6
  const complete = (month) => {
    const current = monthRevenue.get(month) ?? 0
    const prev = monthRevenue.get(addMonths(month, -1)) ?? 0
    if (current <= 0) return false
    if (prev <= 0) return true
    return current / prev >= ratioMin
  }
  let chosenAnchor = anchor ?? null
  if (!chosenAnchor) {
    let cursor = latestEndedMonth(now)
    for (let i = 0; i <= scan; i += 1) {
      if (complete(cursor)) { chosenAnchor = cursor; break }
      cursor = addMonths(cursor, -1)
    }
    if (!chosenAnchor) {
      const months = [...monthRevenue.keys()].sort()
      chosenAnchor = months[months.length - 1] ?? null
    }
  }
  let chosenBase = base ?? null
  if (!chosenBase && chosenAnchor) {
    let cursor = addMonths(chosenAnchor, -1)
    for (let i = 0; i < scan; i += 1) {
      if (complete(cursor)) { chosenBase = cursor; break }
      cursor = addMonths(cursor, -1)
    }
    if (!chosenBase) chosenBase = addMonths(chosenAnchor, -1)
  }
  return { anchor: chosenAnchor, base: chosenBase, monthRevenue, isComplete: complete }
}

/* ───────────────────────────── metrics ─────────────────────────────────── */

function gmOf(rev, cost) {
  if (Math.abs(rev) < EPS) return null
  return (rev - cost) / rev
}

export function labelFor(r1, r0, gm1, gm0, dR) {
  if (r1 <= 0 && r0 <= 0) return '无收入'
  if (r1 <= 0 || r0 <= 0) return '收入基数异常，查看金额'
  if (gm1 === null || gm0 === null) return '其他变化'
  const dGM = gm1 - gm0
  if (Math.abs(dR) < 1e-9 || Math.abs(dGM) < 1e-12) return '其他变化'
  if (dR > 0 && dGM > 0) return '同步改善'
  if (dR < 0 && dGM < 0) return '双降'
  if (dR > 0 && dGM < 0) return '盈利压力'
  if (dR < 0 && dGM > 0) return '收入收缩但毛利增加'
  return '其他变化'
}

export function verdictFor(profile, r1, r0, c1, c0, gm1, gm0, dR) {
  const scale = profile.locale.scale || 1
  const size = Math.max(Math.abs(r1), Math.abs(r0)) / scale
  const floor = profile.thresholds.volume_floor ?? 0
  if (size < floor) return '不单独报'
  const bands = [...profile.thresholds.bands].sort((a, b) => b.min - a.min)
  const band = bands.find(item => size >= item.min) ?? bands[bands.length - 1]
  let abnormal = false
  let watch = false
  if (r0 > 0) {
    const rel = Math.abs(dR / r0)
    const abs = Math.abs(dR) / scale
    if (abs >= band.rev_abs && (rel >= band.rev_pct || abs >= 4 * band.rev_abs)) abnormal = true
    else if (rel >= band.rev_pct / 2 || abs >= band.rev_abs) watch = true
  } else if (r1 > 0) {
    if (Math.abs(dR) / scale >= band.rev_abs) abnormal = true
  }
  if (gm1 !== null && gm0 !== null && band.gm_pp !== null && band.gm_pp !== undefined) {
    const dgmPp = Math.abs((gm1 - gm0) * 100)
    const gpImpact = Math.abs((r1 - c1) - (r0 - c0)) / scale
    const exempt = gm1 < 0 || gm0 < 0
    const gpOk = exempt || band.gp_abs === undefined || gpImpact >= band.gp_abs
    if (dgmPp >= band.gm_pp && gpOk) abnormal = true
    else if (dgmPp >= band.gm_pp / 2) watch = true
  }
  return abnormal ? '异常' : watch ? '关注' : '正常'
}

function gmAt(price, unitCost) {
  if (!Number.isFinite(price) || Math.abs(price) < EPS) return null
  return (price - unitCost) / price
}

function twoEffects(r1, c1, q1, r0, c0, q0) {
  if (!(q1 > 0) || !(q0 > 0) || !(r1 > 0) || !(r0 > 0)) {
    return { applicable: false, reason: q0 <= 0 || q1 <= 0 ? 'qty-unavailable' : 'base-or-current-nonpositive', p: null, cu: null }
  }
  const p1 = r1 / q1; const p0 = r0 / q0
  const cu1 = c1 / q1; const cu0 = c0 / q0
  const p = gmAt(p1, cu0) - gmAt(p0, cu0)
  const cu = gmAt(p1, cu1) - gmAt(p1, cu0)
  return { applicable: true, p: round(p, 8), cu: round(cu, 8) }
}

function unitMetrics(cur, base, profile) {
  const r1 = cur.rev; const c1 = cur.cost; const q1 = cur.qty
  const r0 = base.rev; const c0 = base.cost; const q0 = base.qty
  const dR = r1 - r0
  const gm1 = gmOf(r1, c1)
  const gm0 = gmOf(r0, c0)
  const dGM = gm1 !== null && gm0 !== null ? gm1 - gm0 : null
  const label = labelFor(r1, r0, gm1, gm0, dR)
  const verdict = verdictFor(profile, r1, r0, c1, c0, gm1, gm0, dR)
  const eff = twoEffects(r1, c1, q1, r0, c0, q0)
  const guards = profile.guards
  const dq = []
  if (r1 > 0 && (c1 === 0 || (gm1 !== null && gm1 >= (guards.no_cost_max_gm ?? 0.9999)))) dq.push('no-cost')
  if (gm1 !== null && gm1 < (guards.gm_min ?? -1)) dq.push('gm-below-min')
  return {
    rev1: round(r1, 4), rev0: round(r0, 4), d_rev: round(dR, 4),
    rev_pct: r0 > 0 ? round(dR / r0, 6) : null,
    cost1: round(c1, 4), cost0: round(c0, 4),
    qty1: round(q1, 4), qty0: round(q0, 4),
    gm1: gm1 === null ? null : round(gm1, 8), gm0: gm0 === null ? null : round(gm0, 8),
    d_gm: dGM === null ? null : round(dGM, 8),
    d_gm_pp: dGM === null ? null : round(dGM * 100, 4),
    label, verdict, eff, dq,
  }
}

/* ───────────────────────────── grouping ────────────────────────────────── */

function matchesScope(scope, dims) {
  if (!scope || Object.keys(scope).length === 0) return true
  for (const [dim, values] of Object.entries(scope)) {
    if (!Array.isArray(values) || values.length === 0) continue
    if (!values.includes(dims[dim])) return false
  }
  return true
}

function emptySum() { return { rev: 0, cost: 0, qty: 0 } }

function addTo(sum, fact) { sum.rev += fact.rev; sum.cost += fact.cost; sum.qty += fact.qty }

function aggregateByKey(facts, periods, scope, keyDims) {
  const map = new Map()
  for (const fact of facts) {
    if (!periods.has(fact.period)) continue
    if (!matchesScope(scope, fact.dims)) continue
    const parts = keyDims.map(id => fact.dims[id])
    const key = parts.join('\u0001')
    if (!map.has(key)) map.set(key, { key: parts, dims: Object.fromEntries(keyDims.map(id => [id, fact.dims[id]])), sum: emptySum() })
    addTo(map.get(key).sum, fact)
  }
  return map
}

function pathSteps(profile, facts, leafKeyDims, curPeriods, basePeriods, scope, template, steps) {
  const filterLeaf = (fact, periods) => periods.has(fact.period) && matchesScope(scope, fact.dims)
  const groupByDim = (dim) => {
    const groups = new Map()
    const touch = (value) => {
      if (!groups.has(value)) groups.set(value, { rev1: 0, cost1: 0, qty1: 0, rev0: 0, cost0: 0, qty0: 0 })
      return groups.get(value)
    }
    for (const fact of facts) {
      const value = fact.dims[dim]
      if (curPeriods.has(fact.period)) { const g = touch(value); g.rev1 += fact.rev; g.cost1 += fact.cost; g.qty1 += fact.qty }
      else if (basePeriods.has(fact.period)) { const g = touch(value); g.rev0 += fact.rev; g.cost0 += fact.cost; g.qty0 += fact.qty }
    }
    return groups
  }
  const outSteps = []
  if (template === 'subscription' || template === 'project') {
    const dim = steps[0] ?? profile.segments.key
    const groups = groupByDim(dim)
    const buckets = { 存续: { rev1: 0, rev0: 0 }, 新签: { rev1: 0, rev0: 0 }, 终止: { rev1: 0, rev0: 0 } }
    for (const g of groups.values()) {
      const kind = g.rev0 > 0 && g.rev1 > 0 ? '存续' : g.rev0 > 0 && g.rev1 <= 0 ? '终止' : g.rev1 > 0 && g.rev0 <= 0 ? '新签' : '存续'
      buckets[kind].rev1 += g.rev1; buckets[kind].rev0 += g.rev0
    }
    outSteps.push({
      dim: 'status',
      items: Object.entries(buckets).map(([status, value]) => ({
        value: status, rev1: round(value.rev1, 4), rev0: round(value.rev0, 4), d_rev: round(value.rev1 - value.rev0, 4),
      })).sort((a, b) => Math.abs(b.d_rev) - Math.abs(a.d_rev)),
      coverage: 1,
    })
  }
  for (const dim of steps) {
    const groups = groupByDim(dim)
    const items = []
    let totalAbs = 0
    for (const [value, g] of groups) {
      const dR = g.rev1 - g.rev0
      totalAbs += Math.abs(dR)
      items.push({
        value,
        rev1: round(g.rev1, 4), rev0: round(g.rev0, 4), d_rev: round(dR, 4),
        share1: round(g.rev1, 4), share0: round(g.rev0, 4), d_share: null,
        gm1: gmOf(g.rev1, g.cost1) === null ? null : round(gmOf(g.rev1, g.cost1), 8),
        gm0: gmOf(g.rev0, g.cost0) === null ? null : round(gmOf(g.rev0, g.cost0), 8),
      })
    }
    items.sort((a, b) => Math.abs(b.d_rev) - Math.abs(a.d_rev))
    const topN = profile.thresholds.topn?.[dim] ?? 10
    const kept = items.slice(0, topN)
    const keptAbs = kept.reduce((sum, item) => sum + Math.abs(item.d_rev), 0)
    const coverage = totalAbs === 0 ? 1 : round(keptAbs / totalAbs, 6)
    outSteps.push({ dim, items: kept, total_items: items.length, top_n: topN, coverage })
  }
  return { template, steps: outSteps }
}

/* ─────────────────────────── GM decomposition ──────────────────────────── */

function segmentOf(profile, value) {
  for (const [group, values] of Object.entries(profile.segments.mapping)) {
    if (values.includes(value)) return group
  }
  return null
}

function gmDecomposition(profile, units, overall) {
  const keyDim = profile.segments.key
  const groups = Object.keys(profile.segments.mapping)
  const cur = Object.fromEntries(groups.map(g => [g, { r: 0, c: 0, q: 0 }]))
  const base = Object.fromEntries(groups.map(g => [g, { r: 0, c: 0, q: 0 }]))
  // Units with non-positive revenue are kept outside segment GM; their
  // (revenue - cost) enters the zero adjustment so the identity still closes
  // even when a negative-revenue unit (return row) stands alone.
  let zeroRev1 = 0; let zeroCost1 = 0; let zeroRev0 = 0; let zeroCost0 = 0
  const unmapped = new Set()
  for (const unit of units) {
    const seg = segmentOf(profile, unit.dims[keyDim])
    if (seg === null) { unmapped.add(unit.dims[keyDim]); continue }
    if (unit.rev1 > 0) { cur[seg].r += unit.rev1; cur[seg].c += unit.cost1; cur[seg].q += unit.qty1 } else { zeroRev1 += unit.rev1; zeroCost1 += unit.cost1 }
    if (unit.rev0 > 0) { base[seg].r += unit.rev0; base[seg].c += unit.cost0; base[seg].q += unit.qty0 } else { zeroRev0 += unit.rev0; zeroCost0 += unit.cost0 }
  }
  const r1 = overall.rev1; const c1 = overall.cost1
  const r0 = overall.rev0; const c0 = overall.cost0
  const gm1 = gmOf(r1, c1); const gm0 = gmOf(r0, c0)
  const result = {
    applicable: false, segments: [], structural: null, within: null, zero_adj: null, d_gm: null,
    residual_pp: null, layer3: null, unmapped: [...unmapped],
  }
  if (!(r1 > 0) || !(r0 > 0) || gm1 === null || gm0 === null) {
    result.reason = 'base-or-current-nonpositive'
    return result
  }
  let structural = 0; let within = 0
  const segments = []
  let allQty = true
  let pSum = 0; let cuSum = 0
  for (const group of groups) {
    const v1 = cur[group].r / r1
    const v0 = base[group].r / r0
    const g1 = cur[group].r > 0 ? (cur[group].r - cur[group].c) / cur[group].r : 0
    const g0 = base[group].r > 0 ? (base[group].r - base[group].c) / base[group].r : 0
    structural += (v1 - v0) * g0
    within += v1 * (g1 - g0)
    let layer3 = null
    if (cur[group].q > 0 && base[group].q > 0 && cur[group].r > 0 && base[group].r > 0) {
      const p1 = cur[group].r / cur[group].q; const p0 = base[group].r / base[group].q
      const cu1 = cur[group].c / cur[group].q; const cu0 = base[group].c / base[group].q
      const pEff = v1 * (gmAt(p1, cu0) - gmAt(p0, cu0))
      const cuEff = v1 * (gmAt(p1, cu1) - gmAt(p1, cu0))
      pSum += pEff; cuSum += cuEff
      layer3 = { p_effect: round(pEff, 8), cu_effect: round(cuEff, 8) }
    } else {
      allQty = false
    }
    segments.push({
      segment: group, v1: round(v1, 8), v0: round(v0, 8), gm1: round(g1, 8), gm0: round(g0, 8),
      rev1: round(cur[group].r, 4), rev0: round(base[group].r, 4),
      structural: round((v1 - v0) * g0, 8), within: round(v1 * (g1 - g0), 8), layer3,
    })
  }
  const zeroAdj = (zeroRev1 - zeroCost1) / r1 - (zeroRev0 - zeroCost0) / r0
  const dGM = gm1 - gm0
  const residual = dGM - (structural + within + zeroAdj)
  Object.assign(result, {
    applicable: true,
    segments,
    structural: round(structural, 8),
    within: round(within, 8),
    zero_adj: round(zeroAdj, 8),
    zero_rev1: round(zeroRev1, 4),
    zero_cost1: round(zeroCost1, 4),
    zero_rev0: round(zeroRev0, 4),
    zero_cost0: round(zeroCost0, 4),
    d_gm: round(dGM, 8),
    residual_pp: round(residual * 100, 8),
    layer3: allQty ? { applicable: true, p_effect: round(pSum, 8), cu_effect: round(cuSum, 8), residual: round(within - (pSum + cuSum), 8) } : { applicable: false, reason: 'qty-unavailable' },
  })
  return result
}

/* ───────────────────────────── window compute ──────────────────────────── */

function computeWindow(profile, facts, curPeriods, basePeriods, scope, anchorInfo) {
  const levelDimsList = profile.subject.levels
  const leafDims = profile.subject.leaf
  const fullDims = [...new Set([...levelDimsList.flat(), ...leafDims])]
  const curSet = new Set(curPeriods)
  const baseSet = new Set(basePeriods)
  const curMap = aggregateByKey(facts, curSet, scope, fullDims)
  const baseMap = aggregateByKey(facts, baseSet, scope, fullDims)
  const allKeys = new Set([...curMap.keys(), ...baseMap.keys()])
  const units = []
  for (const key of allKeys) {
    const cur = curMap.get(key)
    const base = baseMap.get(key)
    const dims = cur?.dims ?? base?.dims
    const metrics = unitMetrics(cur?.sum ?? emptySum(), base?.sum ?? emptySum(), profile)
    const keyDimValue = dims[profile.segments.key]
    const segment = segmentOf(profile, keyDimValue)
    const pathDef = segment ? profile.segments.paths[segment] : null
    const leafFacts = facts.filter(fact => {
      if (!curSet.has(fact.period) && !baseSet.has(fact.period)) return false
      return fullDims.every(id => fact.dims[id] === dims[id])
    })
    const path = pathDef ? pathSteps(profile, leafFacts, fullDims, curSet, baseSet, scope, pathDef.template, pathDef.steps ?? []) : null
    let volumePrice = null
    if (pathDef?.template === 'volume_price') {
      const { rev1, rev0, qty1, qty0 } = metrics
      if (qty1 > 0 && qty0 > 0 && rev1 > 0 && rev0 > 0) {
        const p0 = rev0 / qty0; const p1 = rev1 / qty1
        const vol = (qty1 - qty0) * p0
        const price = qty1 * (p1 - p0)
        volumePrice = {
          applicable: true,
          volume: round(vol, 4), price: round(price, 4), d_rev: round(rev1 - rev0, 4),
          residual: round((rev1 - rev0) - (vol + price), 6),
        }
      } else {
        volumePrice = { applicable: false, reason: qty0 <= 0 || qty1 <= 0 ? 'qty-unavailable' : 'base-or-current-nonpositive' }
      }
    }
    units.push({
      key: fullDims.map(id => dims[id]),
      dims,
      segment,
      ...metrics,
      path,
      volume_price: volumePrice,
    })
  }
  units.sort((a, b) => Math.abs(b.d_rev) - Math.abs(a.d_rev) || a.key.join('|').localeCompare(b.key.join('|')))

  // Overall aggregation from facts directly (keeps negative-revenue rows intact).
  const overallSum = emptySum()
  for (const fact of facts) {
    if (matchesScope(scope, fact.dims) && (curSet.has(fact.period) || baseSet.has(fact.period))) {
      if (curSet.has(fact.period)) { overallSum.rev += 0; }
    }
  }
  const overallCur = aggregateByKey(facts, curSet, scope, [])
  const overallBase = aggregateByKey(facts, baseSet, scope, [])
  const curAll = overallCur.get('')?.sum ?? emptySum()
  const baseAll = overallBase.get('')?.sum ?? emptySum()
  const overall = unitMetrics(curAll, baseAll, profile)
  overall.gm_decomposition = gmDecomposition(profile, units, overall)

  // Levels
  const levels = []
  const levelMaps = []
  for (let i = 0; i < levelDimsList.length; i += 1) {
    const dimsFlat = levelDimsList.slice(0, i + 1).flat()
    const map = new Map()
    for (const unit of units) {
      const keyParts = dimsFlat.map(id => unit.dims[id])
      const key = keyParts.join('\u0001')
      if (!map.has(key)) {
        map.set(key, {
          level: dimsFlat.join(','), key: keyParts, dims: Object.fromEntries(dimsFlat.map(id => [id, unit.dims[id]])),
          sums: { cur: emptySum(), base: emptySum() }, units: [],
        })
      }
      const entry = map.get(key)
      entry.units.push(unit)
      entry.sums.cur.rev += unit.rev1; entry.sums.cur.cost += unit.cost1; entry.sums.cur.qty += unit.qty1
      entry.sums.base.rev += unit.rev0; entry.sums.base.cost += unit.cost0; entry.sums.base.qty += unit.qty0
    }
    levelMaps.push(map)
  }
  for (let i = 0; i < levelMaps.length; i += 1) {
    const elements = []
    for (const entry of levelMaps[i].values()) {
      const metrics = unitMetrics(entry.sums.cur, entry.sums.base, profile)
      let children
      if (i + 1 < levelMaps.length) {
        children = []
        for (const child of levelMaps[i + 1].values()) {
          const prefixMatch = entry.key.every((value, idx) => child.key[idx] === value)
          if (prefixMatch) children.push({ key: child.key, d_rev: child.sums.cur.rev - child.sums.base.rev })
        }
      } else {
        children = entry.units.map(unit => ({ key: unit.key, d_rev: unit.d_rev }))
      }
      const sorted = [...children].sort((a, b) => a.d_rev - b.d_rev)
      const topDrag = sorted[0] ?? null
      const topLift = sorted[sorted.length - 1] ?? null
      elements.push({
        level: entry.level,
        key: entry.key,
        ...metrics,
        children_count: children.length,
        top_drag: topDrag && topDrag.d_rev < 0 ? { key: topDrag.key, d_rev: round(topDrag.d_rev, 4) } : null,
        top_lift: topLift && topLift.d_rev > 0 ? { key: topLift.key, d_rev: round(topLift.d_rev, 4) } : null,
      })
    }
    elements.sort((a, b) => Math.abs(b.d_rev) - Math.abs(a.d_rev) || a.key.join('|').localeCompare(b.key.join('|')))
    levels.push(...elements)
  }

  // Quality checks
  const tolPp = profile.guards.closure_tolerance_pp
  const tolAmount = profile.guards.closure_tolerance_amount
  const closure = []
  const gm = overall.gm_decomposition
  if (gm.applicable) {
    closure.push({ scope: 'overall', check: 'gm_decomposition', residual_pp: gm.residual_pp, tolerance_pp: tolPp, ok: Math.abs(gm.residual_pp) <= tolPp })
    if (gm.layer3?.applicable) {
      closure.push({ scope: 'overall', check: 'gm_layer3', residual: gm.layer3.residual, tolerance: tolAmount, ok: Math.abs(gm.layer3.residual) <= tolAmount })
    }
  }
  for (const unit of units) {
    if (unit.volume_price?.applicable) {
      closure.push({ scope: `leaf:${unit.key.join('/')}`, check: 'volume_price', residual: unit.volume_price.residual, tolerance_amount: tolAmount, ok: Math.abs(unit.volume_price.residual) <= tolAmount })
    }
  }
  const segmentRev1 = gm.applicable ? gm.segments.reduce((sum, item) => sum + item.rev1, 0) + (gm.zero_rev1 ?? 0) : overall.rev1
  closure.push({ scope: 'overall', check: 'reconciliation', residual: round(segmentRev1 - overall.rev1, 6), tolerance_amount: 0.01, ok: Math.abs(segmentRev1 - overall.rev1) <= 0.01 })

  const dq = units.filter(unit => unit.dq.length > 0).map(unit => ({
    key: unit.key, segment: unit.segment, reasons: unit.dq, rev1: unit.rev1, cost1: unit.cost1, gm1: unit.gm1,
  }))
  const warnings = []
  const qtyDegraded = units.filter(unit => unit.eff && unit.eff.applicable === false && unit.eff.reason === 'qty-unavailable')
  if (qtyDegraded.length > 0) warnings.push({ code: 'qty-degraded', count: qtyDegraded.length, message: `${qtyDegraded.length} leaf unit(s) have qty=0: volume-price/two-effects degraded` })
  const baseNonPositive = units.filter(unit => unit.rev1 <= 0 || unit.rev0 <= 0)
  if (baseNonPositive.length > 0) warnings.push({ code: 'base-nonpositive', count: baseNonPositive.length, message: `${baseNonPositive.length} leaf unit(s) have non-positive revenue in one period` })
  if (gm.unmapped?.length) warnings.push({ code: 'unmapped-segment', values: gm.unmapped, message: 'unmapped segment values under unmapped: fail' })

  return { overall, levels, leafs: units, closure, dq, warnings, gm }
}

/* ───────────────────────────── conclusions ─────────────────────────────── */

function formatNumber(value, digits = 2) {
  if (value === null || value === undefined || !Number.isFinite(value)) return '不适用'
  return value.toFixed(digits)
}

function formatAmount(value, scale) {
  return `${formatNumber(value / scale, 2)}`
}

function formatPct(value) {
  if (value === null || value === undefined || !Number.isFinite(value)) return '不适用'
  return `${(value * 100).toFixed(1)}%`
}

function conclusionFor(item, profile, { isLeaf = false } = {}) {
  const scale = profile.locale.scale || 1
  const unit = profile.locale.display_unit ?? ''
  const dqText = item.dq && item.dq.length > 0 ? `数据质量：${item.dq.join(',')}，先核实成本入账` : ''
  const gmText = item.gm1 === null ? '毛利率不适用' : `毛利率 ${formatPct(item.gm1)}（${item.d_gm_pp === null ? '不适用' : `${item.d_gm_pp >= 0 ? '+' : ''}${formatNumber(item.d_gm_pp, 2)}pp`}）`
  const revText = `本期收入 ${formatAmount(item.rev1, scale)}${unit}（环比 ${item.rev_pct === null ? '不适用' : formatPct(item.rev_pct)}）`
  const effText = item.eff?.applicable
    ? `两效应：价效应 ${formatNumber(item.eff.p * 100, 2)}pp / 成本效应 ${formatNumber(item.eff.cu * 100, 2)}pp`
    : `两效应不适用（${item.eff?.reason ?? 'qty-unavailable'}）`
  const strength = item.dq && item.dq.length > 0 ? '需业务确认' : (item.verdict === '异常' || item.verdict === '关注' ? '已验证' : '初步判断')
  const parts = [revText, gmText, `标签：${item.label}`, effText]
  if (dqText) parts.push(dqText)
  if (isLeaf && item.volume_price?.applicable) {
    parts.push(`量价：量 ${formatAmount(item.volume_price.volume, scale)}${unit} / 价 ${formatAmount(item.volume_price.price, scale)}${unit}（残差 ${formatNumber(item.volume_price.residual, 4)}）`)
  }
  return { text: parts.join('；'), strength }
}

function buildConclusions(profile, window) {
  const overall = conclusionFor(window.overall, profile)
  const byLevel = (index) => window.levels.filter(item => item.level === window.levels.find(l => l.level)?.level && item.level.split(',').length === index)
  const levelDimsList = profile.subject.levels
  const collect = (dimCount) => window.levels
    .filter(item => item.level.split(',').length === dimCount)
    .map(item => ({ key: item.key, ...conclusionFor(item, profile) }))
  return {
    overall,
    regions: collect(1),
    business_lines: collect(Math.min(2, levelDimsList.length)),
    clients: collect(Math.min(3, levelDimsList.length)),
  }
}

/* ───────────────────────────── main entry ──────────────────────────────── */

export function runMovement({ profile, contracts, rows, options = {} }) {
  const validation = validateProfile(profile, { contracts })
  if (!validation.ok) return { ok: false, status: 'blocked', errors: validation.errors }
  const facts = buildFacts(profile, contracts, rows)
  const anchorInfo = selectAnchor(profile, facts, { now: options.now, anchor: options.anchor, base: options.base })
  if (!anchorInfo.anchor) return { ok: false, status: 'blocked', errors: [{ code: 'anchor-not-found', path: '$.anchor', message: 'no complete month found' }] }
  const { anchor, base } = anchorInfo
  const scope = options.scope ?? {}
  const isFullScope = Object.keys(scope).length === 0
  const windows = profile.comparison.windows ?? [{ id: 'mom', type: 'current_vs_prev' }]
  const results = {}
  for (const windowDef of windows) {
    let curPeriods
    let basePeriods
    if (windowDef.type === 'current_vs_prev') {
      curPeriods = [anchor]
      basePeriods = [base]
    } else if (windowDef.type === 'ytd_vs_prior_year') {
      const year = Number(anchor.slice(0, 4))
      const month = anchor.slice(5, 7)
      curPeriods = monthRange(`${year}-01`, anchor)
      basePeriods = monthRange(`${year - 1}-01`, `${year - 1}-${month}`)
    } else {
      return { ok: false, status: 'blocked', errors: [{ code: 'window-unsupported', path: '$.comparison.windows', message: `unsupported window type ${windowDef.type}` }] }
    }
    const computed = computeWindow(profile, facts, curPeriods, basePeriods, scope, anchorInfo)
    computed.conclusions = buildConclusions(profile, computed)
    results[windowDef.id] = computed
  }
  const primary = windows[0].id
  const main = results[primary]
  const blocked = Object.values(results).some(win => win.closure.some(item => !item.ok)) || main.warnings.some(w => w.code === 'unmapped-segment')
  const ytd = results.ytd ?? null
  const output = {
    tenant: profile.tenant,
    profile_version: profile.version,
    schema_version: profile.schema_version,
    windows: windows.map(w => w.id),
    anchor,
    base,
    scope,
    is_full_scope: isFullScope,
    status: blocked ? 'blocked' : 'ok',
    overall: { ...main.overall, ytd: ytd ? { ...ytd.overall, ytd: undefined } : null },
    levels: main.levels,
    leafs: main.leafs,
    conclusions: main.conclusions,
    quality: { closure: main.closure, dq: main.dq, warnings: main.warnings },
    ytd: ytd ? { overall: ytd.overall, levels: ytd.levels, leafs: ytd.leafs, conclusions: ytd.conclusions, quality: { closure: ytd.closure, dq: ytd.dq, warnings: ytd.warnings } } : null,
  }
  // strip undefined ytd key inside overall
  if (output.overall.ytd) delete output.overall.ytd.ytd
  return { ok: true, ...output }
}

/** Stable hash of a movement result (ignores volatile fields) for golden tests. */
export function movementHash(result) {
  return canonicalJson(result)
}
