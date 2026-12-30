/**
 * Connector SPI (docs/15-pipeline-connectors.md).
 *
 * First-release connectors: file.csv, sql.sqlite (read-only), http.json.
 * Every connection is read-only; SQL statements pass the read-only gate.
 */
import { readFile } from 'node:fs/promises'
import { DatabaseSync } from 'node:sqlite'
import path from 'node:path'
import { parseCsv, coerceValue } from './csv.js'
import { assertInside } from './paths.js'
import { assertReadOnlySql, ReadOnlyViolation } from './readonly.js'

export class ConnectorError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'ConnectorError'
    this.code = code
  }
}

function resolveAllowed(config, file, allowedRoots) {
  const root = allowedRoots?.[0] ?? path.resolve('.')
  if (path.isAbsolute(file)) {
    const abs = path.resolve(file)
    if (allowedRoots?.length) {
      const inside = allowedRoots.some(candidate => {
        try { assertInside(candidate, path.relative(candidate, abs)); return true } catch { return false }
      })
      if (!inside) throw new ConnectorError('path-escape', `file is outside allowed roots: ${file}`)
    }
    return abs
  }
  const base = allowedRoots?.[0] ?? path.resolve('.')
  return assertInside(base, file)
}

function classify(error) {
  if (error instanceof ReadOnlyViolation) return new ConnectorError('read-only-violation', error.message)
  if (error?.name === 'PathEscapeError') return new ConnectorError('path-escape', String(error.message))
  if (error?.code === 'ENOENT') return new ConnectorError('not-found', String(error.message))
  if (error?.name === 'AbortError') return new ConnectorError('cancelled', 'operation cancelled')
  if (error instanceof ConnectorError) return error
  return new ConnectorError('connector-error', String(error?.message ?? error))
}

function createFileCsvConnector(config) {
  return {
    type: 'file.csv',
    validate() {
      if (!config?.file) throw new ConnectorError('connector-error', 'file.csv requires config.file')
      return { ok: true }
    },
    async connect() {
      return {
        async listResources() {
          return [{ name: config.file, kind: 'file', format: 'csv' }]
        },
        async *read(request = {}) {
          try {
            const file = resolveAllowed(config, request.resource ?? config.file, config.allowedRoots)
            const text = await readFile(file, { encoding: 'utf8', signal: request.signal })
            const { header, rows } = parseCsv(text)
            const limit = request.limit ?? 1000
            const objects = rows.map(cells => {
              const obj = {}
              header.forEach((key, index) => { obj[key] = coerceValue(cells[index] ?? '') })
              return obj
            })
            const bounds = request.bounds
            const filtered = bounds
              ? objects.filter((row) => {
                const value = String(row[bounds.field] ?? '')
                return value >= bounds.from && value < bounds.to
              })
              : objects
            for (let i = 0; i < filtered.length; i += limit) {
              yield { header, rows: filtered.slice(i, i + limit), nextCursor: null }
            }
            if (filtered.length === 0) yield { header, rows: [], nextCursor: null }
          } catch (error) {
            throw classify(error)
          }
        },
        async cancel() {},
        async close() {},
      }
    },
  }
}

function createSqliteConnector(config) {
  return {
    type: 'sql.sqlite',
    validate() {
      if (!config?.file) throw new ConnectorError('connector-error', 'sql.sqlite requires config.file')
      return { ok: true }
    },
    async connect() {
      const file = resolveAllowed(config, config.file, config.allowedRoots)
      let db
      try {
        db = new DatabaseSync(file, { readOnly: true })
      } catch (error) {
        throw classify(error)
      }
      return {
        async listResources() {
          return db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all().map(row => ({ name: row.name, kind: 'table' }))
        },
        async *read(request = {}) {
          try {
            const table = String(request.resource ?? '').replace(/[^A-Za-z0-9_]/g, '')
            if (!table) throw new ConnectorError('connector-error', 'sql.sqlite requires request.resource (table name)')
            let sql = `SELECT * FROM "${table}"`
            const params = []
            if (request.bounds) {
              sql += ` WHERE "${request.bounds.field}" >= ? AND "${request.bounds.field}" < ?`
              params.push(request.bounds.from, request.bounds.to)
            }
            assertReadOnlySql(sql)
            const rows = db.prepare(sql).all(...params)
            const limit = request.limit ?? 1000
            for (let i = 0; i < rows.length; i += limit) {
              yield { rows: rows.slice(i, i + limit), nextCursor: null }
            }
            if (rows.length === 0) yield { rows: [], nextCursor: null }
          } catch (error) {
            throw classify(error)
          }
        },
        async cancel() {},
        async close() { db.close() },
      }
    },
  }
}

function createHttpJsonConnector(config) {
  return {
    type: 'http.json',
    validate() {
      if (!config?.url) throw new ConnectorError('connector-error', 'http.json requires config.url')
      return { ok: true }
    },
    async connect(ctx = {}) {
      const timeoutMs = config.timeoutMs ?? 30000
      const headers = {}
      if (config.auth?.ref) {
        const secret = await ctx.resolveCredential?.(config.auth.ref)
        if (!secret) throw new ConnectorError('auth-error', `credential ${config.auth.ref} is unavailable`)
        headers[config.auth.header ?? 'Authorization'] = config.auth.scheme ? `${config.auth.scheme} ${secret}` : secret
      }
      return {
        async listResources() {
          return [{ name: config.url, kind: 'endpoint' }]
        },
        async *read(request = {}) {
          let url = new URL(request.resource ?? config.url)
          for (;;) {
            const controller = new AbortController()
            const timer = setTimeout(() => controller.abort(), timeoutMs)
            const signal = request.signal ? AbortSignal.any([request.signal, controller.signal]) : controller.signal
            try {
              const response = await fetch(url, { headers, signal })
              if (response.status === 401 || response.status === 403) throw new ConnectorError('auth-error', `HTTP ${response.status}`)
              if (response.status === 429) throw new ConnectorError('rate-limited', 'HTTP 429')
              if (!response.ok) throw new ConnectorError('network-error', `HTTP ${response.status}`)
              const body = await response.json()
              const rows = Array.isArray(body) ? body : (body.rows ?? body.data ?? [])
              yield { rows, nextCursor: body.nextCursor ?? null }
              if (!body.nextCursor) break
              url = new URL(body.nextCursor, url)
            } catch (error) {
              throw classify(error)
            } finally {
              clearTimeout(timer)
            }
          }
        },
        async cancel() {},
        async close() {},
      }
    },
  }
}

const FACTORIES = {
  'file.csv': createFileCsvConnector,
  'sql.sqlite': createSqliteConnector,
  'http.json': createHttpJsonConnector,
}

export function createConnector(type, config) {
  const factory = FACTORIES[type]
  if (!factory) throw new ConnectorError('connector-error', `unsupported connector type: ${type}`)
  const connector = factory(config ?? {})
  connector.validate()
  return connector
}

export function listConnectorTypes() {
  return Object.keys(FACTORIES)
}
