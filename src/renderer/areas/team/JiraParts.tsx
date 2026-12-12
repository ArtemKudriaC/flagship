import { useEffect, useState, type ReactNode } from 'react'
import { fileSize, typeMark, type JiraFile, type JiraRef } from '../../../shared/contract-team'
import { href, setQuery } from '../../router'
import { dispatch, send, useStore } from '../../store'
import { Spinner } from '../../ui'

export function TypeMark({ type }: { type: string }) {
  return <span className="ttype" aria-hidden="true">{typeMark(type)}</span>
}

export const fmtDate = (iso: string, time = false): string => {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return time
    ? d.toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })
    : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

export function Chips({ items, testid }: { items: string[]; testid: string }) {
  return (
    <span className="tchips" data-testid={testid}>
      {items.map((x) => (
        <span className="chip" key={x}>{x}</span>
      ))}
    </span>
  )
}

export function RefRow({ r }: { r: JiraRef }) {
  const inList = useStore((s) => !!s.snap.jira[r.key])
  const open = (e: React.MouseEvent) => {
    if (inList) return
    e.preventDefault()
    void dispatch('jira.open', { key: r.key }).then((ok) => ok && setQuery({ issue: r.key, menu: null }))
  }
  return (
    <a className={r.done ? 'mini tref tref--done' : 'mini tref'} href={href('/team', { issue: r.key })} onClick={open} data-testid={`ref-${r.key}`}>
      {r.type && <TypeMark type={r.type} />}
      <span className="mini__key" title={r.key}>{r.key}</span>
      <span className="mini__title" title={r.title}>{r.title}</span>
      {r.status && <span className="tstat">{r.status}</span>}
    </a>
  )
}

const IMAGES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp'])
const LIMIT = 40
const cache = new Map<string, Promise<string | null>>()

function bytes(id: string, thumb: boolean): Promise<string | null> {
  const key = `${id}:${thumb}`
  const hit = cache.get(key)
  if (hit) return hit
  const p = send({ name: 'jira.attachment', args: thumb ? { id, thumb } : { id } }).then((r) => {
    if (!r.ok) return null
    const d = r.data as { mime?: string; data?: string } | undefined
    return d?.mime && IMAGES.has(d.mime) && d.data ? `data:${d.mime};base64,${d.data}` : null
  })
  cache.set(key, p)
  void p.then((v) => v === null && cache.delete(key))
  while (cache.size > LIMIT) cache.delete(cache.keys().next().value as string)
  return p
}

export const attachmentUrl = (issueUrl: string | undefined, f: JiraFile): string | undefined => {
  try {
    return issueUrl ? `${new URL(issueUrl).origin}/secure/attachment/${f.id}/${encodeURIComponent(f.name)}` : undefined
  } catch {
    return undefined
  }
}

function Tile({ url, className, testid, label, children }: { url?: string; className: string; testid: string; label: string; children: ReactNode }) {
  return url ? (
    <a className={`ic-att ${className} tatt`} href={url} target="_blank" rel="noreferrer" aria-label={label} data-testid={testid}>{children}</a>
  ) : (
    <span className={`ic-att ${className} tatt`} aria-label={label} data-testid={testid}>{children}</span>
  )
}

const SHEET = [100, 100, 80]

function FileTile({ f, url, note, inline }: { f: JiraFile; url?: string; note?: string; inline?: boolean }) {
  const ext = f.name.includes('.') ? (f.name.split('.').pop() ?? '').toUpperCase() : ''
  return (
    <Tile url={url} className="ic-att--pdf" testid={`jira-${inline ? 'inline-file' : 'file'}-${f.id}`} label={`Open ${f.name}`}>
      <span className="ic-att__sheet">
        <span className="skeleton" style={{ height: 4, width: '70%', background: 'var(--text-3)' }} />
        {SHEET.map((w, i) => (
          <span key={i} className="skeleton" style={{ height: 3, width: `${w}%` }} />
        ))}
      </span>
      <span style={{ lineHeight: 1.4, minWidth: 0 }}>
        <b style={{ fontWeight: 600 }}>{f.name}</b>
        <br />
        <span style={{ color: 'var(--text-2)', fontSize: 'var(--fs-meta)' }}>{note ?? [ext, fileSize(f.size)].filter(Boolean).join(', ')}</span>
      </span>
    </Tile>
  )
}

export function JiraAttachment({ f, issueUrl, thumb, inline }: { f: JiraFile; issueUrl?: string; thumb?: boolean; inline?: boolean }) {
  const url = attachmentUrl(issueUrl, f)
  const image = IMAGES.has(f.mime)
  const [src, setSrc] = useState<string | null | undefined>(undefined)
  useEffect(() => {
    if (!image) return
    let live = true
    void bytes(f.id, !!thumb).then((v) => live && setSrc(v))
    return () => {
      live = false
    }
  }, [f.id, image, thumb])
  if (!image) return <FileTile f={f} url={url} inline={inline} />
  if (src === null) return <FileTile f={f} url={url} note="Open in Jira" inline={inline} />
  return (
    <Tile url={url} className="ic-att--image" testid={`jira-${inline ? 'inline' : 'image'}-${f.id}`} label={`Open ${f.name}`}>
      <span className="ic-att__ground">{src ? <img className="tatt__img" src={src} alt={f.name} /> : <Spinner size={18} />}</span>
      <span className="ic-att__foot">
        <span style={{ flex: 1 }}>{f.name}</span>
        <span className="ic-att__size">{fileSize(f.size)}</span>
      </span>
    </Tile>
  )
}

export function mediaFor(files: JiraFile[] | undefined, issueUrl: string | undefined) {
  return (src: string, alt: string): ReactNode => {
    const id = src.startsWith('attachment:') ? src.slice('attachment:'.length) : ''
    const f = files?.find((x) => x.id === id)
    return f ? (
      <div className="tmedia">
        <JiraAttachment f={f} issueUrl={issueUrl} inline />
      </div>
    ) : (
      <p>{alt}</p>
    )
  }
}
