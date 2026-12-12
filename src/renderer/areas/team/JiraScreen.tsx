import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Attachment } from '../../../shared/contract'
import { initials, JIRA_PRIORITIES, JIRA_STATUSES, UNASSIGNED, type TeamIssue } from '../../../shared/contract-team'
import { Chips, fmtDate, JiraAttachment, mediaFor, RefRow, TypeMark } from './JiraParts'
import { href, setQuery, useRoute } from '../../router'
import { Screen } from '../../shell/Screen'
import { useSearchKey } from '../../shell/keys'
import { dispatch, send, set, useStore } from '../../store'
import { Button, Composer, FilterButton, Icon, Markdown, Menu, Segmented, Spinner, JiraMark } from '../../ui'
import { isRich } from '../../ui/mdparse'
import { Comments, Dropdown, EmptyState, Field, GreyMark, SearchBox, Section, TeamAvatar, TeamList, TeamTabs, type Entry } from './parts'
import { isMine, prefixOf, useIssues, useOwner, type Filter } from './teamData'
import './team.css'

const FILTERS: { id: Filter; label: string }[] = [
  { id: 'mine', label: 'Mine' },
  { id: 'team', label: 'Team' },
  { id: 'unassigned', label: 'Unassigned' },
]

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

function IssueRow({ issue, selected, owner }: { issue: TeamIssue; selected: boolean; owner: string }) {
  return (
    <a className={issue.blockedBy?.length ? 'trow trow--waits' : 'trow'} href={href('/team', { issue: issue.key })} aria-current={selected ? 'true' : undefined} data-testid={`issue-${issue.key}`}>
      <span className="trow__key trow__key--jira">
        <JiraMark />
        {issue.key}
      </span>
      {issue.type && <TypeMark type={issue.type} />}
      <span className="trow__title">{issue.title}</span>
      <TeamAvatar name={issue.assignee} me={isMine(issue, owner)} />
    </a>
  )
}

