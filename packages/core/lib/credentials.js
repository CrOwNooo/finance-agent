/**
 * Credential references (docs/12-security.md §2).
 *
 * Syntax: `env:VAR_NAME` or `cred:NAME`. Raw values never appear in logs,
 * audit records, tool results or model context.
 */
import { readFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

export const CREDENTIAL_REF = /^(env|cred):([A-Za-z_][A-Za-z0-9_.-]*)$/

export class CredentialError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'CredentialError'
    this.code = code
  }
}

export function credentialDir(env = process.env) {
  const dshHome = env.DSH_HOME || path.join(os.homedir(), '.dsh')
  return path.join(path.resolve(dshHome), 'credentials', 'finance-agent')
}

export function parseCredentialRef(ref) {
  const match = typeof ref === 'string' ? CREDENTIAL_REF.exec(ref) : null
  if (!match) throw new CredentialError('credential-invalid-ref', `invalid credential reference: ${String(ref)}`)
  return { scheme: match[1], name: match[2] }
}

/** Resolve a credential reference without ever logging its value. */
export async function resolveCredential(ref, { env = process.env, dir = credentialDir(env) } = {}) {
  const { scheme, name } = parseCredentialRef(ref)
  if (scheme === 'env') {
    const value = env[name]
    if (typeof value !== 'string' || value === '') {
      throw new CredentialError('credential-missing', `environment variable ${name} is not set`)
    }
    return value
  }
  try {
    const raw = await readFile(path.join(dir, name), 'utf8')
    const value = raw.replace(/\r?\n$/u, '')
    if (value === '') throw new CredentialError('credential-missing', `credential ${name} is empty`)
    return value
  } catch (error) {
    if (error instanceof CredentialError) throw error
    throw new CredentialError('credential-missing', `credential ${name} is not available`)
  }
}

const SECRET_KEY = /^(authorization|token|access[_-]?token|password|passwd|secret|api[_-]?key|cookie)$/iu

/** Recursively redact secret-looking fields and known secret values. */
export function redact(value, secrets = []) {
  const known = secrets.filter(s => typeof s === 'string' && s.length >= 4)
  const scrub = (text) => {
    let out = String(text)
    for (const secret of known) out = out.split(secret).join('***')
    return out
  }
  const walk = (node) => {
    if (typeof node === 'string') return scrub(node)
    if (Array.isArray(node)) return node.map(walk)
    if (node && typeof node === 'object') {
      const out = {}
      for (const [key, member] of Object.entries(node)) {
        out[key] = SECRET_KEY.test(key) ? '***' : walk(member)
      }
      return out
    }
    return node
  }
  return walk(value)
}
