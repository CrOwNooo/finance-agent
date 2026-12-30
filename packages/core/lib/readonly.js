/**
 * Read-only dual gate (docs/12-security.md §1).
 *
 * Gate 1 (this module): statement/operation policy. Default deny.
 * Gate 2 (connector): the connection is opened read-only and exposes no write methods.
 * Both must pass; this module can never be the only defense.
 */

export class ReadOnlyViolation extends Error {
  constructor(reason) {
    super(`read-only gate rejected operation: ${reason}`)
    this.name = 'ReadOnlyViolation'
    this.code = 'read-only-violation'
  }
}

const ALLOWED_START = /^(select|with|explain|describe|show)\b/iu
const FORBIDDEN = [
  'insert', 'update', 'delete', 'merge', 'replace', 'create', 'alter', 'drop', 'truncate',
  'attach', 'detach', 'copy', 'call', 'exec', 'execute', 'grant', 'revoke', 'lock', 'vacuum',
  'comment', 'refresh', 'reindex', 'savepoint', 'release', 'rollback', 'commit', 'begin',
]

function stripSqlComments(sql) {
  // Remove -- line comments and /* */ block comments so keywords cannot hide.
  return sql
    .replace(/\/\*[\s\S]*?\*\//gu, ' ')
    .replace(/--[^\n\r]*/gu, ' ')
}

/** Assert a SQL string is a single read-only statement. */
export function assertReadOnlySql(sql) {
  if (typeof sql !== 'string' || sql.trim() === '') throw new ReadOnlyViolation('empty statement')
  const cleaned = stripSqlComments(sql).trim()
  // Multi-statement rejection: allow one trailing semicolon only.
  const body = cleaned.replace(/;\s*$/u, '')
  if (body.includes(';')) throw new ReadOnlyViolation('multiple statements are not allowed')
  if (!ALLOWED_START.test(body)) throw new ReadOnlyViolation('statement does not start with a read-only keyword')
  // Reject write keywords outside quoted literals.
  const withoutLiterals = body.replace(/'(?:[^']|'')*'/gu, "''").replace(/"(?:[^"]|"")*"/gu, '""')
  for (const keyword of FORBIDDEN) {
    if (new RegExp(`\\b${keyword}\\b`, 'iu').test(withoutLiterals)) {
      throw new ReadOnlyViolation(`forbidden keyword: ${keyword}`)
    }
  }
  if (/\bpragma\b[\s\S]*=/iu.test(withoutLiterals)) throw new ReadOnlyViolation('pragma assignment is not allowed')
  return true
}

const READ_OPERATIONS = new Set(['query', 'read', 'stream', 'list', 'describe', 'stat', 'inspect'])

/** Assert an operation name is a read operation. */
export function assertReadOnlyOperation(operation) {
  if (typeof operation !== 'string' || !READ_OPERATIONS.has(operation.toLowerCase())) {
    throw new ReadOnlyViolation(`operation ${String(operation)} is not read-only`)
  }
  return true
}

/**
 * Managed write-back boundary: only explicitly whitelisted channels may write,
 * and the caller must provide an audit sink. Fail-closed when audit is missing.
 */
export async function managedWriteBack({ channel, whitelist, audit, perform }) {
  if (!Array.isArray(whitelist) || !whitelist.includes(channel)) {
    throw new ReadOnlyViolation(`write-back channel ${String(channel)} is not whitelisted`)
  }
  if (typeof audit !== 'function') throw new ReadOnlyViolation('audit sink is required for write-back')
  if (typeof perform !== 'function') throw new ReadOnlyViolation('write-back perform function is required')
  const result = await perform()
  await audit({ action: 'writeback', channel, result: 'ok' })
  return result
}
