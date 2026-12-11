import type { Card } from '../../../shared/contract'
import { navigate, setQuery } from '../../router'
import { dispatch, set } from '../../store'
import type { MenuItem } from '../../ui'

export function cardActions(card: Card, after: () => void = () => {}): MenuItem[] {
  const key = card.key
  const items: MenuItem[] = []
  if (card.state === 'running') {
    items.push({ id: 'stop', label: 'Ask the lead to stop', icon: 'stop', onSelect: () => void dispatch('card.stop', { key }, () => [set(['cards', key, 'state'], 'held')]) })
  }
  if (card.state === 'running' || card.state === 'queued' || card.state === 'held') {
    items.push({ id: 'send', label: 'Send to another machine…', icon: 'server', onSelect: () => setQuery({ m: `move:${key}` }) })
  }
  items.push({
    id: 'archive', label: 'Move to archive', icon: 'archive',
    onSelect: () => {
      after()
      void dispatch('card.archive', { key }, () => [set(['cards', key, 'state'], 'archived')])
    },
  })
  items.push({
    id: 'delete', label: 'Delete card…', icon: 'trash', danger: true,
    confirm: { title: `Delete ${key}?`, body: 'The card and its history are removed. This cannot be undone.', confirmLabel: 'Delete card' },
    onSelect: () => {
      after()
      void dispatch('card.delete', { key }, () => [set(['cards', key], undefined)])
    },
  })
  return items
}

export function contextActions(card: Card, query: Record<string, string | null | undefined>): MenuItem[] {
  return [
    { id: 'open', label: 'Open card', icon: 'cards', onSelect: () => navigate('/cards', { ...query, menu: null, m: null, o: `card:${card.key}` }) },
    { id: 'lead', label: 'Open the lead chat', icon: 'chat', onSelect: () => navigate(`/projects/${card.project}`) },
    ...cardActions(card),
  ]
}
