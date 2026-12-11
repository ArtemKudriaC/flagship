import { useMemo, type ReactNode } from 'react'
import type { Card } from '../../../shared/contract'
import { href } from '../../router'
import { dispatch, set, useStore } from '../../store'
import { Icon } from '../../ui'
import { SUGGESTED_WORKERS } from './model'

interface Action { label: string; testid: string; tone?: 'ink' | 'blue'; to?: string; run?: () => void }
interface Row { id: string; n: number; text: string; to: string; action: Action }

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

function top(list: string[]): string | undefined {
  const counts = new Map<string, number>()
  for (const v of list) counts.set(v, (counts.get(v) ?? 0) + 1)
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0]
}

function ActionButton({ a }: { a: Action }) {
  const cls = `cards-act${a.tone ? ` cards-act--${a.tone}` : ''}`
  return a.to ? (
    <a className={cls} href={a.to} data-testid={a.testid}>{a.label}</a>
  ) : (
    <button type="button" className={cls} onClick={a.run} data-testid={a.testid}>{a.label}</button>
  )
}

function Section({ swatch, title, count, sub, action, rows }: { swatch: string; title: string; count: number; sub?: string; action?: ReactNode; rows: Row[] }) {
  return (
    <section className="cards-ov__sec">
      <div className="cards-ov__head">
        <span className="cards-ov__sw" style={{ background: swatch }} />
        <b>{title}</b>
        <span className="cards-ov__mute">{count}</span>
        {sub && <span className="cards-ov__mute">{sub}</span>}
        <span className="grow" />
        {action}
      </div>
      {rows.map((r) => (
        <div key={r.id} className="cards-ov__row">
          <a className="cards-ov__link" href={r.to} aria-label={r.text} data-testid={`ov-row-${r.id}`} />
          <b className="cards-ov__n">{r.n}</b>
          <span className="cards-ov__text">{r.text}</span>
          <ActionButton a={r.action} />
          <Icon name="chevron" size={12} style={{ color: 'var(--faint)' }} />
        </div>
      ))}
    </section>
  )
}

