import { useState } from 'react'
import type { Effort, Lead, Project } from '../../../shared/contract'
import { MODELS, SOURCE_LABELS, type MergePolicy, type TaskSource } from '../../../shared/contract-projects'
import { href, navigate, setQuery, useRoute } from '../../router'
import { Screen } from '../../shell/Screen'
import { dispatch, set, useRemoteOn, useStore } from '../../store'
import { Button, Icon, Segmented, Switch } from '../../ui'
import { hhmm } from '../../ui/util'
import { GITHUB_PATH, GITLAB_PATH } from './brands'
import { EFFORT_IDS, EFFORT_LABELS, Select, Stepper } from './fields'
import { LeadToggle } from './ProjectsScreen'
import { ProjectsSidebar } from './ProjectsSidebar'
import './projects.css'

const ROUNDS = [1, 2, 3, 4, 5]

const DEFAULT_SOURCES: TaskSource[] = [
  { id: 'jira', detail: 'label ai-squad', on: false },
  { id: 'gitlab', detail: 'label ai-squad', on: false },
  { id: 'github', detail: 'label ai-squad', on: false },
]

const homeShort = (p: string) => p.replace(/^\/(Users|home)\/[^/]+/, '~')

function SourceIcon({ id }: { id: TaskSource['id'] }) {
  if (id === 'jira') return <Icon name="jira" size={16} />
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
      <path d={id === 'gitlab' ? GITLAB_PATH : GITHUB_PATH} />
    </svg>
  )
}

