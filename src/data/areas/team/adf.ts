export interface AdfFile {
  id: string
  name: string
}

export interface AdfContext {
  files: AdfFile[]
  openUrl: string
}

type Node = { type?: unknown; text?: unknown; content?: unknown; attrs?: unknown; marks?: unknown }

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)
const str = (x: unknown): string => (typeof x === 'string' ? x : typeof x === 'number' ? String(x) : '')
const kids = (n: Node): Node[] => (Array.isArray(n.content) ? n.content.filter(isObj) : [])
const attrs = (n: Node): Record<string, unknown> => (isObj(n.attrs) ? n.attrs : {})
const web = (u: string) => /^(https?:\/\/|mailto:)/i.test(u)

function marked(n: Node, text: string): string {
  if (!text) return ''
  const marks = (Array.isArray(n.marks) ? n.marks.filter(isObj) : []) as { type?: unknown; attrs?: unknown }[]
  const has = (t: string) => marks.some((m) => m.type === t)
  const link = marks.find((m) => m.type === 'link')
  const href = link && isObj(link.attrs) ? str(link.attrs.href) : ''
  const clean = text.replace(/\r?\n/g, ' ')
  if (href && web(href)) return `[${clean.replace(/[[\]]/g, '')}](${href})`
  if (has('code')) return `\`${clean.replace(/`/g, "'")}\``
  const body = clean.replace(/[*]/g, '')
  if (has('strong')) return body.trim() ? `**${body}**` : body
  if (has('em')) return body.trim() ? `*${body.trim()}*` : body
  if (has('strike')) return body.trim() ? `~~${body}~~` : body
  return text
}

function media(n: Node, ctx: AdfContext): string {
  const a = attrs(n)
  const id = str(a.id)
  const alt = str(a.alt)
  const url = str(a.url)
  if (str(a.type) === 'external' && web(url)) return `[${alt || url}](${url})`
  const file = ctx.files.find((f) => f.id === id) ?? (alt ? ctx.files.find((f) => f.name === alt) : undefined)
  if (file) return `![${file.name.replace(/[[\]]/g, '')}](attachment:${file.id})`
  const label = (alt || 'attachment').replace(/[[\]]/g, '')
  return ctx.openUrl ? `[${label}](${ctx.openUrl})` : label
}

function inline(nodes: Node[], ctx: AdfContext): string {
  return nodes.map((n) => inlineOne(n, ctx)).join('')
}

function inlineOne(n: Node, ctx: AdfContext): string {
  const a = attrs(n)
  switch (n.type) {
    case 'text':
      return marked(n, str(n.text))
    case 'hardBreak':
      return '\n'
    case 'mention': {
      const name = str(a.text).replace(/^@/, '')
      return `@${name || 'someone'}`
    }
    case 'emoji':
      return str(a.text) || str(a.shortName)
    case 'inlineCard':
    case 'blockCard': {
      const url = str(a.url)
      return web(url) ? `[${url}](${url})` : ''
    }
    case 'date': {
      const t = Number(a.timestamp)
      return Number.isFinite(t) && t > 0 ? new Date(t).toISOString().slice(0, 10) : ''
    }
    case 'status':
    case 'placeholder':
      return str(a.text)
    case 'media':
      return media(n, ctx)
    default:
      return str(n.text) || inline(kids(n), ctx)
  }
}

const cell = (n: Node, ctx: AdfContext) =>
  kids(n)
    .map((b) => flat(b, ctx))
    .filter(Boolean)
    .join(' ')
    .replace(/\|/g, '\\|')

function flat(n: Node, ctx: AdfContext): string {
  return blocks([n], ctx).replace(/\s*\n+\s*/g, ' ').trim()
}

