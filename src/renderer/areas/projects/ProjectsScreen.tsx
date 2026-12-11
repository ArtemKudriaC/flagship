import { useMemo, type ReactNode } from 'react'
import type { Card, Lead, Project } from '../../../shared/contract'
import { href, useRoute } from '../../router'
import { Header, Screen, Sidebar, SidebarRow } from '../../shell/Screen'
import { dispatch, set, useStore } from '../../store'
import { Button, ChatMessage, Composer, Icon, JiraMark, Segmented, StatusIcon } from '../../ui'
import './projects.css'

const BAR = ['var(--ink)', 'var(--icon)', 'var(--faint)', 'var(--line-strong)', 'var(--fill-avatar)']

interface Plan {
  running: Card[]
  ready: Card[]
  after: Card[]
  files: Card[]
  limit: Card[]
  decisions: Card[]
  queued: number
}

function usePlan(projectId: string): Plan {
  const cards = useStore((s) => s.snap.cards)
  const order = useStore((s) => s.snap.queue[projectId])
  return useMemo(() => {
    const mine = Object.values(cards).filter((c) => c.project === projectId)
    const pos = new Map((order ?? []).map((k, i) => [k, i]))
    const queued = mine.filter((c) => c.state === 'queued').sort((a, b) => (pos.get(a.key) ?? 1e9) - (pos.get(b.key) ?? 1e9))
    const by = (b: Card['blocker']) => queued.filter((c) => c.blocker === b)
    return {
      running: mine.filter((c) => c.state === 'running'),
      ready: by('ready'),
      after: by('after'),
      files: by('files'),
      limit: by('limit'),
      decisions: mine.filter((c) => c.state === 'waiting' || c.state === 'failed').sort((a, b) => (a.state === 'waiting' ? 0 : 1) - (b.state === 'waiting' ? 0 : 1)),
      queued: queued.length,
    }
  }, [cards, order, projectId])
}

const Grip = () => (
  <svg width="10" height="14" viewBox="0 0 10 14" aria-hidden="true" fill="var(--faint)" style={{ flex: 'none' }}>
    {[2.5, 7, 11.5].flatMap((y) => [2.5, 7.5].map((x) => <circle key={`${x}${y}`} cx={x} cy={y} r="1.4" />))}
  </svg>
)

const Tag = ({ children, icon }: { children: ReactNode; icon?: 'link' | 'file' }) => (
  <span className="ptag">
    {icon && <Icon name={icon} size={11} strokeWidth={icon === 'link' ? 2.6 : undefined} />}
    {children}
  </span>
)

function groupBy(cards: Card[], key: (c: Card) => string | undefined): [string, number][] {
  const m = new Map<string, number>()
  for (const c of cards) {
    const k = key(c)
    if (k) m.set(k, (m.get(k) ?? 0) + 1)
  }
  return [...m].sort((a, b) => b[1] - a[1])
}

function Group({ title, count, open, children, testid }: { title: string; count: number; open?: boolean; children: ReactNode; testid: string }) {
  return (
    <div className="pgroup" data-testid={testid}>
      <svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true" style={{ flex: 'none', transform: `rotate(${open ? 90 : 0}deg)` }}>
        <path d="M9 6l6 6-6 6" fill="none" stroke="var(--text-2)" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <b>{title}</b>
      <span className="pgroup__count">{count}</span>
      <span className="pgroup__right">{children}</span>
    </div>
  )
}

