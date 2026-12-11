import type { AreaModule } from '../types'
import { AddProjectModal } from './AddProjectModal'
import { LeadSettingsScreen } from './LeadSettingsScreen'
import { MachinesPopover } from './MachinesPopover'
import { ProjectsScreen } from './ProjectsScreen'

export const area: AreaModule = {
  name: 'projects',
  routes: [
    { path: '/projects', render: () => <ProjectsScreen /> },
    { path: '/projects/new', render: () => <ProjectsScreen redirectToAdd /> },
    { path: '/projects/:id', render: ({ params }) => <ProjectsScreen id={params.id} /> },
    { path: '/projects/:id/settings', render: ({ params }) => <LeadSettingsScreen id={params.id} /> },
  ],
  overlays: { machines: () => <MachinesPopover /> },
  modals: { 'add-project': (arg) => <AddProjectModal arg={arg} /> },
}
