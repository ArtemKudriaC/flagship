import type { CSSProperties, ReactNode } from 'react'
import type { Card, Project } from '../../shared/contract'
import { JiraMark, ProjectMark } from './marks'
import { cx } from './util'

export function CardSurface({ title, count, children, style }: { title?: ReactNode; count?: ReactNode; children?: ReactNode; style?: CSSProperties }) {
  return (
    <section className="surface" style={style}>
      {title && (
        <div className="surface__head">
          {title}
          {count != null && <span style={{ color: 'var(--text-2)', fontWeight: 400 }}>{count}</span>}
        </div>
      )}
      {children}
    </section>
  )
}

export function Row({ children, style, className, testid }: { children: ReactNode; style?: CSSProperties; className?: string; testid?: string }) {
  return (
    <div className={cx('row', className)} style={style} data-testid={testid}>
      {children}
    </div>
  )
}

export const shortRef = (s: string): string => {
  const m = s.match(/^https?:\/\/.*\/(merge_requests|pull)\/(\d+)/)
  return m ? (m[1] === 'pull' ? `PR #${m[2]}` : `MR !${m[2]}`) : s
}

export function CardKey({ card }: { card: Pick<Card, 'key' | 'jira'> }) {
  return (
    <span className="ckey" title={card.key}>
      {card.jira && <JiraMark />}
      <span className="ckey__text">{shortRef(card.key)}</span>
    </span>
  )
}

interface BoardCardProps {
  reason?: string | null
  card: Card
  project?: Project
  href?: string
  focused?: boolean
  you?: boolean
  onClick?: () => void
}

export function BoardCard({ card, project, href, focused, you, onClick, reason }: BoardCardProps) {
  const body = (
    <>
      <span className="bcard__top">
        <CardKey card={card} />
        {card.risk === 'high' && <span style={{ color: 'var(--ink)', fontWeight: 600 }}>High risk</span>}
        <span className="bcard__who">{card.worker}</span>
      </span>
      <span className="bcard__title" title={card.title}>{card.title}</span>
      {reason && <span className="bcard__why" data-testid={`board-card-why-${card.key}`}>{reason}</span>}
      {card.progress && (
        <span className={cx('bcard__prog', you && 'bcard__prog--you')}>
          <span>{card.progress.label}</span>
          <span className="bcard__bar">
            <span className="bcard__fill" style={{ width: `${card.progress.pct}%` }} />
          </span>
        </span>
      )}
      <span className="bcard__foot">
        {project && <ProjectMark mark={project.mark} size={14} state={card.state === 'running' ? (you ? 'waiting' : 'working') : 'dots'} />}
        <span>{project?.name ?? card.project}</span>
        <span className="bcard__time">{card.age}</span>
      </span>
    </>
  )
  const props = { className: 'bcard', 'aria-current': focused ? ('true' as const) : undefined, 'data-testid': `board-card-${card.key}` }
  return href ? (
    <a href={href} {...props}>{body}</a>
  ) : (
    <button type="button" onClick={onClick} {...props}>{body}</button>
  )
}
