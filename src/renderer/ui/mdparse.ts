export type Inline =
  | { kind: 'text' | 'code' | 'bold' | 'italic' | 'strike'; text: string; url?: undefined }
  | { kind: 'link'; text: string; url: string }

export type Block =
  | { kind: 'heading'; level: number; inline: Inline[] }
  | { kind: 'paragraph'; inline: Inline[] }
  | { kind: 'list'; ordered: boolean; items: Inline[][]; levels?: number[] }
  | { kind: 'code'; text: string }
  | { kind: 'image'; alt: string; src: string }
  | { kind: 'quote'; blocks: Block[] }
  | { kind: 'table'; head: Inline[][]; rows: Inline[][][] }
  | { kind: 'rule' }

const FENCE = /^\s*```/
const HEADING = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/
const ITEM = /^\s*(?:[-*+]|\d+[.)])\s+(.*)$/
const ORDERED = /^\s*\d+[.)]\s/
const IMAGE = /^\s*!\[([^\]\n]*)\]\(([^)\s]*)\)\s*$/
const RULE = /^\s{0,3}([-*_])(\s*\1){2,}\s*$/
const QUOTE = /^\s{0,3}>\s?(.*)$/
const TABLE_ROW = /^\s*\|.*\|\s*$/
const TABLE_RULE = /^\s*\|(\s*:?-{3,}:?\s*\|)+\s*$/
const RICH = /^\s*!\[[^\]\n]*\]\([^)\s]*\)\s*$|^\s{0,3}>\s?\S|^\s*\|.*\|\s*$|^\s{0,3}([-*_])(\s*\1){2,}\s*$|~~[^~\n]+~~|(?<![\w*])\*(?=\S)[^*\n]*\S\*(?![\w*])/m

export function isRich(text: string): boolean {
  return isMarkdown(text) || RICH.test(text)
}

export function isMarkdown(text: string): boolean {
  return /^\s{0,3}#{1,6}\s+\S/m.test(text) || /^\s*(?:[-*+]|\d+[.)])\s+\S/m.test(text) || /^\s*```/m.test(text) || /`[^`\n]+`/.test(text) || /\[[^\]\n]+\]\([^)\s]+\)/.test(text) || /\*\*[^*\n]+\*\*/.test(text) || /https?:\/\/\S/.test(text)
}

export function parseInline(text: string, rich = false): Inline[] {
  const out: Inline[] = []
  const push = (kind: 'text' | 'code' | 'bold' | 'italic' | 'strike', t: string) => {
    if (!t) return
    const last = out[out.length - 1]
    if (kind === 'text' && last?.kind === 'text') last.text += t
    else out.push({ kind, text: t })
  }
  const re = rich
    ? /`([^`\n]+)`|\*\*([^*\n]+)\*\*|!?\[([^\]\n]*)\]\(([^)\s]*)\)|(https?:\/\/[^\s<>"')\]]*[^\s<>"')\].,;:!?])|~~([^~\n]+)~~|(?<![\w*])\*(?=\S)([^*\n]*\S)\*(?![\w*])|(?<!\w)_(?=\S)([^_\n]*\S)_(?!\w)/g
    : /`([^`\n]+)`|\*\*([^*\n]+)\*\*|!?\[([^\]\n]*)\]\(([^)\s]*)\)|(https?:\/\/[^\s<>"')\]]*[^\s<>"')\].,;:!?])/g
  let at = 0
  for (let m = re.exec(text); m; m = re.exec(text)) {
    push('text', text.slice(at, m.index))
    if (m[1] !== undefined) push('code', m[1])
    else if (m[2] !== undefined) push('bold', m[2])
    else if (m[6] !== undefined) push('strike', m[6])
    else if (m[7] !== undefined || m[8] !== undefined) push('italic', m[7] ?? m[8])
    else if (m[5] !== undefined) out.push({ kind: 'link', text: m[5], url: m[5] })
    else if (/^https?:\/\//.test(m[4] ?? '') && !m[0].startsWith('!')) out.push({ kind: 'link', text: m[3] || m[4], url: m[4] })
    else push('text', m[3] || m[4])
    at = m.index + m[0].length
  }
  push('text', text.slice(at))
  return out
}

const cells = (line: string): string[] => {
  const inner = line.trim().replace(/^\|/, '').replace(/\|$/, '')
  return inner.split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'))
}

export function parseMarkdown(text: string, rich = false): Block[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const blocks: Block[] = []
  let para: string[] = []
  let list: { ordered: boolean; items: Inline[][]; levels: number[] } | null = null
  const inline = (t: string) => parseInline(t, rich)
  const flush = () => {
    if (para.length) blocks.push({ kind: 'paragraph', inline: inline(para.join(' ')) })
    para = []
    if (list) blocks.push({ kind: 'list', ordered: list.ordered, items: list.items, ...(rich ? { levels: list.levels } : {}) })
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
    if (rich) {
      const img = line.match(IMAGE)
      if (img) {
        flush()
        blocks.push({ kind: 'image', alt: img[1], src: img[2] })
        continue
      }
      if (RULE.test(line) && !ITEM.test(line)) {
        flush()
        blocks.push({ kind: 'rule' })
        continue
      }
      if (QUOTE.test(line)) {
        flush()
        const inner: string[] = []
        for (; i < lines.length && QUOTE.test(lines[i]); i++) inner.push(lines[i].match(QUOTE)?.[1] ?? '')
        i--
        blocks.push({ kind: 'quote', blocks: parseMarkdown(inner.join('\n'), true) })
        continue
      }
      if (TABLE_ROW.test(line) && TABLE_RULE.test(lines[i + 1] ?? '')) {
        flush()
        const head = cells(line).map(inline)
        const rows: Inline[][][] = []
        for (i += 2; i < lines.length && TABLE_ROW.test(lines[i]); i++) rows.push(cells(lines[i]).map(inline))
        i--
        blocks.push({ kind: 'table', head, rows })
        continue
      }
    }
    const h = line.match(HEADING)
    if (h) {
      flush()
      blocks.push({ kind: 'heading', level: h[1].length, inline: inline(h[2]) })
      continue
    }
    const item = line.match(ITEM)
    if (item) {
      if (para.length) flush()
      const ordered = ORDERED.test(line)
      if (list && list.ordered !== ordered) flush()
      list = list ?? { ordered, items: [], levels: [] }
      list.items.push(inline(item[1]))
      list.levels.push(Math.min(3, Math.floor((line.match(/^\s*/)?.[0].length ?? 0) / 2)))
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
