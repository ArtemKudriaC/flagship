import type { AreaModule } from '../types'
import { ChiefDrawer } from './Drawer'
import { Palette } from './Palette'
import { ChiefScreen } from './Screen'
import './chief.css'

export const area: AreaModule = {
  name: 'chief',
  routes: [{ path: '/chief', render: () => <ChiefScreen /> }],
  overlays: { chief: () => <Palette />, 'chief-chat': () => <ChiefDrawer /> },
  modals: {},
}
