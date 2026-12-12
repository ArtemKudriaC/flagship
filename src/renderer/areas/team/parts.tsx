import { Fragment, useMemo, useRef, type ReactNode } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import type { MrCheck, MrFile } from '../../../shared/contract-team'
import { commentTime, initials } from '../../../shared/contract-team'
import { href, setQuery } from '../../router'
import { useStore } from '../../store'
import { Avatar, Markdown, Menu, Segmented, Spinner, StatusIcon, type MenuItem } from '../../ui'
import { isRich } from '../../ui/mdparse'

const GITHUB =
  'M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12'
const GITLAB =
  'm23.6004 9.5927-.0337-.0862L20.3.9814a.851.851 0 0 0-.3362-.405.8748.8748 0 0 0-.9997.0539.8748.8748 0 0 0-.29.4399l-2.2055 6.748H7.5375l-2.2057-6.748a.8573.8573 0 0 0-.29-.4412.8748.8748 0 0 0-.9997-.0537.8585.8585 0 0 0-.3362.4049L.4332 9.5015l-.0325.0862a6.0657 6.0657 0 0 0 2.0119 7.0105l.0113.0087.03.0213 4.976 3.7264 2.462 1.8633 1.4995 1.1321a1.0085 1.0085 0 0 0 1.2197 0l1.4995-1.1321 2.4619-1.8633 5.006-3.7489.0125-.01a6.0682 6.0682 0 0 0 2.0094-7.003z'

export function ForgeIcon({ forge }: { forge: 'github' | 'gitlab' }) {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true" style={{ flex: 'none' }} fill="var(--text-2)">
      <path d={forge === 'github' ? GITHUB : GITLAB} />
    </svg>
  )
}

const RADIUS = { circle: '50%', square: '6px', squircle: '32%', blob: '58% 42% 55% 45% / 48% 52% 48% 52%' } as const

export function GreyMark({ project, size }: { project: string; size: 14 | 16 }) {
  const shape = useStore((s) => s.snap.projects[project]?.mark.shape ?? 'circle')
  const bar = { width: 2, height: size === 14 ? 4 : 5, borderRadius: 1, background: 'var(--mark-eyes)' }
  return (
    <span className="tmark" style={{ width: size, height: size, borderRadius: RADIUS[shape] }}>
      <span style={bar} />
      <span style={bar} />
    </span>
  )
}

export function TeamAvatar({ name, me }: { name: string; me?: boolean }) {
  if (!name || name === 'Unassigned') return <span style={{ width: 20, flex: 'none' }} />
  return <span className={me ? 'tav tav--me' : 'tav'}>{initials(name)}</span>
}

export function SearchBox({ value, onChange, inputRef }: { value: string; onChange: (v: string) => void; inputRef: React.RefObject<HTMLInputElement | null> }) {
  return (
    <label className="tsearch">
      <input
        ref={inputRef}
        value={value}
        placeholder="Search"
        aria-label="Search"
        data-testid="team-search"
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            onChange('')
            e.currentTarget.blur()
          }
        }}
      />
    </label>
  )
}

export function TeamTabs({ value }: { value: 'jira' | 'mrs' }) {
  return (
    <Segmented
      value={value}
      options={[
        { id: 'jira', label: 'Jira', href: href('/team'), testid: 'seg-jira' },
        { id: 'mrs', label: 'Merge requests', href: href('/team/mrs'), testid: 'seg-mrs' },
      ]}
    />
  )
}

export type Entry =
  | { kind: 'head'; id: string; label: string; count: number; toggle?: { open: boolean; onClick: () => void; testid: string } }
  | { kind: 'row'; id: string; node: ReactNode }

const HEAD = 35.4

