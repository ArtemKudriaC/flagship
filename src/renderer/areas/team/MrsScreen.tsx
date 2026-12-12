import { useCallback, useMemo, useRef, useState } from 'react'
import type { Attachment } from '../../../shared/contract'
import { mrAfter, type MrAction, type TeamMr } from '../../../shared/contract-team'
import { href, setQuery, useRoute } from '../../router'
import { Screen } from '../../shell/Screen'
import { useSearchKey } from '../../shell/keys'
import { dispatch, set, useStore } from '../../store'
import { Button, Composer, FilterButton, Markdown, Menu } from '../../ui'
import { CheckRow, Comments, EmptyState, FilesBox, ForgeIcon, GreyMark, SearchBox, Section, TeamList, TeamTabs, delta, type Entry } from './parts'
import { useMrs, useOwner } from './teamData'
import './team.css'

const word = (m: TeamMr) => `${m.forge === 'github' ? 'PR' : 'MR'} ${m.number}`

function MrRow({ mr, selected }: { mr: TeamMr; selected: boolean }) {
  return (
    <a className="trow" href={href('/team/mrs', { mr: mr.id })} aria-current={selected ? 'true' : undefined} data-testid={`mr-${mr.id}`}>
      <span className="trow__key trow__key--mr">{word(mr)}</span>
      <GreyMark project={mr.project} size={16} />
      <span className="trow__title">{mr.title}</span>
      <span className={mr.waits ? 'tstat tstat--blue' : 'tstat'}>{mr.label}</span>
    </a>
  )
}

function MrDetail({ mr }: { mr: TeamMr }) {
  const owner = useOwner()
  const forgeName = mr.forge === 'github' ? 'GitHub' : 'GitLab'
  const done = mr.checks.filter((c) => c.state === 'passed').length
  const added = mr.files.reduce((n, f) => n + f.added, 0)
  const removed = mr.files.reduce((n, f) => n + f.removed, 0)
  const open = mr.state === 'open'
  const canMerge = open && mr.ci === 'passed'
  const selfBlocked = !!mr.mine && mr.forge === 'github'
  const selfReason = selfBlocked ? 'GitHub does not let you review your own pull request' : undefined
  const act = (action: MrAction, name: 'mr.approve' | 'mr.requestChanges' | 'mr.merge') =>
    void dispatch(name, { id: mr.id }, () => Object.entries(mrAfter(action)).map(([k, v]) => set(['mrs', mr.id, k], v)))
  const comment = (text: string, files: Attachment[]) => {
    const body = [text, ...files.map((f) => `Attached: ${f.name}`)].filter(Boolean).join('\n')
    void dispatch('mr.comment', { id: mr.id, text: body }, (snap) => [
      set(['mrs', mr.id, 'comments'], [
        ...((snap.mrs[mr.id] as TeamMr | undefined)?.comments ?? []),
        { id: `pending-${Date.now()}`, author: owner, ts: new Date().toISOString(), text: body },
      ]),
    ])
  }
  return (
    <div className="tdetail" data-testid="mr-detail">
      <div className="tdetail__in">
        <div className="tcrumb">
          <ForgeIcon forge={mr.forge} />
          <span>{word(mr)}</span>
          <span>·</span>
          <span>{mr.project}</span>
          <span>·</span>
          <span className="tcrumb__what" title={`${mr.author} wants to merge ${mr.branch} into ${mr.base}`}>{mr.author} wants to merge {mr.branch} into {mr.base}</span>
          {mr.url && <a className="tlog tcrumb__open" href={mr.url} target="_blank" rel="noreferrer" data-testid="open-mr">Open in {forgeName}</a>}
        </div>
        <h2 className="ttitle">{mr.title}</h2>
        <div className="tbar">
          <Button variant="primary" size="s" disabled={!open || selfBlocked || mr.review === 'approved'} title={selfReason} onClick={() => act('approve', 'mr.approve')} data-testid="mr-approve">Approve</Button>
          <Button size="s" disabled={!open || selfBlocked} title={selfReason} onClick={() => act('requestChanges', 'mr.requestChanges')} data-testid="mr-request-changes">Request changes</Button>
          <span style={{ flex: 1 }} />
          {open && !canMerge && <span className="tmuted tmuted--row">Merge opens when checks pass</span>}
          <Button size="s" disabled={!canMerge} onClick={() => act('merge', 'mr.merge')} data-testid="mr-merge">Merge</Button>
        </div>
        {mr.checks.length > 0 && (
          <Section title="Checks" count={`${done} of ${mr.checks.length} done`}>
            {mr.checks.map((c) => <CheckRow key={c.name} c={c} />)}
          </Section>
        )}
        <Section title="Description">
          <Markdown text={mr.description} className="tprose" />
        </Section>
        {mr.files.length > 0 && (
          <Section title="Files" count={`${mr.files.length} changed, ${delta(added, removed)}`}>
            <FilesBox files={mr.files} />
          </Section>
        )}
        <Section title="Comments" count={mr.comments.length}>
          <Comments comments={mr.comments} owner={owner} />
        </Section>
        <div className="tcomposer">
          <Composer line placeholder={`Comment, it goes to ${forgeName}`} onSend={comment} testid="mr-comment" />
        </div>
      </div>
    </div>
  )
}

