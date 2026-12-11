import type { AreaModule } from '../types'
import { JiraScreen } from './JiraScreen'
import { MrsScreen } from './MrsScreen'

export const area: AreaModule = {
  name: 'team',
  routes: [
    { path: '/team', render: () => <JiraScreen /> },
    { path: '/team/mrs', render: () => <MrsScreen /> },
  ],
  overlays: {},
  modals: {},
}
