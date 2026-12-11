import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { root } from './lib.mjs'

export const boardsDir = process.env.SQUAD_BOARDS ?? path.resolve(root, '..', 'ai-core', 'design', 'squad-app', 'screens')

const FONT = (w) =>
  `@font-face{font-family:Inter;font-weight:${w};src:url(file://${root}/node_modules/@fontsource/inter/files/inter-latin-${w}-normal.woff2) format('woff2')}`

function evalIn(expr, scope) {
  try {
    return new Function('scope', `with(scope){return (${expr})}`)(scope)
  } catch {
    return undefined
  }
}

function findClose(s, tag, from) {
  const re = new RegExp(`<(/?)${tag}\\b`, 'g')
  re.lastIndex = from
  let depth = 1
  let m
  while ((m = re.exec(s))) {
    depth += m[1] ? -1 : 1
    if (!depth) return m.index
  }
  return -1
}

function expand(s, scope) {
  let out = ''
  let i = 0
  const open = /<(sc-if|sc-for)\b([^>]*)>/g
  for (;;) {
    open.lastIndex = i
    const m = open.exec(s)
    if (!m) break
    out += s.slice(i, m.index)
    const end = findClose(s, m[1], open.lastIndex)
    const inner = s.slice(open.lastIndex, end)
    const attr = (n) => (m[2].match(new RegExp(`${n}="\\{\\{\\s*([^}]*?)\\s*\\}\\}"`)) ?? [])[1]
    if (m[1] === 'sc-if') {
      if (evalIn(attr('value') ?? 'false', scope)) out += expand(inner, scope)
    } else {
      const as = (m[2].match(/\bas="([^"]+)"/) ?? [])[1]
      for (const item of evalIn(attr('list') ?? '[]', scope) ?? []) out += expand(inner, { ...scope, [as]: item })
    }
    i = s.indexOf('>', end) + 1
  }
  out += s.slice(i)
  return out.replace(/\{\{\s*([^}]*?)\s*\}\}/g, (_, e) => {
    const v = evalIn(e, scope)
    return v == null ? '' : String(v)
  })
}

export function renderBoard(name, seen = new Set(), overrides = {}) {
  const src = fs.readFileSync(path.join(boardsDir, `${name}.dc.html`), 'utf8')
  const dcScript = (src.match(/<script type="text\/x-dc"[^>]*>([\s\S]*?)<\/script>/) ?? [])[1] ?? ''
  const propsAttr = (src.match(/data-props='([^']*)'/) ?? [])[1] ?? '{}'
  const props = {}
  for (const [k, v] of Object.entries(JSON.parse(propsAttr))) if (v && typeof v === 'object' && 'default' in v) props[k] = v.default
  Object.assign(props, overrides)
  let vals = {}
  if (dcScript) {
    const ctx = vm.createContext({ DCLogic: class { constructor() { this.props = props } } })
    vm.runInContext(`${dcScript}\nthis.__C = Component`, ctx)
    vals = new ctx.__C().renderVals()
  }
  const helmet = (src.match(/<helmet>([\s\S]*?)<\/helmet>/) ?? [])[1] ?? ''
  const styles = [...helmet.matchAll(/<style>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n')
  let body = (src.match(/<x-dc>([\s\S]*?)<\/x-dc>/) ?? [])[1] ?? ''
  body = body.replace(/<helmet>[\s\S]*?<\/helmet>/, '')
  body = body.replace(/<dc-import name="([^"]+)"([^>]*)><\/dc-import>/g, (_, n, rest) => {
    if (seen.has(n)) return ''
    const passed = {}
    for (const a of rest.matchAll(/([\w-]+)="([^"]*)"/g)) {
      if (a[1] === 'hint-size') continue
      const expr = a[2].match(/^\{\{\s*(.*?)\s*\}\}$/)
      passed[a[1]] = expr ? evalIn(expr[1], { yes: true, no: false, ...vals }) : a[2]
    }
    return renderBoard(n, new Set([...seen, name]), passed).match(/<body>([\s\S]*)<\/body>/)[1]
  })
  body = expand(body, vals)
  return `<!doctype html><html><head><meta charset="utf-8"><style>${[400, 500, 600, 700].map(FONT).join('')}body{margin:0}${styles}</style></head><body>${body}</body></html>`
}
