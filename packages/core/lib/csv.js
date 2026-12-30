/**
 * Minimal CSV parser/writer (RFC 4180 style, handles quotes and CRLF).
 */

export function parseCsv(text) {
  const input = String(text).replace(/^\uFEFF/u, '')
  const rows = []
  let row = []
  let field = ''
  let inQuotes = false
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i]
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') { field += '"'; i += 1 } else inQuotes = false
      } else field += ch
      continue
    }
    if (ch === '"') { inQuotes = true; continue }
    if (ch === ',') { row.push(field); field = ''; continue }
    if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && input[i + 1] === '\n') i += 1
      row.push(field)
      field = ''
      if (row.length > 1 || row[0] !== '') rows.push(row)
      row = []
      continue
    }
    field += ch
  }
  if (field !== '' || row.length > 0) {
    row.push(field)
    if (row.length > 1 || row[0] !== '') rows.push(row)
  }
  if (rows.length === 0) return { header: [], rows: [] }
  const header = rows[0]
  return { header, rows: rows.slice(1) }
}

export function csvToObjects(header, rows) {
  return rows.map((cells) => {
    const obj = {}
    header.forEach((key, index) => { obj[key] = cells[index] ?? '' })
    return obj
  })
}

function escapeField(value) {
  const text = value === null || value === undefined ? '' : String(value)
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

export function toCsv(header, rows) {
  const lines = [header.map(escapeField).join(',')]
  for (const row of rows) lines.push(row.map(escapeField).join(','))
  return lines.join('\n') + '\n'
}

const NUMERIC = /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/

/** Parse numeric-looking cells while keeping codes/dates as strings. */
export function coerceValue(value) {
  if (typeof value !== 'string') return value
  if (NUMERIC.test(value)) return Number(value)
  return value
}
