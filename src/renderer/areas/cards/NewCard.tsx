import { useEffect, useMemo, useState } from 'react'
import { href, navigate } from '../../router'
import { dispatch, useStore } from '../../store'
import { Button, Menu, cap, type MenuItem } from '../../ui'
import { Anchor, useMenu } from './menus'

const RISKS = ['low', 'medium', 'high']
const STARTS = [{ id: 'free', label: 'When a worker is free' }, { id: 'hold', label: 'Hold it' }]

function Pill({ name, label, value, items, testid }: { name: string; label: string; value: string; items: MenuItem[]; testid: string }) {
  const m = useMenu(name)
  return (
    <Anchor guard={m.guard}>
      <button type="button" className="cards-pill" aria-haspopup="listbox" aria-expanded={m.open} onClick={m.toggle} data-testid={testid}>
        <span>{label}</span> {value}
      </button>
      {m.open && <Menu items={items} onClose={m.close} style={{ top: 30, left: 0 }} testid={`${testid}-menu`} />}
    </Anchor>
  )
}

export function NewCard({ query }: { query: Record<string, string> }) {
  const projects = useStore((s) => s.snap.projects)
  const jira = useStore((s) => s.snap.jira)
  const live = useMemo(() => Object.values(projects).filter((p) => !p.archived).sort((a, b) => a.order - b.order), [projects])
  const [title, setTitle] = useState(query.title ?? '')
  const [body, setBody] = useState(query.body ?? '')
  const [leadId, setLeadId] = useState(query.project ?? '')
  const [risk, setRisk] = useState('medium')
  const [issue, setIssue] = useState('')
  const [start, setStart] = useState('free')
  const lead = projects[leadId] ?? live[0]
  const cancel = () => navigate('/cards')
  const create = () => {
    if (!lead || !title.trim()) return
    void dispatch('card.create', { project: lead.id, title: title.trim(), body: body.trim() || undefined, jira: issue || undefined, risk, hold: start === 'hold' || undefined })
    navigate('/cards')
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) navigate('/cards')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const pick = (id: string, label: string, onSelect: () => void, checked: boolean): MenuItem => ({ id, label, icon: 'check', checked, testid: id, onSelect })
  return (
    <>
      <div className="scrim" onClick={cancel} data-testid="scrim" />
      <div className="cards-modalwrap" style={{ paddingTop: 170 }}>
        <form
          className="cards-form cards-form--new"
          aria-label="New card"
          data-testid="new-card-form"
          onSubmit={(e) => {
            e.preventDefault()
            create()
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
              e.preventDefault()
              create()
            }
          }}
        >
          <div className="cards-new__top">
            {lead && <span className="cards-dot" style={{ background: lead.mark.color }} />}
            <span>{lead?.name ?? 'No project'}</span>
            <span>/</span>
            <span>New card</span>
          </div>
          <label className="cards-new__title">
            <span className="cards-sr">Title</span>
            <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} autoFocus data-testid="new-title" />
          </label>
          <label className="cards-new__body">
            <span className="cards-sr">What done looks like</span>
            <textarea rows={2} value={body} onChange={(e) => setBody(e.target.value)} data-testid="new-body" />
          </label>
          <div className="cards-new__pills">
            <Pill name="new-lead" label="Lead" value={lead?.name ?? 'none'} testid="new-lead" items={live.map((p) => pick(`new-lead-${p.id}`, p.name, () => setLeadId(p.id), lead?.id === p.id))} />
            <Pill name="new-risk" label="Risk" value={cap(risk)} testid="new-risk" items={RISKS.map((r) => pick(`new-risk-${r}`, cap(r), () => setRisk(r), risk === r))} />
            <Pill
              name="new-jira"
              label="Jira"
              value={issue || 'none'}
              testid="new-jira"
              items={[pick('new-jira-none', 'none', () => setIssue(''), !issue), ...Object.keys(jira).map((k) => pick(`new-jira-${k}`, k, () => setIssue(k), issue === k))]}
            />
            <Pill name="new-start" label="Start" value={STARTS.find((s) => s.id === start)?.label ?? ''} testid="new-start" items={STARTS.map((s) => pick(`new-start-${s.id}`, s.label, () => setStart(s.id), start === s.id))} />
          </div>
          <div className="cards-new__foot">
            <div style={{ flex: 1 }} />
            <Button href={href('/cards')} data-testid="new-cancel">Cancel</Button>
            <Button variant="primary" type="submit" disabled={!lead || !title.trim()} data-testid="new-create">
              Create card <span className="cards-kbd">⌘⏎</span>
            </Button>
          </div>
        </form>
      </div>
    </>
  )
}
