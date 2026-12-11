import { useEffect } from 'react'
import type { Lead, Project } from '../../../shared/contract'
import { href, useRoute } from '../../router'
import { Header, Screen } from '../../shell/Screen'
import { dispatch, set, useStore } from '../../store'
import { Button, Icon, Segmented } from '../../ui'
import { DepsView } from './DepsView'
import { LeadPanel } from './LeadPanel'
import { PlanView } from './PlanView'
import { ProjectsSidebar, useProjectList } from './ProjectsSidebar'
import './projects.css'

export function LeadToggle({ project, lead }: { project: Project; lead: Lead }) {
  const stopped = lead.state === 'stopped'
  return (
    <Button
      variant={stopped ? 'primary' : 'ghost'}
      className={stopped ? 'btn--wide' : undefined}
      data-testid="lead-toggle"
      onClick={() =>
        void dispatch(stopped ? 'lead.start' : 'lead.stop', { project: project.id }, () => [
          set(['leads', project.id, 'state'], stopped ? 'working' : 'stopped'),
          set(['leads', project.id, 'status'], stopped ? { icon: 'working', text: 'Working' } : { icon: 'stopped', text: 'Stopped' }),
        ])
      }
    >
      {stopped ? 'Start the lead' : 'Stop the lead'}
    </Button>
  )
}

export function ProjectsScreen({ id, redirectToAdd }: { id?: string; redirectToAdd?: boolean }) {
  const route = useRoute()
  const projects = useStore((s) => s.snap.projects)
  const leads = useStore((s) => s.snap.leads)
  const machine = useStore((s) => s.snap.machines[s.snap.machine])
  const { live } = useProjectList()
  const project = (id && projects[id]) || live[0]
  const lead = project ? leads[project.id] : undefined
  const tab = route.query.tab === 'deps' ? 'deps' : 'plan'

  useEffect(() => {
    if (redirectToAdd) location.replace(href('/projects', { m: 'add-project' }))
  }, [redirectToAdd])

  const sidebar = <ProjectsSidebar selected={project?.id} />

  if (!project || !lead) {
    return (
      <Screen sidebar={sidebar} header={<Header title="Projects" />}>
        <div className="placeholder" data-testid="projects-empty">
          <div>
            <b>No projects yet</b>
            <Button variant="primary" href={href('/projects', { m: 'add-project' })} data-testid="empty-add-project">Add a project</Button>
          </div>
        </div>
      </Screen>
    )
  }

  const header = (
    <Header title={project.name}>
      <span className="header__machine" data-testid="header-machine">
        <Icon name={machine?.kind === 'server' ? 'server' : 'mac'} size={13} />
        on {machine?.name === 'Mac' || !machine ? 'this Mac' : machine.name}
      </span>
      <span style={{ marginLeft: 6 }}>
        <Segmented
          value={tab}
          options={[
            { id: 'plan', label: 'Plan', href: href(`/projects/${project.id}`, { tab: 'plan' }), testid: 'tab-plan' },
            { id: 'deps', label: 'Dependencies', href: href(`/projects/${project.id}`, { tab: 'deps' }), testid: 'tab-deps' },
          ]}
        />
      </span>
      <div className="grow" />
      <LeadToggle project={project} lead={lead} />
      <Button href={href(`/projects/${project.id}/settings`)} data-testid="lead-settings">Lead settings</Button>
      <Button href={href('/cards/new', { project: project.id })} kbd="⌘N" data-testid="new-card">New card</Button>
    </Header>
  )

  return (
    <Screen sidebar={sidebar} header={header}>
      <div className="body">
        {tab === 'plan' ? <PlanView project={project} lead={lead} /> : <DepsView project={project} selected={route.query.sel} />}
        <LeadPanel project={project} lead={lead} />
      </div>
    </Screen>
  )
}
