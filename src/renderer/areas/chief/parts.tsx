import type { CommandName } from '../../../shared/contract'
import type { ChiefAction, ChiefNext } from '../../../shared/contract-chief'
import { href } from '../../router'
import { dispatch, set, useStore } from '../../store'
import { Button } from '../../ui'

export function Steps({ steps, small }: { steps: string[]; small?: boolean }) {
  if (!steps.length) return null
  return (
    <div className={small ? 'chief__steps chief__steps--s' : 'chief__steps'} data-testid="chief-steps">
      {steps.map((s) => (
        <span className="chief__step" key={s}>{s}</span>
      ))}
    </div>
  )
}

function ActionButton({ action }: { action: ChiefAction }) {
  const askId = action.command === 'ask.decide' ? String(action.args?.id ?? '') : ''
  const open = useStore((s) => !askId || s.snap.asks[askId]?.status === 'open')
  const testid = `chief-action-${action.key ?? action.label}`
  if (action.route) return <Button size="s" href={href(action.route)} data-testid={testid}>{action.label}</Button>
  return (
    <Button
      size="s"
      variant={action.primary ? 'primary' : 'ghost'}
      disabled={!open}
      data-testid={testid}
      onClick={() => {
        if (!action.command) return
        void dispatch(action.command as CommandName, action.args ?? {}, () => (askId ? [set(['asks', askId, 'status'], 'approved')] : []))
      }}
    >
      {action.label}
    </Button>
  )
}

export function ActionRows({ actions, numbered }: { actions: ChiefAction[]; numbered?: boolean }) {
  return (
    <>
      {actions.map((a, i) => (
        <div className={numbered ? 'chief__row chief__row--n' : 'chief__row'} key={`${a.key ?? a.label}-${i}`} data-testid="chief-row">
          {numbered && <span className="chief__num">{i + 1}</span>}
          <span className="chief__rowtext">
            {a.key && <b>{a.key}</b>} {a.text}
          </span>
          <ActionButton action={a} />
        </div>
      ))}
    </>
  )
}

export function NextBar({ next, onPick }: { next: ChiefNext[]; onPick: (n: ChiefNext) => void }) {
  return (
    <div className="chief__next">
      <span style={{ color: 'var(--text-2)' }}>Next</span>
      {next.map((n, i) => (
        <Button size="s" key={n.label} onClick={() => onPick(n)} data-testid={`chief-next-${i}`}>{n.label}</Button>
      ))}
    </div>
  )
}

export function Spinner() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true" className="spin">
      <circle cx="12" cy="12" r="9" fill="none" stroke="var(--fill-avatar)" strokeWidth="3" />
      <path d="M12 3a9 9 0 0 1 9 9" fill="none" stroke="var(--ink)" strokeWidth="3" strokeLinecap="round" />
    </svg>
  )
}