function PlanView({ project, lead }: { project: Project; lead: Lead }) {
  const plan = usePlan(project.id)
  const startsLeft = useStore((s) => s.snap.limits.startsLeft)
  const asks = useStore((s) => s.snap.asks)
  const stopped = lead.state === 'stopped'
  const total = plan.running.length + plan.queued || 1
  const segs = [plan.running.length, plan.ready.length, plan.after.length, plan.files.length, plan.limit.length]
  const days = Math.max(1, Math.ceil(plan.queued / (project.plan.perDay || 1)))
  const slots = Math.max(0, lead.workers.max - plan.running.length)
  const next = plan.ready[0]
  const afterGroups = groupBy(plan.after, (c) => c.deps[0])
  const fileGroups = groupBy(plan.files, (c) => c.sharedFiles[0])
  const askFor = (key: string) => Object.values(asks).find((a) => a.card === key && a.status === 'open')
  return (
    <div className="plan" data-testid="plan">
      <div className="plan__head">
        <b className="plan__title">{stopped ? 'The lead is stopped' : `About ${days} days of work`}</b>
        <span className="plan__sub">{stopped ? `${plan.queued} cards wait, nothing starts` : `${plan.queued} queued, ${project.plan.perDay} done a day`}</span>
        {!stopped && (
          <span className="plan__green">
            <span className="plan__dot" />
            {project.plan.mainGreen ? 'main is green' : 'main is red'}
          </span>
        )}
      </div>
      <div className="plan__bar" role="img" aria-label="queue by state">
        {segs.map((n, i) => n > 0 && <span key={i} style={{ width: `${(n / total) * 100}%`, background: BAR[i] }} />)}
      </div>
      <div className="plan__legend">
        {[['running', plan.running.length], ['ready', plan.ready.length], ['wait for a card', plan.after.length], ['same files', plan.files.length], ['weekly limit', plan.limit.length]].map(([w, n], i) => (
          <span key={w as string}>
            <span className="plan__sw" style={{ background: BAR[i] }} />
            <b>{n}</b>
            {w}
          </span>
        ))}
      </div>

      <div className="plan__label" style={{ marginTop: 14 }}>Running now</div>
      <div className="plan__slots" data-testid="running-now">
        {plan.running.slice(0, lead.workers.max).map((c, i) => (
          <a key={c.key} className="slot" aria-current={i === 0 ? 'true' : undefined} href={href(`/projects/${project.id}`, { o: `card:${c.key}` })} data-testid={`running-${c.key}`}>
            <span className="slot__key">{c.jira && <JiraMark />}{c.key}</span>
            <span className="slot__title">{c.title}</span>
            <span className="slot__prog">{c.progress?.label?.toLowerCase()}</span>
          </a>
        ))}
        {Array.from({ length: slots }, (_, i) => (
          <div key={`free${i}`} className="slot slot--free">{i === 0 && next ? `free, ${next.key} starts here` : 'free'}</div>
        ))}
      </div>

      <div className="plan__label" style={{ marginTop: 28 }}>Next up</div>
      <div className="plan__ready" data-testid="ready-list">
        <div className="plist__head" style={{ marginTop: 9 }}>
          <svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true" style={{ flex: 'none', transform: 'rotate(90deg)' }}>
            <path d="M9 6l6 6-6 6" fill="none" stroke="var(--text-2)" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <b>Ready, in start order</b>
          <span style={{ color: 'var(--text-2)' }}>{plan.ready.length}</span>
          <span style={{ marginLeft: 'auto', color: 'var(--text-2)', fontSize: 'var(--fs-row)' }}>drag to change the order</span>
        </div>
        {plan.ready.slice(0, 4).map((c, i) => (
          <a key={c.key} className="plist__row" href={href(`/projects/${project.id}`, { o: `card:${c.key}` })} data-testid={`ready-${c.key}`}>
            <Grip />
            <span className="plist__n">{i + 1}</span>
            <span className="plist__key">{c.jira && <JiraMark />}{c.key}</span>
            <span className="plist__title">{c.title}</span>
            {i === 0 && <span className="ptag ptag--ink">starts next</span>}
          </a>
        ))}
        <a className="plist__more" href={href('/cards', { project: project.id, view: 'overview' })} data-testid="show-all">Show all {plan.ready.length}</a>
      </div>

      <div className="pgroups">
        <Group title="Wait for another card" count={plan.after.length} testid="group-after">
          {afterGroups.slice(0, 2).map(([k, n]) => <Tag key={k} icon="link">{k} holds {n}</Tag>)}
          {afterGroups.length > 2 && <span style={{ color: 'var(--text-2)', fontSize: 'var(--fs-meta)' }}>{afterGroups.length - 2} more</span>}
          <a href={href(`/projects/${project.id}`, { tab: 'deps' })} className="plink" data-testid="see-graph">See the graph</a>
        </Group>
        <Group title="Same files as a running card" count={plan.files.length} testid="group-files">
          {fileGroups.slice(0, 2).map(([k, n]) => <Tag key={k} icon="file">{k} {n}</Tag>)}
        </Group>
        <Group title="Held by the weekly start limit" count={plan.limit.length} testid="group-limit">
          <span style={{ color: 'var(--text-2)', fontSize: 'var(--fs-row)' }}>{startsLeft} starts left this week</span>
        </Group>
      </div>

      {plan.decisions.length > 0 && (
        <>
          <div className="plan__label" style={{ marginTop: 18 }}>Needs a decision</div>
          <div className="pdecisions" data-testid="decisions">
            {plan.decisions.map((c) => {
              const ask = askFor(c.key)
              const waiting = c.state === 'waiting'
              return (
                <div key={c.key} className={waiting ? 'pdec pdec--blue' : 'pdec'} data-testid={`decision-${c.key}`}>
                  <span className="plist__key">{c.key}</span>
                  <span style={{ flex: 1, fontWeight: 500 }}>{c.title}</span>
                  <span style={{ color: waiting ? 'var(--blue)' : 'var(--text-2)', fontSize: 'var(--fs-row)', fontWeight: waiting ? 500 : 400 }}>{c.note}</span>
                  {waiting ? (
                    <>
                      <Button size="s" href={href('/inbox')} data-testid={`open-${c.key}`}>Open</Button>
                      <Button
                        size="s"
                        variant="primary"
                        data-testid={`approve-${c.key}`}
                        onClick={() => ask && void dispatch('ask.decide', { id: ask.id, decision: 'approve' }, () => [set(['asks', ask.id, 'status'], 'approved'), set(['cards', c.key, 'state'], 'done')])}
                      >
                        Approve
                      </Button>
                    </>
                  ) : (
                    <Button size="s" data-testid={`ask-lead-${c.key}`} onClick={() => void dispatch('lead.tell', { project: project.id, text: `Why did ${c.key} fail?` })}>
                      Ask the lead
                    </Button>
                  )}
                </div>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}

function LeadPanel({ project, lead }: { project: Project; lead: Lead }) {
  const thread = `lead-${project.id}`
  const messages = useStore((s) => s.snap.messages[thread])
  const list = useMemo(() => Object.values(messages ?? {}).sort((a, b) => a.n - b.n), [messages])
  const stopped = lead.state === 'stopped'
  return (
    <section className="lead" aria-label={`Talk to the ${project.name} lead`} data-testid="lead-panel">
      <div className="lead__head">
        <b>{project.name} lead</b>
        {stopped ? (
          <span style={{ fontSize: 'var(--fs-meta)', color: 'var(--text-2)' }}>Does nothing until you start it</span>
        ) : (
          <span style={{ fontSize: 'var(--fs-meta)', color: 'var(--ink-strong-2)' }} data-testid="lead-now">
            <span className="lead__dot" />
            Now: {lead.now}
          </span>
        )}
      </div>
      <div className="lead__log" data-testid="lead-log">
        {list.map((m) => <ChatMessage key={m.id} msg={m} variant="panel" leadName={`${project.name} lead`} />)}
      </div>
      <div className="lead__compose">
        <Composer
          compact
          placeholder={`Tell the ${project.name} lead`}
          testid="lead-composer"
          onSend={(text, attachments) => {
            const n = list.length + 1
            void dispatch('lead.tell', { project: project.id, text, attachments }, () => [
              set(['messages', thread, `pending-${n}`], { id: `pending-${n}`, n, ts: new Date().toISOString(), author: 'owner', text, attachments, cards: [] }),
            ])
          }}
        />
      </div>
    </section>
  )
}

export function ProjectsScreen({ id }: { id?: string }) {
  const route = useRoute()
  const projects = useStore((s) => s.snap.projects)
  const leads = useStore((s) => s.snap.leads)
  const machine = useStore((s) => s.snap.machines[s.snap.machine])
  const list = useMemo(() => Object.values(projects).sort((a, b) => a.order - b.order), [projects])
  const live = list.filter((p) => !p.archived)
  const archived = list.length - live.length
  const project = (id && projects[id]) || live[0]
  const lead = project ? leads[project.id] : undefined
  const tab = route.query.tab === 'deps' ? 'deps' : 'plan'

  const sidebar = (
    <Sidebar
      title="Projects"
      footer={
        <>
          <a className="srow srow--link" href={href('/archive')} style={{ height: 32 }} data-testid="sidebar-archive">
            Archive
            <span className="sidebar__count">{archived}</span>
          </a>
          <a className="srow srow--strong" href={href('/projects/new')} style={{ height: 32, gap: 8 }} data-testid="add-project">
            + Add a project
          </a>
        </>
      }
    >
      {live.map((p) => {
        const l = leads[p.id]
        return (
          <SidebarRow
            key={p.id}
            href={href(`/projects/${p.id}`)}
            selected={p.id === project?.id}
            icon={l ? <StatusIcon kind={l.status.icon} /> : undefined}
            title={p.name}
            sub={l?.status.text}
            subBlue={l?.status.icon === 'approve' || l?.status.icon === 'question'}
            testid={`project-${p.id}`}
          />
        )
      })}
    </Sidebar>
  )

  if (!project || !lead) {
    return (
      <Screen sidebar={sidebar} header={<Header title="Projects" />}>
        <div className="placeholder" data-testid="projects-empty">
          <div>
            <b>No projects yet</b>
            <Button variant="primary" href={href('/projects/new')} data-testid="empty-add-project">Add a project</Button>
          </div>
        </div>
      </Screen>
    )
  }

  const stopped = lead.state === 'stopped'
  const header = (
    <Header title={project.name}>
      <span className="header__machine" data-testid="header-machine">
        <Icon name={machine?.kind === 'server' ? 'server' : 'mac'} size={13} />
        on {machine?.name === 'Mac' || !machine ? 'this Mac' : machine.name}
      </span>
      <span style={{ marginLeft: 6 }}>
        <Segmented
          value={tab}
          options={[
            { id: 'plan', label: 'Plan', href: href(`/projects/${project.id}`, { tab: 'plan' }), testid: 'tab-plan' },
            { id: 'deps', label: 'Dependencies', href: href(`/projects/${project.id}`, { tab: 'deps' }), testid: 'tab-deps' },
          ]}
        />
      </span>
      <div className="grow" />
      <Button
        variant={stopped ? 'primary' : 'ghost'}
        className={stopped ? 'btn--wide' : undefined}
        data-testid="lead-toggle"
        onClick={() =>
          void dispatch(stopped ? 'lead.start' : 'lead.stop', { project: project.id }, () => [
            set(['leads', project.id, 'state'], stopped ? 'working' : 'stopped'),
            set(['leads', project.id, 'status'], stopped ? { icon: 'working', text: 'Working' } : { icon: 'stopped', text: 'Stopped' }),
          ])
        }
      >
        {stopped ? 'Start the lead' : 'Stop the lead'}
      </Button>
      <Button href={href(`/projects/${project.id}/settings`)} data-testid="lead-settings">Lead settings</Button>
      <Button href={href('/cards/new', { project: project.id })} kbd="⌘N" data-testid="new-card">New card</Button>
    </Header>
  )

  return (
    <Screen sidebar={sidebar} header={header}>
      <div className="body">
        {tab === 'plan' ? (
          <PlanView project={project} lead={lead} />
        ) : (
          <div className="plan" data-testid="deps-placeholder">
            <div className="placeholder">Dependencies board is not built yet</div>
          </div>
        )}
        <LeadPanel project={project} lead={lead} />
      </div>
    </Screen>
  )
}