function Form({ project, lead }: { project: Project; lead: Lead }) {
  const route = useRoute()
  const remote = useRemoteOn()
  const initial = {
    name: lead.name ?? `${project.name} lead`,
    model: lead.model,
    effort: lead.effort,
    workers: lead.workers.max,
    tests: lead.tests ?? '',
    merges: lead.merges ?? 'low',
    rounds: lead.rounds ?? 2,
    sources: lead.taskSources ?? DEFAULT_SOURCES,
  }
  const [name, setName] = useState(initial.name)
  const [model, setModel] = useState(initial.model)
  const [effort, setEffort] = useState<Effort>(initial.effort)
  const [workers, setWorkers] = useState(initial.workers)
  const [tests, setTests] = useState(initial.tests)
  const [merges, setMerges] = useState<MergePolicy>(initial.merges)
  const [rounds, setRounds] = useState(initial.rounds)
  const [sources, setSources] = useState(initial.sources)
  const menu = route.query.menu
  const menuProps = (id: string) => ({
    open: menu === id,
    onOpen: () => setQuery({ menu: id }),
    onClose: () => {
      if (menu === id) setQuery({ menu: null })
    },
  })
  const stopped = lead.state === 'stopped'
  const stateText = stopped
    ? `Stopped${lead.lastActive ? `, last active ${hhmm(lead.lastActive)}` : ''}`
    : lead.since
      ? `Working since ${hhmm(lead.since)}`
      : lead.status.text

  const save = () => {
    const args: Record<string, unknown> = { project: project.id }
    const ops: ReturnType<typeof set>[] = []
    const change = (key: string, value: unknown, changed: boolean) => {
      if (!changed) return
      args[key] = value
      ops.push(set(['leads', project.id, key], value))
    }
    change('name', name, name !== initial.name)
    change('model', model, model !== initial.model)
    change('effort', effort, effort !== initial.effort)
    change('tests', tests, tests !== initial.tests)
    change('merges', merges, merges !== initial.merges)
    change('rounds', rounds, rounds !== initial.rounds)
    if (workers !== initial.workers) {
      args.workers = workers
      ops.push(set(['leads', project.id, 'workers'], { ...lead.workers, max: workers }))
    }
    if (sources.some((s, i) => s.on !== initial.sources[i].on)) {
      args.sources = sources.filter((s) => s.on).map((s) => s.id)
      ops.push(set(['leads', project.id, 'taskSources'], sources))
    }
    void dispatch('lead.settings', args, () => ops)
    navigate(`/projects/${project.id}`)
  }

  const header = (
    <header className="header" data-testid="header">
      <a className="hdr-crumb" href={href(`/projects/${project.id}`)} data-testid="crumb-project">{project.name}</a>
      <span className="hdr-sep">/</span>
      <h1>Lead settings</h1>
      <div className="grow" />
      <Button href={href(`/projects/${project.id}`)} data-testid="settings-cancel">Cancel</Button>
      <Button variant="primary" className="btn--wide" onClick={save} data-testid="settings-save">Save</Button>
    </header>
  )

  return (
    <Screen sidebar={<ProjectsSidebar selected={project.id} />} header={header}>
      <div className="lgrid" data-testid="lead-settings-form">
        <div className="lcol">
          <section className="lsec">
            <h2>Lead</h2>
            <div className="lrow">
              <span className="lrow__k">Name</span>
              <input className="finput" type="text" value={name} aria-label="Name" onChange={(e) => setName(e.target.value)} data-testid="field-name" />
            </div>
            <div className="lrow">
              <span className="lrow__k">Model</span>
              <Select
                label="Model"
                testid="select-model"
                value={model}
                options={MODELS.map((m) => ({ id: m, label: m }))}
                onPick={setModel}
                {...menuProps('model')}
              />
            </div>
            <div className="lrow">
              <span className="lrow__k">Effort</span>
              <Select
                label="Effort"
                testid="select-effort"
                value={effort}
                options={EFFORT_IDS.map((id) => ({ id, label: EFFORT_LABELS[id] }))}
                onPick={(id) => setEffort(id as Effort)}
                {...menuProps('effort')}
              />
            </div>
            <div className="lrow">
              <span className="lrow__k">Workers at once</span>
              <Stepper value={workers} onChange={setWorkers} testid="workers" />
            </div>
          </section>
          <section className="lsec">
            <h2>Work</h2>
            {!remote && (
              <div className="lrow">
                <span className="lrow__k">Folder</span>
                <span style={{ fontFamily: 'var(--mono)', fontSize: 'var(--fs-row)' }}>{homeShort(project.path)}</span>
              </div>
            )}
            <div className="lrow">
              <span className="lrow__k">Tests</span>
              <input className="finput finput--mono" type="text" value={tests} aria-label="Tests" onChange={(e) => setTests(e.target.value)} data-testid="field-tests" />
            </div>
            <div className="lrow">
              <span className="lrow__k">Merges itself</span>
              <Segmented
                value={merges}
                onChange={(id) => setMerges(id as MergePolicy)}
                options={[
                  { id: 'never', label: 'Never', testid: 'merges-never' },
                  { id: 'low', label: 'Low risk', testid: 'merges-low' },
                  { id: 'medium', label: 'Up to medium', testid: 'merges-medium' },
                ]}
              />
            </div>
            <div className="lrow">
              <span className="lrow__k">Review comments</span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                The lead fixes them, up to
                <Select
                  small
                  label="Review rounds"
                  testid="select-rounds"
                  value={String(rounds)}
                  options={ROUNDS.map((n) => ({ id: String(n), label: `${n} ${n === 1 ? 'round' : 'rounds'}` }))}
                  onPick={(id) => setRounds(Number(id))}
                  listWidth={140}
                  {...menuProps('rounds')}
                />
                then asks you
              </span>
            </div>
          </section>
        </div>
        <div className="lcol">
          <section className="lsec">
            <h2>Tasks come from</h2>
            <div className="lrow">
              <span className="lsrc__icon lsrc__icon--ink">S</span>
              <span className="lsrc">
                <b>Cards</b>
                <br />
                <span className="lrow__sub">made here or in Chat</span>
              </span>
              <span className="lrow__sub">always on</span>
            </div>
            {sources.map((s) => (
              <div className="lrow" key={s.id}>
                <span className="lsrc__icon"><SourceIcon id={s.id} /></span>
                <span className="lsrc">
                  <b>{SOURCE_LABELS[s.id]}</b>
                  <br />
                  <span className="lrow__sub">{s.detail}</span>
                </span>
                {s.id === 'jira' && <a className="lsrc__edit" href={href('/settings')} data-testid="source-edit-jira">Edit</a>}
                <Switch
                  checked={s.on}
                  label={SOURCE_LABELS[s.id]}
                  testid={`source-${s.id}`}
                  onChange={(on) => setSources((cur) => cur.map((x) => (x.id === s.id ? { ...x, on } : x)))}
                />
              </div>
            ))}
          </section>
          <section className="lsec">
            <h2>State</h2>
            <div className="lrow">
              <span className="lrow__grow">{stateText}</span>
              <LeadToggle project={project} lead={lead} />
            </div>
            <div className="lrow" style={{ paddingBottom: 4 }}>
              <span className="lrow__grow">Archive</span>
              <Button
                data-testid="lead-archive"
                onClick={() => {
                  void dispatch('project.archive', { project: project.id }, () => [set(['projects', project.id, 'archived'], true)])
                  navigate('/projects')
                }}
              >
                Move to archive
              </Button>
            </div>
          </section>
        </div>
      </div>
    </Screen>
  )
}

export function LeadSettingsScreen({ id }: { id: string }) {
  const project = useStore((s) => s.snap.projects[id])
  const lead = useStore((s) => s.snap.leads[id])
  if (!project || !lead) {
    return (
      <Screen sidebar={<ProjectsSidebar />} header={<header className="header"><h1>Lead settings</h1></header>}>
        <div className="placeholder" data-testid="settings-missing"><div><b>No such project</b></div></div>
      </Screen>
    )
  }
  return <Form key={id} project={project} lead={lead} />
}
