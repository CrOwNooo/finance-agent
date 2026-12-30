/**
 * Report and read-only page rendering for movement analysis results.
 */

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]))
}

function fmt(value, digits = 2) {
  if (value === null || value === undefined || !Number.isFinite(value)) return '不适用'
  return value.toFixed(digits)
}

function pct(value) {
  if (value === null || value === undefined || !Number.isFinite(value)) return '不适用'
  return `${(value * 100).toFixed(1)}%`
}

function pp(value) {
  if (value === null || value === undefined || !Number.isFinite(value)) return '不适用'
  return `${value >= 0 ? '+' : ''}${value.toFixed(2)}pp`
}

function amount(value, scale) {
  return fmt(value / (scale || 1), 2)
}

function unitText(profile) {
  return profile?.locale?.display_unit ?? ''
}

function overallLine(result, profile) {
  const o = result.overall
  const scale = profile?.locale?.scale ?? 1
  const u = unitText(profile)
  return `本期收入 ${amount(o.rev1, scale)}${u}（环比 ${pct(o.rev_pct)}）；毛利率 ${pct(o.gm1)}（${pp(o.d_gm_pp)}）；标签：${o.label}；分级：${o.verdict}`
}

export function renderMovementMarkdown(result, profile) {
  const scale = profile?.locale?.scale ?? 1
  const u = unitText(profile)
  const lines = []
  lines.push(`# 移动分析报告 · ${result.tenant}`)
  lines.push('')
  lines.push(`- 锚点月：${result.anchor}（基期 ${result.base}）`)
  lines.push(`- 窗口：${result.windows.join(' / ')}；范围：${result.is_full_scope ? '全量' : JSON.stringify(result.scope)}`)
  lines.push(`- 状态：${result.status}`)
  lines.push('')
  lines.push('## 大盘')
  lines.push('')
  lines.push(overallLine(result, profile))
  lines.push('')
  const gm = result.overall.gm_decomposition
  if (gm?.applicable) {
    lines.push(`毛利率三层分解：结构 ${pp(gm.structural * 100)} + 类内 ${pp(gm.within * 100)} + 零收入修正 ${pp(gm.zero_adj * 100)} = ΔGM ${pp(gm.d_gm * 100)}（残差 ${fmt(gm.residual_pp, 4)}pp）`)
    lines.push('')
  }
  lines.push('## 结论')
  lines.push('')
  lines.push(`- 大盘（${result.conclusions.overall.strength}）：${result.conclusions.overall.text}`)
  for (const [label, list] of [['区域', result.conclusions.regions], ['业务线', result.conclusions.business_lines], ['客户', result.conclusions.clients]]) {
    for (const item of list) lines.push(`- ${label} ${item.key.join('/')}（${item.strength}）：${item.text}`)
  }
  lines.push('')
  lines.push('## 分级汇总')
  lines.push('')
  lines.push('| 层级 | 键 | 本期收入 | 环比 | 毛利率 | ΔGM | 标签 | 分级 |')
  lines.push('|---|---|---:|---:|---:|---:|---|---|')
  for (const item of result.levels) {
    lines.push(`| ${esc(item.level)} | ${esc(item.key.join('/'))} | ${amount(item.rev1, scale)}${u} | ${pct(item.rev_pct)} | ${pct(item.gm1)} | ${pp(item.d_gm_pp)} | ${esc(item.label)} | ${esc(item.verdict)} |`)
  }
  lines.push('')
  lines.push('## 叶子单元（标签 / 归因 / 守卫）')
  lines.push('')
  lines.push('| 单元 | 分段 | 本期收入 | 环比 | 毛利率 | ΔGM | 标签 | 分级 | 量价 | DQ |')
  lines.push('|---|---|---:|---:|---:|---:|---|---|---|---|')
  for (const leaf of result.leafs) {
    const vp = leaf.volume_price?.applicable ? `量 ${amount(leaf.volume_price.volume, scale)} / 价 ${amount(leaf.volume_price.price, scale)}` : `不适用(${leaf.volume_price?.reason ?? 'n/a'})`
    lines.push(`| ${esc(leaf.key.join('/'))} | ${esc(leaf.segment)} | ${amount(leaf.rev1, scale)}${u} | ${pct(leaf.rev_pct)} | ${pct(leaf.gm1)} | ${pp(leaf.d_gm_pp)} | ${esc(leaf.label)} | ${esc(leaf.verdict)} | ${esc(vp)} | ${esc((leaf.dq ?? []).join(','))} |`)
  }
  lines.push('')
  lines.push('## 质量')
  lines.push('')
  const failed = result.quality.closure.filter(item => !item.ok)
  lines.push(`- 闭合校验：${failed.length === 0 ? '全部通过' : `${failed.length} 项失败`}`)
  lines.push(`- DQ：${result.quality.dq.length === 0 ? '无' : result.quality.dq.map(item => `${item.key.join('/')}（${item.reasons.join(',')}）`).join('；')}`)
  lines.push(`- 警告：${result.quality.warnings.length === 0 ? '无' : result.quality.warnings.map(item => `${item.code}×${item.count ?? ''}`).join('；')}`)
  if (result.ytd) {
    lines.push('')
    lines.push('## YTD 同比')
    lines.push('')
    const y = result.ytd.overall
    lines.push(`YTD 收入 ${amount(y.rev1, scale)}${u}（同比 ${pct(y.rev_pct)}）；毛利率 ${pct(y.gm1)}（${pp(y.d_gm_pp)}）；标签：${y.label}；分级：${y.verdict}`)
  }
  return lines.join('\n') + '\n'
}

