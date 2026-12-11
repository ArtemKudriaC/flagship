import { useEffect, useMemo, useRef, useState } from 'react'
import type { Ask, Project } from '../../../shared/contract'
import { checkIcon, LeadMark, openIcon, SendArrow } from './parts'
import { href, useRoute } from '../../router'
import { Screen } from '../../shell/Screen'
import { dispatch, set, useStore } from '../../store'
import { Button, JiraMark, Markdown } from '../../ui'
import { hhmm } from '../../ui/util'
import type { AskX } from '../../../shared/contract-inbox'

type Filter = 'all' | 'approve' | 'question' | 'failure'

const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'approve', label: 'Approve a merge' },
  { id: 'question', label: 'Questions' },
  { id: 'failure', label: 'Failures' },
]

const matches = (a: Ask, f: Filter): boolean =>
  f === 'all' || (f === 'approve' && a.kind === 'approve') || (f === 'question' && (a.kind === 'question' || a.kind === 'secret')) || (f === 'failure' && a.kind === 'stuck')

const STATUS: Record<string, Ask['status']> = { approve: 'approved', reject: 'rejected', defer: 'deferred', rework: 'answered' }

function ageOf(a: AskX): string {
  if (a.view?.age) return a.view.age
  const min = Math.max(0, Math.round((Date.now() - new Date(a.createdAt).getTime()) / 60000))
  if (min < 60) return `${min}m`
  if (min < 1440) return `${Math.round(min / 60)}h`
  return `${Math.round(min / 1440)}d`
}

function useOpenAsks(): AskX[] {
  const asks = useStore((s) => s.snap.asks)
  return useMemo(() => (Object.values(asks) as AskX[]).filter((a) => a.status === 'open').sort((a, b) => b.createdAt.localeCompare(a.createdAt)), [asks])
}

function useLastApproval(): AskX | undefined {
  const asks = useStore((s) => s.snap.asks)
  return useMemo(() => {
    const done = (Object.values(asks) as AskX[]).filter((a) => a.status === 'approved')
    return done.sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]
  }, [asks])
}

function decide(a: AskX, decision: string): void {
  void dispatch('ask.decide', { id: a.id, decision }, (snap) => {
    const ops = [set(['asks', a.id, 'status'], STATUS[decision] ?? 'answered')]
    if (decision === 'approve' && a.card && snap.cards[a.card]) ops.push(set(['cards', a.card, 'state'], 'done'))
    return ops
  })
}

function AskMark({ ask, project, size }: { ask: AskX; project?: Project; size: number }) {
  if (!project) return <span style={{ width: size, height: size }} />
  if (ask.kind === 'stuck') {
    return <LeadMark shape={project.mark.shape} size={size} fill={project.mark.color} eye={{ w: 2.5, h: size / 2.8, gap: 0 }} single eyeColor="var(--on-ink)" />
  }
  return <LeadMark shape={project.mark.shape} size={size} fill={project.mark.color} eye={{ w: 6, h: 2, gap: 4 }} />
}

function AskRow({ ask, selected, filter }: { ask: AskX; selected: boolean; filter: Filter }) {
  const row = useRef<HTMLAnchorElement>(null)
  useEffect(() => {
    if (selected) row.current?.scrollIntoView({ block: 'nearest' })
  }, [selected])
  const project = useStore((s) => s.snap.projects[ask.project])
  const jira = useStore((s) => (ask.card ? s.snap.cards[ask.card]?.jira : undefined))
  return (
    <a
      ref={row}
      className="ib-row"
      aria-current={selected ? 'true' : undefined}
      href={href('/inbox', { ask: ask.id, f: filter === 'all' ? null : filter })}
      data-testid={`ask-${ask.id}`}
    >
      <AskMark ask={ask} project={project} size={28} />
      <span>
        <span className="ib-row__top">
          <b>{ask.project}</b>
          {ask.card && ask.kind !== 'question' && (
            <span className="ib-row__key">
              {jira && <JiraMark />}
              {ask.card}
            </span>
          )}
          <span className="ib-row__age">{ageOf(ask)}</span>
        </span>
        <span className="ib-row__text">{ask.view?.row ?? ask.title}</span>
      </span>
    </a>
  )
}

