import { useMemo } from 'react'
import { href, useRoute } from '../../router'
import { Sidebar, SidebarRow } from '../../shell/Screen'
import { useStore } from '../../store'
import { StatusIcon } from '../../ui'

export function useProjectList() {
  const projects = useStore((s) => s.snap.projects)
  return useMemo(() => {
    const list = Object.values(projects).sort((a, b) => a.order - b.order)
    const live = list.filter((p) => !p.archived)
    return { live, archived: list.length - live.length }
  }, [projects])
}

export function ProjectsSidebar({ selected }: { selected?: string }) {
  const route = useRoute()
  const leads = useStore((s) => s.snap.leads)
  const { live, archived } = useProjectList()
  return (
    <Sidebar
      title="Projects"
      footer={
        <>
          <a className="srow srow--link" href={href('/archive')} style={{ height: 32 }} data-testid="sidebar-archive">
            Archive
            <span className="sidebar__count">{archived}</span>
          </a>
          <a className="srow srow--strong" href={href(route.path, { ...route.query, m: 'add-project' })} style={{ height: 32, gap: 8 }} data-testid="add-project">
            + Add a project
          </a>
        </>
      }
    >
      {live.map((p) => {
        const l = leads[p.id]
        return (
          <SidebarRow
            key={p.id}
            href={href(`/projects/${p.id}`)}
            selected={p.id === selected}
            icon={l ? <StatusIcon kind={l.status.icon} /> : undefined}
            title={p.name}
            sub={l?.status.text}
            subBlue={l?.status.icon === 'approve' || l?.status.icon === 'question'}
            testid={`project-${p.id}`}
          />
        )
      })}
    </Sidebar>
  )
}
