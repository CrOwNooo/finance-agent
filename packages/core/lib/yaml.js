/**
 * Minimal YAML subset parser + emitter (zero dependencies).
 * Supports block maps/sequences, flow maps/sequences, quoted/plain scalars,
 * block scalars (| and >), comments and null/bool/number literals.
 * It intentionally covers the shapes used by Finance Agent profiles,
 * contracts, pipelines and knowledge files.
 */

function stripComment(line) {
  let quote = null
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]
    if (quote) {
      if (ch === quote) {
        if (quote === "'" && line[i + 1] === "'") i += 1
        else if (quote === '"' && line[i - 1] === '\\') { /* escaped */ } else quote = null
      }
      continue
    }
    if (ch === "'" || ch === '"') { quote = ch; continue }
    if (ch === '#' && (i === 0 || /\s/.test(line[i - 1]))) return line.slice(0, i).trimEnd()
  }
  return line.trimEnd()
}

function parseScalar(raw) {
  const text = raw.trim()
  if (text === '' || text === '~' || text === 'null' || text === 'Null' || text === 'NULL') return null
  if (text === 'true' || text === 'True' || text === 'TRUE') return true
  if (text === 'false' || text === 'False' || text === 'FALSE') return false
  if (text.startsWith('"') && text.endsWith('"') && text.length >= 2) {
    try { return JSON.parse(text) } catch { return text.slice(1, -1) }
  }
  if (text.startsWith("'") && text.endsWith("'") && text.length >= 2) {
    return text.slice(1, -1).replace(/''/g, "'")
  }
  if (/^[-+]?(?:\d+\.\d*|\.\d+|\d+)(?:[eE][-+]?\d+)?$/.test(text)) return Number(text)
  return text
}

function parseFlow(input) {
  let i = 0
  const s = input
  const ws = () => { while (i < s.length && /\s/.test(s[i])) i += 1 }
  const parseString = () => {
    const quote = s[i]
    let out = ''
    i += 1
    while (i < s.length) {
      const ch = s[i]
      if (quote === '"' && ch === '\\') { out += s[i + 1] ?? ''; i += 2; continue }
      if (ch === quote) {
        if (quote === "'" && s[i + 1] === "'") { out += "'"; i += 2; continue }
        i += 1
        return out
      }
      out += ch
      i += 1
    }
    return out
  }
  const parseValue = () => {
    ws()
    const ch = s[i]
    if (ch === '[') {
      i += 1
      const arr = []
      ws()
      if (s[i] === ']') { i += 1; return arr }
      for (;;) {
        arr.push(parseValue())
        ws()
        if (s[i] === ',') { i += 1; continue }
        if (s[i] === ']') { i += 1; return arr }
        if (i >= s.length) return arr
      }
    }
    if (ch === '{') {
      i += 1
      const obj = {}
      ws()
      if (s[i] === '}') { i += 1; return obj }
      for (;;) {
        ws()
        let key
        if (s[i] === '"' || s[i] === "'") key = parseString()
        else {
          const start = i
          while (i < s.length && s[i] !== ':' && s[i] !== ',' && s[i] !== '}') i += 1
          key = s.slice(start, i).trim()
        }
        ws()
        if (s[i] === ':') i += 1
        obj[key] = parseValue()
        ws()
        if (s[i] === ',') { i += 1; continue }
        if (s[i] === '}') { i += 1; return obj }
        if (i >= s.length) return obj
      }
    }
    if (ch === '"' || ch === "'") return parseString()
    const start = i
    while (i < s.length && s[i] !== ',' && s[i] !== ']' && s[i] !== '}') i += 1
    return parseScalar(s.slice(start, i))
  }
  return parseValue()
}

function isFlowStart(text) {
  return text.startsWith('{') || text.startsWith('[')
}