function IssueDetail({ issue }: { issue: TeamIssue }) {
  const route = useRoute()
  const owner = useOwner()
  const key = issue.key
  const projects = useStore((s) => s.snap.projects)
  const team = useStore((s) => s.snap.settings.team)
  const hasCard = useStore((s) => !!s.snap.cards[key])
  const menu = route.query.menu
  const targetId = route.query.to && projects[route.query.to] ? route.query.to : issue.project
  const target = projects[targetId]
  const leads = useMemo(() => Object.values(projects).filter((p) => !p.archived).sort((a, b) => a.order - b.order), [projects])
  const people = useMemo(() => [UNASSIGNED, ...new Set([...Object.values(team).map((m) => m.name), issue.assignee])].filter((n, i, a) => a.indexOf(n) === i), [team, issue.assignee])
  const [pending, setPending] = useState(!issue.detail)
  useEffect(() => {
    if (issue.detail) return
    let live = true
    void send({ name: 'jira.open', args: { key } }).then(() => live && setPending(false))
    return () => {
      live = false
    }
  }, [key, issue.detail])
  const media = useMemo(() => mediaFor(issue.files, issue.url), [issue.files, issue.url])
  const taken = isMine(issue, owner)
  const sent = !!issue.sentToWork || hasCard

  const take = () =>
    dispatch('jira.take', { key }, () => [
      set(['jira', key, 'assignee'], owner),
      set(['jira', key, 'mine'], true),
      set(['jira', key, 'takenBy'], initials(owner)),
    ])
  const sendToWork = () =>
    dispatch('jira.sendToWork', { key, project: targetId }, () => [
      set(['jira', key, 'sentToWork'], true),
      ...(issue.status === 'To do' ? [set(['jira', key, 'status'], 'In progress')] : []),
    ])
  const comment = (text: string, files: Attachment[]) => {
    const body = [text, ...files.map((f) => `Attached: ${f.name}`)].filter(Boolean).join('\n')
    void dispatch('jira.comment', { key, text: body }, (snap) => [
      set(['jira', key, 'comments'], [
        ...((snap.jira[key] as TeamIssue | undefined)?.comments ?? []),
        { id: `pending-${Date.now()}`, author: owner, ts: new Date().toISOString(), text: body },
      ]),
    ])
  }

  return (
    <div className="tdetail" data-testid="issue-detail">
      <div className="tdetail__in">
        <div className="tcrumb">
          <Icon name="jira" size={12} style={{ color: 'var(--text-2)' }} />
          {key}
          <span>·</span>project {prefixOf(key)}
          {issue.url && (
            <a className="tlog tcrumb__open" href={issue.url} target="_blank" rel="noreferrer" data-testid="open-in-jira">Open in Jira</a>
          )}
        </div>
        <h2 className="ttitle">{issue.title}</h2>
        <div className="tbar">
          <Button variant="primary" size="s" disabled={taken} onClick={take} data-testid="take-it">Take it</Button>
          <span className="tmuted">and send it to</span>
          <Dropdown
            id="target"
            open={menu === 'target'}
            testid="target-field"
            menuTestid="target-menu"
            width={240}
            leading={target && <GreyMark project={target.id} size={14} />}
            value={target ? `${target.name} lead` : 'Choose a lead'}
            items={leads.map((p) => ({ id: p.id, label: `${p.name} lead`, icon: 'check' as const, checked: target?.id === p.id, testid: `target-${p.id}`, onSelect: () => setQuery({ to: p.id, menu: null }) }))}
          />
          <Button size="s" disabled={sent} onClick={sendToWork} data-testid="send-to-work">Send to work</Button>
        </div>
        <div className="tfields">
          <Field label="Status">
            <Dropdown
              id="status"
              open={menu === 'status'}
              testid="status-field"
              menuTestid="status-menu"
              value={issue.status}
              items={JIRA_STATUSES.map((s) => ({
                id: s,
                label: s,
                icon: 'check' as const,
                checked: issue.status === s,
                testid: `status-${slug(s)}`,
                onSelect: () => void dispatch('jira.transition', { key, status: s }, () => [set(['jira', key, 'status'], s)]),
              }))}
            />
          </Field>
          <Field label="Assignee">
            <Dropdown
              id="assignee"
              open={menu === 'assignee'}
              testid="assignee-field"
              menuTestid="assignee-menu"
              value={issue.assignee}
              items={people.map((n) => ({
                id: n,
                label: n,
                icon: 'check' as const,
                checked: issue.assignee === n,
                testid: `assignee-${slug(n)}`,
                onSelect: () => void dispatch('jira.assign', { key, assignee: n }, () => [set(['jira', key, 'assignee'], n), set(['jira', key, 'mine'], n === owner)]),
              }))}
            />
          </Field>
          <Field label="Priority">
            <Dropdown
              id="priority"
              open={menu === 'priority'}
              testid="priority-field"
              menuTestid="priority-menu"
              value={issue.priority}
              items={JIRA_PRIORITIES.map((p) => ({
                id: p,
                label: p,
                icon: 'check' as const,
                checked: issue.priority === p,
                testid: `priority-${slug(p)}`,
                onSelect: () => void dispatch('jira.priority', { key, priority: p }, () => [set(['jira', key, 'priority'], p)]),
              }))}
            />
          </Field>
          {issue.type && (
            <Field label="Type">
              <span className="ttypeval" data-testid="issue-type">
                <TypeMark type={issue.type} />
                {issue.type}
              </span>
            </Field>
          )}
          {issue.sprint && <Field label="Sprint">{issue.sprint}</Field>}
          {issue.reporter && (
            <Field label="Reporter">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <TeamAvatar name={issue.reporter} me={issue.reporter === owner} />
                {issue.reporter}
              </span>
            </Field>
          )}
          {!!issue.labels?.length && <Field label="Labels"><Chips items={issue.labels} testid="issue-labels" /></Field>}
          {!!issue.components?.length && <Field label="Components"><Chips items={issue.components} testid="issue-components" /></Field>}
          {!!issue.versions?.length && <Field label="Fix versions"><Chips items={issue.versions} testid="issue-versions" /></Field>}
          {issue.parent && <Field label="Parent"><span className="trefs"><RefRow r={issue.parent} /></span></Field>}
          {issue.estimate && <Field label="Estimate">{issue.estimate}</Field>}
          {issue.due && <Field label="Due">{fmtDate(issue.due)}</Field>}
          {issue.created && <Field label="Created">{fmtDate(issue.created, true)}</Field>}
          {issue.updated && <Field label="Updated">{fmtDate(issue.updated, true)}</Field>}
        </div>
        <Section title="Description">
          {pending && !issue.description ? (
            <span className="tloading" data-testid="jira-loading"><Spinner size={14} /></span>
          ) : isRich(issue.description) ? (
            <Markdown text={issue.description} rich media={media} className="tprose" />
          ) : (
            <p className="tprose">{issue.description}</p>
          )}
        </Section>
        {!!issue.files?.length && (
          <Section title="Attachments" count={issue.files.length}>
            <div className="tattach" data-testid="issue-attachments">
              {issue.files.map((f) => (
                <JiraAttachment key={f.id} f={f} issueUrl={issue.url} thumb />
              ))}
            </div>
          </Section>
        )}
        {!!issue.subtasks?.length && (
          <Section title="Sub-tasks" count={issue.subtasks.length}>
            <div className="trefs" data-testid="issue-subtasks">
              {issue.subtasks.map((r) => (
                <RefRow key={r.key} r={r} />
              ))}
            </div>
          </Section>
        )}
        {!!issue.links?.length && (
          <Section title="Linked issues" count={issue.links.reduce((n, g) => n + g.issues.length, 0)}>
            <div className="tfields tfields--top" data-testid="issue-links">
              {issue.links.map((g) => (
                <Field key={g.relation} label={g.relation}>
                  <span className="trefs">
                    {g.issues.map((r) => (
                      <RefRow key={r.key} r={r} />
                    ))}
                  </span>
                </Field>
              ))}
            </div>
          </Section>
        )}
        <Section title="Comments" count={issue.comments.length}>
          <Comments comments={issue.comments} owner={owner} rich media={media} />
        </Section>
        <div className="tcomposer">
          <Composer line placeholder="Comment, it goes to Jira" onSend={comment} testid="jira-comment" />
        </div>
      </div>
    </div>
  )
}

