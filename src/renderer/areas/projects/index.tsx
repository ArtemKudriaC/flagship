import { Placeholder } from '../../shell/Placeholder'
import type { AreaModule } from '../types'
import { ProjectsScreen } from './ProjectsScreen'

export const area: AreaModule = {
  name: 'projects',
  routes: [
    { path: '/projects', render: () => <ProjectsScreen /> },
    { path: '/projects/new', render: () => <Placeholder title="Add a project" boards="AddProject" /> },
    { path: '/projects/:id', render: ({ params }) => <ProjectsScreen id={params.id} /> },
    { path: '/projects/:id/settings', render: () => <Placeholder title="Lead settings" boards="LeadSettings" /> },
  ],
  overlays: {},
  modals: {},
}