export function renderMovementHtml(result, profile) {
  const scale = profile?.locale?.scale ?? 1
  const u = unitText(profile)
  const rows = result.levels.map(item => `<tr><td>${esc(item.level)}</td><td>${esc(item.key.join('/'))}</td><td class="num">${amount(item.rev1, scale)}${esc(u)}</td><td class="num">${pct(item.rev_pct)}</td><td class="num">${pct(item.gm1)}</td><td class="num">${pp(item.d_gm_pp)}</td><td>${esc(item.label)}</td><td>${esc(item.verdict)}</td></tr>`).join('\n')
  const leaves = result.leafs.map(leaf => `<tr><td>${esc(leaf.key.join('/'))}</td><td>${esc(leaf.segment)}</td><td class="num">${amount(leaf.rev1, scale)}${esc(u)}</td><td class="num">${pct(leaf.rev_pct)}</td><td class="num">${pct(leaf.gm1)}</td><td class="num">${pp(leaf.d_gm_pp)}</td><td>${esc(leaf.label)}</td><td>${esc(leaf.verdict)}</td><td>${esc((leaf.dq ?? []).join(','))}</td></tr>`).join('\n')
  const gm = result.overall.gm_decomposition
  const gmLine = gm?.applicable ? `结构 ${pp(gm.structural * 100)} + 类内 ${pp(gm.within * 100)} + 零收入修正 ${pp(gm.zero_adj * 100)} = ${pp(gm.d_gm * 100)}（残差 ${fmt(gm.residual_pp, 4)}pp）` : '不适用'
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>移动分析 · ${esc(result.tenant)} · ${esc(result.anchor)}</title>
<style>
  :root { color-scheme: light; }
  body { font-family: system-ui, -apple-system, "Segoe UI", sans-serif; margin: 0; background: #f8fafc; color: #0f172a; }
  header { background: #0f172a; color: #fff; padding: 20px 28px; }
  main { max-width: 1180px; margin: 0 auto; padding: 24px 28px 48px; }
  .cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 12px; margin: 16px 0 24px; }
  .card { background: #fff; border: 1px solid #e2e8f0; border-radius: 10px; padding: 14px 16px; }
  .card .label { font-size: 12px; color: #64748b; }
  .card .value { font-size: 22px; font-weight: 600; margin-top: 4px; }
  table { width: 100%; border-collapse: collapse; background: #fff; border: 1px solid #e2e8f0; border-radius: 10px; overflow: hidden; font-size: 13px; }
  th, td { padding: 8px 10px; border-bottom: 1px solid #e2e8f0; text-align: left; }
  th { background: #f1f5f9; font-weight: 600; }
  td.num { text-align: right; font-variant-numeric: tabular-nums; }
  h2 { margin-top: 28px; font-size: 16px; }
  .muted { color: #64748b; font-size: 13px; }
  .pill { display: inline-block; padding: 2px 8px; border-radius: 999px; background: #e2e8f0; font-size: 12px; }
</style>
</head>
<body>
<header>
  <h1>移动分析报告 · ${esc(result.tenant)}</h1>
  <div class="muted">锚点 ${esc(result.anchor)}（基期 ${esc(result.base)}）· 状态 ${esc(result.status)} · 只读页</div>
</header>
<main>
  <div class="cards">
    <div class="card"><div class="label">本期收入</div><div class="value">${amount(result.overall.rev1, scale)}${esc(u)}</div><div class="muted">环比 ${pct(result.overall.rev_pct)}</div></div>
    <div class="card"><div class="label">毛利率</div><div class="value">${pct(result.overall.gm1)}</div><div class="muted">${pp(result.overall.d_gm_pp)}</div></div>
    <div class="card"><div class="label">异动标签</div><div class="value">${esc(result.overall.label)}</div><div class="muted">分级 ${esc(result.overall.verdict)}</div></div>
    <div class="card"><div class="label">数据质量</div><div class="value">${result.quality.dq.length} 项</div><div class="muted">闭合失败 ${result.quality.closure.filter(c => !c.ok).length} 项</div></div>
  </div>
  <p>${esc(overallLine(result, profile))}</p>
  <p class="muted">毛利率三层分解：${esc(gmLine)}</p>
  <h2>大盘结论</h2>
  <p>${esc(result.conclusions.overall.text)} <span class="pill">${esc(result.conclusions.overall.strength)}</span></p>
  <h2>分级汇总</h2>
  <table><thead><tr><th>层级</th><th>键</th><th class="num">本期收入</th><th class="num">环比</th><th class="num">毛利率</th><th class="num">ΔGM</th><th>标签</th><th>分级</th></tr></thead><tbody>
${rows}
  </tbody></table>
  <h2>叶子单元</h2>
  <table><thead><tr><th>单元</th><th>分段</th><th class="num">本期收入</th><th class="num">环比</th><th class="num">毛利率</th><th class="num">ΔGM</th><th>标签</th><th>分级</th><th>DQ</th></tr></thead><tbody>
${leaves}
  </tbody></table>
</main>
</body>
</html>
`
}