export function JiraScreen() {
  const route = useRoute()
  const saved = useStore((s) => s.snap.settings.jira)
  const filter = (FILTERS.find((f) => f.id === (route.query.filter ?? saved?.filter))?.id ?? 'mine') as Filter
  const project = saved?.project ?? ''
  const remember = (patch: { filter?: string; project?: string }) => {
    const value = { ...saved, ...patch }
    void dispatch('settings.set', { key: 'jira', value }, () => [set(['settings', 'jira'], value)])
  }
  const doneOpen = route.query.done === '1'
  const [search, setSearch] = useState('')
  const input = useRef<HTMLInputElement>(null)
  useSearchKey(useCallback(() => input.current?.focus(), []))
  const owner = useOwner()
  const groups = useIssues(filter, search, project)
  const connection = useStore((s) => s.snap.settings.connections.jira?.state)
  const total = useStore((s) => Object.keys(s.snap.jira).length)
  const jira = useStore((s) => s.snap.jira) as Record<string, TeamIssue>
  const prefixes = useMemo(() => [...new Set(Object.keys(jira).map(prefixOf))].sort(), [jira])
  const projectOpen = route.query.menu === 'jira-project'

  const visible = useMemo(() => JIRA_STATUSES.flatMap((s) => (s === 'Done' && !doneOpen ? [] : groups[s] ?? [])), [groups, doneOpen])
  const selectedKey = route.query.issue && jira[route.query.issue] ? route.query.issue : visible[0]?.key
  const selected = selectedKey ? jira[selectedKey] : undefined

  const entries = useMemo<Entry[]>(
    () =>
      JIRA_STATUSES.flatMap((s): Entry[] => {
        const list = groups[s] ?? []
        if (!list.length) return []
        const done = s === 'Done'
        const head: Entry = {
          kind: 'head',
          id: `head-${s}`,
          label: s,
          count: list.length,
          toggle: done ? { open: doneOpen, onClick: () => setQuery({ done: doneOpen ? null : '1' }), testid: 'done-toggle' } : undefined,
        }
        if (done && !doneOpen) return [head]
        return [head, ...list.map((i): Entry => ({ kind: 'row', id: i.key, node: <IssueRow issue={i} selected={i.key === selectedKey} owner={owner} /> }))]
      }),
    [groups, doneOpen, selectedKey, owner],
  )

  const header = (
    <header className="header team-head" data-testid="header">
      <h1>Team</h1>
      <TeamTabs value="jira" />
      <span style={{ width: 8 }} />
      <Segmented
        value={filter}
        onChange={(id) => {
          setQuery({ filter: id, issue: null })
          remember({ filter: id })
        }}
        options={FILTERS.map((f) => ({ ...f, testid: `filter-${f.id}` }))}
      />
      <span style={{ position: 'relative', display: 'inline-flex' }} onMouseDown={(e) => projectOpen && e.stopPropagation()}>
        <FilterButton label="Project" value={project || 'All'} onClick={() => setQuery({ menu: projectOpen ? null : 'jira-project' })} data-testid="jira-project-filter" />
        {projectOpen && (
          <Menu
            onClose={() => setQuery({ menu: null })}
            style={{ top: 34, left: 0, width: 220 }}
            testid="jira-project-menu"
            items={['', ...prefixes].map((k) => ({
              id: k || 'all',
              label: k || 'All',
              icon: 'check' as const,
              checked: k === project,
              testid: `jira-project-${k || 'all'}`,
              onSelect: () => {
                remember({ project: k })
                setQuery({ menu: null, issue: null })
              },
            }))}
          />
        )}
      </span>
      <div className="grow" />
      <SearchBox value={search} onChange={setSearch} inputRef={input} />
    </header>
  )

  if (!total) {
    return (
      <Screen header={header}>
        {connection === 'none' || connection === 'expired' ? (
          <EmptyState title="Jira is not connected" body="Connect it and issues show up here." action={<Button variant="primary" href={href('/settings')} data-testid="connect-jira">Connect</Button>} />
        ) : (
          <EmptyState title="No issues" body="Issues from Jira show up here." />
        )}
      </Screen>
    )
  }

  return (
    <Screen header={header}>
      <div className="tbody">
        {entries.length ? (
          <TeamList entries={entries} rowHeight={40} testid="issue-list" />
        ) : (
          <div className="tlist-empty" data-testid="issue-list-empty">
            <EmptyState title={search ? 'Nothing matches' : filter === 'mine' ? 'Nothing is assigned to you' : filter === 'unassigned' ? 'Nothing is unassigned' : 'No issues'} body={search ? 'Try another search.' : 'Open issues from Jira show up here.'} />
          </div>
        )}
        {selected ? <IssueDetail key={selected.key} issue={selected} /> : <div className="tdetail" />}
      </div>
    </Screen>
  )
}
