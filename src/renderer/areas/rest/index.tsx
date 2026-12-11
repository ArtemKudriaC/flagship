import { ProjectsScreen } from '../projects/ProjectsScreen'
import type { AreaModule } from '../types'
import { ArchiveScreen } from './ArchiveScreen'
import { ImproveScreen } from './ImproveScreen'
import { LimitsPanel } from './LimitsPanel'
import { SettingsScreen, settingsModals } from './SettingsScreen'
import { TroubleScreen } from './Trouble'
import { WelcomeScreen } from './WelcomeScreen'
import './rest.css'

export const area: AreaModule = {
  name: 'rest',
  routes: [
    { path: '/settings', render: () => <SettingsScreen /> },
    {
      path: '/limits',
      render: () => (
        <>
          <ProjectsScreen />
          <LimitsPanel asRoute />
        </>
      ),
    },
    { path: '/archive', render: () => <ArchiveScreen /> },
    { path: '/improve', render: () => <ImproveScreen /> },
    { path: '/welcome', render: () => <WelcomeScreen /> },
    { path: '/trouble/signin', render: () => <TroubleScreen kind="signin" /> },
    { path: '/trouble/limit', render: () => <TroubleScreen kind="limit" /> },
  ],
  overlays: { limits: () => <LimitsPanel /> },
  modals: settingsModals,
}
