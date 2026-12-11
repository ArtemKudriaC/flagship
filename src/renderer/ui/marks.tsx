import type { CSSProperties } from 'react'
import type { Lead, LeadIcon, Shape } from '../../shared/contract'
import { Icon } from './icons'
import { cx } from './util'

const RADIUS: Record<Shape, string> = {
  circle: '50%',
  blob: '58% 42% 55% 45% / 48% 52% 48% 52%',
  squircle: '32%',
  square: '27%',
}

export type MarkState = 'working' | 'waiting' | 'blocked' | 'asleep' | 'dots'

export const markState = (s: Lead['state']): MarkState =>
  s === 'working' ? 'working' : s === 'blocked' ? 'blocked' : s === 'asleep' ? 'asleep' : 'waiting'

interface MarkProps {
  mark: { color: string; shape: Shape }
  size?: 14 | 15 | 16 | 18 | 22 | 30
  state?: MarkState
  archived?: boolean
}

export function ProjectMark({ mark, size = 22, state = 'waiting', archived }: MarkProps) {
  const style = { '--s': `${size}px`, background: mark.color, borderRadius: RADIUS[mark.shape] } as CSSProperties
  return (
    <span className={cx('mark', `mark--${state}`, archived && 'mark--archived')} style={style} data-testid="project-mark">
      <span className="mark__eye" />
      <span className="mark__eye" />
    </span>
  )
}

export function Avatar({ initials, size = 28, me }: { initials: string; size?: number; me?: boolean }) {
  return (
    <span className={cx('avatar', me && 'avatar--me')} style={{ width: size, height: size, fontSize: size >= 28 ? 10.5 : 9 }}>
      {initials}
    </span>
  )
}

export function JiraMark({ size = 11 }: { size?: number }) {
  return <Icon name="jira" size={size} className="jira" role="img" aria-label="From Jira" aria-hidden={undefined} />
}

export function Spinner({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 18 18" aria-hidden="true" style={{ flex: 'none' }} className="spin">
      <circle cx="9" cy="9" r="7" fill="none" stroke="var(--fill-avatar)" strokeWidth="2.5" />
      <path d="M9 2a7 7 0 0 1 7 7" fill="none" stroke="var(--ink)" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  )
}

export function StatusIcon({ kind, size = 18 }: { kind: LeadIcon; size?: number }) {
  const common = { width: size, height: size, viewBox: '0 0 18 18', 'aria-hidden': true, style: { flex: 'none' } } as const
  if (kind === 'working') return <Spinner size={size} />
  if (kind === 'approve') {
    return (
      <svg {...common}>
        <circle cx="9" cy="9" r="8" fill="var(--blue)" />
        <path d="M5.5 9.2l2.3 2.3 4.7-4.9" fill="none" stroke="var(--on-ink)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    )
  }
  if (kind === 'question') {
    return (
      <svg {...common}>
        <circle cx="9" cy="9" r="8" fill="var(--blue)" />
        <path d="M6.9 7.1a2.1 2.1 0 1 1 3 1.9c-.6.3-.9.7-.9 1.3v.4" fill="none" stroke="var(--on-ink)" strokeWidth="1.8" strokeLinecap="round" />
        <circle cx="9" cy="13" r="1" fill="var(--on-ink)" />
      </svg>
    )
  }
  if (kind === 'failed') {
    return (
      <svg {...common}>
        <path d="M9 1.8l7.6 13.2H1.4Z" fill="var(--ink)" stroke="var(--ink)" strokeWidth="1.5" strokeLinejoin="round" />
        <path d="M9 6.6v4" stroke="var(--on-ink)" strokeWidth="1.8" strokeLinecap="round" />
        <circle cx="9" cy="12.9" r="1" fill="var(--on-ink)" />
      </svg>
    )
  }
  return (
    <svg {...common}>
      <circle cx="9" cy="9" r="8" fill="var(--fill-avatar)" />
      <rect x="6" y="5.5" width="2" height="7" rx=".8" fill="var(--text-2)" />
      <rect x="10" y="5.5" width="2" height="7" rx=".8" fill="var(--text-2)" />
    </svg>
  )
}

export function Battery({ percent }: { percent?: number }) {
  const fill = Math.max(0, Math.min(100, percent ?? 0)) * 0.2
  return (
    <span className="battery" role="img" aria-label={percent === undefined ? 'Limits' : `Limits, ${percent}% left`}>
      <svg width="27" height="12" viewBox="0 0 27 12" aria-hidden="true">
        <rect x=".75" y=".75" width="22.5" height="10.5" rx="3" fill="none" stroke="var(--faint)" strokeWidth="1.5" />
        <rect x="2.5" y="2.5" width={fill} height="7" rx="1.5" fill="var(--ink)" />
        <rect x="24.5" y="4" width="2" height="4" rx="1" fill="var(--faint)" />
      </svg>
      {percent === undefined ? null : `${percent}%`}
    </span>
  )
}

export function ChiefMark({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <path d="M16 3.5v4" stroke="var(--ink)" strokeWidth="2" strokeLinecap="round" />
      <circle cx="16" cy="3.5" r="2.2" fill="var(--ink)" />
      <rect x="4" y="8.5" width="24" height="20" rx="8" fill="var(--ink)" />
      <ellipse className="chief-eye" cx="11.8" cy="18" rx="2.4" ry="3.2" fill="var(--on-ink)" />
      <ellipse className="chief-eye" cx="20.2" cy="18" rx="2.4" ry="3.2" fill="var(--on-ink)" />
      <circle cx="12.4" cy="17.2" r="1" fill="var(--ink)" />
      <circle cx="20.8" cy="17.2" r="1" fill="var(--ink)" />
    </svg>
  )
}

export function CIStatus({ state }: { state: 'passed' | 'running' | 'failed' }) {
  const word = state === 'passed' ? 'Checks passed' : state === 'running' ? 'Checks running' : 'Checks failed'
  return (
    <span className="ci" data-testid="ci-status" data-state={state}>
      {state === 'running' ? <Spinner size={14} /> : state === 'passed' ? <Icon name="check" size={14} /> : <StatusIcon kind="failed" size={14} />}
      {word}
    </span>
  )
}
