export type Inline = { kind: 'text'; text: string } | { kind: 'code'; text: string } | { kind: 'bold'; text: string }

export type Block =
  | { kind: 'heading'; level: number; inline: Inline[] }
  | { kind: 'paragraph'; inline: Inline[] }
  | { kind: 'list'; ordered: boolean; items: Inline[][] }
  | { kind: 'code'; text: string }

const FENCE = /^\s*```/
const HEADING = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/
const ITEM = /^\s*(?:[-*+]|\d+[.)])\s+(.*)$/
const ORDERED = /^\s*\d+[.)]\s/

export function isMarkdown(text: string): boolean {
  return /^\s{0,3}#{1,6}\s+\S/m.test(text) || /^\s*(?:[-*+]|\d+[.)])\s+\S/m.test(text) || /^\s*```/m.test(text) || /`[^`\n]+`/.test(text) || /\[[^\]\n]+\]\([^)\s]+\)/.test(text) || /\*\*[^*\n]+\*\*/.test(text)
}

export function parseInline(text: string): Inline[] {
  const out: Inline[] = []
  const push = (kind: Inline['kind'], t: string) => {
    if (!t) return
    const last = out[out.length - 1]
    if (kind === 'text' && last?.kind === 'text') last.text += t
    else out.push({ kind, text: t })
  }
  const re = /`([^`\n]+)`|\*\*([^*\n]+)\*\*|!?\[([^\]\n]*)\]\(([^)\s]*)\)/g
  let at = 0
  for (let m = re.exec(text); m; m = re.exec(text)) {
    push('text', text.slice(at, m.index))
    if (m[1] !== undefined) push('code', m[1])
    else if (m[2] !== undefined) push('bold', m[2])
    else push('text', m[3] || m[4])
    at = m.index + m[0].length
  }
  push('text', text.slice(at))
  return out
}

export function parseMarkdown(text: string): Block[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const blocks: Block[] = []
  let para: string[] = []
  let list: { ordered: boolean; items: Inline[][] } | null = null
  const flush = () => {
    if (para.length) blocks.push({ kind: 'paragraph', inline: parseInline(para.join(' ')) })
    para = []
    if (list) blocks.push({ kind: 'list', ...list })
    list = null
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (FENCE.test(line)) {
      flush()
      const body: string[] = []
      for (i++; i < lines.length && !FENCE.test(lines[i]); i++) body.push(lines[i])
      blocks.push({ kind: 'code', text: body.join('\n') })
      continue
    }
    const h = line.match(HEADING)
    if (h) {
      flush()
      blocks.push({ kind: 'heading', level: h[1].length, inline: parseInline(h[2]) })
      continue
    }
    const item = line.match(ITEM)
    if (item) {
      if (para.length) flush()
      const ordered = ORDERED.test(line)
      if (list && list.ordered !== ordered) flush()
      list = list ?? { ordered, items: [] }
      list.items.push(parseInline(item[1]))
      continue
    }
    if (!line.trim()) {
      flush()
      continue
    }
    if (list && /^\s+\S/.test(line)) {
      list.items[list.items.length - 1].push({ kind: 'text', text: ` ${line.trim()}` })
      continue
    }
    if (list) flush()
    para.push(line.trim())
  }
  flush()
  return blocks
}
