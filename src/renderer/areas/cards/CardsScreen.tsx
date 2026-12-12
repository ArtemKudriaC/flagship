import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react'
import { href, setQuery } from '../../router'
import { Screen, Sidebar, SidebarRow } from '../../shell/Screen'
import { useSearchKey } from '../../shell/keys'
import { useStore } from '../../store'
import { Button, ProjectMark, Segmented, Switch, markState, type MenuItem } from '../../ui'
import { Board } from './Board'
import { buildBoard, countCards, DATES, parseFilters } from './model'
import { FilterMenu } from './menus'
import { Overview } from './Overview'

function EmptyState() {
  return (
    <div className="cards-empty" data-testid="cards-empty">
      <div>
        <b>No cards yet</b>
        <a href={href('/projects')} data-testid="talk-to-lead">Talk to a lead</a>
      </div>
    </div>
  )
}

export function CardsScreen({ query, children }: { query: Record<string, string>; children?: ReactNode }) {
  const cards = useStore((s) => s.snap.cards)
  const order = useStore((s) => s.snap.queue)
  const projects = useStore((s) => s.snap.projects)
  const leads = useStore((s) => s.snap.leads)
  const server = useStore((s) => (s.snap.settings.remote?.on ? s.snap.settings.remote.host : ''))
  const archivedElsewhere = useStore((s) => Object.values(s.snap.projects).filter((p) => p.archived).length + Object.values(s.snap.threads).filter((t) => t.archived).length)
  const filters = useMemo(() => parseFilters(query), [query])
  const overview = query.view === 'overview'
  const counts = useMemo(() => countCards(cards), [cards])
  const columns = useMemo(() => buildBoard(cards, order, filters), [cards, order, filters])
  const live = useMemo(() => Object.values(projects).filter((p) => !p.archived).sort((a, b) => a.order - b.order), [projects])
  const maxWorkers = useMemo(() => Math.max(3, ...Object.values(leads).map((l) => l.workers.max)), [leads])
  const [searching, setSearching] = useState(false)
  const field = useRef<HTMLInputElement>(null)
  const openSearch = useCallback(() => {
    setSearching(true)
    setTimeout(() => field.current?.focus(), 0)
  }, [])
  useSearchKey(openSearch)
  const empty = counts.open + counts.done + counts.archived === 0
  const keep = { ...query, menu: null, m: null, o: null }
  const withQuery = (patch: Record<string, string | null>) => href('/cards', { ...keep, ...patch })
  const projectName = filters.project ? projects[filters.project]?.name ?? filters.project : 'All'
  const projectItems: MenuItem[] = [
    { id: 'project-all', label: 'All', icon: 'check', checked: !filters.project, testid: 'project-all', onSelect: () => setQuery({ project: null }) },
    ...live.map((p) => ({ id: `project-${p.id}`, label: p.name, icon: 'check' as const, checked: filters.project === p.id, testid: `project-${p.id}`, onSelect: () => setQuery({ project: p.id }) })),
  ]
  const dateItems: MenuItem[] = DATES.map((d) => ({ id: `date-${d.id}`, label: d.label, icon: 'check' as const, checked: (filters.date || '7d') === d.id, testid: `date-${d.id}`, onSelect: () => setQuery({ date: d.id }) }))
  const showSearch = searching || filters.q !== ''

  const header = (
    <header className={overview ? 'cards-header cards-header--wide' : 'cards-header'} data-testid="header">
      <h1>Cards</h1>
      <Segmented
        value={overview ? 'overview' : 'board'}
        options={[
          { id: 'overview', label: 'Overview', href: withQuery({ view: 'overview' }), testid: 'tab-overview' },
          { id: 'board', label: 'Board', href: withQuery({ view: null }), testid: 'tab-board' },
        ]}
      />
      <FilterMenu name="project" label="Project" value={projectName} items={projectItems} testid="filter-project" />
      {!overview && <FilterMenu name="date" label="Date" value={DATES.find((d) => d.id === filters.date)?.label ?? 'Last 7 days'} items={dateItems} testid="filter-date" />}
      <div className="grow" />
      {!overview && (
        <>
          <label className="cards-showdone">
            <Switch checked={filters.done} label="Show done" testid="show-done" onChange={(v) => setQuery({ done: v ? '1' : null })} />
            Show done
          </label>
          {showSearch ? (
            <input
              ref={field}
              className="cards-search"
              value={filters.q}
              placeholder="Search"
              aria-label="Search cards"
              data-testid="search-input"
              onChange={(e) => setQuery({ q: e.target.value || null }, true)}
              onBlur={() => !filters.q && setSearching(false)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.stopPropagation()
                  setSearching(false)
                  setQuery({ q: null })
                }
              }}
            />
          ) : (
            <Button onClick={openSearch} data-testid="search">
              Search <span className="cards-kbd">⌘F</span>
            </Button>
          )}
        </>
      )}
      <Button variant="primary" className="btn--wide" href={href('/cards/new', filters.project ? { project: filters.project } : undefined)} data-testid="new-card">
        New card <span className="cards-kbd">⌘N</span>
      </Button>
    </header>
  )

  const sidebar = overview ? undefined : (
    <Sidebar title="Cards">
      <SidebarRow height={30} testid="side-open" href={withQuery({ show: null })} selected={!filters.show} title="Open" count={counts.open} />
      <SidebarRow
        height={30}
        testid="side-waiting"
        href={withQuery({ show: filters.show === 'waiting' ? null : 'waiting' })}
        selected={filters.show === 'waiting'}
        title="Waiting on me"
        count={counts.waiting}
        countBlue={counts.waiting > 0}
      />
      <SidebarRow height={30} testid="side-done" href={withQuery({ show: filters.show === 'done' ? null : 'done' })} selected={filters.show === 'done'} title="Done today" count={counts.done} />
      <SidebarRow height={30} testid="side-archive" href={href('/archive')} title="Archive" count={counts.archived + archivedElsewhere} />
      <div className="cards-side-label">Projects<span>open</span></div>
      {live.map((p) => {
        const n = counts.byProject[p.id] ?? 0
        const lead = leads[p.id]
        return (
          <SidebarRow
            key={p.id}
            height={30}
            testid={`side-project-${p.id}`}
            href={withQuery({ project: filters.project === p.id ? null : p.id })}
            selected={filters.project === p.id}
            icon={<ProjectMark mark={p.mark} size={15} state={lead ? markState(lead.state) : 'waiting'} />}
            title={p.name}
            count={n}
            countBlue={lead?.state === 'waiting' && n > 0}
          />
        )
      })}
    </Sidebar>
  )

  const selected = query.o?.startsWith('card:') ? query.o.slice(5) : undefined
  const noHistory = Object.values(projects).filter((p) => p.noHistory && !p.archived && (!filters.project || filters.project === p.id)).map((p) => p.name)
  return (
    <>
      <Screen sidebar={sidebar} header={header}>
        {!empty && noHistory.length > 0 && (
          <div className="cards-notice" data-testid="cards-no-history">
            No run history {server ? `on ${server}` : 'on this Mac'} for {noHistory.join(', ')}. The full board is on the Mac where squad runs these cards.
          </div>
        )}
        {empty ? <EmptyState /> : overview ? <Overview project={filters.project} /> : <Board columns={columns} projects={projects} query={query} selected={selected} maxWorkers={maxWorkers} />}
      </Screen>
      {children}
    </>
  )
}
