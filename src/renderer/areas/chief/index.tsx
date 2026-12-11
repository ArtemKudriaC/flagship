import type { AreaModule } from '../types'
import { ChiefDrawer } from './Drawer'
import { Palette } from './Palette'
import './chief.css'

export const area: AreaModule = {
  name: 'chief',
  routes: [],
  overlays: { chief: () => <Palette />, 'chief-chat': () => <ChiefDrawer /> },
  modals: {},
}
