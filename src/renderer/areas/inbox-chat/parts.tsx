import type { CSSProperties } from 'react'
import type { Shape } from '../../../shared/contract'
import type { AttachmentX, EyeLook } from '../../../shared/contract-inbox'
import { dispatch, REMOTE_REASON, useRemoteOn } from '../../store'
import { usePreview, Icon } from '../../ui'

const RADIUS: Record<Shape, string> = {
  circle: '50%',
  blob: '58% 42% 55% 45% / 48% 52% 48% 52%',
  squircle: '32%',
  square: '6px',
}

export interface Eye { w: number; h: number; gap: number; round?: boolean }

export const eyeFor = (look: EyeLook, size: number): Eye => {
  const k = size / 30
  if (look === 'working') return { w: 2, h: 8 * k, gap: 5 * k }
  if (look === 'waiting') return { w: 7 * k, h: 2, gap: 5 * k }
  return { w: 2.5, h: 2.5, gap: 5 * k, round: true }
}

interface MarkProps {
  shape: Shape
  size: number
  fill: string
  eye?: Eye
  single?: boolean
  eyeColor?: string
  ring?: boolean
}

export function LeadMark({ shape, size, fill, eye, single, eyeColor = 'var(--mark-eyes)', ring }: MarkProps) {
  const style: CSSProperties = {
    width: size,
    height: size,
    background: fill,
    borderRadius: RADIUS[shape],
    boxShadow: ring ? '0 0 0 2px var(--ground)' : undefined,
  }
  const bar: CSSProperties | undefined = eye && {
    width: eye.w,
    height: eye.h,
    borderRadius: eye.round ? '50%' : 1,
    background: eyeColor,
  }
  return (
    <span className="ic-mark" style={{ ...style, gap: eye?.gap }} data-testid="lead-mark">
      {bar && <span style={bar} />}
      {bar && !single && <span style={bar} />}
    </span>
  )
}

export const checkIcon = (size: number) => (
  <svg width={size} height={size} viewBox="0 0 14 14" aria-hidden="true" style={{ flex: 'none' }}>
    <circle cx="7" cy="7" r="7" fill="var(--ink)" />
    <path d="M4 7.2l2 2 4-4.2" stroke="var(--on-ink)" strokeWidth="1.7" fill="none" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
)

export const openIcon = (size: number) => (
  <svg width={size} height={size} viewBox="0 0 14 14" aria-hidden="true" style={{ flex: 'none' }}>
    <circle cx="7" cy="7" r="6.2" fill="none" stroke="var(--line-strong)" strokeWidth="1.6" />
  </svg>
)

const PDF_LINES = [100, 100, 80, 100, 60]

export function AttachmentView({ a, thread }: { a: AttachmentX; thread: string }) {
  const remote = useRemoteOn()
  const src = usePreview(a)
  const lock = { disabled: remote, title: remote ? REMOTE_REASON : undefined }
  const open = (save?: boolean) => void dispatch('attachment.open', save ? { thread, id: a.id, save } : { thread, id: a.id })
  if (a.kind === 'image' && src) {
    return (
      <button type="button" className="ic-att ic-att--photo" aria-label={`Open ${a.name}`} {...lock} title={remote ? REMOTE_REASON : `${a.name}, ${a.size}`} onClick={() => open()} data-testid={`attachment-${a.id}`}>
        <img src={src} alt={a.name} data-testid="attachment-image" />
      </button>
    )
  }
  if (a.kind === 'image') {
    return (
      <button type="button" className="ic-att ic-att--image" aria-label={`Open ${a.name}`} {...lock} onClick={() => open()} data-testid={`attachment-${a.id}`}>
        <span className="ic-att__ground">
          <span className="ic-att__page">
            <span className="skeleton" style={{ height: 8, width: '60%', background: 'var(--ink-strong-2)' }} />
            <span className="skeleton" style={{ height: 6, width: '100%' }} />
            <span className="skeleton" style={{ height: 6, width: '85%' }} />
            {a.snippet && <span className="ic-att__snippet">{a.snippet}</span>}
            <span className="skeleton" style={{ height: 14, width: '40%', background: 'var(--ink)' }} />
          </span>
        </span>
        <span className="ic-att__foot">
          <span style={{ flex: 1 }}>{a.name}</span>
          <span className="ic-att__size">{a.size}</span>
        </span>
      </button>
    )
  }
  if (a.kind === 'pdf') {
    return (
      <button type="button" className="ic-att ic-att--pdf" aria-label={`Open ${a.name}`} {...lock} onClick={() => open()} data-testid={`attachment-${a.id}`}>
        <span className="ic-att__sheet">
          <span className="skeleton" style={{ height: 4, width: '70%', background: 'var(--text-3)' }} />
          {PDF_LINES.map((w, i) => (
            <span key={i} className="skeleton" style={{ height: 3, width: `${w}%` }} />
          ))}
        </span>
        <span style={{ lineHeight: 1.4, minWidth: 0 }}>
          <b style={{ fontWeight: 600 }}>{a.name}</b>
          <br />
          <span style={{ color: 'var(--text-2)', fontSize: 'var(--fs-meta)' }}>PDF, {a.pages ?? 1} pages, {a.size}</span>
        </span>
      </button>
    )
  }
  const rows = (a.rows ?? []).slice(0, 3)
  return (
    <div className="ic-att ic-att--table" data-testid={`attachment-${a.id}`}>
      <table>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (
                <td key={j} style={i === 0 ? { color: 'var(--text-3)' } : undefined}>{c}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="ic-att__tfoot">
        <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="var(--icon)" strokeWidth="1.8" strokeLinejoin="round">
          <path d="M6 2h8l5 5v13a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z" />
          <path d="M14 2v5h5" />
        </svg>
        <span style={{ flex: 1 }}>{a.name}</span>
        <span style={{ color: 'var(--text-3)' }}>{a.rowCount ?? rows.length} rows</span>
        <button type="button" className="ic-textlink" onClick={() => open(true)} data-testid={`download-${a.id}`}>Download</button>
      </div>
    </div>
  )
}

export function SendArrow({ size = 14 }: { size?: number }) {
  return <Icon name="send" size={size} />
}
