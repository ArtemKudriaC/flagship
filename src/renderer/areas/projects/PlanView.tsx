import { useMemo, useState, type DragEvent, type ReactNode } from 'react'
import type { Card, Lead, Project } from '../../../shared/contract'
import { href } from '../../router'
import { dispatch, set, useStore } from '../../store'
import { Button, Icon, JiraMark, plural } from '../../ui'
import { refillTime } from '../rest/format'

const BAR = ['var(--ink)', 'var(--icon)', 'var(--faint)', 'var(--line-strong)', 'var(--fill-avatar)']
const BAR_STOPPED = 'var(--line-mid)'

interface Plan {
  running: Card[]
  ready: Card[]
  after: Card[]
  files: Card[]
  limit: Card[]
  decisions: Card[]
  order: string[]
  queued: number
  total: number
}

export function usePlan(projectId: string): Plan {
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
      order: queued.map((c) => c.key),
      queued: queued.length,
      total: mine.length,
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
    <span className="ptag__text">{children}</span>
  </span>
)

export function groupBy(cards: Card[], key: (c: Card) => string | undefined): [string, number][] {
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

function arrayMove(list: string[], from: number, to: number): string[] {
  const next = list.slice()
  next.splice(to, 0, ...next.splice(from, 1))
  return next
}

export function PlanView({ project, lead }: { project: Project; lead: Lead }) {
  const plan = usePlan(project.id)
  const startsLeft = useStore((s) => s.snap.limits.startsLeft)
  const limitUsed = useStore((s) => s.snap.limits.state === 'used')
  const refill = useStore((s) => s.snap.limits.refill)
  const asks = useStore((s) => s.snap.asks)
  const [dragging, setDragging] = useState<string | null>(null)
  const [over, setOver] = useState<string | null>(null)
  const stopped = lead.state === 'stopped'
  const total = (stopped ? 0 : plan.running.length) + plan.queued || 1
  const counts = [
    ['running', plan.running.length],
    ['ready', plan.ready.length],
    ['wait for a card', plan.after.length],
    ['same files', plan.files.length],
    ['weekly limit', plan.limit.length],
  ] as const
  const shown = stopped ? counts.slice(1) : counts
  const days = project.plan.perDay > 0 ? Math.max(1, Math.ceil(plan.queued / project.plan.perDay)) : 0
  const headline = plan.queued === 0 ? 'Nothing is queued' : days === 0 ? 'No estimate yet' : `About ${plural(days, 'day', 'days')} of work`
  const slots = Math.max(0, lead.workers.max - plan.running.length)
  const next = plan.ready[0]
  const afterGroups = groupBy(plan.after, (c) => c.deps[0])
  const fileGroups = groupBy(plan.files, (c) => c.sharedFiles[0])
  const askFor = (key: string) => Object.values(asks).find((a) => a.card === key && a.status === 'open')
  const color = (i: number) => (stopped ? BAR_STOPPED : BAR[i])

  const drop = (e: DragEvent, target: string) => {
    e.preventDefault()
    const from = dragging
    setDragging(null)
    setOver(null)
    if (!from || from === target) return
    const a = plan.order.indexOf(from)
    const b = plan.order.indexOf(target)
    if (a < 0 || b < 0) return
    const order = arrayMove(plan.order, a, b)
    void dispatch('card.reorder', { project: project.id, order }, () => [set(['queue', project.id], order)])
  }

  return (
    <div className="plan" data-testid="plan">
      <div className="plan__head">
        <b className="plan__title">{stopped ? 'The lead is stopped' : headline}</b>
        <span className="plan__sub">{stopped ? `${plural(plan.queued, 'card waits', 'cards wait')}, nothing starts` : `${plan.queued} queued, ${project.plan.perDay} done a day`}</span>
        {!stopped && (
          <span className="plan__green">
            <span className="plan__dot" />
            {project.plan.mainGreen ? 'main is green' : 'main is red'}
          </span>
        )}
      </div>
      {plan.total === 0 ? (
        <p className="plan__none" data-testid="plan-none">No cards yet</p>
      ) : (
      <>
      <div className="plan__bar" role="img" aria-label="queue by state">
        {shown.map(([w, n], i) => n > 0 && <span key={w} style={{ width: `${(n / total) * 100}%`, background: color(i) }} />)}
      </div>
      <div className="plan__legend">
        {shown.map(([w, n], i) => (
          <span key={w}>
            <span className="plan__sw" style={{ background: color(i) }} />
            <b>{n}</b>
            {w}
          </span>
        ))}
      </div>

      <div className="plan__label" style={{ marginTop: 14 }}>Running now</div>
      <div className="plan__slots" data-testid="running-now">
        {stopped ? (
          <div className="slot slot--free slot--wide">{lead.workers.max} workers free</div>
        ) : (
          <>
            {plan.running.slice(0, lead.workers.max).map((c, i) => (
              <a key={c.key} className="slot" aria-current={i === 0 ? 'true' : undefined} href={href(`/projects/${project.id}`, { o: `card:${c.key}` })} data-testid={`running-${c.key}`}>
                <span className="slot__key" title={c.key}>{c.jira && <JiraMark />}{c.key}</span>
                <span className="slot__title" title={c.title}>{c.title}</span>
                <span className="slot__prog">{c.progress?.label?.toLowerCase()}</span>
              </a>
            ))}
            {Array.from({ length: slots }, (_, i) => (
              <div key={`free${i}`} className="slot slot--free">{i === 0 && limitUsed ? `free, nothing starts until ${refillTime(refill)}` : i === 0 && next ? `free, ${next.key} starts here` : 'free'}</div>
            ))}
          </>
        )}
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
          <a
            key={c.key}
            className={`plist__row${over === c.key && dragging !== c.key ? ' plist__row--over' : ''}${dragging === c.key ? ' plist__row--drag' : ''}`}
            href={href(`/projects/${project.id}`, { o: `card:${c.key}` })}
            draggable
            onDragStart={(e) => {
              e.dataTransfer.effectAllowed = 'move'
              e.dataTransfer.setData('text/plain', c.key)
              setDragging(c.key)
            }}
            onDragOver={(e) => {
              if (!dragging) return
              e.preventDefault()
              setOver(c.key)
            }}
            onDrop={(e) => drop(e, c.key)}
            onDragEnd={() => {
              setDragging(null)
              setOver(null)
            }}
            data-testid={`ready-${c.key}`}
          >
            <Grip />
            <span className="plist__n">{i + 1}</span>
            <span className="plist__key" title={c.key}>{c.jira && <JiraMark />}{c.key}</span>
            <span className="plist__title" title={c.title}>{c.title}</span>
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
      </>
      )}

      {plan.decisions.length > 0 && (
        <>
          <div className="plan__label" style={{ marginTop: 18 }}>Needs a decision</div>
          <div className="pdecisions" data-testid="decisions">
            {plan.decisions.map((c) => {
              const ask = askFor(c.key)
              const waiting = c.state === 'waiting'
              return (
                <div key={c.key} className={waiting ? 'pdec pdec--blue' : 'pdec'} data-testid={`decision-${c.key}`}>
                  <span className="plist__key" title={c.key}>{c.key}</span>
                  <span className="pdec__title" title={c.title}>{c.title}</span>
                  <span className="pdec__note" title={c.note} style={{ color: waiting ? 'var(--blue)' : 'var(--text-2)', fontSize: 'var(--fs-row)', fontWeight: waiting ? 500 : 400 }}>{c.note}</span>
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
