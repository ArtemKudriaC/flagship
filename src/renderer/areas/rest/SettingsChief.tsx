import { useEffect, useMemo, useState } from 'react'
import { CHIEF_GOALS_MAX, type ChiefSettings } from '../../../shared/contract'
import { dispatch, send, set, useStore } from '../../store'
import { Button, ConfirmModal } from '../../ui'
import { noteParts } from './chief-notes'

const COUNTER_FROM = 3600
const SHOWN_NOTES = 8
const PATH = ['settings', 'chief']

const reload = () => void send({ name: 'chief.loadSettings', args: {} })

const wake = (minutes: number) => (minutes > 0 ? `Every ${minutes} minutes` : 'Off')

function Goals({ chief }: { chief: ChiefSettings }) {
  const [draft, setDraft] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const value = draft ?? chief.goals
  const size = [...value].length
  const changed = value !== chief.goals
  const over = size > CHIEF_GOALS_MAX
  const save = () => {
    void dispatch('chief.setGoals', { text: value }, () => [set([...PATH, 'goals'], value)]).then((ok) => (ok ? setDraft(null) : reload()))
  }
  const clear = () => {
    setConfirming(false)
    setDraft(null)
    void dispatch('chief.clearGoals', {}, () => [set([...PATH, 'goals'], '')]).then((ok) => ok || reload())
  }
  return (
    <div className="rblock" data-testid="chief-goals-block">
      <span className="rtext">
        <span className="rtext__title">Goals</span>
        <br />
        <span className="rsub">What the chief keeps in mind when it answers and when it reviews squad.</span>
      </span>
      <div className="rarea">
        <textarea
          value={value}
          rows={4}
          disabled={!chief.enabled}
          aria-label="Goals"
          data-testid="chief-goals"
          onChange={(e) => setDraft(e.target.value)}
        />
      </div>
      <div className="rblock__actions">
        {size > COUNTER_FROM && (
          <span className="rsub" data-testid="chief-goals-count" data-over={over}>{size} of {CHIEF_GOALS_MAX}</span>
        )}
        <span style={{ flex: 1 }} />
        <Button disabled={!chief.enabled || chief.goals === ''} data-testid="chief-goals-clear" onClick={() => setConfirming(true)}>Clear</Button>
        <Button variant="primary" disabled={!chief.enabled || !changed || over || !value.trim()} data-testid="chief-goals-save" onClick={save}>Save</Button>
      </div>
      {confirming && (
        <ConfirmModal
          title="Clear the goals"
          body="The chief stops using them. This cannot be undone."
          confirmLabel="Clear"
          onCancel={() => setConfirming(false)}
          onConfirm={clear}
        />
      )}
    </div>
  )
}

function Memory({ chief }: { chief: ChiefSettings }) {
  const [all, setAll] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const rows = useMemo(() => chief.notes.map((line, i) => ({ line, n: i + 1, ...noteParts(line) })).reverse(), [chief.notes])
  const shown = all ? rows : rows.slice(0, SHOWN_NOTES)
  const forget = (n: number, line: string) => {
    void dispatch('chief.forget', { n, text: line }, () => [set([...PATH, 'notes'], chief.notes.filter((_, i) => i !== n - 1))]).then((ok) => ok || reload())
  }
  const clearAll = () => {
    setConfirming(false)
    void dispatch('chief.clearMemory', {}, () => [set([...PATH, 'notes'], [])]).then((ok) => ok || reload())
  }
  return (
    <div data-testid="chief-memory">
      <div className="rrow rrow--56">
        <span className="rtext">
          <span className="rtext__title">Memory</span>
          <br />
          {rows.length === 0 && <span className="rsub" data-testid="chief-notes-empty">The chief has no notes yet.</span>}
        </span>
        {rows.length > 0 && <Button disabled={!chief.enabled} data-testid="chief-memory-clear" onClick={() => setConfirming(true)}>Clear all</Button>}
      </div>
      {shown.map((r) => (
        <div key={r.n} className="rrow rrow--44" data-testid={`chief-note-${r.n}`}>
          <span className="rcol-90">{r.date}</span>
          <span className="rtext">{r.text}</span>
          <Button size="s" disabled={!chief.enabled} data-testid={`chief-forget-${r.n}`} onClick={() => forget(r.n, r.line)}>Forget</Button>
        </div>
      ))}
      {rows.length > SHOWN_NOTES && !all && (
        <div className="rrow rrow--44">
          <Button size="s" data-testid="chief-notes-all" onClick={() => setAll(true)}>Show all {rows.length}</Button>
        </div>
      )}
      {confirming && (
        <ConfirmModal
          title="Clear all notes"
          body="The chief forgets everything it noted. This cannot be undone."
          confirmLabel="Clear all"
          onCancel={() => setConfirming(false)}
          onConfirm={clearAll}
        />
      )}
    </div>
  )
}

export function ChiefSection() {
  const chief = useStore((s) => s.snap.settings.chief)
  useEffect(reload, [])
  if (!chief) return null
  return (
    <section className="surface" data-testid="chief-section">
      <h2 className="rsec__h">Chief</h2>
      {!chief.enabled && <p className="rsec__sub" data-testid="chief-off">The chief is off in machine.yaml.</p>}
      <Goals key={chief.enabled ? 'on' : 'off'} chief={chief} />
      <Memory chief={chief} />
      <div className="rrow rrow--56">
        <span className="rtext">
          <span className="rtext__title">Status</span>
          <br />
          <span className="rsub">Set in squad's machine.yaml.</span>
        </span>
      </div>
      <div className="rrow rrow--44" data-testid="chief-status-enabled">
        <span className="rrow__main">Chief</span>
        <span className="rmuted">{chief.enabled ? 'On' : 'Off'}</span>
      </div>
      <div className="rrow rrow--44" data-testid="chief-status-wake">
        <span className="rrow__main">Reviews squad on its own</span>
        <span className="rmuted">{wake(chief.wakeMinutes)}</span>
      </div>
      <div className="rrow rrow--44" data-testid="chief-status-memory">
        <span className="rrow__main">Keeps notes</span>
        <span className="rmuted">{chief.memory ? 'On' : 'Off'}</span>
      </div>
      <div className="rrow rrow--44" data-testid="chief-status-timeout">
        <span className="rrow__main">Answer time limit</span>
        <span className="rmuted">{chief.timeoutSeconds} seconds</span>
      </div>
      <div className="rrow rrow--44" data-testid="chief-shortcut">
        <span className="rrow__main">Open the chief</span>
        <span className="chief__kbd">⌘K</span>
      </div>
    </section>
  )
}
