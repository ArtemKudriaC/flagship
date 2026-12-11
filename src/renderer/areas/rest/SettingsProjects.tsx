import { useMemo } from 'react'
import { dispatch, set, useStore } from '../../store'
import { ProjectMark, Switch } from '../../ui'

export function ProjectsSection() {
  const projects = useStore((s) => s.snap.settings.projects)
  const list = useMemo(() => Object.values(projects ?? {}).sort((a, b) => a.order - b.order), [projects])
  if (list.length === 0) return null
  return (
    <section className="surface" data-testid="projects-section">
      <h2 className="rsec__h">Projects</h2>
      <p className="rsec__sub">Hiding a project only removes it from this app. Nothing is sent to squad and nothing is stopped.</p>
      {list.map((p) => (
        <div key={p.id} className="rrow rrow--56" data-testid={`project-row-${p.id}`} data-hidden={p.hidden}>
          <ProjectMark mark={p.mark} />
          <span className="rtext">
            <span className="rtext__title">{p.name}</span>
            <br />
            <span className="rsub">{p.state || 'Not started'}</span>
          </span>
          <Switch
            checked={!p.hidden}
            label={`Show ${p.name}`}
            testid={`project-switch-${p.id}`}
            onChange={(visible) => void dispatch('project.setVisible', { project: p.id, visible }, () => [set(['settings', 'projects', p.id, 'hidden'], !visible)])}
          />
        </div>
      ))}
    </section>
  )
}
