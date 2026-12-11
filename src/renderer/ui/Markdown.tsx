import { Fragment, type ReactNode } from 'react'
import { isMarkdown, parseMarkdown, type Inline } from './mdparse'

const inline = (parts: Inline[]): ReactNode =>
  parts.map((p, i) => (p.kind === 'link' ? <a key={i} href={p.url} target="_blank" rel="noreferrer">{p.text}</a> : p.kind === 'code' ? <code key={i}>{p.text}</code> : p.kind === 'bold' ? <b key={i}>{p.text}</b> : <Fragment key={i}>{p.text}</Fragment>))

export function Markdown({ text, className }: { text: string; className?: string }) {
  if (!isMarkdown(text)) return <p className={className}>{text}</p>
  return (
    <div className={className ? `md ${className}` : 'md'} data-testid="markdown">
      {parseMarkdown(text).map((b, i) => {
        if (b.kind === 'heading') return <h3 key={i} className="md__h">{inline(b.inline)}</h3>
        if (b.kind === 'code') return <pre key={i} className="md__pre"><code>{b.text}</code></pre>
        if (b.kind === 'list') {
          const items = b.items.map((it, j) => <li key={j}>{inline(it)}</li>)
          return b.ordered ? <ol key={i}>{items}</ol> : <ul key={i}>{items}</ul>
        }
        return <p key={i}>{inline(b.inline)}</p>
      })}
    </div>
  )
}
