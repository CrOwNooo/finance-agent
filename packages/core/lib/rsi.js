/**
 * RSI (recursive self-improvement): capture user requirements and sessions,
 * summarize which skills/tools each agent used each day, and emit
 * self-reinforcement proposals.
 *
 * Layout under `<tenantRoot>/instance/`:
 *   rsi/sessions/<session>.jsonl     per-session event log (session, requirement, tool_call, tool_result, turn_end)
 *   rsi/requirements/<date>.jsonl    user requirements captured that day (instance timezone)
 *   rsi/summary/<date>.json          daily aggregated usage summary
 *   rsi/proposals/<date>.json        daily self-reinforcement proposals
 *   reports/rsi/<date>.md            human-readable daily report
 *
 * Capture only records metadata and redacted text; it never writes knowledge
 * or business data and never blocks the agent loop.
 */
import { appendFile, mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { instanceDir, reportsDir, ensureInstance, loadInstance, listTenantIds } from './instance.js'
import { loadAnalysisCatalog } from './analysis-themes.js'
import { redact } from './credentials.js'

const MAX_REQUIREMENT = 2000
const MAX_ASSISTANT = 1200
const MAX_ARG = 240
const queues = new Map()

function enqueue(file, task) {
  const prev = queues.get(file) ?? Promise.resolve()
  const run = prev.then(task)
  const tail = run.then(() => {}, () => {})
  queues.set(file, tail)
  tail.then(() => { if (queues.get(file) === tail) queues.delete(file) })
  return run
}

async function appendJsonl(file, record) {
  await mkdir(path.dirname(file), { recursive: true })
  await enqueue(file, () => appendFile(file, JSON.stringify(record) + '\n', 'utf8'))
}

async function readJsonl(file) {
  let raw = ''
  try {
    raw = await readFile(file, 'utf8')
  } catch {
    return []
  }
  const out = []
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue
    try {
      const parsed = JSON.parse(line)
      if (parsed && typeof parsed === 'object') out.push(parsed)
    } catch {
      // Skip truncated/corrupt line.
    }
  }
  return out
}

function localDate(iso, timeZone = 'Asia/Shanghai') {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  })
  const parts = Object.fromEntries(
    formatter.formatToParts(new Date(iso))
      .filter(part => part.type !== 'literal')
      .map(part => [part.type, part.value]),
  )
  return `${parts.year}-${parts.month}-${parts.day}`
}

function safeName(value) {
  return String(value ?? 'unknown').replace(/[^A-Za-z0-9._-]/gu, '_')
}

function truncate(value, max) {
  const text = String(value ?? '')
  return text.length > max ? `${text.slice(0, max)}…` : text
}

function textOfMessage(message) {
  const content = Array.isArray(message?.content) ? message.content : []
  return content
    .filter(block => block && block.type === 'text' && typeof block.text === 'string')
    .map(block => block.text)
    .join('\n')
    .trim()
}

function summarizeArgs(name, raw) {
  let parsed = null
  if (typeof raw === 'string') {
    try { parsed = JSON.parse(raw) } catch { parsed = null }
  } else if (raw && typeof raw === 'object') {
    parsed = raw
  }
  if (!parsed || typeof parsed !== 'object') {
    return { raw: truncate(String(raw ?? ''), MAX_ARG) }
  }
  const clean = redact(parsed)
  const walk = (value, depth = 0) => {
    if (typeof value === 'string') return truncate(value, MAX_ARG)
    if (value === null || typeof value !== 'object') return value
    if (depth >= 3) return '[…]'
    if (Array.isArray(value)) return value.slice(0, 8).map(item => walk(item, depth + 1))
    const out = {}
    for (const key of Object.keys(value).slice(0, 12)) out[key] = walk(value[key], depth + 1)
    return out
  }
  const summary = walk(clean)
  if (name === 'skill' && summary && typeof summary === 'object' && typeof summary.name === 'string') {
    return { name: summary.name }
  }
  if (name === 'finance_dispatch' && summary && typeof summary === 'object') {
    return { module: summary.module ?? null, description: summary.description ?? null, prompt: truncate(summary.prompt ?? '', MAX_ARG) }
  }
  return summary
}

