import { useState } from 'react'
import type { Project } from '../../../shared/contract'
import { href, navigate, useRoute } from '../../router'
import { dispatch, set, useStore } from '../../store'
import { Button, Menu, Segmented } from '../../ui'
import { LeadMark } from './parts'
import { leadName } from './threads'

function Chip({ project, on, onClick }: { project: Project; on: boolean; onClick: () => void }) {
  return (
    <button type="button" className={on ? 'ic-ngchip ic-ngchip--on' : 'ic-ngchip'} aria-pressed={on} onClick={onClick} data-testid={`ng-lead-${project.id}`}>
      <LeadMark shape={project.mark.shape} size={16} fill="var(--fill-avatar)" eye={{ w: 2, h: 5, gap: 2 }} />
      {project.name}
    </button>
  )
}

export function NewGroupModal() {
  const route = useRoute()
  const projects = useStore((s) => s.snap.projects)
  const list = Object.values(projects).filter((p) => !p.archived).sort((a, b) => a.order - b.order)
  const [name, setName] = useState(route.query.name ?? '')
  const [picked, setPicked] = useState<string[]>(() => (route.query.leads ? route.query.leads.split(',') : []))
  const [mode, setMode] = useState<'one' | 'all'>(route.query.resp === 'all' ? 'all' : 'one')
  const [responder, setResponder] = useState(route.query.one ?? '')
  const [open, setOpen] = useState(false)
  const chosen = picked.includes(responder) ? responder : (picked[0] ?? '')
  const closed = { ...route.query, m: null, name: null, leads: null, one: null, resp: null }
  const valid = name.trim().length > 0 && picked.length > 0
  const create = () => {
    if (!valid) return
    const title = name.trim()
    const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'group'
    const id = `group-${slug}-${Date.now().toString(36)}`
    const defaultResponder = mode === 'all' ? 'all' : chosen
    void dispatch('thread.create', { id, title, kind: 'group', members: picked, defaultResponder }, () => [
      set(['threads', id], { id, kind: 'group', title, members: picked, defaultResponder, archived: false, unread: 0, updatedAt: new Date().toISOString() }),
    ])
    navigate(`/chat/${id}`)
  }
  const toggle = (p: string) => setPicked((cur) => (cur.includes(p) ? cur.filter((x) => x !== p) : [...cur, p]))
  const target = projects[chosen]
  return (
    <>
      <div className="scrim" onClick={() => navigate(route.path, closed)} data-testid="scrim" />
      <form
        className="modal ic-ng"
        aria-label="New group chat"
        data-testid="new-group"
        onSubmit={(e) => {
          e.preventDefault()
          create()
        }}
      >
        <h1 className="ic-ng__title">New group chat</h1>
        <div className="ic-ng__grid">
          <span className="ic-dim">Name</span>
          <input className="ic-ng__input" type="text" value={name} aria-label="Name" onChange={(e) => setName(e.target.value)} data-testid="ng-name" />
          <span className="ic-dim" style={{ alignSelf: 'start', paddingTop: 6 }}>Leads</span>
          <span className="ic-ng__chips">
            {list.map((p) => (
              <Chip key={p.id} project={p} on={picked.includes(p.id)} onClick={() => toggle(p.id)} />
            ))}
          </span>
          <span className="ic-dim">Answers by default</span>
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Segmented
              value={mode}
              onChange={(id) => setMode(id as 'one' | 'all')}
              options={[
                { id: 'one', label: 'One lead', testid: 'ng-mode-one' },
                { id: 'all', label: 'All leads', testid: 'ng-mode-all' },
              ]}
            />
            {mode === 'one' && (
              <span className="ic-pop">
                <button type="button" className="ic-ngselect" aria-haspopup="listbox" onClick={() => setOpen((o) => !o)} data-testid="ng-responder">
                  {target && <LeadMark shape={target.mark.shape} size={16} fill="var(--fill-avatar)" eye={{ w: 2, h: 5, gap: 2 }} />}
                  {chosen ? leadName(chosen) : 'Pick a lead'} <span className="ic-caret">▾</span>
                </button>
                {open && (
                  <Menu
                    onClose={() => setOpen(false)}
                    style={{ width: 200, top: 36, left: 0 }}
                    items={picked.map((p) => ({ id: `ng-resp-${p}`, label: leadName(p), icon: 'check' as const, checked: chosen === p, onSelect: () => setResponder(p) }))}
                    testid="ng-responder-menu"
                  />
                )}
              </span>
            )}
          </span>
        </div>
        <div className="ic-ng__foot">
          <span style={{ color: 'var(--text-2)' }}>
            <span className="ic-mention">@name</span> picks a lead for one message
          </span>
          <div style={{ flex: 1 }} />
          <Button className="ic-h32" href={href(route.path, closed)} data-testid="ng-cancel">
            Cancel
          </Button>
          <Button variant="primary" className="ic-h32 btn--wide" disabled={!valid} onClick={create} data-testid="ng-create">
            Create group
          </Button>
        </div>
      </form>
    </>
  )
}
