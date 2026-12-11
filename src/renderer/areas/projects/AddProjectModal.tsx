import { useEffect, useState } from 'react'
import type { Effort, Lead, Project } from '../../../shared/contract'
import { MODELS, projectSlug, SOURCE_LABELS, type TaskSource } from '../../../shared/contract-projects'
import { href, navigate, useRoute } from '../../router'
import { dispatch, REMOTE_REASON, set, useRemoteOn, useStore } from '../../store'
import { Button } from '../../ui'
import { Check, EFFORT_IDS, EFFORT_LABELS, Select, Stepper } from './fields'

const MARKS = ['var(--mark-ai-core)', 'var(--mark-sermon-clipper)', 'var(--mark-zami)', 'var(--mark-ksefdesk-backend)']
const SHAPES: Project['mark']['shape'][] = ['circle', 'blob', 'squircle', 'square']
const SOURCE_ORDER: TaskSource['id'][] = ['gitlab', 'jira', 'github']

const chooseFolder = (): Promise<string | null> => {
  const fl = (window as unknown as { flagship?: { chooseFolder?: () => Promise<string | null> } }).flagship
  return fl?.chooseFolder ? fl.chooseFolder() : Promise.resolve(null)
}

export function AddProjectModal({ arg }: { arg: string }) {
  const route = useRoute()
  const remote = useRemoteOn()
  const projects = useStore((s) => s.snap.projects)
  const defaultModel = useStore((s) => Object.values(s.snap.leads)[0]?.model ?? MODELS[0])
  const [path, setPath] = useState(arg)
  const [target, setTarget] = useState(arg.trim())
  const info = useStore((s) => s.snap.folders[target])
  const [leadName, setLeadName] = useState<string | null>(null)
  const [model, setModel] = useState(defaultModel)
  const [effort, setEffort] = useState<Effort>('high')
  const [workers, setWorkers] = useState(2)
  const [picked, setPicked] = useState<Set<string> | null>(null)
  const [menu, setMenu] = useState<string | null>(null)

  useEffect(() => {
    if (target && !useStore.getState().snap.folders[target]) void dispatch('project.inspect', { path: target })
  }, [target])

  const closeHref = href(route.path, { ...route.query, m: null })
  const sources = picked ?? new Set(info ? [info.remote.host === 'GitLab' ? 'gitlab' : 'github'] : [])
  const name = leadName ?? (info ? `${info.name} lead` : '')
  const toggle = (id: string) => {
    const next = new Set(sources)
    if (!next.delete(id)) next.add(id)
    setPicked(next)
  }

  const choose = async () => {
    const chosen = await chooseFolder()
    if (!chosen) return
    setPath(chosen)
    setTarget(chosen)
  }

  const add = () => {
    if (!info) return
    const id = projectSlug(info.path)
    const n = Object.keys(projects).length
    const ids = SOURCE_ORDER.filter((s) => sources.has(s))
    const project: Project = {
      id, name: info.name, mark: { color: MARKS[n % MARKS.length], shape: SHAPES[n % SHAPES.length] }, path: info.path, archived: false,
      machine: useStore.getState().snap.machine, order: n, plan: { perDay: 0, mainGreen: true },
    }
    const lead: Lead = {
      project: id, model, effort, state: 'idle', status: { icon: 'idle', text: 'Idle' }, now: '', workers: { running: 0, max: workers }, sources: [], name,
    }
    navigate(`/projects/${id}`)
    void (async () => {
      const added = await dispatch('project.add', { path: info.path }, () => [set(['projects', id], project), set(['leads', id], lead), set(['queue', id], [])])
      if (!added) return
      await dispatch('lead.settings', { project: id, name, model, effort, workers, sources: ids })
      await dispatch('lead.start', { project: id }, () => [
        set(['leads', id, 'state'], 'working'),
        set(['leads', id, 'status'], { icon: 'working', text: 'Working' }),
      ])
    })()
  }

  return (
    <>
      <div className="scrim" onClick={() => navigate(route.path, { ...route.query, m: null })} data-testid="scrim" />
      <form className="addp" aria-label="Add a project" onSubmit={(e) => e.preventDefault()} data-testid="add-project-modal">
        <h1>Add a project</h1>
        <div className="addp__folder">
          <div className="addp__row">
            <input
              className="finput finput--mono"
              type="text"
              value={path}
              placeholder="~/IdeaProjects/my-project"
              aria-label="Folder"
              onChange={(e) => setPath(e.target.value)}
              onBlur={() => setTarget(path.trim())}
              onKeyDown={(e) => e.key === 'Enter' && setTarget(path.trim())}
              data-testid="addp-folder"
            />
            <Button disabled={remote} title={remote ? REMOTE_REASON : undefined} onClick={() => void choose()} data-testid="addp-choose">Choose folder</Button>
          </div>
          {info && (
            <div style={{ marginTop: 10 }} data-testid="addp-checks">
              <div className="addp__check"><Check />Git repo, branch {info.branch}</div>
              <div className="addp__check"><Check />{info.remote.host}, origin {info.remote.origin}</div>
              <div className="addp__check"><Check />Tests: {info.tests}</div>
            </div>
          )}
        </div>
        <div className="addp__grid">
          <span className="addp__k">Lead name</span>
          <input className="finput" style={{ flex: 'none' }} type="text" value={name} aria-label="Lead name" onChange={(e) => setLeadName(e.target.value)} data-testid="addp-name" />
          <span className="addp__k">Model</span>
          <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <Select
              label="Model"
              testid="addp-model"
              value={model}
              options={MODELS.map((m) => ({ id: m, label: m }))}
              open={menu === 'model'}
              onOpen={() => setMenu('model')}
              onClose={() => setMenu((m) => (m === 'model' ? null : m))}
              onPick={setModel}
            />
            <Select
              label="Effort"
              testid="addp-effort"
              value={effort}
              options={EFFORT_IDS.map((id) => ({ id, label: EFFORT_LABELS[id] }))}
              open={menu === 'effort'}
              onOpen={() => setMenu('effort')}
              onClose={() => setMenu((m) => (m === 'effort' ? null : m))}
              onPick={(id) => setEffort(id as Effort)}
            />
          </span>
          <span className="addp__k">Workers at once</span>
          <Stepper value={workers} onChange={setWorkers} testid="addp-workers" />
          <span className="addp__k">Tasks from</span>
          <span style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <span className="schip" aria-pressed="true">Cards</span>
            {SOURCE_ORDER.map((id) => (
              <button key={id} type="button" className="schip" aria-pressed={sources.has(id)} onClick={() => toggle(id)} data-testid={`addp-source-${id}`}>
                {SOURCE_LABELS[id]}
              </button>
            ))}
          </span>
        </div>
        <div className="addp__foot">
          <div style={{ flex: 1 }} />
          <Button href={closeHref} data-testid="addp-cancel">Cancel</Button>
          <Button variant="primary" className="btn--wide" disabled={!info} onClick={add} data-testid="addp-add">Add and start the lead</Button>
        </div>
      </form>
    </>
  )
}
