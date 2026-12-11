import { useMemo } from 'react'
import { href, setQuery } from '../../router'
import { Placeholder } from '../../shell/Placeholder'
import { Header, Screen } from '../../shell/Screen'
import { useStore } from '../../store'
import { BoardCard, Button, Drawer, IconButton, VirtualList } from '../../ui'
import type { AreaModule } from '../types'
import './cards.css'

function CardsScreen({ project }: { project?: string }) {
  const cards = useStore((s) => s.snap.cards)
  const projects = useStore((s) => s.snap.projects)
  const list = useMemo(
    () => Object.values(cards).filter((c) => c.state !== 'done' && c.state !== 'archived' && (!project || c.project === project)),
    [cards, project],
  )
  return (
    <Screen
      header={
        <Header title="Cards">
          <span className="header__machine">{list.length} open</span>
          <div className="grow" />
          <Button variant="primary" href={href('/cards/new')} kbd="⌘N" data-testid="new-card">New card</Button>
        </Header>
      }
    >
      <div className="cards-list" data-testid="cards-list">
        <VirtualList
          items={list}
          rowHeight={96}
          testid="cards-scroll"
          getKey={(c) => c.key}
          render={(c) => (
            <div style={{ padding: '3px 14px', height: 96 }}>
              <BoardCard card={c} project={projects[c.project]} href={href('/cards', { project, o: `card:${c.key}` })} />
            </div>
          )}
        />
      </div>
    </Screen>
  )
}

function CardDrawer({ cardKey }: { cardKey: string }) {
  const card = useStore((s) => s.snap.cards[cardKey])
  return (
    <Drawer label={`Card ${cardKey}`} width={540} onClose={() => setQuery({ o: null })}>
      <div className="card-drawer__head">
        <b>{cardKey}</b>
        <div className="grow" />
        <IconButton icon="close" label="Close" size="s" onClick={() => setQuery({ o: null })} data-testid="card-close" />
      </div>
      <div style={{ padding: '20px 24px' }} data-testid="card-drawer">
        <h1 style={{ fontSize: 'var(--fs-plan)', margin: 0, lineHeight: 1.3, fontWeight: 600 }}>{card?.title ?? 'Card not found'}</h1>
      </div>
    </Drawer>
  )
}

export const area: AreaModule = {
  name: 'cards',
  routes: [
    { path: '/cards', render: ({ query }) => <CardsScreen project={query.project} /> },
    { path: '/cards/new', render: () => <Placeholder title="New card" boards="New" /> },
  ],
  overlays: { card: (key) => <CardDrawer cardKey={key} /> },
  modals: {},
}