// ── paths ──────────────────────────────────────────────────────────────────
export function rsiDir(tenantRoot) {
  return path.join(instanceDir(tenantRoot), 'rsi')
}
export function rsiSessionsDir(tenantRoot) {
  return path.join(rsiDir(tenantRoot), 'sessions')
}
export function rsiRequirementsDir(tenantRoot) {
  return path.join(rsiDir(tenantRoot), 'requirements')
}
export function rsiSummaryDir(tenantRoot) {
  return path.join(rsiDir(tenantRoot), 'summary')
}
export function rsiProposalsDir(tenantRoot) {
  return path.join(rsiDir(tenantRoot), 'proposals')
}
export function rsiReportFile(tenantRoot, date) {
  return path.join(reportsDir(tenantRoot, 'rsi'), `${date}.md`)
}

/**
 * Create the in-process capture bridge. All methods swallow their own errors
 * (logging a warning) so a failing disk write never breaks a live session.
 */
export function createRsiCapture({ tenantRoot, logger } = {}) {
  const states = new Map()
  const timeZones = new Map()

  async function resolveTimeZone() {
    if (timeZones.has(tenantRoot)) return timeZones.get(tenantRoot)
    let tz = 'Asia/Shanghai'
    try {
      const config = await loadInstance(tenantRoot)
      if (config?.timezone) tz = config.timezone
    } catch {
      // fall back to default timezone
    }
    timeZones.set(tenantRoot, tz)
    return tz
  }

  function stateOf(session) {
    const id = session?.id ?? session?.header?.id
    if (!id) return null
    let state = states.get(id)
    if (!state) {
      state = { id, turn: 0, preset: session?.header?.agentPreset ?? null, calls: new Map() }
      states.set(id, state)
    }
    return state
  }

  async function sessionFile(sessionId) {
    return path.join(rsiSessionsDir(tenantRoot), `${safeName(sessionId)}.jsonl`)
  }

  return {
    async sessionCreated(session) {
      try {
        const state = stateOf(session)
        if (!state) return
        const header = session?.header ?? {}
        state.preset = header.agentPreset ?? state.preset
        const now = new Date()
        const tz = await resolveTimeZone()
        const record = {
          type: 'session',
          date: localDate(now.toISOString(), tz),
          captured_at: now.toISOString(),
          session_id: state.id,
          agent_preset: header.agentPreset ?? null,
          created_at: Number.isFinite(header.createdAt) ? new Date(header.createdAt).toISOString() : null,
          cwd: header.cwd ?? null,
          origin: header.origin ?? null,
          parent_session: header.parentSession ?? null,
          delegation_depth: header.delegationDepth ?? 0,
          seeded: Boolean(header.isSeeded),
        }
        await appendJsonl(await sessionFile(state.id), record)
      } catch (error) {
        logger?.warn?.('rsi-capture', `session/created capture failed: ${String(error?.message ?? error)}`)
      }
    },

    async sessionDisposed(session) {
      try {
        const state = stateOf(session)
        if (!state) return
        const now = new Date()
        const tz = await resolveTimeZone()
        await appendJsonl(await sessionFile(state.id), {
          type: 'session_end',
          date: localDate(now.toISOString(), tz),
          captured_at: now.toISOString(),
          session_id: state.id,
          agent_preset: state.preset,
        })
        states.delete(state.id)
      } catch (error) {
        logger?.warn?.('rsi-capture', `session/disposed capture failed: ${String(error?.message ?? error)}`)
      }
    },

    async sessionEvent(session, event) {
      try {
        const state = stateOf(session)
        if (!state || !event || typeof event.type !== 'string') return
        const data = event.data ?? {}
        const now = new Date()
        const tz = await resolveTimeZone()
        const date = localDate(now.toISOString(), tz)
        const base = {
          date,
          captured_at: now.toISOString(),
          session_id: state.id,
          agent_preset: state.preset,
        }
        if (event.type === 'turn/start') {
          state.turn = Number.isFinite(data.turn) ? data.turn : state.turn + 1
          return
        }
        if (event.type === 'user/message') {
          if (data.source?.kind !== 'user') return
          const text = textOfMessage(data)
          if (!text) return
          const requirement = {
            type: 'requirement',
            requirement_id: `req-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
            ...base,
            turn: state.turn,
            text: truncate(redact(text), MAX_REQUIREMENT),
            source_kind: data.source?.kind ?? null,
          }
          await appendJsonl(await sessionFile(state.id), requirement)
          await appendJsonl(path.join(rsiRequirementsDir(tenantRoot), `${date}.jsonl`), requirement)
          return
        }
        if (event.type === 'assistant/message') {
          const text = textOfMessage(data.message)
          if (!text) return
          await appendJsonl(await sessionFile(state.id), {
            type: 'assistant',
            ...base,
            turn: Number.isFinite(data.turn) ? data.turn : state.turn,
            step: Number.isFinite(data.step) ? data.step : null,
            text: truncate(redact(text), MAX_ASSISTANT),
          })
          return
        }
        if (event.type === 'tool/call') {
          const callId = data.callId ?? null
          if (callId) state.calls.set(callId, data.name ?? null)
          await appendJsonl(await sessionFile(state.id), {
            type: 'tool_call',
            ...base,
            turn: Number.isFinite(data.turn) ? data.turn : state.turn,
            step: Number.isFinite(data.step) ? data.step : null,
            call_id: callId,
            name: data.name ?? 'unknown',
            args: summarizeArgs(data.name, data.arguments),
          })
          return
        }
        if (event.type === 'tool/result') {
          const message = data.message ?? {}
          const callId = message.toolCallId ?? null
          const name = callId ? (state.calls.get(callId) ?? null) : null
          if (callId) state.calls.delete(callId)
          const ok = !message.isError && !data.error
          await appendJsonl(await sessionFile(state.id), {
            type: 'tool_result',
            ...base,
            turn: Number.isFinite(data.turn) ? data.turn : state.turn,
            step: Number.isFinite(data.step) ? data.step : null,
            call_id: callId,
            name,
            ok,
            error: data.error ? { name: data.error.name ?? null, code: data.error.code ?? null } : null,
          })
          return
        }
        if (event.type === 'turn/end') {
          await appendJsonl(await sessionFile(state.id), {
            type: 'turn_end',
            ...base,
            turn: Number.isFinite(data.turn) ? data.turn : state.turn,
            reason: data.reason?.kind ?? null,
          })
        }
      } catch (error) {
        logger?.warn?.('rsi-capture', `session/event capture failed: ${String(error?.message ?? error)}`)
      }
    },

    /** Wait for pending capture writes (tests / shutdown). */
    async flush() {
      await Promise.all([...queues.values()])
    },
  }
}

// ── aggregation ────────────────────────────────────────────────────────────
function addCount(target, key, amount = 1) {
  target[key] = (target[key] ?? 0) + amount
}

function mergeCounts(list) {
  const out = {}
  for (const item of list) {
    for (const [key, value] of Object.entries(item ?? {})) addCount(out, key, value)
  }
  return out
}

function sortedCounts(counts) {
  return Object.fromEntries(Object.entries(counts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])))
}

async function listFiles(dir, suffix) {
  try {
    return (await readdir(dir)).filter(name => name.endsWith(suffix)).sort()
  } catch {
    return []
  }
}

/** Build the daily RSI summary in memory (no writes). */
export async function buildRsiSummary({ tenantRoot, date, now = new Date() } = {}) {
  const config = await ensureInstance(tenantRoot)
  const timeZone = config.timezone || 'Asia/Shanghai'
  const day = date || localDate(now.toISOString(), timeZone)
  const requirements = (await readJsonl(path.join(rsiRequirementsDir(tenantRoot), `${day}.jsonl`)))
    .filter(record => record.type === 'requirement')

  const sessionMeta = new Map()
  const recordsBySession = new Map()
  const sessionFiles = await listFiles(rsiSessionsDir(tenantRoot), '.jsonl')
  for (const name of sessionFiles) {
    const records = await readJsonl(path.join(rsiSessionsDir(tenantRoot), name))
    for (const record of records) {
      const sid = record.session_id
      if (!sid) continue
      if (record.type === 'session') {
        sessionMeta.set(sid, record)
        continue
      }
      if (record.date !== day) continue
      if (!recordsBySession.has(sid)) recordsBySession.set(sid, [])
      recordsBySession.get(sid).push(record)
    }
  }

  const moduleByPreset = new Map(config.agents.map(module => [module.preset, module]))
  const sessions = []
  for (const [sid, records] of recordsBySession) {
    const meta = sessionMeta.get(sid) ?? {}
    const preset = meta.agent_preset ?? records.find(record => record.agent_preset)?.agent_preset ?? null
    const module = preset ? moduleByPreset.get(preset) ?? null : null
    const entry = {
      session_id: sid,
      agent_preset: preset,
      module: module?.id ?? (preset ?? 'standard'),
      module_name: module?.name ?? (preset ? preset : 'standard（统一入口）'),
      origin: meta.origin ?? null,
      parent_session: meta.parent_session ?? null,
      delegation_depth: meta.delegation_depth ?? 0,
      created_at: meta.created_at ?? null,
      first_seen_at: records[0]?.captured_at ?? null,
      last_seen_at: records[records.length - 1]?.captured_at ?? null,
      turns: 0,
      requirements: 0,
      tool_calls: 0,
      tool_errors: 0,
      skills: {},
      tools: {},
      dispatches: {},
      error_codes: {},
    }
    for (const record of records) {
      if (record.type === 'requirement') entry.requirements += 1
      else if (record.type === 'turn_end') entry.turns += 1
      else if (record.type === 'tool_call') {
        entry.tool_calls += 1
        addCount(entry.tools, record.name ?? 'unknown')
        if (record.name === 'skill') addCount(entry.skills, record.args?.name ?? 'unknown')
        if (record.name === 'finance_dispatch') addCount(entry.dispatches, record.args?.module ?? 'unknown')
      } else if (record.type === 'tool_result') {
        if (record.ok === false) {
          entry.tool_errors += 1
          addCount(entry.error_codes, record.error?.code ?? 'unknown')
        }
      }
    }
    entry.skills = sortedCounts(entry.skills)
    entry.tools = sortedCounts(entry.tools)
    entry.dispatches = sortedCounts(entry.dispatches)
    entry.error_codes = sortedCounts(entry.error_codes)
    sessions.push(entry)
  }
  sessions.sort((a, b) => String(b.last_seen_at ?? '').localeCompare(String(a.last_seen_at ?? '')))

  const agents = []
  for (const module of config.agents) {
    const own = sessions.filter(item => item.module === module.id)
    agents.push({
      module: module.id,
      preset: module.preset,
      name: module.name,
      enabled: module.enabled,
      schedule: module.schedule ?? null,
      sessions: own.length,
      requirements: own.reduce((sum, item) => sum + item.requirements, 0),
      turns: own.reduce((sum, item) => sum + item.turns, 0),
      tool_calls: own.reduce((sum, item) => sum + item.tool_calls, 0),
      tool_errors: own.reduce((sum, item) => sum + item.tool_errors, 0),
      skills: sortedCounts(mergeCounts(own.map(item => item.skills))),
      tools: sortedCounts(mergeCounts(own.map(item => item.tools))),
      dispatches: sortedCounts(mergeCounts(own.map(item => item.dispatches))),
      error_codes: sortedCounts(mergeCounts(own.map(item => item.error_codes))),
    })
  }
  const extraModules = [...new Set(sessions.map(item => item.module))]
    .filter(id => !config.agents.some(module => module.id === id))
  for (const id of extraModules) {
    const own = sessions.filter(item => item.module === id)
    agents.push({
      module: id,
      preset: own[0]?.agent_preset ?? null,
      name: own[0]?.module_name ?? id,
      enabled: true,
      schedule: null,
      sessions: own.length,
      requirements: own.reduce((sum, item) => sum + item.requirements, 0),
      turns: own.reduce((sum, item) => sum + item.turns, 0),
      tool_calls: own.reduce((sum, item) => sum + item.tool_calls, 0),
      tool_errors: own.reduce((sum, item) => sum + item.tool_errors, 0),
      skills: sortedCounts(mergeCounts(own.map(item => item.skills))),
      tools: sortedCounts(mergeCounts(own.map(item => item.tools))),
      dispatches: sortedCounts(mergeCounts(own.map(item => item.dispatches))),
      error_codes: sortedCounts(mergeCounts(own.map(item => item.error_codes))),
    })
  }

  // Theme coverage mapping: match requirement text against tenant theme keywords.
  const tenants = await listTenantIds(tenantRoot)
  const catalogs = []
  for (const tenantId of tenants) {
    try {
      catalogs.push(await loadAnalysisCatalog(tenantRoot, tenantId))
    } catch {
      // Skip unreadable catalog.
    }
  }
  const themeHits = []
  const matchedRequirementIds = new Set()
  for (const catalog of catalogs) {
    for (const theme of catalog.themes) {
      const keywords = Array.isArray(theme.keywords) ? theme.keywords.filter(Boolean) : []
      const hits = []
      for (const requirement of requirements) {
        const text = String(requirement.text ?? '')
        const matched = keywords.filter(keyword => text.includes(keyword))
        if (matched.length > 0) {
          hits.push({ requirement_id: requirement.requirement_id, matched_keywords: matched, session_id: requirement.session_id })
          matchedRequirementIds.add(requirement.requirement_id)
        }
      }
      if (hits.length > 0) {
        themeHits.push({
          tenant: catalog.tenant,
          theme_id: theme.id,
          code: theme.code ?? null,
          name: theme.name ?? theme.id,
          status: theme.status ?? 'planned',
          methods: theme.methods ?? [],
          hits: hits.length,
          matched_keywords: [...new Set(hits.flatMap(hit => hit.matched_keywords))],
          requirement_ids: hits.map(hit => hit.requirement_id),
        })
      }
    }
  }

  // Proposals: self-reinforcement suggestions derived from the day's evidence.
  const proposals = []
  const addProposal = (item) => proposals.push({ id: `rsi-${day}-${String(proposals.length + 1).padStart(2, '0')}`, ...item })
  const totals = {
    requirements: requirements.length,
    sessions: sessions.length,
    turns: sessions.reduce((sum, item) => sum + item.turns, 0),
    tool_calls: sessions.reduce((sum, item) => sum + item.tool_calls, 0),
    tool_errors: sessions.reduce((sum, item) => sum + item.tool_errors, 0),
    agents_active: agents.filter(item => item.sessions > 0).length,
  }

  for (const hit of themeHits.filter(item => item.status !== 'implemented')) {
    addProposal({
      kind: 'theme-gap',
      priority: 'high',
      title: `主题「${hit.name}」（${hit.code ?? hit.theme_id}）被需求提及但尚未落地`,
      reason: `当日 ${hit.hits} 条需求命中关键词：${hit.matched_keywords.join('、')}`,
      evidence: { tenant: hit.tenant, theme_id: hit.theme_id, requirement_ids: hit.requirement_ids },
      suggested_action: `为 ${hit.code ?? hit.theme_id} ${hit.name} 补齐分析方法与指标契约草稿，并排期落地分析内核`,
    })
  }
  // Repeated requirement texts (same ask raised more than once in a day).
  const byNormalized = new Map()
  for (const requirement of requirements) {
    const key = String(requirement.text ?? '').toLowerCase().replace(/\s+/gu, ' ').trim()
    if (!key) continue
    if (!byNormalized.has(key)) byNormalized.set(key, [])
    byNormalized.get(key).push(requirement)
  }
  for (const group of byNormalized.values()) {
    if (group.length < 2) continue
    addProposal({
      kind: 'repeated-request',
      priority: 'medium',
      title: `重复需求出现 ${group.length} 次`,
      reason: truncate(group[0].text, 120),
      evidence: { requirement_ids: group.map(item => item.requirement_id), sessions: [...new Set(group.map(item => item.session_id))] },
      suggested_action: '把这类高频需求固化为分析主题/技能入口或报告模板，减少重复对话',
    })
  }
  // Catalog coverage gaps (planned themes, uncovered methods, broken refs).
  for (const catalog of catalogs) {
    for (const methodId of catalog.coverage.uncovered_methods) {
      const method = catalog.methods.find(item => item.id === methodId)
      addProposal({
        kind: 'method-gap',
        priority: 'low',
        title: `分析方法「${method?.name ?? methodId}」未被任何主题引用`,
        reason: `租户 ${catalog.tenant} 的方法目录中 ${method?.code ?? methodId} 没有主题挂载`,
        evidence: { tenant: catalog.tenant, method_id: methodId },
        suggested_action: '确认保留该方法并挂到合适主题，或从方法目录中移除',
      })
    }
    for (const ref of catalog.coverage.broken_refs) {
      addProposal({
        kind: 'catalog-broken-ref',
        priority: 'high',
        title: `主题 ${ref.theme} 引用了不存在的分析方法 ${ref.method}`,
        reason: `租户 ${catalog.tenant} 的主题/方法目录存在断链引用`,
        evidence: { tenant: catalog.tenant, theme: ref.theme, method: ref.method },
        suggested_action: '修正主题的 methods 引用或补齐对应方法条目',
      })
    }
  }
  // Idle enabled modules and tool failures.
  if (totals.requirements > 0) {
    for (const agent of agents) {
      if (!agent.enabled || agent.sessions > 0) continue
      addProposal({
        kind: 'agent-idle',
        priority: 'low',
        title: `模块「${agent.name}」（${agent.module}）当日无使用记录`,
        reason: '当日存在用户需求，但该模块没有会话、skill 或工具调用',
        evidence: { module: agent.module, preset: agent.preset, requirements: totals.requirements },
        suggested_action: '确认该模块是否需要暴露入口/技能，或调整其职责与调度',
      })
    }
  }
  if (totals.tool_errors > 0) {
    const errorCodes = sortedCounts(mergeCounts(sessions.map(item => item.error_codes)))
    addProposal({
      kind: 'tool-failures',
      priority: 'medium',
      title: `当日工具调用失败 ${totals.tool_errors} 次`,
      reason: `错误码：${Object.keys(errorCodes).join('、') || 'unknown'}`,
      evidence: { error_codes: errorCodes, sessions: sessions.filter(item => item.tool_errors > 0).map(item => item.session_id) },
      suggested_action: '排查失败工具的输入或权限，必要时更新对应 skill 的使用说明',
    })
  }

  return {
    schema_version: 1,
    date: day,
    timezone: timeZone,
    generated_at: now.toISOString(),
    totals: { ...totals, agents_active: agents.filter(item => item.sessions > 0).length, proposals: proposals.length },
    agents,
    sessions: sessions.slice(0, 200),
    requirements: requirements.slice(-200).map(item => ({
      requirement_id: item.requirement_id,
      session_id: item.session_id,
      agent_preset: item.agent_preset ?? null,
      turn: item.turn ?? 0,
      text: item.text ?? '',
      captured_at: item.captured_at ?? null,
    })),
    theme_hits: themeHits,
    unmatched_requirements: requirements.length - matchedRequirementIds.size,
    coverage: catalogs.map(catalog => ({
      tenant: catalog.tenant,
      total_themes: catalog.coverage.total_themes,
      implemented_themes: catalog.coverage.implemented_themes,
      planned_themes: catalog.coverage.planned_themes,
      total_methods: catalog.coverage.total_methods,
      baseline_methods: catalog.coverage.baseline_methods,
      uncovered_methods: catalog.coverage.uncovered_methods,
      broken_refs: catalog.coverage.broken_refs,
    })),
    proposals,
  }
}

function renderReport(summary) {
  const lines = []
  lines.push(`# RSI 每日总结 · ${summary.date}`)
  lines.push('')
  lines.push('## 概览')
  lines.push('')
  lines.push(`- 用户需求：${summary.totals.requirements}`)
  lines.push(`- 会话：${summary.totals.sessions}（活跃模块 ${summary.totals.agents_active}）`)
  lines.push(`- 轮次：${summary.totals.turns}`)
  lines.push(`- 工具调用：${summary.totals.tool_calls}（失败 ${summary.totals.tool_errors}）`)
  lines.push(`- 自我强化建议：${summary.totals.proposals}`)
  lines.push(`- 未匹配主题的需求：${summary.unmatched_requirements}`)
  lines.push('')
  lines.push('## 用户需求记录')
  lines.push('')
  if (summary.requirements.length === 0) lines.push('- （无）')
  for (const item of summary.requirements.slice(-50)) {
    lines.push(`- [${item.captured_at ?? '-'}] ${item.agent_preset ?? 'standard'} · ${item.session_id} · 第 ${item.turn ?? '-'} 轮：${truncate(item.text, 300)}`)
  }
  lines.push('')
  lines.push('## 各 Agent 功能使用')
  lines.push('')
  lines.push('| 模块 | preset | 会话 | 需求 | 工具调用 | skills | 工具 | 分派 |')
  lines.push('|---|---|---|---|---|---|---|---|')
  for (const agent of summary.agents) {
    const skills = Object.entries(agent.skills).map(([key, value]) => `${key}×${value}`).join('、') || '-'
    const tools = Object.entries(agent.tools).map(([key, value]) => `${key}×${value}`).join('、') || '-'
    const dispatches = Object.entries(agent.dispatches).map(([key, value]) => `${key}×${value}`).join('、') || '-'
    lines.push(`| ${agent.name} (${agent.module}) | ${agent.preset ?? '-'} | ${agent.sessions} | ${agent.requirements} | ${agent.tool_calls} | ${skills} | ${tools} | ${dispatches} |`)
  }
  lines.push('')
  lines.push('## 主题覆盖映射')
  lines.push('')
  if (summary.theme_hits.length === 0) lines.push('- （当日需求未命中任何已登记分析主题）')
  for (const hit of summary.theme_hits) {
    lines.push(`- ${hit.code ?? '-'} ${hit.name}（${hit.status}，租户 ${hit.tenant}）：命中 ${hit.hits} 条需求，关键词 ${hit.matched_keywords.join('、')}`)
  }
  lines.push('')
  lines.push('## 自我强化建议')
  lines.push('')
  if (summary.proposals.length === 0) lines.push('- （无）')
  for (const proposal of summary.proposals) {
    lines.push(`- [${proposal.priority}] ${proposal.kind} · ${proposal.title}`)
    lines.push(`  - 原因：${proposal.reason}`)
    lines.push(`  - 建议：${proposal.suggested_action}`)
  }
  lines.push('')
  lines.push('> 本报告由 RSI Agent 每日内部总结生成：只记录与建议，不自动改写知识库或业务数据。')
  lines.push('')
  return lines.join('\n')
}

async function writeJsonAtomic(file, value) {
  await mkdir(path.dirname(file), { recursive: true })
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}`
  await writeFile(tmp, JSON.stringify(value, null, 2) + '\n', 'utf8')
  await rename(tmp, file)
}

/** Run the daily RSI summary and write summary/proposals/report files. */
export async function summarizeRsiDay({ tenantRoot, date, now = new Date() } = {}) {
  const summary = await buildRsiSummary({ tenantRoot, date, now })
  const day = summary.date
  const summaryFile = path.join(rsiSummaryDir(tenantRoot), `${day}.json`)
  const proposalsFile = path.join(rsiProposalsDir(tenantRoot), `${day}.json`)
  const reportFile = rsiReportFile(tenantRoot, day)
  await writeJsonAtomic(summaryFile, summary)
  await writeJsonAtomic(proposalsFile, {
    schema_version: 1,
    date: day,
    generated_at: summary.generated_at,
    proposals: summary.proposals,
  })
  await mkdir(path.dirname(reportFile), { recursive: true })
  await writeFile(reportFile, renderReport(summary), 'utf8')
  const rel = (file) => path.relative(tenantRoot, file).split(path.sep).join('/')
  return {
    ok: true,
    summary: {
      date: day,
      requirements: summary.totals.requirements,
      sessions: summary.totals.sessions,
      turns: summary.totals.turns,
      tool_calls: summary.totals.tool_calls,
      tool_errors: summary.totals.tool_errors,
      proposals: summary.totals.proposals,
      agents: summary.agents.map(agent => ({
        module: agent.module,
        preset: agent.preset,
        sessions: agent.sessions,
        requirements: agent.requirements,
        tool_calls: agent.tool_calls,
        skills: agent.skills,
        tools: agent.tools,
      })),
      summary_file: rel(summaryFile),
      proposals_file: rel(proposalsFile),
      report: rel(reportFile),
    },
    outputs: [rel(summaryFile), rel(proposalsFile), rel(reportFile)],
  }
}

/** Read the daily summary; compute in memory when not yet written. */
export async function getRsiSummary(tenantRoot, { date, now = new Date() } = {}) {
  const config = await ensureInstance(tenantRoot)
  const timeZone = config.timezone || 'Asia/Shanghai'
  const day = date || localDate(now.toISOString(), timeZone)
  try {
    return JSON.parse(await readFile(path.join(rsiSummaryDir(tenantRoot), `${day}.json`), 'utf8'))
  } catch {
    return buildRsiSummary({ tenantRoot, date: day, now })
  }
}

async function latestDay(tenantRoot, dir, suffix) {
  const names = await listFiles(dir, suffix)
  return names.length > 0 ? names[names.length - 1].slice(0, -suffix.length) : null
}

/** List captured user requirements (newest first). */
export async function listRsiRequirements(tenantRoot, { date, limit = 50 } = {}) {
  const day = date || await latestDay(tenantRoot, rsiRequirementsDir(tenantRoot), '.jsonl')
  if (!day) return { ok: true, date: null, requirements: [] }
  const records = (await readJsonl(path.join(rsiRequirementsDir(tenantRoot), `${day}.jsonl`)))
    .filter(record => record.type === 'requirement')
  const max = Number.isFinite(limit) && limit > 0 ? Math.min(Math.trunc(limit), 500) : 50
  return {
    ok: true,
    date: day,
    requirements: records.slice(-max).reverse().map(record => ({
      requirement_id: record.requirement_id,
      session_id: record.session_id,
      agent_preset: record.agent_preset ?? null,
      turn: record.turn ?? 0,
      text: record.text ?? '',
      captured_at: record.captured_at ?? null,
    })),
  }
}

/** List RSI proposals for one day (or the latest day with proposals). */
export async function listRsiProposals(tenantRoot, { date, limit = 30 } = {}) {
  const day = date || await latestDay(tenantRoot, rsiProposalsDir(tenantRoot), '.json')
  if (!day) return { ok: true, date: null, proposals: [] }
  let doc = null
  try {
    doc = JSON.parse(await readFile(path.join(rsiProposalsDir(tenantRoot), `${day}.json`), 'utf8'))
  } catch {
    return { ok: true, date: day, proposals: [] }
  }
  const max = Number.isFinite(limit) && limit > 0 ? Math.min(Math.trunc(limit), 200) : 30
  return { ok: true, date: day, generated_at: doc.generated_at ?? null, proposals: (doc.proposals ?? []).slice(0, max) }
}

/** List daily RSI reports (markdown) newest first. */
export async function listRsiReports(tenantRoot, limit = 7) {
  const dir = reportsDir(tenantRoot, 'rsi')
  const names = (await listFiles(dir, '.md')).reverse().slice(0, limit)
  const out = []
  for (const name of names) {
    try {
      out.push({ name, date: name.slice(0, -3), content: await readFile(path.join(dir, name), 'utf8') })
    } catch {
      // skip unreadable report
    }
  }
  return out
}
