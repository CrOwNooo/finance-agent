/**
 * End-to-end smoke test for the open-source MVP slice:
 *   install bundle equivalent -> init tenant -> import mock -> run pipeline ->
 *   run movement analysis -> assert expected anchors/labels/guards/closure ->
 *   compare against golden output -> check scope re-run and idempotency.
 *
 * Run: node tests/e2e.mjs [--update-golden]
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const CORE = path.join(ROOT, 'packages', 'core', 'tools')
const UPDATE_GOLDEN = process.argv.includes('--update-golden')
const GOLDEN_DIR = path.join(ROOT, 'mock-data', 'golden')

function run(script, args) {
  const out = execFileSync(process.execPath, [path.join(CORE, script), ...args], { cwd: ROOT, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 })
  return JSON.parse(out)
}

function canonical(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`
}

const TENANTS = [
  { id: 'acme', source: 'mock-data/acme/settle_detail.csv', profile: 'mock-data/profiles/acme.yml', contracts: 'mock-data/acme/metric-contracts.yml', pipeline: 'movement_cube' },
  { id: 'retail', source: 'mock-data/retail/store_sales.csv', profile: 'mock-data/profiles/retail.yml', contracts: 'mock-data/retail/metric-contracts.yml', pipeline: 'movement_cube_retail' },
]
const ALL_LABELS = ['同步改善', '双降', '盈利压力', '收入收缩但毛利增加', '收入基数异常，查看金额', '无收入', '其他变化']
const EXPECTED_DQ = {
  acme: { client: '客户戊', product: '尊享接待', reason: 'no-cost' },
  retail: { store: '深圳标准店', category: '家电', reason: 'no-cost' },
}

const tempRoot = await mkdtemp(path.join(os.tmpdir(), 'fa-e2e-'))
let passed = 0
try {
  for (const tenant of TENANTS) {
    // 1. init + import
    run('init-tenant.mjs', ['--tenant', tenant.id, '--root', tempRoot])
    const imported = run('import-mock.mjs', [
      '--tenant', tenant.id, '--root', tempRoot,
      '--source', path.join(ROOT, tenant.source),
      '--profile', path.join(ROOT, tenant.profile),
      '--contracts', path.join(ROOT, tenant.contracts),
    ])
    assert.equal(imported.ok, true, `${tenant.id}: import-mock ok`)

    // 2. pipeline
    const first = run('run-pipeline.mjs', ['--tenant', tenant.id, '--pipeline', tenant.pipeline, '--root', tempRoot])
    assert.equal(first.ok, true, `${tenant.id}: pipeline ok (${JSON.stringify(first.error)})`)
    assert.equal(first.status, 'succeeded')
    assert.deepEqual(first.steps.map(step => step.status), ['succeeded', 'succeeded', 'succeeded'])
    assert.equal(first.gates.length, 5, `${tenant.id}: five quality gate checks`)
    assert.equal(first.gates.filter(gate => gate.passed).length, 5, `${tenant.id}: all gates passed`)
    assert.ok(first.outputs.some(output => output.table === 'cube_movement_period'), `${tenant.id}: summary cube`)
    const cubeTables = first.outputs.filter(output => output.table.startsWith('cube_movement_') && output.table !== 'cube_movement_period')
    assert.ok(cubeTables.length >= 4, `${tenant.id}: per-segment cube tables (${cubeTables.length})`)
    assert.equal(new Set(cubeTables.map(item => item.table)).size, cubeTables.length, `${tenant.id}: cube table names unique`)

    // idempotent re-run skips
    const second = run('run-pipeline.mjs', ['--tenant', tenant.id, '--pipeline', tenant.pipeline, '--root', tempRoot])
    assert.equal(second.skipped, true, `${tenant.id}: second identical run skipped`)
    assert.equal(second.run_id, first.run_id)

    // 3. movement
    const movement = run('run-movement.mjs', ['--tenant', tenant.id, '--root', tempRoot])
    assert.equal(movement.ok, true, `${tenant.id}: movement ok`)
    assert.equal(movement.anchor, '2026-10', `${tenant.id}: anchor`)
    assert.equal(movement.base, '2026-09', `${tenant.id}: base`)
    assert.deepEqual(Object.keys(movement.labels).sort(), [...ALL_LABELS].sort(), `${tenant.id}: all 7 labels covered`)
    assert.equal(movement.closure_failures.length, 0, `${tenant.id}: closure residual within tolerance`)
    const expected = EXPECTED_DQ[tenant.id]
    const expectedKeyParts = Object.values(expected).filter(value => value !== expected.reason)
    assert.ok(
      movement.dq.some(item => item.reasons.includes(expected.reason) && expectedKeyParts.every(part => item.key.includes(part))),
      `${tenant.id}: expected no-cost DQ unit present (${JSON.stringify(movement.dq)})`,
    )
    assert.equal(movement.files.result, `artifacts/movement/${tenant.id}/2026-10/result.json`)
    const html = await readFile(path.join(tempRoot, 'tenants', tenant.id, movement.files.html), 'utf8')
    assert.ok(html.includes('移动分析报告') && html.includes(tenant.id), `${tenant.id}: read-only HTML page`)
    const markdown = await readFile(path.join(tempRoot, 'tenants', tenant.id, movement.files.markdown), 'utf8')
    assert.ok(markdown.includes('## 大盘') && markdown.includes('## 质量'), `${tenant.id}: markdown report`)

    // 4. golden output comparison
    const result = JSON.parse(await readFile(path.join(tempRoot, 'tenants', tenant.id, movement.files.result), 'utf8'))
    // guards: zero-revenue unit carries label 无收入 + zero_adj present
    assert.ok(result.quality.warnings.some(item => item.code === 'base-nonpositive'), `${tenant.id}: base-nonpositive warning`)
    assert.ok(result.quality.warnings.some(item => item.code === 'qty-degraded'), `${tenant.id}: qty degraded warning`)
    assert.ok(result.overall.gm_decomposition.applicable, `${tenant.id}: gm decomposition applicable`)
    assert.equal(result.overall.gm_decomposition.residual_pp, 0, `${tenant.id}: gm residual 0pp`)
    assert.ok(result.leafs.some(leaf => leaf.label === '无收入'), `${tenant.id}: 无收入 unit`)
    assert.ok(result.leafs.some(leaf => leaf.label === '其他变化'), `${tenant.id}: 其他变化 unit`)
    assert.ok(result.leafs.some(leaf => leaf.label === '收入基数异常，查看金额'), `${tenant.id}: base abnormal unit`)
    assert.ok(result.leafs.some(leaf => leaf.volume_price?.applicable), `${tenant.id}: volume-price attribution applicable`)
    assert.ok(result.levels.length > 0 && result.levels.every(level => typeof level.verdict === 'string'), `${tenant.id}: level verdicts`)
    assert.ok(result.conclusions.overall.text.includes(result.overall.label), `${tenant.id}: conclusion includes label`)
    assert.ok(['已验证', '初步判断', '需业务确认', '数据不足'].includes(result.conclusions.overall.strength), `${tenant.id}: strength label`)

    await mkdir(GOLDEN_DIR, { recursive: true })
    const goldenFile = path.join(GOLDEN_DIR, `${tenant.id}.movement.json`)
    if (UPDATE_GOLDEN || !existsSync(goldenFile)) {
      await writeFile(goldenFile, JSON.stringify(result, null, 2) + '\n', 'utf8')
      console.log(`updated golden: mock-data/golden/${tenant.id}.movement.json`)
    } else {
      const golden = JSON.parse(await readFile(goldenFile, 'utf8'))
      assert.equal(canonical(result), canonical(golden), `${tenant.id}: result matches golden output`)
    }
    passed += 1
    console.log(`ok: ${tenant.id} e2e (anchor ${movement.anchor}, ${result.leafs.length} leaf units, ${result.quality.dq.length} dq)`)
  }

  // 5. scope re-run must recompute from the cube layer, not filter labels
  const full = run('run-movement.mjs', ['--tenant', 'acme', '--root', tempRoot, '--json'])
  const scoped = run('run-movement.mjs', ['--tenant', 'acme', '--root', tempRoot, '--scope', '{"region":["China"]}', '--json'])
  assert.equal(scoped.result.is_full_scope, false)
  assert.deepEqual(scoped.result.scope, { region: ['China'] })
  const chinaRev = full.result.leafs.filter(leaf => leaf.key[0] === 'China').reduce((sum, leaf) => sum + leaf.rev1, 0)
  assert.ok(Math.abs(scoped.result.overall.rev1 - chinaRev) < 1e-4, `scope re-run overall rev matches China subset (${scoped.result.overall.rev1} vs ${chinaRev})`)
  assert.equal(scoped.result.quality.closure.filter(item => !item.ok).length, 0, 'scoped closure ok')
  console.log('ok: scope re-run recomputes from filtered subset')

  // 6. render-report re-renders from result.json
  const rendered = run('render-report.mjs', ['--tenant', 'acme', '--anchor', '2026-10', '--root', tempRoot])
  assert.equal(rendered.ok, true)
  console.log('ok: render-report')

  if (!process.exitCode) console.log(`OK: e2e passed (${passed} tenants + scope + render)`)
} finally {
  await rm(tempRoot, { recursive: true, force: true })
}
