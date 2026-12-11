import type { ReactNode } from 'react'
import { BannerContext } from '../../shell/Screen'
import { TroubleBanner } from '../rest/Trouble'
import type { AreaModule } from '../types'
import { AddProjectModal } from './AddProjectModal'
import { LeadSettingsScreen } from './LeadSettingsScreen'
import { MachinesPopover } from './MachinesPopover'
import { ProjectsScreen } from './ProjectsScreen'

const withBanner = (screen: ReactNode) => <BannerContext.Provider value={<TroubleBanner />}>{screen}</BannerContext.Provider>

export const area: AreaModule = {
  name: 'projects',
  routes: [
    { path: '/projects', render: () => withBanner(<ProjectsScreen />) },
    { path: '/projects/new', render: () => <ProjectsScreen redirectToAdd /> },
    { path: '/projects/:id', render: ({ params }) => withBanner(<ProjectsScreen id={params.id} />) },
    { path: '/projects/:id/settings', render: ({ params }) => <LeadSettingsScreen id={params.id} /> },
  ],
  overlays: { machines: () => <MachinesPopover /> },
  modals: { 'add-project': (arg) => <AddProjectModal arg={arg} /> },
}