export function Overview({ project }: { project?: string }) {
  const cards = useStore((s) => s.snap.cards)
  const projects = useStore((s) => s.snap.projects)
  const workers = useStore((s) => s.snap.settings.thisMac.workers)
  const leads = useStore((s) => s.snap.leads)
  const d = useMemo(() => {
    const mine = Object.values(cards).filter((c) => !project || c.project === project)
    const queued = mine.filter((c) => c.state === 'queued' || c.state === 'held')
    const ready = queued.filter((c) => c.checks.length > 0)
    const wait = mine.filter((c) => c.state === 'waiting' || c.state === 'failed')
    const live = Object.values(projects).filter((p) => !p.archived && (!project || p.id === project))
    return {
      done: mine.filter((c) => c.state === 'done').length,
      running: mine.filter((c) => c.state === 'running' || c.state === 'checks' || c.state === 'review').length,
      wait,
      notReady: queued.filter((c) => c.checks.length === 0),
      ready,
      free: ready.filter((c) => c.blocker === 'ready' || c.blocker === 'limit'),
      files: ready.filter((c) => c.blocker === 'files'),
      after: ready.filter((c) => c.blocker === 'after'),
      perDay: live.reduce((n, p) => n + p.plan.perDay, 0),
    }
  }, [cards, projects, project])

  const notDone = d.wait.length + d.notReady.length + d.ready.length
  const days = d.perDay > 0 ? notDone / d.perDay : 0
  const faster = d.perDay > 0 ? days - notDone / ((d.perDay * SUGGESTED_WORKERS) / Math.max(1, workers)) : 0
  const toBoard = (patch: Record<string, string>) => href('/cards', { project, ...patch })
  const busiest = (list: Card[]) => top(list.map((c) => c.project))
  const tell = (p: string | undefined, text: string) => p && void dispatch('lead.tell', { project: p, text })

  const waitRows: Row[] = []
  const questions = d.wait.filter((c) => c.detail?.held?.kind === 'question')
  if (questions.length) {
    const ids = new Set(questions.map((c) => (c.detail?.held?.kind === 'question' ? c.detail.held.id : '')))
    waitRows.push({ id: 'questions', n: questions.length, text: `Held by ${plural(ids.size, 'question', 'questions')} from leads`, to: toBoard({ show: 'waiting' }), action: { label: 'Answer', testid: 'ov-answer', tone: 'blue', to: href('/inbox') } })
  }
  const rules = new Map<string, { project: string; risk: string; n: number }>()
  for (const c of d.wait) {
    const h = c.detail?.held
    if (h?.kind !== 'rule') continue
    const k = `${h.project}-${h.risk}`
    rules.set(k, { project: h.project, risk: h.risk, n: (rules.get(k)?.n ?? 0) + 1 })
  }
  for (const [k, r] of rules) {
    waitRows.push({
      id: `rule-${k}`, n: r.n, text: `${projects[r.project]?.name ?? r.project} merges wait for you, ${r.risk} risk does not merge itself there`, to: toBoard({ show: 'waiting' }),
      action: { label: 'Change the rule', testid: `ov-rule-${k}`, to: href(`/projects/${r.project}/settings`) },
    })
  }
  const rest = d.wait.filter((c) => !c.detail?.held)
  if (rest.length) waitRows.push({ id: 'decide', n: rest.length, text: 'Wait for your decision', to: toBoard({ show: 'waiting' }), action: { label: 'Decide', testid: 'ov-decide', to: href('/inbox') } })

  const readyRows: Row[] = []
  const busyProject = busiest(d.free)
  if (d.free.length) {
    readyRows.push({
      id: 'free', n: d.free.length, text: `Wait for a free worker. ${SUGGESTED_WORKERS} workers instead of ${workers} finish ${Math.max(0, Math.floor(faster))} days sooner`, to: toBoard({}),
      action: {
        label: `Use ${SUGGESTED_WORKERS} workers`, testid: 'ov-workers',
        run: () => {
          const lead = busyProject ? leads[busyProject] : undefined
          if (busyProject && lead) void dispatch('lead.settings', { project: busyProject, workers: SUGGESTED_WORKERS }, () => [set(['leads', busyProject, 'workers'], { ...lead.workers, max: SUGGESTED_WORKERS })])
        },
      },
    })
  }
  const file = top(d.files.map((c) => c.sharedFiles[0] ?? ''))
  if (d.files.length) {
    readyRows.push({
      id: 'files', n: d.files.length, text: `Change the same file, ${file}, so they run one at a time`, to: toBoard({}),
      action: { label: 'Ask the lead to split', testid: 'ov-split', run: () => tell(busiest(d.files), `Split the cards that change ${file} so they can run together.`) },
    })
  }
  const dep = top(d.after.map((c) => c.deps[0] ?? ''))
  if (d.after.length && dep) {
    readyRows.push({
      id: 'after', n: d.after.length, text: `Wait for ${dep} to finish`, to: toBoard({}),
      action: {
        label: 'Run it first', testid: 'ov-first',
        run: () => {
          const p = cards[dep]?.project ?? busiest(d.after)
          if (!p) return
          const order = [dep, ...(useStore.getState().snap.queue[p] ?? []).filter((k) => k !== dep)]
          void dispatch('card.reorder', { project: p, order }, () => [set(['queue', p], order)])
        },
      },
    })
  }

  const share = (n: number) => `${notDone ? ((n / notDone) * 100).toFixed(2) : 0}%`
  const writes = () => {
    const owners = new Set(d.notReady.map((c) => c.project))
    for (const p of owners) tell(p, 'Write the done conditions for the cards that have none.')
  }
  return (
    <div className="cards-ov" data-testid="cards-overview">
      <div className="cards-ov__col">
        <div>
          <h2>{plural(notDone, 'card is', 'cards are')} not done yet</h2>
          <p>
            {d.done} done and {d.running} running.{d.perDay > 0 && ` At ${d.perDay} a day the rest takes about ${Math.round(days)} days.`}
          </p>
          <div className="cards-ov__bar" role="img" aria-label={`${d.wait.length} wait for you, ${d.notReady.length} not ready, ${d.ready.length} ready`}>
            {d.wait.length > 0 && <span style={{ width: share(d.wait.length), background: 'var(--blue)' }} />}
            {d.notReady.length > 0 && <span style={{ width: share(d.notReady.length), background: 'var(--line-mid)' }} />}
            {d.ready.length > 0 && <span style={{ width: share(d.ready.length), background: 'var(--text-3)' }} />}
          </div>
        </div>
        <Section swatch="var(--blue)" title="Wait for you" count={d.wait.length} rows={waitRows} />
        <Section
          swatch="var(--line-mid)"
          title="Not ready"
          count={d.notReady.length}
          sub="no done conditions, so no lead can start them"
          rows={[]}
          action={d.notReady.length > 0 ? <button type="button" className="cards-act cards-act--ink" onClick={writes} data-testid="ov-writes">Lead writes them</button> : undefined}
        />
        <Section swatch="var(--text-3)" title="Ready" count={d.ready.length} rows={readyRows} />
      </div>
    </div>
  )
}
