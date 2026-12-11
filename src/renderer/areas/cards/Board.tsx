import { useVirtualizer } from '@tanstack/react-virtual'
import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import type { Card, Project } from '../../../shared/contract'
import { href } from '../../router'
import { BoardCard } from '../../ui'
import { boardCard, ownerLabel, type BoardColumn } from './model'

const VIRTUAL_FROM = 40

interface Props {
  columns: BoardColumn[]
  projects: Record<string, Project>
  query: Record<string, string>
  selected?: string
  maxWorkers: number
}

function VirtualColumn({ items, scrollRef, render }: { items: Card[]; scrollRef: RefObject<HTMLDivElement | null>; render: (c: Card) => ReactNode }) {
  const listRef = useRef<HTMLDivElement>(null)
  const [margin, setMargin] = useState(0)
  const [scroller, setScroller] = useState<HTMLElement | null>(null)
  useLayoutEffect(() => {
    const list = listRef.current
    const el = scrollRef.current ?? list?.closest<HTMLElement>('.cards-board') ?? null
    if (list && el) {
      setScroller(el)
      setMargin(list.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop)
    }
  }, [scrollRef])
  const v = useVirtualizer({
    count: items.length,
    getScrollElement: () => scroller,
    estimateSize: () => 84,
    overscan: 6,
    gap: 8,
    scrollMargin: margin,
    getItemKey: (i) => items[i].key,
  })
  return (
    <div ref={listRef} className="cards-col__list" style={{ height: v.getTotalSize() }}>
      {v.getVirtualItems().map((r) => (
        <div key={r.key} data-index={r.index} ref={v.measureElement} className="cards-col__item" style={{ transform: `translateY(${r.start - margin}px)` }}>
          {render(items[r.index])}
        </div>
      ))}
    </div>
  )
}

export function Board({ columns, projects, query, maxWorkers }: Props) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const base = { ...query, menu: null, m: null }
  const render = (c: Card) => (
    <BoardCard
      card={boardCard(c)}
      project={projects[c.project]}
      you={!!c.detail?.needsYou}
      href={href('/cards', { ...base, o: `card:${c.key}` })}
    />
  )
  return (
    <div className="cards-board" ref={scrollRef} data-testid="cards-scroll">
      <div className="cards-grid" style={{ gridTemplateColumns: `repeat(${columns.length || 1}, minmax(170px, 1fr))` }} data-testid="cards-list">
        {columns.map((col) => (
          <section key={col.id} className={col.id === 'waiting' ? 'cards-col cards-col--you' : 'cards-col'} data-testid={`column-${col.id}`}>
            <div className="cards-col__head">
              <span className="cards-col__name">{col.name}</span>
              <span className="cards-col__count">{col.cards.length}</span>
              <span className="cards-col__owner">{ownerLabel(col.id, col.cards.length, maxWorkers)}</span>
            </div>
            {col.cards.length > VIRTUAL_FROM ? (
              <VirtualColumn items={col.cards} scrollRef={scrollRef} render={render} />
            ) : (
              col.cards.map((c) => <div key={c.key}>{render(c)}</div>)
            )}
          </section>
        ))}
      </div>
    </div>
  )
}
