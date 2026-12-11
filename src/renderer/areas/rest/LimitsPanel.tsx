import { useEffect, useMemo } from 'react'
import type { RestLimits } from '../../../shared/contract-rest'
import { navigate, setQuery } from '../../router'
import { dispatch, useStore } from '../../store'
import { Popover } from '../../ui'
import { peekLimits } from '../../shell/peek'
import { refillTime } from './format'

function Row({ label, value, pct, sub, testid }: { label: string; value: string; pct: number; sub: string; testid: string }) {
  return (
    <div className="rlimit" data-testid={testid}>
      <div className="rlimit__top">
        <span style={{ fontWeight: 500 }}>{label}</span>
        <b>{value}</b>
      </div>
      <div className="rlimit__bar"><div className="rlimit__fill" style={{ width: `${pct}%` }} /></div>
      <div className="rlimit__sub">{sub}</div>
    </div>
  )
}

let lastRefresh = 0
const REFRESH_GAP_MS = 60_000

export function LimitsPanel({ asRoute }: { asRoute?: boolean }) {
  const limits = useStore((s) => s.snap.limits) as RestLimits
  const cards = useStore((s) => s.snap.cards)
  const held = useMemo(() => Object.values(cards).filter((c) => c.blocker === 'limit' && c.state === 'queued').length, [cards])
  const close = () => (asRoute ? navigate('/projects') : setQuery({ o: null }))
  useEffect(() => {
    const now = Date.now()
    if (now - lastRefresh < REFRESH_GAP_MS) return
    lastRefresh = now
    void dispatch('limits.refresh', {})
  }, [])
  useEffect(() => {
    if (!asRoute) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && navigate('/projects')
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [asRoute])
  const total = limits.startsTotal ?? 0
  const low = limits.state !== 'ok'
  const lowest = limits.windows.reduce((at, w, i, all) => (w.percentLeft < all[at].percentLeft ? i : at), 0)
  return (
    <Popover label="Limits" onClose={close} onHover={asRoute ? undefined : peekLimits} style={{ left: 66, bottom: 96, width: 300, padding: '12px 16px 6px' }}>
      <h2 style={{ margin: '0 0 8px', fontSize: 'var(--fs-section)', fontWeight: 600 }}>Limits</h2>
      {limits.windows.map((w, i) => (
        <Row
          key={w.label}
          testid={`limit-window-${i}`}
          label={w.label}
          value={`${w.percentLeft}% left`}
          pct={w.percentLeft}
          sub={low && i === lowest && limits.refill ? `refills at ${refillTime(limits.refill)}` : w.resets}
        />
      ))}
      {total > 0 && (
        <Row
          testid="limit-starts"
          label="Card starts this week"
          value={`${limits.startsLeft} of ${total} left`}
          pct={(limits.startsLeft / total) * 100}
          sub="set in Lead settings"
        />
      )}
      {limits.unknown && (
        <div className="rlimit" data-testid="limit-unknown">
          <div className="rlimit__top">
            <span style={{ fontWeight: 500 }}>Not available</span>
          </div>
        </div>
      )}
      {!limits.unknown && limits.windows.length === 0 && total === 0 && held === 0 && !limits.refill && (
        <div className="rlimit" data-testid="limit-held">
          <div className="rlimit__top">
            <span style={{ fontWeight: 500 }}>Nothing is held by the limit</span>
          </div>
        </div>
      )}
      {!limits.unknown && limits.windows.length === 0 && total === 0 && (held > 0 || limits.refill) && (
        <div className="rlimit" data-testid="limit-held">
          <div className="rlimit__top">
            <span style={{ fontWeight: 500 }}>Held by the limit</span>
            <b>{held} {held === 1 ? 'card' : 'cards'}</b>
          </div>
          {limits.refill && <div className="rlimit__sub">refills at {refillTime(limits.refill)}</div>}
        </div>
      )}
    </Popover>
  )
}