export function TeamList({ entries, rowHeight, testid }: { entries: Entry[]; rowHeight: number; testid: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const sizes = useMemo(() => entries.map((e) => (e.kind === 'head' ? HEAD : rowHeight)), [entries, rowHeight])
  const v = useVirtualizer({
    count: entries.length,
    getScrollElement: () => ref.current,
    estimateSize: (i) => sizes[i],
    overscan: 10,
    paddingStart: 4,
    paddingEnd: 4,
    getItemKey: (i) => entries[i].id,
  })
  return (
    <div ref={ref} className="tlist" data-testid={testid}>
      <div style={{ height: v.getTotalSize(), position: 'relative' }}>
        {v.getVirtualItems().map((r) => {
          const e = entries[r.index]
          return (
            <div key={r.key} className="tlist__item" style={{ top: r.start, height: r.size }}>
              {e.kind === 'row' ? (
                e.node
              ) : e.toggle ? (
                <button type="button" className="tgroup tgroup--button" aria-expanded={e.toggle.open} onClick={e.toggle.onClick} data-testid={e.toggle.testid}>
                  <b>{e.label}</b>
                  {e.count}
                </button>
              ) : (
                <div className="tgroup">
                  <b>{e.label}</b>
                  {e.count}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <span className="tmuted">{label}</span>
      <span>{children}</span>
    </>
  )
}

export function Dropdown({ id, open, value, leading, items, testid, menuTestid, width }: {
  id: string
  open: boolean
  value: ReactNode
  leading?: ReactNode
  items: MenuItem[]
  testid: string
  menuTestid: string
  width?: number
}) {
  return (
    <span style={{ position: 'relative', display: 'inline-flex' }} onMouseDown={(e) => open && e.stopPropagation()}>
      <button type="button" className="tfield" aria-haspopup="menu" aria-expanded={open} onClick={() => setQuery({ menu: open ? null : id })} data-testid={testid}>
        {leading}
        {value}
        <span className="tfield__caret">▾</span>
      </button>
      {open && <Menu items={items} onClose={() => setQuery({ menu: null })} style={{ top: 32, left: 0, width: width ?? 200, maxHeight: 280, overflow: 'auto' }} testid={menuTestid} />}
    </span>
  )
}

export function Section({ title, count, children }: { title: string; count?: ReactNode; children: ReactNode }) {
  return (
    <>
      <h3 className="tsection">
        {title}
        {count != null && <span>{count}</span>}
      </h3>
      {children}
    </>
  )
}

export function Comments({ comments, owner, rich, media }: { comments: { id: string; author: string; ts: string; text: string }[]; owner?: string; rich?: boolean; media?: (src: string, alt: string) => ReactNode }) {
  return (
    <>
      {comments.map((c) => (
        <div className="tcomment" key={c.id} data-testid={`comment-${c.id}`}>
          <Avatar initials={initials(c.author)} size={24} me={c.author === owner} />
          <div>
            <div className="tcomment__head">
              <b>{c.author}</b>
              <span>{commentTime(c.ts)}</span>
            </div>
            {rich && isRich(c.text) ? <Markdown text={c.text} rich media={media} className="tcomment__text" /> : <div className="tcomment__text">{c.text}</div>}
          </div>
        </div>
      ))}
    </>
  )
}

export function CheckRow({ c }: { c: MrCheck }) {
  return (
    <div className="tcheck" data-testid={`check-${c.name}`}>
      <span className="tcheck__state">
        {c.state === 'passed' && (
          <svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="12" r="10" fill="var(--ink)" />
            <path d="M7.5 12.5l3 3 6-6" fill="none" stroke="var(--on-ink)" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        )}
        {c.state === 'running' && <Spinner size={12} />}
        {c.state === 'failed' && <StatusIcon kind="failed" size={12} />}
        {c.state}
      </span>
      <span style={{ flex: 1 }}>{c.detail ? `${c.name}, ${c.detail}` : c.name}</span>
      {c.url && (
        <a className="tlog" href={c.url} target="_blank" rel="noreferrer" data-testid={`check-log-${c.name}`}>
          Log
        </a>
      )}
    </div>
  )
}

const MINUS = '−'

export const delta = (added: number, removed: number): string => `+${added}${removed ? ` ${MINUS}${removed}` : ''}`

export function FilesBox({ files }: { files: MrFile[] }) {
  return (
    <div className="tfiles" data-testid="mr-files">
      {files.map((f) => (
        <Fragment key={f.path}>
          <div className={f.lines?.length ? 'tfile tfile--open' : 'tfile'}>
            <span style={{ flex: 1 }}>{f.path}</span>
            <span className="tmuted">{delta(f.added, f.removed)}</span>
          </div>
          {f.lines?.map((l, i) => (
            <div key={i} className={l.sign === ' ' ? 'tdiff' : 'tdiff tdiff--changed'}>
              <span className="tdiff__sign">{l.sign}</span>
              <span>{l.text}</span>
            </div>
          ))}
        </Fragment>
      ))}
    </div>
  )
}

export function EmptyState({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return (
    <div className="tempty" data-testid="team-empty">
      <div>
        <div className="tempty__title">{title}</div>
        <div className="tmuted">{body}</div>
        {action && <div style={{ marginTop: 14 }}>{action}</div>}
      </div>
    </div>
  )
}