function parseKeyLine(content) {
  // Split "key: value" where the key is a simple identifier or quoted string.
  if (content.startsWith('"') || content.startsWith("'")) {
    const quote = content[0]
    let i = 1
    while (i < content.length) {
      if (content[i] === quote) {
        if (quote === "'" && content[i + 1] === "'") { i += 2; continue }
        break
      }
      if (quote === '"' && content[i] === '\\') i += 1
      i += 1
    }
    const rest = content.slice(i + 1).trimStart()
    if (!rest.startsWith(':')) return null
    return { key: parseScalar(content.slice(0, i + 1)), rest: rest.slice(1).trim() }
  }
  const match = /^([^:#][^:]*?):(?:\s|$)/.exec(content)
  if (!match) return null
  return { key: match[1].trim(), rest: content.slice(match[0].length).trim() }
}

export function parseYaml(text) {
  const rawLines = String(text).replace(/\r\n?/g, '\n').split('\n')
  const lines = []
  for (const raw of rawLines) {
    const cleaned = stripComment(raw)
    if (cleaned.trim() === '') { lines.push({ blank: true, indent: Infinity, content: '' }); continue }
    const indent = cleaned.length - cleaned.trimStart().length
    lines.push({ blank: false, indent, content: cleaned.trimStart(), raw: cleaned })
  }
  let idx = 0
  const skipBlank = () => { while (idx < lines.length && lines[idx].blank) idx += 1 }

  function parseBlockScalar(parentIndent, indicator) {
    const folded = indicator.startsWith('>')
    const chomp = indicator.includes('-') ? 'strip' : indicator.includes('+') ? 'keep' : 'clip'
    const collected = []
    let blockIndent = null
    while (idx < lines.length) {
      const line = lines[idx]
      if (line.blank) { collected.push(''); idx += 1; continue }
      if (line.indent <= parentIndent) break
      if (blockIndent === null) blockIndent = line.indent
      collected.push(line.raw.slice(Math.min(blockIndent, line.raw.length)))
      idx += 1
    }
    while (collected.length && collected[collected.length - 1] === '' && chomp !== 'keep') collected.pop()
    let out = folded ? collected.join(' ').replace(/\s+/g, ' ').trim() : collected.join('\n')
    if (chomp === 'clip') out = out.replace(/\n+$/u, '')
    return out
  }

  function parseValueText(rest, indent) {
    if (rest === '|' || rest === '|-' || rest === '|+' || rest === '>' || rest === '>-' || rest === '>+') {
      return parseBlockScalar(indent, rest)
    }
    if (isFlowStart(rest)) return parseFlow(rest)
    return parseScalar(rest)
  }

  function parseNode(minIndent) {
    skipBlank()
    if (idx >= lines.length) return null
    const first = lines[idx]
    if (first.indent < minIndent) return null
    if (first.content === '-' || first.content.startsWith('- ')) return parseSequence(first.indent)
    return parseMapping(first.indent)
  }

  function parseSequence(indent) {
    const arr = []
    for (;;) {
      skipBlank()
      if (idx >= lines.length) break
      const line = lines[idx]
      if (line.indent !== indent || !(line.content === '-' || line.content.startsWith('- '))) break
      const rest = line.content === '-' ? '' : line.content.slice(2).trim()
      idx += 1
      if (rest === '') {
        skipBlank()
        if (idx < lines.length && lines[idx].indent > indent) arr.push(parseNode(lines[idx].indent))
        else arr.push(null)
        continue
      }
      if (isFlowStart(rest)) { arr.push(parseFlow(rest)); continue }
      const keyed = parseKeyLine(rest)
      if (keyed) {
        const obj = {}
        const childIndent = indent + 2
        if (keyed.rest === '') {
          skipBlank()
          if (idx < lines.length && lines[idx].indent > indent) obj[keyed.key] = parseNode(lines[idx].indent)
          else obj[keyed.key] = null
        } else {
          obj[keyed.key] = parseValueText(keyed.rest, indent)
        }
        // Additional keys of this inline map at childIndent (or deeper).
        for (;;) {
          skipBlank()
          if (idx >= lines.length) break
          const next = lines[idx]
          if (next.indent <= indent) break
          if (next.indent !== childIndent && next.indent < childIndent) break
          const nestedKey = parseKeyLine(next.content)
          if (!nestedKey) break
          idx += 1
          if (nestedKey.rest === '') {
            skipBlank()
            if (idx < lines.length && lines[idx].indent > next.indent) obj[nestedKey.key] = parseNode(lines[idx].indent)
            else obj[nestedKey.key] = null
          } else {
            obj[nestedKey.key] = parseValueText(nestedKey.rest, next.indent)
          }
        }
        arr.push(obj)
        continue
      }
      arr.push(parseScalar(rest))
    }
    return arr
  }

  function parseMapping(indent) {
    const obj = {}
    for (;;) {
      skipBlank()
      if (idx >= lines.length) break
      const line = lines[idx]
      if (line.indent !== indent) break
      if (line.content === '-' || line.content.startsWith('- ')) break
      const keyed = parseKeyLine(line.content)
      if (!keyed) break
      idx += 1
      if (keyed.rest === '') {
        skipBlank()
        if (idx < lines.length && lines[idx].indent > indent) obj[keyed.key] = parseNode(lines[idx].indent)
        else obj[keyed.key] = null
      } else {
        obj[keyed.key] = parseValueText(keyed.rest, indent)
      }
    }
    return obj
  }

  skipBlank()
  if (idx >= lines.length) return null
  const value = parseNode(lines[idx].indent)
  skipBlank()
  return value
}

function formatScalar(value) {
  if (value === null || value === undefined) return 'null'
  if (typeof value === 'boolean' || typeof value === 'number') return String(value)
  const text = String(value)
  if (text === '' || /^(?:null|~|true|false|[-+]?\d+(?:\.\d+)?)$/i.test(text) || /[:#\n\r]|^\s|\s$/u.test(text)) {
    return JSON.stringify(text)
  }
  return text
}

/** Emit a simple YAML document (maps, arrays, scalars). */
export function stringifyYaml(value, indent = 0) {
  const pad = ' '.repeat(indent)
  if (Array.isArray(value)) {
    if (value.length === 0) return `${pad}[]`
    return value.map((item) => {
      if (item !== null && typeof item === 'object') {
        if (Array.isArray(item)) return `${pad}-\n${stringifyYaml(item, indent + 2)}`
        const entries = Object.entries(item)
        if (entries.length === 0) return `${pad}- {}`
        const [firstKey, firstValue] = entries[0]
        const lines = []
        const isEmptyContainer = (member) => member !== null && typeof member === 'object'
          && (Array.isArray(member) ? member.length === 0 : Object.keys(member).length === 0)
        if (isEmptyContainer(firstValue)) {
          lines.push(`${pad}- ${firstKey}: ${Array.isArray(firstValue) ? '[]' : '{}'}`)
        } else if (firstValue !== null && typeof firstValue === 'object') {
          lines.push(`${pad}- ${firstKey}:`)
          lines.push(stringifyYaml(firstValue, indent + 4))
        } else {
          lines.push(`${pad}- ${firstKey}: ${formatScalar(firstValue)}`)
        }
        for (const [key, member] of entries.slice(1)) {
          if (isEmptyContainer(member)) {
            lines.push(`${pad}  ${key}: ${Array.isArray(member) ? '[]' : '{}'}`)
          } else if (member !== null && typeof member === 'object') {
            lines.push(`${pad}  ${key}:`)
            lines.push(stringifyYaml(member, indent + 4))
          } else {
            lines.push(`${pad}  ${key}: ${formatScalar(member)}`)
          }
        }
        return lines.join('\n')
      }
      return `${pad}- ${formatScalar(item)}`
    }).join('\n')
  }
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value).filter(([, member]) => member !== undefined)
    if (entries.length === 0) return `${pad}{}`
    return entries.map(([key, member]) => {
      if (member !== null && typeof member === 'object') {
        if (Array.isArray(member) && member.length === 0) return `${pad}${key}: []`
        if (!Array.isArray(member) && Object.keys(member).length === 0) return `${pad}${key}: {}`
        return `${pad}${key}:\n${stringifyYaml(member, indent + 2)}`
      }
      return `${pad}${key}: ${formatScalar(member)}`
    }).join('\n')
  }
  return `${pad}${formatScalar(value)}`
}
