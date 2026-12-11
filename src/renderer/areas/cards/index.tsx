import type { AreaModule } from '../types'
import { CardDrawer } from './CardDrawer'
import { CardsScreen } from './CardsScreen'
import { MoveModal } from './MoveModal'
import { NewCard } from './NewCard'
import { ShotModal } from './Shot'
import './cards.css'

export const area: AreaModule = {
  name: 'cards',
  routes: [
    { path: '/cards', render: ({ query }) => <CardsScreen query={query} /> },
    { path: '/cards/new', render: ({ query }) => <CardsScreen query={{ ...query, project: '' }}><NewCard query={query} /></CardsScreen> },
  ],
  overlays: { card: (key) => <CardDrawer cardKey={key} /> },
  modals: { move: (key) => <MoveModal cardKey={key} />, shot: (arg) => <ShotModal arg={arg} /> },
}
