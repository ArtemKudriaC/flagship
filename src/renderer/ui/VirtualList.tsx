import { useVirtualizer } from '@tanstack/react-virtual'
import { useRef, type ReactNode, type RefObject } from 'react'

interface Props<T> {
  items: T[]
  rowHeight: number
  render: (item: T, index: number) => ReactNode
  getKey?: (item: T, index: number) => string
  overscan?: number
  testid?: string
  className?: string
}

export function VirtualList<T>({ items, rowHeight, render, getKey, overscan = 8, testid, className }: Props<T>) {
  const ref = useRef<HTMLDivElement>(null)
  const v = useVirtualizer({
    count: items.length,
    getScrollElement: () => ref.current,
    estimateSize: () => rowHeight,
    overscan,
    getItemKey: getKey ? (i) => getKey(items[i], i) : undefined,
  })
  return (
    <div ref={ref} className={className} style={{ flex: 1, minHeight: 0, overflow: 'auto', contain: 'strict' }} data-testid={testid}>
      <div style={{ height: v.getTotalSize(), position: 'relative', width: '100%' }}>
        {v.getVirtualItems().map((r) => (
          <div
            key={r.key}
            style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: r.size, transform: `translateY(${r.start}px)` }}
          >
            {render(items[r.index], r.index)}
          </div>
        ))}
      </div>
    </div>
  )
}

interface ChatRowsProps<T> {
  items: T[]
  keyOf: (item: T) => string
  render: (item: T) => ReactNode
  scrollRef: RefObject<HTMLDivElement | null>
  padX: number
  padY: number
  gap: number
  estimate?: number
}

export function VirtualChatRows<T>({ items, keyOf, render, scrollRef, padX, padY, gap, estimate = 100 }: ChatRowsProps<T>) {
  const v = useVirtualizer({
    count: items.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => estimate,
    overscan: 6,
    paddingStart: padY,
    paddingEnd: padY,
    getItemKey: (i) => (items[i] ? keyOf(items[i]) : i),
    initialRect: { width: 0, height: 800 },
    initialOffset: () => scrollRef.current?.scrollTop ?? 0,
  })
  return (
    <div style={{ height: v.getTotalSize(), position: 'relative', width: '100%' }}>
      {v.getVirtualItems().filter((r) => r.index < items.length).map((r) => (
        <div
          key={r.key}
          ref={v.measureElement}
          data-index={r.index}
          style={{ position: 'absolute', top: 0, left: 0, width: '100%', display: 'flex', flexDirection: 'column', transform: `translateY(${r.start}px)`, padding: `0 ${padX}px ${r.index < items.length - 1 ? gap : 0}px` }}
        >
          {render(items[r.index])}
        </div>
      ))}
    </div>
  )
}
