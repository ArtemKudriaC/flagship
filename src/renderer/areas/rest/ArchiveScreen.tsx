import { useCallback, useMemo, useRef, useState } from 'react'
import type { Card, Project, Thread } from '../../../shared/contract'
import type { RestProject } from '../../../shared/contract-rest'
import { Screen } from '../../shell/Screen'
import { useSearchKey } from '../../shell/keys'
import { dispatch, set, useStore } from '../../store'
import { Button, VirtualList } from '../../ui'
import { RestHeader } from './common'
import { day } from './format'

const ROW = 44
const VIRTUAL_FROM = 50

const hit = (q: string, ...parts: (string | undefined)[]) => !q || parts.some((p) => p?.toLowerCase().includes(q))

export function ArchiveScreen() {
  const projects = useStore((s) => s.snap.projects)
  const threads = useStore((s) => s.snap.threads)
  const cards = useStore((s) => s.snap.cards)
  const days = useStore((s) => s.snap.settings.archiveAfterDays)
  const [query, setQueryText] = useState('')
  const input = useRef<HTMLInputElement>(null)
  useSearchKey(useCallback(() => input.current?.focus(), []))
  const q = query.trim().toLowerCase()

  const rows = useMemo(() => {
    const name = (id?: string) => (id ? projects[id]?.name ?? id : '')
    return {
      projects: (Object.values(projects) as RestProject[]).filter((p) => p.archived && hit(q, p.name)),
      chats: Object.values(threads)
        .filter((t) => t.archived && hit(q, t.title, name(t.project)))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
      cards: Object.values(cards)
        .filter((c) => c.state === 'archived' && hit(q, c.key, c.title, name(c.project)))
        .sort((a, b) => (b.doneAt ?? '').localeCompare(a.doneAt ?? '')),
      name,
    }
  }, [projects, threads, cards, q])

  const empty = rows.projects.length + rows.chats.length + rows.cards.length === 0
  const none = Object.values(projects).every((p) => !p.archived) && Object.values(threads).every((t) => !t.archived) && Object.values(cards).every((c) => c.state !== 'archived')

  const restoreProject = (p: Project) =>
    void dispatch('archive.restore', { kind: 'project', id: p.id }, () => [set(['projects', p.id, 'archived'], false)])
  const restoreChat = (t: Thread) =>
    void dispatch('archive.restore', { kind: 'thread', id: t.id }, () => [set(['threads', t.id, 'archived'], false)])
  const restoreCard = (c: Card) =>
    void dispatch('archive.restore', { kind: 'card', id: c.key }, () => [set(['cards', c.key, 'state'], 'done')])

  const cardRow = (c: Card) => (
    <div key={c.key} className="rrow rrow--44" data-testid={`archived-card-${c.key}`}>
      <span className="rcol-key">{c.key}</span>
      <span className="rcol-title">{c.title}</span>
      <span className="rcol-130">{rows.name(c.project)}</span>
      <span className="rcol-90">{day(c.doneAt)}</span>
      <span className="rcol-70">{c.mr}</span>
      <Button data-testid={`restore-card-${c.key}`} onClick={() => restoreCard(c)}>Restore</Button>
    </div>
  )

  const header = (
    <RestHeader title="Archive">
      <div style={{ flex: 1 }} />
      <label className="rsearch">
        <span>⌕</span>
        <input ref={input} type="text" placeholder="Search the archive" value={query} onChange={(e) => setQueryText(e.target.value)} data-testid="archive-search" />
      </label>
    </RestHeader>
  )

  if (none) {
    return (
      <Screen header={header}>
        <div className="rempty" data-testid="archive-empty">
          <div>
            <b>The archive is empty</b>
            <span>{days > 0 ? `Done cards land here after ${days} ${days === 1 ? 'day' : 'days'}` : 'Done cards stay on the board'}</span>
          </div>
        </div>
      </Screen>
    )
  }

  return (
    <Screen header={header}>
      <div className="rpage rpage--archive" data-testid="archive">
        {empty && <div className="rmuted" data-testid="archive-nothing">Nothing matches</div>}
        {rows.projects.length > 0 && (
          <section className="surface" data-testid="archive-projects">
            <h2 className="rsec__h rsec__h--pad">Projects <span className="rsec__n">{rows.projects.length}</span></h2>
            {rows.projects.map((p) => (
              <div key={p.id} className="rrow rrow--56" data-testid={`archived-project-${p.id}`}>
                <span className="rpill" style={{ background: p.mark.color }} />
                <span className="rtext">
                  <span className="rtext__title">{p.name} lead</span>
                  <br />
                  <span className="rsub">archived {day(p.archivedAt)}{p.cardsDone != null ? ` · ${p.cardsDone} cards done` : ''}</span>
                </span>
                <Button variant="primary" className="btn--wide" data-testid={`restore-project-${p.id}`} onClick={() => restoreProject(p)}>Restore the lead</Button>
              </div>
            ))}
          </section>
        )}
        {rows.chats.length > 0 && (
          <section className="surface" data-testid="archive-chats">
            <h2 className="rsec__h rsec__h--pad">Chats <span className="rsec__n">{rows.chats.length}</span></h2>
            {rows.chats.map((t) => (
              <div key={t.id} className="rrow rrow--44" data-testid={`archived-chat-${t.id}`}>
                <span className="rrow__main">{t.kind === 'topic' ? `# ${t.title}` : t.title}</span>
                <span className="rcol-130">{rows.name(t.project)}</span>
                <span className="rcol-160">{day(t.updatedAt)}</span>
                <Button data-testid={`restore-chat-${t.id}`} onClick={() => restoreChat(t)}>Restore</Button>
              </div>
            ))}
          </section>
        )}
        {rows.cards.length > 0 && (
          <section className="surface" data-testid="archive-cards">
            <h2 className="rsec__h rsec__h--pad">Cards <span className="rsec__n">{rows.cards.length}</span></h2>
            {rows.cards.length > VIRTUAL_FROM ? (
              <div style={{ height: ROW * 10, display: 'flex' }}>
                <VirtualList items={rows.cards} rowHeight={ROW} getKey={(c) => c.key} render={(c) => cardRow(c)} testid="archive-cards-list" />
              </div>
            ) : (
              rows.cards.map((c) => cardRow(c))
            )}
          </section>
        )}
      </div>
    </Screen>
  )
}
