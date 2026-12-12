import { Fragment, type ReactNode } from 'react'
import { isMarkdown, isRich, parseMarkdown, type Block, type Inline } from './mdparse'

const MENTION = /(@all\b|@[\w-]+ lead\b|(?<![\w.@])@[A-Za-z][\w-]*)/

export const withMentions = (text: string): ReactNode =>
  MENTION.test(text) ? text.split(MENTION).map((p, i) => (i % 2 ? <span key={i} className="ic-mention">{p}</span> : <Fragment key={i}>{p}</Fragment>)) : text

const inline = (parts: Inline[]): ReactNode =>
  parts.map((p, i) =>
    p.kind === 'link' ? <a key={i} href={p.url} target="_blank" rel="noreferrer">{p.text}</a>
    : p.kind === 'code' ? <code key={i}>{p.text}</code>
    : p.kind === 'bold' ? <b key={i}>{p.text}</b>
    : p.kind === 'italic' ? <i key={i}>{p.text}</i>
    : p.kind === 'strike' ? <s key={i}>{p.text}</s>
    : <Fragment key={i}>{withMentions(p.text)}</Fragment>,
  )

type Media = (src: string, alt: string) => ReactNode

function blocksOf(list: Block[], media?: Media): ReactNode {
  return list.map((b, i) => {
    if (b.kind === 'heading') return <h3 key={i} className="md__h">{inline(b.inline)}</h3>
    if (b.kind === 'code') return <pre key={i} className="md__pre"><code>{b.text}</code></pre>
    if (b.kind === 'rule') return <hr key={i} className="md__rule" />
    if (b.kind === 'quote') return <blockquote key={i} className="md__quote">{blocksOf(b.blocks, media)}</blockquote>
    if (b.kind === 'image') return <Fragment key={i}>{media?.(b.src, b.alt) ?? <p>{b.alt}</p>}</Fragment>
    if (b.kind === 'table') {
      return (
        <div key={i} className="md__table">
          <table>
            <thead><tr>{b.head.map((c, j) => <th key={j}>{inline(c)}</th>)}</tr></thead>
            <tbody>{b.rows.map((r, j) => <tr key={j}>{r.map((c, k) => <td key={k}>{inline(c)}</td>)}</tr>)}</tbody>
          </table>
        </div>
      )
    }
    if (b.kind === 'list') {
      const items = b.items.map((it, j) => <li key={j} style={b.levels?.[j] ? { marginLeft: b.levels[j] * 18 } : undefined}>{inline(it)}</li>)
      return b.ordered ? <ol key={i}>{items}</ol> : <ul key={i}>{items}</ul>
    }
    return <p key={i}>{inline(b.inline)}</p>
  })
}

export function Markdown({ text, className, rich, media }: { text: string; className?: string; rich?: boolean; media?: Media }) {
  if (!(rich ? isRich(text) : isMarkdown(text))) return <p className={className}>{withMentions(text)}</p>
  return (
    <div className={className ? `md ${className}` : 'md'} data-testid="markdown">
      {blocksOf(parseMarkdown(text, rich), media)}
    </div>
  )
}
