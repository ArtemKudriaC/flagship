import { useMemo } from 'react'
import type { RestProposal } from '../../../shared/contract-rest'
import { Screen } from '../../shell/Screen'
import { dispatch, set, useStore } from '../../store'
import { Button } from '../../ui'
import { RestHeader } from './common'
import { day } from './format'

const Arrow = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M5 12h13M13 7l5 5-5 5" fill="none" stroke="var(--faint)" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
)

function Proposed({ p }: { p: RestProposal }) {
  return (
    <div className="rprop" data-testid={`proposal-${p.id}`}>
      <span className="rprop__why">{p.why}</span>
      <span className="rprop__act">
        <Button size="s" variant="primary" data-testid={`approve-${p.id}`} onClick={() => void dispatch('proposal.decide', { id: p.id, decision: 'approve' }, () => [set(['proposals', p.id, 'status'], 'approved')])}>
          Approve
        </Button>
        <Button size="s" data-testid={`decline-${p.id}`} onClick={() => void dispatch('proposal.decide', { id: p.id, decision: 'decline' }, () => [set(['proposals', p.id, 'status'], 'rejected')])}>
          Decline
        </Button>
      </span>
      <b className="rprop__title">{p.title}</b>
    </div>
  )
}

function Applied({ p }: { p: RestProposal }) {
  const since = [p.since ? `since ${day(p.since)}` : '', p.repo ?? ''].filter(Boolean).join(', ')
  return (
    <div className="rrow rrow--56" data-testid={`applied-${p.id}`}>
      <span className="rtext rtext--tight">
        <span className="rtext__title">{p.title}</span>
        <br />
        <span className="rsub">{since}</span>
      </span>
      <span className="rapplied__result">{p.result}</span>
      <Button size="s" data-testid={`undo-${p.id}`} onClick={() => void dispatch('proposal.decide', { id: p.id, decision: 'undo' }, () => [set(['proposals', p.id, 'status'], 'open')])}>
        Undo
      </Button>
    </div>
  )
}

export function ImproveScreen() {
  const proposals = useStore((s) => s.snap.proposals)
  const metrics = useStore((s) => s.snap.improve?.metrics)
  const { open, applied } = useMemo(() => {
    const all = Object.values(proposals) as RestProposal[]
    return { open: all.filter((p) => p.status === 'open'), applied: all.filter((p) => p.status === 'approved') }
  }, [proposals])
  const better = !metrics?.length || metrics.some((m) => !m.change || m.change === 'better')
  return (
    <Screen header={<RestHeader title="Improvements" crumb={{ label: 'Settings', to: '/settings', testid: 'crumb-settings' }} />}>
      <div className="rpage rpage--improve" data-testid="improve">
        <div className="rcol rcol--wide">
          <h2 className="rhead__h2">{better ? 'Squad got better this month' : 'No improvement this month'}</h2>
          {metrics && metrics.length > 0 && (
            <section className="surface" data-testid="metrics">
              {metrics.map((m) => (
                <div key={m.id} className="rrow">
                  <span style={{ flex: 1 }}>{m.label}</span>
                  <span style={{ color: 'var(--text-3)' }}>{m.before}</span>
                  <Arrow />
                  <b className="rmetric__after">{m.after}</b>
                </div>
              ))}
            </section>
          )}
          {open.length > 0 && (
            <section className="surface" data-testid="proposed">
              <h3 className="rsec__h rsec__h--pad rsec__h--blue"><span className="rsec__sq" />Proposed, waits for you</h3>
              {open.map((p) => <Proposed key={p.id} p={p} />)}
            </section>
          )}
          {applied.length > 0 && (
            <section className="surface" data-testid="applied">
              <h3 className="rsec__h rsec__h--pad">Applied</h3>
              {applied.map((p) => <Applied key={p.id} p={p} />)}
            </section>
          )}
        </div>
      </div>
    </Screen>
  )
}