export function MrsScreen() {
  const route = useRoute()
  const project = route.query.project ?? ''
  const [search, setSearch] = useState('')
  const input = useRef<HTMLInputElement>(null)
  useSearchKey(useCallback(() => input.current?.focus(), []))
  const projects = useStore((s) => s.snap.projects)
  const all = useStore((s) => s.snap.mrs) as Record<string, TeamMr>
  const { waits, others, all: shown } = useMrs(project, search)
  const selectedId = route.query.mr && all[route.query.mr] ? route.query.mr : shown[0]?.id
  const selected = selectedId ? all[selectedId] : undefined

  const entries = useMemo<Entry[]>(() => {
    const group = (id: string, label: string, list: TeamMr[]): Entry[] =>
      list.length ? [{ kind: 'head', id, label, count: list.length }, ...list.map((m): Entry => ({ kind: 'row', id: m.id, node: <MrRow mr={m} selected={m.id === selectedId} /> }))] : []
    return [...group('waits', 'Waits for you', waits), ...group('others', 'Others', others)]
  }, [waits, others, selectedId])

  const names = useMemo(
    () => [{ id: '', name: 'All' }, ...Object.values(projects).filter((p) => !p.archived).sort((a, b) => a.order - b.order).map((p) => ({ id: p.id, name: p.name }))],
    [projects],
  )
  const current = names.find((n) => n.id === project)?.name ?? 'All'
  const menuOpen = route.query.menu === 'project'

  const header = (
    <header className="header team-head" data-testid="header">
      <h1>Team</h1>
      <TeamTabs value="mrs" />
      <span style={{ width: 8 }} />
      <span style={{ position: 'relative', display: 'inline-flex' }} onMouseDown={(e) => menuOpen && e.stopPropagation()}>
        <FilterButton label="Project" value={current} onClick={() => setQuery({ menu: menuOpen ? null : 'project' })} data-testid="project-filter" />
        {menuOpen && (
          <Menu
            onClose={() => setQuery({ menu: null })}
            style={{ top: 34, left: 0, width: 220 }}
            testid="project-menu"
            items={names.map((n) => ({
              id: n.id || 'all',
              label: n.name,
              icon: 'check' as const,
              checked: (n.id || '') === project,
              testid: `project-${n.id || 'all'}`,
              onSelect: () => setQuery({ project: n.id || null, mr: null, menu: null }),
            }))}
          />
        )}
      </span>
      <div className="grow" />
      <SearchBox value={search} onChange={setSearch} inputRef={input} />
    </header>
  )

  if (!Object.keys(all).length) {
    return (
      <Screen header={header}>
        <EmptyState title="No merge requests" body="Open merge requests from your projects show up here." />
      </Screen>
    )
  }

  return (
    <Screen header={header}>
      <div className="tbody">
        <TeamList entries={entries} rowHeight={44} testid="mr-list" />
        {selected ? <MrDetail key={selected.id} mr={selected} /> : <div className="tdetail" />}
      </div>
    </Screen>
  )
}