function headlineOf(ask: AskX): { headline: string; body: string } {
  const m = ask.detail.match(/^\s*#\s+(.+?)[ \t]*(?:\n+([\s\S]*))?$/)
  const title = ask.title.trim()
  if (m && title.length >= 10 && (m[1].startsWith(title) || title.startsWith(m[1]))) return { headline: m[1], body: m[2] ?? '' }
  return { headline: ask.title, body: ask.detail }
}

function AskText({ ask }: { ask: AskX }) {
  const { headline, body } = headlineOf(ask)
  return (
    <>
      <h2 className="ib-title">{headline}</h2>
      {body && <Markdown text={body} className="ib-prose" />}
    </>
  )
}

function DetailHead({ ask, project }: { ask: AskX; project?: Project }) {
  const plain = ask.kind === 'question' || ask.kind === 'secret'
  const dismiss = (
    <button type="button" className="ib-dismiss" onClick={() => void dispatch('ask.dismiss', { id: ask.id }, () => [set(['asks', ask.id, 'status'], 'deferred')])} data-testid="ask-dismiss">
      Dismiss
    </button>
  )
  if (plain) {
    return (
      <div className="ib-head" data-testid="detail-head">
        {project && <LeadMark shape={project.mark.shape} size={20} fill={project.mark.color} />}
        {[`${ask.project} lead`, ask.card, ageOf(ask)].filter(Boolean).join(' · ')}
        {dismiss}
      </div>
    )
  }
  return (
    <div className="ib-head" data-testid="detail-head">
      {project && <LeadMark shape={project.mark.shape} size={20} fill={project.mark.color} eye={{ w: 4, h: 2, gap: 3 }} />}
      <b>{ask.project} lead</b> asks you <span style={{ fontSize: 'var(--fs-meta)' }}>{ask.card}</span>
      {dismiss}
    </div>
  )
}

function ChecksCard({ ask }: { ask: AskX }) {
  const checks = ask.view?.checks
  if (!checks?.length) return null
  const met = checks.filter((c) => c.state === 'met').length
  return (
    <div className="ib-card" data-testid="checks-card">
      <div className="ib-card__title">Checks, {met} of {checks.length} met</div>
      <div className="ib-checks">
        {checks.map((c, i) => (
          <div key={i} style={{ display: 'contents' }}>
            {c.state === 'met' ? checkIcon(14) : openIcon(14)}
            <span>{c.text}</span>
            {c.note ? <span className="ib-note">{c.note}</span> : <span />}
          </div>
        ))}
      </div>
    </div>
  )
}

function FilesCard({ ask }: { ask: AskX }) {
  const files = ask.view?.files
  if (!files?.length) return null
  return (
    <div className="ib-card" style={{ marginTop: 12 }} data-testid="files-card">
      <div className="ib-card__title">Files</div>
      <div className="ib-files">
        {files.map((f) => (
          <div key={f.path} style={{ display: 'contents' }}>
            <span>{f.path}</span>
            <span className="ib-note">{f.delta}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

function DiffCard({ ask }: { ask: AskX }) {
  const diff = ask.view?.diff
  if (!diff) return null
  return (
    <div className="ib-card ib-diff" data-testid="diff-card">
      <div className="ib-diff__head">
        <span className="ib-diff__file">{diff.file}</span>
        <span style={{ marginLeft: 'auto' }}>{diff.range}</span>
      </div>
      <div className="ib-diff__body">
        {diff.lines.map((l, i) => {
          const m = l.kind === 'del' ? l.text.match(/^(-\s+)(.*)$/) : null
          return (
            <div key={i} className={`ib-line ib-line--${l.kind}`}>
              {m ? (
                <>
                  {m[1]}
                  <span style={{ textDecoration: 'line-through' }}>{m[2]}</span>
                </>
              ) : (
                l.text
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

function ApproveDetail({ ask, project }: { ask: AskX; project?: Project }) {
  const canApprove = ask.actions.includes('approve')
  const rework = ask.actions.includes('rework')
  const reject = ask.actions.includes('reject')
  const defer = ask.actions.includes('defer')
  const pr = ask.view?.pr
  useEffect(() => {
    if (!canApprove) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter' && e.metaKey) {
        e.preventDefault()
        decide(ask, 'approve')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [ask, canApprove])
  return (
    <div className="ib-detail" data-testid="ask-detail">
      <DetailHead ask={ask} project={project} />
      <AskText ask={ask} />
      <div className="ib-actions">
        {canApprove && (
          <Button variant="primary" className="ib-big" kbd="⌘⏎" onClick={() => decide(ask, 'approve')} data-testid="ask-approve">
            Approve and merge
          </Button>
        )}
        {pr && (
          <a className="btn ib-big" href={pr.url} target="_blank" rel="noopener" data-testid="ask-pr">
            {pr.label} <span aria-hidden="true" style={{ color: 'var(--text-2)' }}>↗</span>
          </a>
        )}
        {rework && (
          <Button variant={canApprove ? 'ghost' : 'primary'} className="ib-big" onClick={() => decide(ask, 'rework')} data-testid="ask-rework">
            Send back
          </Button>
        )}
        {reject && (
          <Button className="ib-big" onClick={() => decide(ask, 'reject')} data-testid="ask-reject">
            Reject
          </Button>
        )}
        {defer && (
          <Button className="ib-big" onClick={() => decide(ask, 'defer')} data-testid="ask-defer">
            Later
          </Button>
        )}
      </div>
      <ChecksCard ask={ask} />
      <FilesCard ask={ask} />
      <DiffCard ask={ask} />
    </div>
  )
}

function QuestionDetail({ ask, project }: { ask: AskX; project?: Project }) {
  const [text, setText] = useState('')
  const answer = (value: string) => {
    const v = value.trim()
    if (!v) return
    void dispatch('ask.answer', { id: ask.id, text: v }, () => [set(['asks', ask.id, 'status'], 'answered')])
  }
  const waiting = ask.view?.waiting
  return (
    <div className="ib-detail" data-testid="ask-detail">
      <DetailHead ask={ask} project={project} />
      <AskText ask={ask} />
      <div className="ib-opts">
        {ask.options.map((o, i) => (
          <Button key={o} variant={o === (ask.default ?? ask.options[0]) ? 'primary' : 'ghost'} className="ib-opt" onClick={() => answer(o)} data-testid={`answer-option-${i}`}>
            {o}
          </Button>
        ))}
      </div>
      <label className="ib-answer">
        <input
          type="text"
          value={text}
          placeholder="Or answer in your words"
          aria-label="Or answer in your words"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault()
              answer(text)
            }
          }}
          data-testid="answer-input"
        />
        <button type="button" className="ib-answer__send" aria-label="Send the answer" onClick={() => answer(text)} data-testid="answer-send">
          <SendArrow />
        </button>
      </label>
      {waiting != null && ask.card && <p className="ib-wait">{ask.card} and {waiting} cards after it wait for this answer.</p>}
    </div>
  )
}

function SecretDetail({ ask, project }: { ask: AskX; project?: Project }) {
  const secret = ask.view?.secret
  return (
    <div className="ib-detail" data-testid="ask-detail">
      <DetailHead ask={ask} project={project} />
      <AskText ask={ask} />
      <div className="ib-secret" data-testid="secret-card">
        <div className="ib-secret__top">
          <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="var(--ink)" strokeWidth="2.2" strokeLinecap="round">
            <circle cx="8" cy="15" r="4.5" />
            <path d="M11.5 12L20 3.5M16.5 7l3 3" />
          </svg>
          <span className="ib-secret__name">{secret ? `${secret.project} / ${secret.name}` : ask.title}</span>
          <span style={{ marginLeft: 'auto', color: 'var(--text-2)', fontSize: 'var(--fs-row)' }}>not saved yet</span>
        </div>
        <div className="ib-opts" style={{ margin: '12px 0 0' }}>
          <Button
            variant="primary"
            className="ib-opt"
            onClick={() => void dispatch('secret.store', { id: ask.id }, () => [set(['asks', ask.id, 'status'], 'answered')])}
            data-testid="secret-add"
          >
            Add to Keychain…
          </Button>
          <Button
            className="ib-opt"
            onClick={() => void dispatch('secret.useSaved', { id: ask.id }, () => [set(['asks', ask.id, 'status'], 'answered')])}
            data-testid="secret-saved"
          >
            Use a saved key
          </Button>
        </div>
        <div className="ib-secret__note">macOS asks for the key in its own window. Squad never shows it, and only {ask.project} workers can read it.</div>
      </div>
      <div style={{ marginTop: 14 }}>
        <Button className="ib-opt" onClick={() => decide(ask, 'defer')} data-testid="secret-later">
          Later
        </Button>
      </div>
    </div>
  )
}

function Detail({ ask }: { ask: AskX }) {
  const project = useStore((s) => s.snap.projects[ask.project])
  if (ask.kind === 'secret') return <SecretDetail ask={ask} project={project} />
  if (ask.kind === 'question') return <QuestionDetail ask={ask} project={project} />
  return <ApproveDetail ask={ask} project={project} />
}

export function InboxScreen() {
  const route = useRoute()
  const open = useOpenAsks()
  const last = useLastApproval()
  const filter = (FILTERS.find((f) => f.id === route.query.f)?.id ?? 'all') as Filter
  const counts = useMemo(() => Object.fromEntries(FILTERS.map((f) => [f.id, open.filter((a) => matches(a, f.id)).length])) as Record<Filter, number>, [open])
  const list = useMemo(() => open.filter((a) => matches(a, filter)), [open, filter])
  const selected = list.find((a) => a.id === route.query.ask) ?? list[0]

  const sidebar = (
    <aside className="sidebar" data-testid="sidebar">
      <div className="sidebar__title">Inbox</div>
      {FILTERS.map((f) => (
        <a
          key={f.id}
          className={`srow ib-filter${f.id === filter ? ' srow--selected' : ''}`}
          href={href('/inbox', { f: f.id === 'all' ? null : f.id })}
          aria-current={f.id === filter ? 'page' : undefined}
          data-testid={`filter-${f.id}`}
        >
          {f.label}
          <span className={`sidebar__count${f.id === 'all' && counts.all > 0 ? ' sidebar__count--blue' : ''}`}>{counts[f.id]}</span>
        </a>
      ))}
    </aside>
  )

  const header = (
    <header className="header ic-header" data-testid="header">
      <h1>Inbox</h1>
      <div className="grow" />
      <Button variant="primary" className="btn--wide" kbd="⌘N" href={href('/cards/new')} data-testid="new-card">
        New card
      </Button>
    </header>
  )

  return (
    <Screen sidebar={sidebar} header={header}>
      {selected ? (
        <div className="ib-body" data-testid="inbox-list">
          <div className="ib-list">
            {list.map((a) => (
              <AskRow key={a.id} ask={a} selected={a.id === selected.id} filter={filter} />
            ))}
          </div>
          <Detail key={selected.id} ask={selected} />
        </div>
      ) : (
        <div className="ib-empty" data-testid="inbox-empty">
          <div>
            <div className="ib-empty__title">Nothing waits for you</div>
            <div style={{ color: 'var(--text-2)' }}>
              {last ? `Last approval ${hhmm(last.createdAt)}, ${last.card} merged. ` : ''}Leads ask here when a card needs you.
            </div>
          </div>
        </div>
      )}
    </Screen>
  )
}