function list(n: Node, ctx: AdfContext, depth: number): string[] {
  const ordered = n.type === 'orderedList'
  const lines: string[] = []
  kids(n).forEach((item, i) => {
    const pad = '  '.repeat(depth)
    const marker = ordered ? `${i + 1}.` : '-'
    const parts = kids(item)
    const head = parts.filter((p) => p.type !== 'bulletList' && p.type !== 'orderedList')
    const text = head.map((p) => flat(p, ctx)).filter(Boolean).join(' ')
    const prefix = item.type === 'taskItem' ? (attrs(item).state === 'DONE' ? '[x] ' : '[ ] ') : ''
    lines.push(`${pad}${marker} ${prefix}${item.type === 'taskItem' ? inline(kids(item), ctx) : text}`.trimEnd())
    for (const sub of parts) if (sub.type === 'bulletList' || sub.type === 'orderedList') lines.push(...list(sub, ctx, depth + 1))
  })
  return lines
}

function block(n: Node, ctx: AdfContext): string {
  const a = attrs(n)
  switch (n.type) {
    case 'paragraph':
      return inline(kids(n), ctx).trim()
    case 'heading': {
      const level = Math.min(6, Math.max(1, Number(a.level) || 1))
      return `${'#'.repeat(level)} ${inline(kids(n), ctx).trim()}`
    }
    case 'bulletList':
    case 'orderedList':
    case 'taskList':
    case 'decisionList':
      return list(n, ctx, 0).join('\n')
    case 'codeBlock': {
      const text = kids(n).map((t) => str(t.text)).join('')
      const lang = /^[\w+#-]{1,20}$/.test(str(a.language)) ? str(a.language) : ''
      return `\`\`\`${lang}\n${text}\n\`\`\``
    }
    case 'blockquote':
    case 'panel':
      return blocks(kids(n), ctx).split('\n').map((l) => (l ? `> ${l}` : '>')).join('\n')
    case 'rule':
      return '---'
    case 'table': {
      const rows = kids(n).filter((r) => r.type === 'tableRow').map((r) => kids(r).map((c) => cell(c, ctx)))
      const width = Math.max(0, ...rows.map((r) => r.length))
      if (!width) return ''
      const pad = (r: string[]) => `| ${[...r, ...Array(width - r.length).fill('')].join(' | ')} |`
      return [pad(rows[0]), `| ${Array(width).fill('---').join(' | ')} |`, ...rows.slice(1).map(pad)].join('\n')
    }
    case 'mediaSingle':
    case 'mediaGroup':
      return kids(n).map((m) => (m.type === 'media' ? media(m, ctx) : '')).filter(Boolean).join('\n\n')
    case 'expand':
    case 'nestedExpand': {
      const title = str(a.title)
      return [title ? `**${title.replace(/\*/g, '')}**` : '', blocks(kids(n), ctx)].filter(Boolean).join('\n\n')
    }
    case 'text':
    case 'hardBreak':
    case 'mention':
    case 'emoji':
    case 'inlineCard':
    case 'blockCard':
    case 'date':
    case 'status':
    case 'placeholder':
    case 'media':
      return inlineOne(n, ctx)
    default: {
      const inner = kids(n)
      if (!inner.length) return str(n.text)
      return inner.every((c) => isInlineType(c.type)) ? inline(inner, ctx) : blocks(inner, ctx)
    }
  }
}

const INLINE = new Set(['text', 'hardBreak', 'mention', 'emoji', 'inlineCard', 'date', 'status', 'placeholder'])
const isInlineType = (t: unknown) => typeof t === 'string' && INLINE.has(t)

function blocks(nodes: Node[], ctx: AdfContext): string {
  return nodes.map((n) => block(n, ctx)).filter((s) => s.trim()).join('\n\n')
}

export function adfToMarkdown(doc: unknown, ctx: AdfContext): string {
  if (typeof doc === 'string') return doc.trim()
  if (!isObj(doc)) return ''
  try {
    return (doc.type === 'doc' ? blocks(kids(doc), ctx) : block(doc, ctx)).trim()
  } catch {
    return ''
  }
}
