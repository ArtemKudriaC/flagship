import { Placeholder } from '../../shell/Placeholder'
import type { AreaModule } from '../types'
import './team.css'

export const area: AreaModule = {
  name: 'team',
  routes: [
    { path: '/team', render: () => <Placeholder title="Team" boards="TeamJira" /> },
    { path: '/team/mrs', render: () => <Placeholder title="Team" boards="TeamMRs" /> },
  ],
  overlays: {},
  modals: {},
}
