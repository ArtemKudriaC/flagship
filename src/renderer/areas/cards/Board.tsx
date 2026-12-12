import { useVirtualizer } from '@tanstack/react-virtual'
import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode, type RefObject } from 'react'
import type { Card, Project } from '../../../shared/contract'
import { href } from '../../router'
import { BoardCard, Menu } from '../../ui'
import { contextActions } from './actions'
import { waitReason, boardCard, ownerLabel, type BoardColumn } from './model'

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
  const [ctx, setCtx] = useState<{ card: Card; x: number; y: number } | null>(null)
  useEffect(() => {
    if (!ctx) return
    const close = () => setCtx(null)
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        close()
      }
    }
    const el = scrollRef.current
    document.addEventListener('keydown', key, true)
    el?.addEventListener('scroll', close, { passive: true })
    window.addEventListener('blur', close)
    return () => {
      document.removeEventListener('keydown', key, true)
      el?.removeEventListener('scroll', close)
      window.removeEventListener('blur', close)
    }
  }, [ctx])
  const openCtx = (e: MouseEvent, card: Card) => {
    e.preventDefault()
    const rows = contextActions(card, base).length
    setCtx({ card, x: Math.max(8, Math.min(e.clientX, window.innerWidth - 248)), y: Math.max(8, Math.min(e.clientY, window.innerHeight - rows * 32 - 24)) })
  }
  const render = (c: Card) => (
    <div className="cards-ctx" data-ctx={ctx?.card.key === c.key ? 'open' : undefined} onContextMenu={(e) => openCtx(e, c)}>
    <BoardCard
      card={boardCard(c)}
      project={projects[c.project]}
      you={!!c.detail?.needsYou}
      reason={waitReason(c)}
      href={href('/cards', { ...base, o: `card:${c.key}` })}
    />
    </div>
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
      {ctx && <Menu items={contextActions(ctx.card, base)} onClose={() => setCtx(null)} style={{ position: 'fixed', left: ctx.x, top: ctx.y }} testid="card-context-menu" />}
    </div>
  )
}
