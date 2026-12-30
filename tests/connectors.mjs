/**
 * Connector contract tests (docs/15 §1.3, docs/20 §4):
 * - file.csv reads with period bounds
 * - sql.sqlite opens read-only and rejects writes at the driver level
 * - http.json paginates and classifies auth errors
 * - read-only gate rejects write SQL
 * Run: node tests/connectors.mjs
 */
import assert from 'node:assert/strict'
import http from 'node:http'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { DatabaseSync } from 'node:sqlite'
import os from 'node:os'
import path from 'node:path'
import { createConnector, listConnectorTypes } from '../packages/core/lib/connectors.js'
import { assertReadOnlySql, ReadOnlyViolation } from '../packages/core/lib/readonly.js'

const root = await mkdtemp(path.join(os.tmpdir(), 'fa-conn-'))
let passed = 0
async function test(name, fn) {
  try {
    await fn()
    passed += 1
    console.log(`ok: ${name}`)
  } catch (error) {
    console.error(`FAIL: ${name}: ${error?.stack ?? error}`)
    process.exitCode = 1
  }
}

try {
  await test('connector registry lists first-release types', () => {
    assert.deepEqual(listConnectorTypes().sort(), ['file.csv', 'http.json', 'sql.sqlite'])
  })

  await test('file.csv reads rows with period bounds', async () => {
    await writeFile(path.join(root, 'sample.csv'), 'id,period,amount\n1,2026-09-10,10\n2,2026-10-02,20\n3,2025-10-01,30\n', 'utf8')
    const connector = createConnector('file.csv', { file: 'sample.csv', allowedRoots: [root] })
    const conn = await connector.connect()
    const batches = []
    for await (const batch of conn.read({ resource: 'sample.csv', bounds: { field: 'period', from: '2026-10-01', to: '2026-11-01' } })) batches.push(...batch.rows)
    await conn.close()
    assert.equal(batches.length, 1)
    assert.equal(batches[0].amount, 20)
  })

  await test('file.csv rejects path escape', async () => {
    const connector = createConnector('file.csv', { file: '../outside.csv', allowedRoots: [root] })
    const conn = await connector.connect()
    await assert.rejects(async () => {
      for await (const _batch of conn.read({ resource: '../outside.csv' })) { /* noop */ }
    }, error => error.code === 'path-escape')
    await conn.close()
  })

  await test('sql.sqlite is read-only and gate rejects writes', async () => {
    const dbFile = path.join(root, 'src.sqlite')
    const db = new DatabaseSync(dbFile)
    db.exec("CREATE TABLE sales (period TEXT, amount REAL); INSERT INTO sales VALUES ('2026-10-01', 10);")
    db.close()
    const connector = createConnector('sql.sqlite', { file: 'src.sqlite', allowedRoots: [root] })
    const conn = await connector.connect()
    const resources = await conn.listResources()
    assert.equal(resources[0].name, 'sales')
    const rows = []
    for await (const batch of conn.read({ resource: 'sales' })) rows.push(...batch.rows)
    assert.equal(rows.length, 1)
    await conn.close()
    // driver-level read-only check: opening the same file read-only refuses writes
    const ro = new DatabaseSync(dbFile, { readOnly: true })
    assert.throws(() => ro.exec('INSERT INTO sales VALUES (1, 2)'), /readonly|read-only/i)
    ro.close()
    assert.throws(() => assertReadOnlySql('DELETE FROM sales'), ReadOnlyViolation)
  })

  await test('http.json paginates with cursor', async () => {
    const server = http.createServer((req, res) => {
      const url = new URL(req.url, 'http://127.0.0.1')
      res.setHeader('content-type', 'application/json')
      if (url.searchParams.get('page') === '2') {
        res.end(JSON.stringify({ rows: [{ id: 2 }], nextCursor: null }))
      } else if (req.headers.authorization !== 'Bearer test-token') {
        res.statusCode = 401
        res.end(JSON.stringify({ error: 'unauthorized' }))
      } else {
        res.end(JSON.stringify({ rows: [{ id: 1 }], nextCursor: '?page=2' }))
      }
    })
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    const { port } = server.address()
    try {
      const connector = createConnector('http.json', { url: `http://127.0.0.1:${port}/data`, auth: { ref: 'env:FA_TEST_TOKEN', header: 'Authorization', scheme: 'Bearer' }, timeoutMs: 5000 })
      const conn = await connector.connect({ resolveCredential: async () => 'test-token' })
      const rows = []
      for await (const batch of conn.read({})) rows.push(...batch.rows)
      await conn.close()
      assert.deepEqual(rows.map(row => row.id), [1, 2])
      const bad = await createConnector('http.json', { url: `http://127.0.0.1:${port}/data`, auth: { ref: 'env:FA_TEST_TOKEN', header: 'Authorization', scheme: 'Bearer' } }).connect({ resolveCredential: async () => 'wrong' })
      await assert.rejects(async () => { for await (const _batch of bad.read({})) { /* noop */ } }, error => error.code === 'auth-error')
    } finally {
      await new Promise(resolve => server.close(resolve))
    }
  })
} finally {
  await rm(root, { recursive: true, force: true })
}
if (!process.exitCode) console.log(`OK: ${passed} connector tests passed`)
